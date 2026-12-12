from __future__ import annotations

import asyncio
import logging
import random
import sys
import threading
import time
from collections import deque
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

import pandas as pd
import requests
import streamlit as st
import streamlit.components.v1 as components
import yfinance as yf

# Make backend/ modules directly importable without a separate FastAPI server
ROOT_DIR = Path(__file__).resolve().parent
BACKEND_DIR = ROOT_DIR / "backend"
FRONTEND_DIST_DIR = ROOT_DIR / "frontend" / "dist"

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from analytics import compute_all_indicators, key_levels, market_session, rvol, sanitize_json  # noqa: E402
from market_data import HALTS_URL, YahooClient, tag_headline  # noqa: E402
from nasdaq_universe import NASDAQ_LISTED_URL, Universe, to_yahoo_symbol  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger("nts_streamlit")

# ---------------------------------------------------------------------------
# 1. Fullscreen Zero-Chrome Streamlit Page Config & CSS
# ---------------------------------------------------------------------------
st.set_page_config(
    page_title="NTS — Nasdaq Trading System",
    layout="wide",
    initial_sidebar_state="collapsed",
)

st.markdown(
    """
    <style>
      #MainMenu,
      header,
      footer,
      [data-testid="stHeader"],
      [data-testid="stToolbar"],
      [data-testid="stDecoration"],
      [data-testid="stStatusWidget"],
      [data-testid="stSidebar"],
      [data-testid="collapsedControl"] {
        display: none !important;
        visibility: hidden !important;
        height: 0 !important;
        width: 0 !important;
      }

      html,
      body,
      .stApp,
      [data-testid="stAppViewContainer"],
      [data-testid="stAppViewBlockContainer"],
      .main,
      .block-container {
        padding: 0 !important;
        margin: 0 !important;
        max-width: 100% !important;
        width: 100vw !important;
        height: 100dvh !important;
        background: #000000 !important;
        overflow: hidden !important;
      }

      [data-testid="stVerticalBlock"],
      [data-testid="stElementContainer"],
      .element-container {
        padding: 0 !important;
        margin: 0 !important;
        gap: 0 !important;
      }

      iframe {
        position: fixed !important;
        top: 0 !important;
        left: 0 !important;
        width: 100vw !important;
        height: 100dvh !important;
        border: none !important;
        margin: 0 !important;
        padding: 0 !important;
        display: block !important;
        z-index: 9999 !important;
        background: #000000 !important;
      }
    </style>
    """,
    unsafe_allow_html=True,
)

nts_component = components.declare_component("nts_terminal", path=str(FRONTEND_DIST_DIR))

VENUES = ["NSDQ", "ARCA", "EDGX", "BATS", "IEX", "MEMX"]
BASELINE_SYMBOLS = ["QQQ", "TQQQ", "SQQQ", "NVDA", "TSLA"]

# Instant non-blocking Nasdaq Sector & Sub-Industry Leaders for IMAP (zero hang when markets are closed)
CURATED_SECTOR_MAP: dict[str, dict[str, list[tuple[str, str, float]]]] = {
    "Semiconductors": {
        "Semiconductors": [
            ("NVDA", "NVIDIA Corp", 3.3e12),
            ("AVGO", "Broadcom Inc", 1.0e12),
            ("AMD", "Advanced Micro Devices", 2.1e11),
            ("QCOM", "QUALCOMM Inc", 1.8e11),
            ("MU", "Micron Technology", 1.1e11),
            ("MRVL", "Marvell Technology", 9.5e10),
        ],
        "Semiconductor Equip": [
            ("ASML", "ASML Holding", 2.9e11),
            ("AMAT", "Applied Materials", 1.5e11),
            ("LRCX", "Lam Research", 1.0e11),
            ("KLAC", "KLA Corp", 9.2e10),
        ],
    },
    "AI/Software": {
        "Cloud & Infrastructure": [
            ("MSFT", "Microsoft Corp", 3.1e12),
            ("PLTR", "Palantir Technologies", 1.8e11),
            ("CRWD", "CrowdStrike Holdings", 9.0e10),
            ("PANW", "Palo Alto Networks", 1.2e11),
            ("DDOG", "Datadog Inc", 4.5e10),
        ],
        "Internet & AI Apps": [
            ("GOOGL", "Alphabet Inc", 2.2e12),
            ("META", "Meta Platforms", 1.5e12),
            ("ADBE", "Adobe Inc", 2.1e11),
            ("SOUN", "SoundHound AI", 4.5e9),
            ("BBAI", "BigBear.ai", 1.1e9),
        ],
    },
    "Biotech/Pharma": {
        "Large-Cap Biotech": [
            ("AMGN", "Amgen Inc", 1.5e11),
            ("GILD", "Gilead Sciences", 1.2e11),
            ("VRTX", "Vertex Pharmaceuticals", 1.2e11),
            ("REGN", "Regeneron Pharma", 8.5e10),
        ],
        "Clinical & Small-Cap Bio": [
            ("MRNA", "Moderna Inc", 1.6e10),
            ("BNTX", "BioNTech SE", 2.7e10),
            ("RXRX", "Recursion Pharma", 2.4e9),
            ("VKTX", "Viking Therapeutics", 4.8e9),
        ],
    },
    "EV/CleanTech": {
        "EV & Autonomous": [
            ("TSLA", "Tesla Inc", 1.1e12),
            ("RIVN", "Rivian Automotive", 1.4e10),
            ("LCID", "Lucid Group", 7.5e9),
        ],
        "Solar & Grid": [
            ("FSLR", "First Solar", 2.0e10),
            ("ENPH", "Enphase Energy", 9.0e9),
            ("PLUG", "Plug Power", 1.8e9),
        ],
    },
    "Fintech": {
        "Digital Assets & Payments": [
            ("COIN", "Coinbase Global", 7.2e10),
            ("PYPL", "PayPal Holdings", 8.5e10),
            ("HOOD", "Robinhood Markets", 3.8e10),
            ("SOFI", "SoFi Technologies", 1.7e10),
            ("AFRM", "Affirm Holdings", 2.0e10),
            ("MARA", "MARA Holdings", 7.0e9),
        ],
    },
    "Retail": {
        "E-Commerce & Consumer": [
            ("AMZN", "Amazon.com Inc", 2.3e12),
            ("COST", "Costco Wholesale", 4.2e11),
            ("NFLX", "Netflix Inc", 3.9e11),
            ("MELI", "MercadoLibre", 1.0e11),
            ("PDD", "PDD Holdings", 1.5e11),
        ],
    },
    "Hardware/Comms": {
        "Devices & Quantum/Space": [
            ("AAPL", "Apple Inc", 3.5e12),
            ("CSCO", "Cisco Systems", 2.3e11),
            ("SMCI", "Super Micro Computer", 2.2e10),
            ("RKLB", "Rocket Lab USA", 1.3e10),
            ("IONQ", "IonQ Inc", 8.5e9),
            ("ASTS", "AST SpaceMobile", 7.2e9),
        ],
    },
}

SECTOR_MAP_SYMBOLS = sorted(
    {
        sym
        for inds in CURATED_SECTOR_MAP.values()
        for members in inds.values()
        for sym, _, _ in members
    }
)

ACTIVE_SMALLCAP_SEEDS = [
    "SOUN", "RKLB", "IONQ", "MARA", "RIOT", "CLSK", "RXRX", "PLUG", "LCID", "RIVN",
    "SOFI", "HOOD", "AFRM", "VKTX", "ASTS", "LUNR", "SERV", "APLD", "CORZ", "WULF",
    "CIFR", "HUT", "BITF", "GERN", "IOVA", "NVAX", "SAVA", "TIL", "CAPR", "ALT",
]


def batch_yf_download_quotes(symbols: list[str]) -> dict[str, dict[str, Any]]:
    """Fast threaded yf.download fallback so scanner & sector map never hang on closed markets or cloud IPs."""
    clean = [s.strip().upper() for s in symbols if s and s.strip()]
    if not clean:
        return {}
    orig_to_yf = {s: to_yahoo_symbol(s) for s in clean}
    yf_syms = list(dict.fromkeys(orig_to_yf.values()))
    out: dict[str, dict[str, Any]] = {}
    try:
        df = yf.download(
            tickers=yf_syms,
            period="10d",
            interval="1d",
            group_by="ticker",
            threads=True,
            progress=False,
            auto_adjust=False,
            timeout=5,
        )
        if df is None or df.empty:
            return out

        single = len(yf_syms) == 1 and not isinstance(df.columns, pd.MultiIndex)
        now_ms = int(time.time() * 1000)

        for orig, ys in orig_to_yf.items():
            try:
                sub = df if single else (df[ys] if ys in df.columns.get_level_values(0) else None)
                if sub is None or sub.empty:
                    continue
                closes = sub["Close"].dropna()
                if closes.empty:
                    continue
                price = float(closes.iloc[-1])
                prev_close = float(closes.iloc[-2]) if len(closes) >= 2 else price
                chg = price - prev_close
                chgp = ((chg / prev_close) * 100.0) if prev_close > 0 else 0.0
                vols = sub["Volume"].dropna() if "Volume" in sub else pd.Series(dtype=float)
                vol = int(vols.iloc[-1]) if not vols.empty else 0
                avg10 = float(vols.tail(10).mean()) if len(vols) >= 2 else (float(vol) if vol > 0 else None)
                day_high = float(sub["High"].dropna().iloc[-1]) if "High" in sub and not sub["High"].dropna().empty else price
                day_low = float(sub["Low"].dropna().iloc[-1]) if "Low" in sub and not sub["Low"].dropna().empty else price
                day_open = float(sub["Open"].dropna().iloc[-1]) if "Open" in sub and not sub["Open"].dropna().empty else price

                out[orig] = sanitize_json(
                    {
                        "symbol": orig,
                        "yahoo_symbol": ys,
                        "price": round(price, 4),
                        "regularPrice": round(price, 4),
                        "change": round(chg, 4),
                        "changePercent": round(chgp, 2),
                        "volume": vol,
                        "avgVol10d": avg10,
                        "rvol": rvol(vol, avg10),
                        "dayHigh": round(day_high, 4),
                        "dayLow": round(day_low, 4),
                        "open": round(day_open, 4),
                        "prevClose": round(prev_close, 4),
                        "ts": now_ms,
                    }
                )
            except Exception:
                continue
    except Exception as exc:
        logger.warning("batch_yf_download_quotes fallback warning: %s", exc)
    return out


# ---------------------------------------------------------------------------
# 2. Singleton Async Data Engine (@st.cache_resource)
# ---------------------------------------------------------------------------
class StreamlitNtsEngine:
    def __init__(self) -> None:
        self.universe = Universe()
        self.yahoo = YahooClient()
        self.quotes: dict[str, dict[str, Any]] = {}
        self.halts_rows: list[dict[str, Any]] = []
        self.news_items: list[dict[str, Any]] = []
        self.price_history: dict[str, deque[tuple[float, float]]] = {}
        self.last_trade_snapshot: dict[str, tuple[float, int]] = {}
        self.scanner_covered_count: int = 0
        self.scanner_last_ts: int = 0
        self._lock = threading.Lock()

        self.loop = asyncio.new_event_loop()
        self._thread = threading.Thread(target=self._run_loop, name="nts-async-hub", daemon=True)
        self._thread.start()

        # Fast non-blocking bootstrap (< 3s with strict 5s timeouts + yf.download fallback)
        self.run_coro(self._bootstrap(), timeout=10.0)

        # Start continuous background Nasdaq universe sweep + halts/news workers
        asyncio.run_coroutine_threadsafe(self._background_sweep_loop(), self.loop)
        asyncio.run_coroutine_threadsafe(self._background_halts_news_loop(), self.loop)

    def _run_loop(self) -> None:
        asyncio.set_event_loop(self.loop)
        self.loop.run_forever()

    def run_coro(self, coro: Any, timeout: float = 5.0) -> Any:
        fut = asyncio.run_coroutine_threadsafe(coro, self.loop)
        return fut.result(timeout=timeout)

    async def _bootstrap(self) -> None:
        await self.yahoo.start()
        # Load cached 5,594-symbol Nasdaq directory immediately; refresh via 5s timeout only if missing
        loaded = self.universe.load_cache()
        if not loaded:
            try:
                resp = await asyncio.to_thread(
                    requests.get, NASDAQ_LISTED_URL, headers={"User-Agent": "Mozilla/5.0"}, timeout=5
                )
                if resp.status_code == 200:
                    parsed = self.universe.parse_nasdaq_text(resp.text)
                    if len(parsed) >= 1000:
                        self.universe.symbols = parsed
                        self.universe.fetched_at = time.time()
                        self.universe._rebuild_indexes()
                        self.universe.save_cache()
            except Exception as exc:
                logger.warning("Nasdaq directory bootstrap HTTP fallback warning: %s", exc)

        seed_syms = list(
            dict.fromkeys(
                BASELINE_SYMBOLS
                + SECTOR_MAP_SYMBOLS
                + ACTIVE_SMALLCAP_SEEDS
                + [r["symbol"] for r in self.universe.symbols[:60]]
            )
        )
        batch: dict[str, dict[str, Any]] = {}
        try:
            batch = await asyncio.wait_for(self.yahoo.quote_batch(seed_syms), timeout=5.0)
        except Exception:
            batch = {}

        if len(batch) < 15:
            # Automatic threaded yf.download fallback so scanner & sector map are populated immediately
            dl_batch = await asyncio.to_thread(batch_yf_download_quotes, seed_syms[:100])
            batch = {**dl_batch, **batch}

        for sym, q in batch.items():
            self.update_quote_snapshot(sym, q)
        self.scanner_covered_count = len(self.quotes)
        self.scanner_last_ts = int(time.time() * 1000)

    def update_quote_snapshot(self, symbol: str, q: dict[str, Any]) -> None:
        with self._lock:
            existing = self.quotes.get(symbol, {})
            merged = {**existing}
            for k, v in q.items():
                if v is not None:
                    merged[k] = v
            u_row = self.universe.get(symbol)
            if u_row:
                merged.setdefault("tier", u_row["tier"])
                merged.setdefault("etf", u_row["etf"])
                merged.setdefault("longName", u_row["name"])
                merged.setdefault("shortName", u_row["name"])
            self.quotes[symbol] = merged
            px = merged.get("price")
            if px is not None and px > 0:
                now = time.time()
                hist = self.price_history.setdefault(symbol, deque(maxlen=400))
                if not hist or (now - hist[-1][0]) >= 5.0:
                    hist.append((now, float(px)))

    def compute_chg5m(self, symbol: str) -> float | None:
        hist = self.price_history.get(symbol)
        if not hist or len(hist) < 2:
            return None
        now = time.time()
        latest_ts, latest_px = hist[-1]
        oldest_ts, _ = hist[0]
        if (latest_ts - oldest_ts) < 240:
            return None
        target = now - 300.0
        best_px = None
        best_dist = 999999.0
        for ts, px in hist:
            if (now - 420.0) <= ts <= (now - 240.0):
                d = abs(ts - target)
                if d < best_dist:
                    best_dist = d
                    best_px = px
        if best_px and best_px > 0:
            return round(((latest_px - best_px) / best_px) * 100.0, 2)
        return None

    async def _background_sweep_loop(self) -> None:
        while True:
            try:
                all_syms = [r["symbol"] for r in self.universe.symbols]
                if all_syms and not self.yahoo.is_backed_off():
                    t0 = time.time()
                    for i in range(0, len(all_syms), 1000):
                        if self.yahoo.is_backed_off():
                            break
                        group = all_syms[i : i + 1000]
                        try:
                            res = await asyncio.wait_for(self.yahoo.quote_batch(group), timeout=6.0)
                        except Exception:
                            res = {}
                        for sym, q in res.items():
                            self.update_quote_snapshot(sym, q)
                        self.scanner_covered_count = len(self.quotes)
                        self.scanner_last_ts = int(time.time() * 1000)
                        await asyncio.sleep(0.1)
                    logger.info(
                        "Streamlit full Nasdaq sweep finished: cached=%d in %.1fs",
                        self.scanner_covered_count,
                        time.time() - t0,
                    )
            except Exception as exc:
                logger.warning("Background Nasdaq sweep warning: %s", exc)

            for _ in range(6):
                await asyncio.sleep(20)
                try:
                    with self._lock:
                        candidates = list(self.quotes.values())
                    by_chg = sorted(
                        candidates,
                        key=lambda q: abs(float(q.get("changePercent") or 0)),
                        reverse=True,
                    )[:120]
                    hot_syms = list(
                        dict.fromkeys(
                            BASELINE_SYMBOLS
                            + SECTOR_MAP_SYMBOLS[:25]
                            + [q["symbol"] for q in by_chg if q.get("symbol")]
                        )
                    )[:160]
                    res = await asyncio.wait_for(self.yahoo.quote_batch(hot_syms), timeout=5.0)
                    if not res:
                        res = await asyncio.to_thread(batch_yf_download_quotes, hot_syms[:60])
                    for sym, q in res.items():
                        self.update_quote_snapshot(sym, q)
                    self.scanner_last_ts = int(time.time() * 1000)
                except Exception:
                    pass

    async def _background_halts_news_loop(self) -> None:
        while True:
            try:
                self.halts_rows = await asyncio.wait_for(self.yahoo.halts(), timeout=5.0)
            except Exception:
                pass
            try:
                movers = [r["symbol"] for r in self.compute_scanner_rows(limit=5)]
                syms = list(dict.fromkeys(["QQQ", "NVDA", "TSLA"] + movers))[:6]
                self.news_items = await asyncio.wait_for(self.yahoo.news(syms, limit_per_sym=6), timeout=5.0)
            except Exception:
                pass
            await asyncio.sleep(45)

    def refresh_hot_quotes(self, symbols: list[str]) -> dict[str, dict[str, Any]]:
        clean = [s.strip().upper() for s in symbols if s and s.strip()]
        if not clean:
            return {}
        batch: dict[str, dict[str, Any]] = {}
        try:
            batch = self.run_coro(self.yahoo.quote_batch(clean), timeout=5.0)
        except Exception:
            batch = {}
        missing = [s for s in clean if s not in batch and s not in self.quotes]
        if missing:
            dl = batch_yf_download_quotes(missing)
            batch.update(dl)
        for sym, q in batch.items():
            self.update_quote_snapshot(sym, q)
        with self._lock:
            return {s: {**self.quotes[s], "chg5m": self.compute_chg5m(s)} for s in clean if s in self.quotes}

    def build_fast_sector_map(self) -> dict[str, Any]:
        with self._lock:
            quotes_snap = dict(self.quotes)
        missing = [s for s in SECTOR_MAP_SYMBOLS if s not in quotes_snap]
        if missing:
            dl = batch_yf_download_quotes(missing)
            for s, q in dl.items():
                self.update_quote_snapshot(s, q)
                quotes_snap[s] = q

        out_themes = []
        for theme_name, industries in CURATED_SECTOR_MAP.items():
            ind_children = []
            t_mcap = 0.0
            t_wchg = 0.0
            for ind_name, members in industries.items():
                s_children = []
                i_mcap = 0.0
                i_wchg = 0.0
                for sym, fallback_name, fallback_mcap in members:
                    q = quotes_snap.get(sym, {})
                    mc = float(q.get("marketCap") or fallback_mcap)
                    cv = float(q.get("changePercent") or 0.0)
                    i_mcap += mc
                    i_wchg += mc * cv
                    s_children.append(
                        {
                            "name": sym,
                            "fullName": q.get("shortName") or fallback_name,
                            "value": mc,
                            "changePercent": round(cv, 2),
                        }
                    )
                ic = (i_wchg / i_mcap) if i_mcap > 0 else 0.0
                t_mcap += i_mcap
                t_wchg += i_wchg
                ind_children.append(
                    {"name": ind_name, "value": i_mcap, "changePercent": round(ic, 2), "children": s_children}
                )
            tc = (t_wchg / t_mcap) if t_mcap > 0 else 0.0
            out_themes.append(
                {"name": theme_name, "value": t_mcap, "changePercent": round(tc, 2), "children": ind_children}
            )
        return sanitize_json({"themes": out_themes, "updated_at": time.time()})

    def generate_modeled_depth(self, symbol: str) -> dict[str, Any]:
        q = self.quotes.get(symbol, {})
        last = float(q.get("price") or q.get("regularPrice") or 10.0)
        tick = 0.01 if last >= 1.0 else 0.0001
        raw_bid = q.get("bid")
        raw_ask = q.get("ask")
        bid0 = float(raw_bid) if raw_bid and float(raw_bid) > 0 else max(tick, round(last - tick, 4))
        ask0 = float(raw_ask) if raw_ask and float(raw_ask) > 0 else round(bid0 + tick, 4)
        if ask0 <= bid0:
            ask0 = round(bid0 + tick, 4)

        b_sz0 = int(q.get("bidSize") or 100)
        a_sz0 = int(q.get("askSize") or 100)
        avg_vol = float(q.get("avgVol10d") or 1_000_000)
        scale = max(1, min(20, int((avg_vol / 1_000_000) ** 0.4 * 2)))
        minute_bucket = int(time.time() // 15)

        bids: list[dict[str, Any]] = []
        asks: list[dict[str, Any]] = []
        total_bid = 0
        total_ask = 0
        dec = 2 if last >= 1.0 else 4

        for lvl in range(10):
            bp = round(max(tick, bid0 - lvl * tick), dec)
            ap = round(ask0 + lvl * tick, dec)
            if lvl == 0:
                bs, as_ = b_sz0, a_sz0
                b_venue = a_venue = "NSDQ"
            else:
                rng_b = random.Random(hash((symbol, "B", bp, minute_bucket)))
                rng_a = random.Random(hash((symbol, "A", ap, minute_bucket)))
                bs = rng_b.randint(1, 12 * scale) * 100
                as_ = rng_a.randint(1, 12 * scale) * 100
                b_venue = rng_b.choice(VENUES)
                a_venue = rng_a.choice(VENUES)
            total_bid += bs
            total_ask += as_
            bids.append({"price": bp, "size": bs, "venue": b_venue})
            asks.append({"price": ap, "size": as_, "venue": a_venue})

        denom = total_bid + total_ask
        imbalance = round(((total_bid - total_ask) / denom) * 100.0, 1) if denom > 0 else 0.0
        return sanitize_json(
            {
                "symbol": symbol,
                "bids": bids,
                "asks": asks,
                "imbalance": imbalance,
                "modeled": True,
                "ts": int(time.time() * 1000),
            }
        )

    def synthesize_recent_trade(self, symbol: str) -> list[dict[str, Any]]:
        q = self.quotes.get(symbol)
        if not q or not q.get("price"):
            return []
        px = float(q["price"])
        vol = int(q.get("volume") or 0)
        prev = self.last_trade_snapshot.get(symbol)
        self.last_trade_snapshot[symbol] = (px, vol)
        if prev is not None and prev[0] == px and prev[1] == vol:
            return []
        delta_vol = (vol - prev[1]) if (prev and vol > prev[1] and (vol - prev[1]) < 1_000_000) else 100
        bid = q.get("bid")
        ask = q.get("ask")
        side = "mid"
        if ask and px >= float(ask):
            side = "buy"
        elif bid and px <= float(bid):
            side = "sell"
        elif prev and px > prev[0]:
            side = "buy"
        elif prev and px < prev[0]:
            side = "sell"
        return [
            sanitize_json(
                {
                    "symbol": symbol,
                    "price": px,
                    "size": max(1, int(delta_vol)),
                    "ts": int(time.time() * 1000),
                    "side": side,
                    "exchange": "NSDQ",
                    "block": delta_vol >= 5000 or (px * delta_vol >= 50000),
                    "derived": True,
                    "source": "yahoo",
                }
            )
        ]

    def compute_scanner_rows(
        self,
        tier: str = "all",
        price_filter: str = "all",
        sort_by: str = "chg",
        limit: int = 100,
        chg_min: str = "all",
        rvol_min: str = "all",
        float_max: str = "all",
    ) -> list[dict[str, Any]]:
        rows: list[dict[str, Any]] = []
        with self._lock:
            quotes_snap = dict(self.quotes)

        for sym, meta in self.universe.by_symbol.items():
            q = quotes_snap.get(sym)
            if not q:
                continue
            px = q.get("price") or q.get("regularPrice")
            if px is None or px <= 0:
                continue
            mcap = q.get("marketCap")

            if meta["etf"] and (tier in ("nts", "micro", "small") or float_max != "all"):
                continue

            if tier == "nts" and (mcap is None or mcap < 20_000_000 or mcap > 500_000_000):
                continue
            if tier == "micro" and (mcap is None or mcap >= 300_000_000):
                continue
            if tier == "small" and (mcap is None or mcap < 300_000_000 or mcap > 2_000_000_000):
                continue
            if tier == "large" and (mcap is None or mcap <= 2_000_000_000):
                continue

            if price_filter == "1-15" and not (1.0 <= px <= 15.0):
                continue
            if price_filter == "0.5-5" and not (0.5 <= px <= 5.0):
                continue
            if price_filter == "5-20" and not (5.0 < px <= 20.0):
                continue
            if price_filter == "20+" and px <= 20.0:
                continue

            chg = q.get("changePercent")
            pm_chg = q.get("preMarketChangePercent")
            eff_chg = chg
            if pm_chg is not None and (eff_chg is None or abs(float(pm_chg)) > abs(float(eff_chg))):
                eff_chg = float(pm_chg)

            if chg_min == "20" and (eff_chg is None or float(eff_chg) < 20.0):
                continue
            if chg_min == "10" and (eff_chg is None or float(eff_chg) < 10.0):
                continue
            if chg_min == "5" and (eff_chg is None or float(eff_chg) < 5.0):
                continue

            rv = q.get("rvol")
            if rvol_min == "5" and (rv is None or float(rv) < 5.0):
                continue
            if rvol_min == "2" and (rv is None or float(rv) < 2.0):
                continue

            vol = q.get("volume") or 0
            flt = q.get("floatShares")
            flt_fallback = False
            if flt is None and q.get("sharesOutstanding"):
                flt = q.get("sharesOutstanding")
                flt_fallback = True

            if float_max == "10m" and (flt is None or float(flt) >= 10_000_000):
                continue
            if float_max == "20m" and (flt is None or float(flt) >= 20_000_000):
                continue
            if float_max == "50m" and (flt is None or float(flt) >= 50_000_000):
                continue

            if sort_by == "lowfloat" and (chg is None or chg <= 0 or flt is None):
                continue

            float_badge = None
            if flt is not None and flt > 0:
                if flt < 10_000_000:
                    float_badge = "<10M"
                elif flt < 20_000_000:
                    float_badge = "<20M"
                elif flt < 50_000_000:
                    float_badge = "<50M"

            rows.append(
                {
                    "symbol": sym,
                    "name": meta["name"],
                    "price": px,
                    "changePercent": chg,
                    "preMarketChangePercent": pm_chg,
                    "chg5m": self.compute_chg5m(sym),
                    "volume": vol,
                    "rvol": rv,
                    "floatShares": flt,
                    "floatFallback": flt_fallback,
                    "floatBadge": float_badge,
                    "marketCap": mcap,
                    "tier": meta["tier"],
                    "etf": meta["etf"],
                    "dollarVol": float(px) * float(vol or 0),
                }
            )

        def _num(val: Any, default: float = -1e18) -> float:
            return float(val) if val is not None else default

        if sort_by == "chg5m":
            rows.sort(key=lambda r: (_num(r["chg5m"]), _num(r["changePercent"])), reverse=True)
        elif sort_by == "rvol":
            rows.sort(key=lambda r: _num(r["rvol"]), reverse=True)
        elif sort_by == "dollarvol":
            rows.sort(key=lambda r: r["dollarVol"], reverse=True)
        elif sort_by == "lowfloat":
            rows.sort(key=lambda r: (float(r["floatShares"] or 1e18), -_num(r["changePercent"])))
        else:
            rows.sort(key=lambda r: _num(r["changePercent"]), reverse=True)

        return sanitize_json(rows[:limit])

    def handle_rpc(self, method: str, path: str, body: dict[str, Any] | None = None) -> Any:
        parsed = urlparse(path)
        p = parsed.path
        qs = {k: v[0] for k, v in parse_qs(parsed.query).items() if v}

        if p.startswith("/api/quote/"):
            sym = unquote(p[len("/api/quote/") :]).strip().upper()
            res = self.refresh_hot_quotes([sym])
            return res.get(sym, {"symbol": sym})

        if p == "/api/quotes":
            syms = [s.strip().upper() for s in qs.get("symbols", "").split(",") if s.strip()]
            return {"quotes": self.refresh_hot_quotes(syms)}

        if p.startswith("/api/financials/"):
            sym = unquote(p[len("/api/financials/") :]).strip().upper()
            return self.run_coro(self.yahoo.financials(sym, freq=qs.get("freq", "annual")), timeout=8.0)

        if p.startswith("/api/earnings/"):
            sym = unquote(p[len("/api/earnings/") :]).strip().upper()
            return self.run_coro(self.yahoo.earnings(sym), timeout=8.0)

        if p.startswith("/api/analysts/"):
            sym = unquote(p[len("/api/analysts/") :]).strip().upper()
            return self.run_coro(self.yahoo.analysts(sym), timeout=8.0)

        if p.startswith("/api/holders/"):
            sym = unquote(p[len("/api/holders/") :]).strip().upper()
            return self.run_coro(self.yahoo.holders(sym), timeout=8.0)

        if p.startswith("/api/dividends/"):
            sym = unquote(p[len("/api/dividends/") :]).strip().upper()
            return self.run_coro(self.yahoo.dividends_and_shares(sym), timeout=8.0)

        if p.startswith("/api/options/") and p.endswith("/surface"):
            sym = unquote(p[len("/api/options/") : -len("/surface")]).strip().upper()
            return self.run_coro(self.yahoo.options_surface(sym, expiry=qs.get("expiry")), timeout=8.0)

        if p.startswith("/api/options/"):
            sym = unquote(p[len("/api/options/") :]).strip().upper()
            return self.run_coro(self.yahoo.options_chain(sym, expiry=qs.get("expiry")), timeout=8.0)

        if p.startswith("/api/fundamentals/"):
            sym = unquote(p[len("/api/fundamentals/") :]).strip().upper()
            return self.run_coro(self.yahoo.fundamentals(sym), timeout=8.0)

        if p == "/api/news":
            syms = [s.strip().upper() for s in qs.get("symbols", "QQQ").split(",") if s.strip()]
            return {"items": self.run_coro(self.yahoo.news(syms, limit_per_sym=12), timeout=5.0)}

        if p == "/api/indices":
            syms = ["^IXIC", "^NDX", "^SOX", "^VXN", "^GSPC", "^RUT", "^GDAXI", "^N225"]
            labels = {
                "^IXIC": "NASDAQ COMPOSITE",
                "^NDX": "NASDAQ 100",
                "^SOX": "PHLX SEMICONDUCTOR",
                "^VXN": "NASDAQ VOLATILITY",
                "^GSPC": "S&P 500",
                "^RUT": "RUSSELL 2000",
                "^GDAXI": "DAX GERMANY",
                "^N225": "NIKKEI 225",
            }
            quotes = self.refresh_hot_quotes(syms)
            return {
                "indices": [
                    {
                        "symbol": s,
                        "label": labels.get(s, s),
                        "price": quotes.get(s, {}).get("price"),
                        "change": quotes.get(s, {}).get("change"),
                        "changePercent": quotes.get(s, {}).get("changePercent"),
                        "dayHigh": quotes.get(s, {}).get("dayHigh"),
                        "dayLow": quotes.get(s, {}).get("dayLow"),
                        "prevClose": quotes.get(s, {}).get("prevClose"),
                        "marketState": quotes.get(s, {}).get("marketState"),
                    }
                    for s in syms
                ]
            }

        if p == "/api/macro":
            y_syms = ["^IRX", "^FVX", "^TNX", "^TYX"]
            a_syms = ["DX-Y.NYB", "GC=F", "CL=F", "BTC-USD"]
            quotes = self.refresh_hot_quotes(y_syms + a_syms)

            def _y(s: str) -> float | None:
                v = quotes.get(s, {}).get("price")
                return round(float(v), 3) if v is not None else None

            y3m, y5y, y10y, y30y = _y("^IRX"), _y("^FVX"), _y("^TNX"), _y("^TYX")
            spread = round(y10y - y3m, 3) if (y10y is not None and y3m is not None) else None
            labels = {
                "DX-Y.NYB": "US DOLLAR INDEX (DXY)",
                "GC=F": "GOLD FUTURES",
                "CL=F": "WTI CRUDE OIL",
                "BTC-USD": "BITCOIN SPOT",
            }
            return {
                "curve": [
                    {"tenor": "3M", "symbol": "^IRX", "yield": y3m, "change": quotes.get("^IRX", {}).get("change")},
                    {"tenor": "5Y", "symbol": "^FVX", "yield": y5y, "change": quotes.get("^FVX", {}).get("change")},
                    {"tenor": "10Y", "symbol": "^TNX", "yield": y10y, "change": quotes.get("^TNX", {}).get("change")},
                    {"tenor": "30Y", "symbol": "^TYX", "yield": y30y, "change": quotes.get("^TYX", {}).get("change")},
                ],
                "spread10Y3M": spread,
                "assets": [
                    {
                        "symbol": s,
                        "label": labels[s],
                        "price": quotes.get(s, {}).get("price"),
                        "change": quotes.get(s, {}).get("change"),
                        "changePercent": quotes.get(s, {}).get("changePercent"),
                    }
                    for s in a_syms
                ],
            }

        if p == "/api/imap":
            return self.build_fast_sector_map()

        if p.startswith("/api/rv/"):
            sym = unquote(p[len("/api/rv/") :]).strip().upper()
            try:
                peers = self.run_coro(self.yahoo.peers(sym), timeout=5.0)
            except Exception:
                peers = []
            if not peers:
                peers = ["NVDA", "AMD", "AAPL", "MSFT", "TSLA"]
            all_syms = list(dict.fromkeys([sym] + peers))[:10]
            quotes = self.refresh_hot_quotes(all_syms)
            rows = [
                {
                    "symbol": s,
                    "name": quotes.get(s, {}).get("shortName") or s,
                    "isTarget": s == sym,
                    "price": quotes.get(s, {}).get("price"),
                    "changePercent": quotes.get(s, {}).get("changePercent"),
                    "marketCap": quotes.get(s, {}).get("marketCap"),
                    "trailingPE": quotes.get(s, {}).get("trailingPE"),
                    "forwardPE": quotes.get(s, {}).get("forwardPE"),
                    "rvol": quotes.get(s, {}).get("rvol"),
                    "fiftyTwoWeekChangePercent": quotes.get(s, {}).get("fiftyTwoWeekChangePercent"),
                }
                for s in all_syms
            ]
            return {"symbol": sym, "rows": rows, "summary": {}}

        if p == "/api/comp":
            syms = [s.strip().upper() for s in qs.get("symbols", "TSLA,^NDX,^IXIC,^SOX").split(",") if s.strip()][:5]
            rng = qs.get("range", "1mo")
            iv = "5m" if rng == "1d" else ("15m" if rng == "5d" else "1d")
            series = {}
            for s in syms:
                try:
                    bars = self.run_coro(self.yahoo.chart(s, interval=iv, range_str=rng, prepost=False), timeout=5.0)
                except Exception:
                    bars = []
                if not bars or not bars[0].get("close"):
                    series[s] = []
                else:
                    base_px = bars[0]["close"]
                    series[s] = [
                        {"time": b["time"], "pct": round(((b["close"] - base_px) / base_px) * 100.0, 3), "close": b["close"]}
                        for b in bars
                    ]
            return {"symbols": syms, "range": rng, "series": series}

        if p == "/api/movers":
            ndx = qs.get("scope", "all").lower() == "ndx100"
            lim = int(qs.get("limit", "30"))
            rows = self.compute_scanner_rows(tier="large" if ndx else "all", limit=300)
            gainers = sorted([r for r in rows if r.get("changePercent") is not None], key=lambda r: r["changePercent"], reverse=True)[:lim]
            losers = sorted([r for r in rows if r.get("changePercent") is not None], key=lambda r: r["changePercent"])[:lim]
            active = sorted(rows, key=lambda r: r.get("volume") or 0, reverse=True)[:lim]
            return {"scope": "NDX-100" if ndx else "FULL NASDAQ", "gainers": gainers, "losers": losers, "active": active}

        if p == "/api/eqs":
            rows = self.compute_scanner_rows(limit=250)
            return {"rows": rows, "coveredCount": len(self.quotes), "universeCount": len(self.universe.symbols)}

        if p.startswith("/api/splc/"):
            sym = unquote(p[len("/api/splc/") :]).strip().upper()
            try:
                fund = self.run_coro(self.yahoo.fundamentals(sym), timeout=5.0)
            except Exception:
                fund = {}
            return self.yahoo.supply_chain(sym, fund)

        if p == "/api/askb" and method == "POST":
            payload = body or {}
            sym = str(payload.get("symbol", "TSLA")).strip().upper()
            q = self.refresh_hot_quotes([sym]).get(sym, {})
            try:
                fund = self.run_coro(self.yahoo.fundamentals(sym), timeout=6.0)
            except Exception:
                fund = {}
            try:
                lvls = self.run_coro(self.yahoo.levels(sym), timeout=5.0)
            except Exception:
                lvls = {}
            try:
                news = self.run_coro(self.yahoo.news([sym], limit_per_sym=5), timeout=5.0)
            except Exception:
                news = []
            flags = fund.get("risk_flags") or []
            lines = [
                f"TICKER: {sym} | {fund.get('name') or sym} ({fund.get('sector') or 'N/A'} / {fund.get('industry') or 'N/A'})",
                f"TAPE SNAPSHOT: Last ${q.get('price') or '—'} | Day Chg {q.get('changePercent') or '—'}% | RVOL {q.get('rvol') or '—'}x | ATR(14) {fund.get('atr14') or '—'}",
                f"FLOAT & DILUTION: Float {fund.get('floatShares') or '—'} | Alert={'YES' if fund.get('dilutionAlert') else 'CLEAN'} | Flags: {', '.join(flags) if flags else 'None'}",
                f"KEY NTS LEVELS: PMH {lvls.get('pmh') or '—'} / PML {lvls.get('pml') or '—'} | PDH {lvls.get('pdh') or '—'} / PDL {lvls.get('pdl') or '—'} | ORB5 {lvls.get('orb5_high') or '—'}–{lvls.get('orb5_low') or '—'}",
                "LATEST CATALYSTS:",
            ]
            for n in news[:4]:
                lines.append(f"  • {n.get('title')}")
            return {"symbol": sym, "mode": "NTS STREAMLIT ENGINE", "answer": "\n".join(lines)}

        return {}


@st.cache_resource(show_spinner=False)
def get_nts_engine() -> StreamlitNtsEngine:
    return StreamlitNtsEngine()


def _fallback_yf_bars(symbol: str, timeframe: str) -> list[dict[str, Any]]:
    iv_map = {"1h": "60m", "1D": "1d", "1d": "1d"}
    iv = iv_map.get(timeframe, timeframe)
    if iv not in ("1m", "2m", "5m", "15m", "30m", "60m", "1d"):
        iv = "1m"
    period = "1d" if iv == "1m" else ("5d" if iv in ("2m", "5m", "15m") else ("1mo" if iv in ("30m", "60m") else "1y"))
    try:
        df = yf.download(
            tickers=to_yahoo_symbol(symbol),
            period=period,
            interval=iv,
            prepost=True,
            progress=False,
            auto_adjust=False,
            timeout=5,
        )
        if df is None or df.empty:
            return []
        if isinstance(df.columns, pd.MultiIndex):
            df.columns = df.columns.get_level_values(0)
        bars: list[dict[str, Any]] = []
        last_t = -1
        for ts_idx, row in df.iterrows():
            t = int(pd.Timestamp(ts_idx).timestamp())
            if t <= last_t:
                continue
            c = row.get("Close")
            if pd.isna(c):
                continue
            last_t = t
            c_f = float(c)
            bars.append(
                {
                    "time": t,
                    "open": float(row["Open"]) if pd.notna(row.get("Open")) else c_f,
                    "high": float(row["High"]) if pd.notna(row.get("High")) else c_f,
                    "low": float(row["Low"]) if pd.notna(row.get("Low")) else c_f,
                    "close": c_f,
                    "volume": float(row["Volume"]) if pd.notna(row.get("Volume")) else 0.0,
                }
            )
        return sanitize_json(bars)
    except Exception:
        return []


@st.cache_data(ttl=20, show_spinner=False)
def get_cached_chart_and_levels(ticker: str, timeframe: str) -> dict[str, Any]:
    eng = get_nts_engine()
    sym = ticker.strip().upper()
    try:
        bars = eng.run_coro(eng.yahoo.chart(sym, interval=timeframe, prepost=True), timeout=5.0)
    except Exception:
        bars = []
    if not bars:
        bars = _fallback_yf_bars(sym, timeframe)

    is_crypto = "-USD" in sym or "=F" in sym
    ind = compute_all_indicators(bars, is_crypto=is_crypto)

    try:
        bars_1m_5d = (
            bars
            if timeframe == "1m" and len(bars) > 400
            else eng.run_coro(eng.yahoo.chart(sym, interval="1m", range_str="5d", prepost=True), timeout=5.0)
        )
    except Exception:
        bars_1m_5d = bars
    if not bars_1m_5d:
        bars_1m_5d = bars

    lvls = key_levels(bars_1m_5d)
    return sanitize_json(
        {
            "chartCandles": {"symbol": sym, "interval": timeframe, "bars": bars},
            "indicators": ind,
            "levels": lvls,
        }
    )


@st.cache_data(ttl=20, show_spinner=False)
def get_cached_ticker_intel(ticker: str) -> dict[str, Any]:
    eng = get_nts_engine()
    sym = ticker.strip().upper()
    try:
        fund = eng.run_coro(eng.yahoo.fundamentals(sym), timeout=6.0)
    except Exception:
        q = eng.quotes.get(sym, {})
        fund = {
            "symbol": sym,
            "name": q.get("shortName") or sym,
            "marketCap": q.get("marketCap"),
            "floatShares": q.get("floatShares"),
            "sharesOutstanding": q.get("sharesOutstanding"),
            "dilutionAlert": False,
            "dilutionKeywords": [],
            "dilutionHeadlines": [],
            "risk_flags": [],
        }
    try:
        t_news = eng.run_coro(eng.yahoo.news([sym], limit_per_sym=12), timeout=5.0)
    except Exception:
        t_news = []
    try:
        opts = eng.run_coro(eng.yahoo.options_chain(sym), timeout=5.0)
    except Exception:
        opts = {"symbol": sym, "expirations": [], "calls": [], "puts": []}
    halts = eng.halts_rows
    if not halts:
        try:
            halts = eng.run_coro(eng.yahoo.halts(), timeout=5.0)
            eng.halts_rows = halts
        except Exception:
            halts = []
    return sanitize_json(
        {
            "tickerInfo": fund,
            "tickerNews": t_news,
            "optionChain": opts,
            "halts": halts,
        }
    )


@st.cache_data(ttl=20, show_spinner=False)
def get_cached_sector_map() -> dict[str, Any]:
    return get_nts_engine().build_fast_sector_map()


# ---------------------------------------------------------------------------
# 3. Session State Initialization & Live 3-Second Fragment Loop
# ---------------------------------------------------------------------------
if "nts_active_ticker" not in st.session_state:
    st.session_state.nts_active_ticker = "TSLA"
if "nts_timeframe" not in st.session_state:
    st.session_state.nts_timeframe = "1m"
if "nts_scanner_filters" not in st.session_state:
    st.session_state.nts_scanner_filters = {
        "tier": "all",
        "price": "all",
        "chg": "all",
        "rvol": "all",
        "floatMax": "all",
        "sort": "chg",
    }
if "nts_client_has_universe" not in st.session_state:
    st.session_state.nts_client_has_universe = False
if "nts_last_client_ts" not in st.session_state:
    st.session_state.nts_last_client_ts = 0
if "nts_last_rpc_result" not in st.session_state:
    st.session_state.nts_last_rpc_result = None


@st.fragment(run_every="3s")
def render_nts_terminal() -> None:
    eng = get_nts_engine()
    active_ticker: str = st.session_state.nts_active_ticker
    timeframe: str = st.session_state.nts_timeframe
    flt: dict[str, str] = st.session_state.nts_scanner_filters

    # 1. Refresh live quotes for active symbol + baseline symbols (strict 5s timeout)
    quotes_map = eng.refresh_hot_quotes([active_ticker] + BASELINE_SYMBOLS)
    active_quote = quotes_map.get(active_ticker)
    active_depth = eng.generate_modeled_depth(active_ticker)
    recent_trades = eng.synthesize_recent_trade(active_ticker)

    # 2. Compute live scanner snapshot across all cached Nasdaq symbols
    scanner_rows = eng.compute_scanner_rows(
        tier=flt.get("tier", "all"),
        price_filter=flt.get("price", "all"),
        sort_by=flt.get("sort", "chg"),
        limit=100,
        chg_min=flt.get("chg", "all"),
        rvol_min=flt.get("rvol", "all"),
        float_max=flt.get("floatMax", "all"),
    )
    scanner_data = {
        "rows": scanner_rows,
        "universeCount": len(eng.universe.symbols),
        "coveredCount": max(eng.scanner_covered_count, len(eng.quotes)),
        "ts": int(time.time() * 1000),
        "filter": flt,
    }

    # 3. Cached 20s chart candles, indicators, levels, sector map & ticker intelligence
    chart_bundle = get_cached_chart_and_levels(active_ticker, timeframe)
    intel_bundle = get_cached_ticker_intel(active_ticker)
    sector_map = get_cached_sector_map()

    combined_news = list(intel_bundle.get("tickerNews") or [])
    seen_titles = {n.get("title") for n in combined_news}
    for item in eng.news_items:
        if item.get("title") not in seen_titles:
            combined_news.append(item)
            seen_titles.add(item.get("title"))

    payload = sanitize_json(
        {
            "activeTicker": active_ticker,
            "timeframe": timeframe,
            "marketOverview": {
                "feed": "yahoo",
                "connected": True,
                "session": market_session(),
                "serverTime": int(time.time() * 1000),
            },
            "scannerData": scanner_data,
            "halts": intel_bundle.get("halts") or [],
            "activeQuote": active_quote,
            "quotesMap": quotes_map,
            "activeDepth": active_depth,
            "recentTrades": recent_trades,
            "chartCandles": chart_bundle.get("chartCandles"),
            "indicators": chart_bundle.get("indicators"),
            "levels": chart_bundle.get("levels"),
            "tickerInfo": intel_bundle.get("tickerInfo"),
            "news": combined_news[:80],
            "tickerNews": intel_bundle.get("tickerNews") or [],
            "optionChain": intel_bundle.get("optionChain"),
            "sectorMap": sector_map,
            "universeList": None if st.session_state.nts_client_has_universe else eng.universe.all_compact(),
            "universeStats": eng.universe.stats(),
            "rpcResult": st.session_state.nts_last_rpc_result,
        }
    )

    event = nts_component(key="nts_terminal_main", default=None, **payload)

    if isinstance(event, dict):
        ev_ts = int(event.get("ts") or 0)
        if ev_ts and ev_ts != st.session_state.nts_last_client_ts:
            st.session_state.nts_last_client_ts = ev_ts
            need_immediate_rerun = False

            if event.get("hasUniverse"):
                st.session_state.nts_client_has_universe = True

            new_ticker = str(event.get("ticker") or active_ticker).strip().upper()
            if new_ticker and new_ticker != st.session_state.nts_active_ticker:
                st.session_state.nts_active_ticker = new_ticker
                need_immediate_rerun = True

            new_tf = str(event.get("timeframe") or timeframe).strip()
            if new_tf and new_tf != st.session_state.nts_timeframe:
                st.session_state.nts_timeframe = new_tf
                need_immediate_rerun = True

            new_flt = event.get("filters")
            if isinstance(new_flt, dict) and new_flt != st.session_state.nts_scanner_filters:
                st.session_state.nts_scanner_filters = {
                    "tier": str(new_flt.get("tier", "all")),
                    "price": str(new_flt.get("price", "all")),
                    "chg": str(new_flt.get("chg", "all")),
                    "rvol": str(new_flt.get("rvol", "all")),
                    "floatMax": str(new_flt.get("floatMax", "all")),
                    "sort": str(new_flt.get("sort", "chg")),
                }
                need_immediate_rerun = True

            rpc = event.get("rpc")
            if isinstance(rpc, dict) and rpc.get("reqId"):
                req_id = str(rpc["reqId"])
                prev_rpc = st.session_state.nts_last_rpc_result
                if not prev_rpc or prev_rpc.get("reqId") != req_id:
                    try:
                        data = eng.handle_rpc(
                            str(rpc.get("method", "GET")).upper(),
                            str(rpc.get("path", "")),
                            rpc.get("body") if isinstance(rpc.get("body"), dict) else None,
                        )
                        st.session_state.nts_last_rpc_result = sanitize_json(
                            {"reqId": req_id, "ok": True, "data": data}
                        )
                    except Exception as exc:
                        st.session_state.nts_last_rpc_result = {
                            "reqId": req_id,
                            "ok": False,
                            "error": str(exc),
                            "data": {},
                        }
                    need_immediate_rerun = True

            if need_immediate_rerun:
                st.rerun(scope="fragment")


render_nts_terminal()
