from __future__ import annotations

import asyncio
import json
import logging
import time
from pathlib import Path
from typing import Any

import aiohttp

logger = logging.getLogger("nasdaq_universe")

NASDAQ_LISTED_URL = "https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt"
DATA_DIR = Path(__file__).resolve().parent / "data"
CACHE_FILE = DATA_DIR / "nasdaq_universe.json"
CACHE_TTL_SECONDS = 86400  # 24 hours


def to_yahoo_symbol(symbol: str) -> str:
    """Convert Nasdaq/US symbol conventions (e.g. BRK.B) to Yahoo Finance format (BRK-B)."""
    sym = symbol.strip().upper()
    if not sym:
        return sym
    # Preserve Yahoo special suffixes like -USD, =F, =X, or indices ^IXIC
    if sym.startswith("^") or "=" in sym or "-" in sym:
        return sym
    # Nasdaq warrants/units/rights/classes occasionally contain '.' or '$'
    return sym.replace(".", "-").replace("$", "-")


class Universe:
    def __init__(self) -> None:
        self.symbols: list[dict[str, Any]] = []
        self.by_symbol: dict[str, dict[str, Any]] = {}
        self._search_index: list[tuple[str, str, list[str], dict[str, Any]]] = []
        self._compact: list[list[Any]] = []
        self.fetched_at: float = 0.0
        self.tiers: dict[str, int] = {"Q": 0, "G": 0, "S": 0}
        self.non_etf_count: int = 0
        self.etf_count: int = 0

    def _rebuild_indexes(self) -> None:
        self.by_symbol = {}
        self._search_index = []
        self._compact = []
        tiers = {"Q": 0, "G": 0, "S": 0}
        non_etf = 0
        etf = 0
        for row in self.symbols:
            sym = row["symbol"]
            upper_name = row["name"].upper()
            words = upper_name.replace(",", " ").replace(".", " ").replace("-", " ").split()
            self.by_symbol[sym] = row
            self._search_index.append((sym, upper_name, words, row))
            self._compact.append([sym, row["name"], row["tier"], 1 if row["etf"] else 0])
            t = row.get("tier", "S")
            if t in tiers:
                tiers[t] += 1
            if row.get("etf"):
                etf += 1
            else:
                non_etf += 1
        self.tiers = tiers
        self.non_etf_count = non_etf
        self.etf_count = etf

    def parse_nasdaq_text(self, text: str) -> list[dict[str, Any]]:
        lines = text.splitlines()
        if not lines:
            return []
        parsed: list[dict[str, Any]] = []
        for idx, raw in enumerate(lines):
            line = raw.strip()
            if not line:
                continue
            if idx == 0 and line.startswith("Symbol|"):
                continue
            if line.startswith("File Creation Time:"):
                continue
            parts = line.split("|")
            if len(parts) < 7:
                continue
            symbol = parts[0].strip().upper()
            name = parts[1].strip()
            tier = parts[2].strip().upper() or "S"
            test_issue = parts[3].strip().upper()
            fin_status = parts[4].strip().upper()
            round_lot_str = parts[5].strip()
            etf_flag = parts[6].strip().upper()

            if not symbol or test_issue == "Y":
                continue
            try:
                round_lot = int(round_lot_str) if round_lot_str else 100
            except ValueError:
                round_lot = 100

            parsed.append(
                {
                    "symbol": symbol,
                    "yahoo_symbol": to_yahoo_symbol(symbol),
                    "name": name,
                    "tier": tier if tier in ("Q", "G", "S") else "S",
                    "etf": etf_flag == "Y",
                    "financial_status": fin_status,
                    "round_lot": round_lot,
                }
            )
        return parsed

    def load_cache(self) -> bool:
        if not CACHE_FILE.exists():
            return False
        try:
            payload = json.loads(CACHE_FILE.read_text(encoding="utf-8"))
            syms = payload.get("symbols", [])
            if not syms:
                return False
            self.symbols = syms
            self.fetched_at = float(payload.get("fetched_at", 0.0))
            self._rebuild_indexes()
            logger.info(
                "Loaded cached Nasdaq universe: total=%d non_etf=%d etf=%d",
                len(self.symbols),
                self.non_etf_count,
                self.etf_count,
            )
            return True
        except Exception as exc:
            logger.warning("Failed to load Nasdaq universe cache: %s", exc)
            return False

    def save_cache(self) -> None:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        payload = {"fetched_at": self.fetched_at, "symbols": self.symbols}
        tmp = CACHE_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(payload), encoding="utf-8")
        tmp.replace(CACHE_FILE)

    async def refresh(self, session: aiohttp.ClientSession, force: bool = False) -> bool:
        now = time.time()
        if not force and self.symbols and (now - self.fetched_at) < CACHE_TTL_SECONDS:
            return True
        try:
            timeout = aiohttp.ClientTimeout(total=5)
            async with session.get(
                NASDAQ_LISTED_URL,
                headers={"User-Agent": "Mozilla/5.0"},
                timeout=timeout,
            ) as resp:
                if resp.status != 200:
                    raise RuntimeError(f"HTTP {resp.status} fetching nasdaqlisted.txt")
                text = await resp.text(encoding="utf-8", errors="replace")
            parsed = self.parse_nasdaq_text(text)
            if len(parsed) < 2000:
                raise RuntimeError(f"Unexpectedly small nasdaqlisted parse count: {len(parsed)}")
            self.symbols = parsed
            self.fetched_at = now
            self._rebuild_indexes()
            self.save_cache()
            logger.info(
                "Refreshed Nasdaq universe from nasdaqtrader.com: total=%d non_etf=%d etf=%d tiers=%s",
                len(self.symbols),
                self.non_etf_count,
                self.etf_count,
                self.tiers,
            )
            return True
        except Exception as exc:
            logger.error("Nasdaq universe download failed: %s", exc)
            if not self.symbols:
                self.load_cache()
            return False

    async def initialize(self, session: aiohttp.ClientSession) -> None:
        loaded = self.load_cache()
        stale = (time.time() - self.fetched_at) >= CACHE_TTL_SECONDS
        if not loaded or stale:
            await self.refresh(session, force=True)

    async def background_refresh_loop(self, session: aiohttp.ClientSession) -> None:
        while True:
            await asyncio.sleep(3600)  # Check hourly, refresh every 24h
            if (time.time() - self.fetched_at) >= CACHE_TTL_SECONDS:
                await self.refresh(session, force=True)

    def stats(self) -> dict[str, Any]:
        return {
            "total": len(self.symbols),
            "non_etf": self.non_etf_count,
            "etf": self.etf_count,
            "tiers": self.tiers,
            "fetched_at": self.fetched_at,
        }

    def all_compact(self) -> list[list[Any]]:
        return self._compact

    def get(self, symbol: str) -> dict[str, Any] | None:
        return self.by_symbol.get(symbol.strip().upper())

    def search(self, query: str, limit: int = 20) -> dict[str, Any]:
        t0 = time.perf_counter()
        q = query.strip().upper()
        if not q:
            results = self.symbols[:limit]
            elapsed = (time.perf_counter() - t0) * 1000.0
            return {"results": results, "took_ms": round(elapsed, 3)}

        exact: list[dict[str, Any]] = []
        sym_prefix: list[dict[str, Any]] = []
        word_prefix: list[dict[str, Any]] = []
        substr: list[dict[str, Any]] = []

        for sym, upper_name, words, row in self._search_index:
            if sym == q:
                exact.append(row)
            elif sym.startswith(q):
                sym_prefix.append(row)
            elif any(w.startswith(q) for w in words):
                word_prefix.append(row)
            elif q in sym or q in upper_name:
                substr.append(row)

        combined: list[dict[str, Any]] = []
        seen: set[str] = set()
        for bucket in (exact, sym_prefix, word_prefix, substr):
            for row in bucket:
                s = row["symbol"]
                if s not in seen:
                    seen.add(s)
                    combined.append(row)
                    if len(combined) >= limit:
                        elapsed = (time.perf_counter() - t0) * 1000.0
                        return {"results": combined, "took_ms": round(elapsed, 3)}

        elapsed = (time.perf_counter() - t0) * 1000.0
        return {"results": combined, "took_ms": round(elapsed, 3)}
