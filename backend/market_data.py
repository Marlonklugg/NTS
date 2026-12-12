from __future__ import annotations

import asyncio
import json
import logging
import re
import time
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import aiohttp
import numpy as np
import pandas as pd
import yfinance as yf
from cachetools import TTLCache
from yfinance import EquityQuery
from yfinance.const import EQUITY_SCREENER_EQ_MAP
from yfinance.data import YfData

from analytics import atr, compute_all_indicators, key_levels, rvol, sanitize_json
from nasdaq_universe import to_yahoo_symbol

logger = logging.getLogger("market_data")

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Accept": "application/json,text/plain,*/*",
}

HALTS_URL = "https://www.nasdaqtrader.com/rss.aspx?feed=tradehalts"
SUPPLY_CHAIN_PATH = Path(__file__).resolve().parent / "data" / "supply_chain.json"

QUOTE_FIELDS = ",".join(
    [
        "symbol",
        "shortName",
        "longName",
        "quoteType",
        "exchange",
        "marketState",
        "regularMarketPrice",
        "regularMarketChange",
        "regularMarketChangePercent",
        "regularMarketVolume",
        "regularMarketDayHigh",
        "regularMarketDayLow",
        "regularMarketOpen",
        "regularMarketPreviousClose",
        "regularMarketTime",
        "preMarketPrice",
        "preMarketChange",
        "preMarketChangePercent",
        "preMarketTime",
        "postMarketPrice",
        "postMarketChange",
        "postMarketChangePercent",
        "postMarketTime",
        "averageDailyVolume10Day",
        "averageDailyVolume3Month",
        "marketCap",
        "sharesOutstanding",
        "floatShares",
        "bid",
        "ask",
        "bidSize",
        "askSize",
        "fiftyTwoWeekHigh",
        "fiftyTwoWeekLow",
        "fiftyTwoWeekChangePercent",
        "trailingPE",
        "forwardPE",
        "priceHint",
    ]
)

# IMAP theme -> candidate industry list (validated against EQUITY_SCREENER_EQ_MAP at startup)
IMAP_THEME_SPEC: dict[str, list[str]] = {
    "Semiconductors": ["Semiconductors", "Semiconductor Equipment & Materials"],
    "Biotech/Pharma": ["Biotechnology", "Drug Manufacturers—Specialty & Generic", "Diagnostics & Research"],
    "AI/Software": [
        "Software—Application",
        "Software—Infrastructure",
        "Information Technology Services",
        "Internet Content & Information",
    ],
    "EV/CleanTech": ["Auto Manufacturers", "Solar", "Electrical Equipment & Parts", "Auto Parts"],
    "Fintech": ["Credit Services", "Capital Markets", "Financial Data & Stock Exchanges", "Banks—Regional"],
    "Retail": ["Internet Retail", "Specialty Retail", "Discount Stores", "Apparel Retail"],
    "Hardware/Comms": [
        "Communication Equipment",
        "Computer Hardware",
        "Consumer Electronics",
        "Electronic Components",
    ],
}

DILUTION_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("SHELF / S-3", re.compile(r"\b(shelf registration|form s-3|\bs-3\b|universal shelf|form s-1|\bs-1\b)\b", re.I)),
    ("ATM FACILITY", re.compile(r"\b(at-the-market|\batm\b offering|\batm\b equity|\batm\b sales|equity distribution agreement)\b", re.I)),
    ("DIRECT / PUBLIC OFFERING", re.compile(r"\b(registered direct|direct offering|public offering|underwritten offering|secondary offering|private placement|pipe financing)\b", re.I)),
    ("WARRANTS", re.compile(r"\b(warrant|pre-funded warrant|inducement|exercise of warrants)\b", re.I)),
    ("CONVERTIBLE", re.compile(r"\b(convertible note|convertible senior|convertible debenture|convertible preferred)\b", re.I)),
    ("REVERSE SPLIT", re.compile(r"\b(reverse stock split|reverse split|1-for-\d+|share consolidation)\b", re.I)),
]

LOI_FLUFF_RE = re.compile(
    r"\b(letter of intent|\bloi\b|non-binding|memorandum of understanding|\bmou\b|term sheet|explores strategic|preliminary discussion|rings? the nasdaq|bell ceremony|to present at|investor conference)\b",
    re.I,
)

CATALYST_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("OFFERING / DILUTION", re.compile(r"\b(offering|dilution|shelf|\bs-3\b|registered direct|at-the-market|\batm\b|warrant|public offering|private placement|convertible|reverse split|reverse stock split|1-for-\d+)\b", re.I)),
    ("FDA / CLINICAL", re.compile(r"\b(fda|phase [123]|phase i{1,3}\b|clinical trial|pivotal trial|\bnda\b|\bbla\b|\bind\b|pdufa|510\(k\)|clearance|fast track|orphan drug|breakthrough therapy|topline data|positive data)\b", re.I)),
    ("EARNINGS / GUIDANCE", re.compile(r"\b(earnings|eps|q[1-4]\b|quarterly results|full[- ]year results|raises? guidance|guidance|revenue beat|preliminary revenue|record revenue)\b", re.I)),
    ("M&A / BUYOUT", re.compile(r"\b(acquir|merger|buyout|takeover|definitive agreement to|all-cash transaction|going private)\b", re.I)),
    ("LOI / FLUFF PR", LOI_FLUFF_RE),
    ("CONTRACT / DEAL", re.compile(r"\b(contract|award|\bdod\b|pentagon|purchase order|commercial order|multi-year agreement|definitive agreement|supply agreement|licensing deal|partnership|strategic deal)\b", re.I)),
]


def tag_headline(title: str) -> list[str]:
    if not title:
        return []
    tags = [tag for tag, pat in CATALYST_PATTERNS if pat.search(title)]
    # Prevent non-binding LOI/MOU fluff PRs from posing as verified signed contracts
    if "LOI / FLUFF PR" in tags and "CONTRACT / DEAL" in tags:
        tags.remove("CONTRACT / DEAL")
    return tags


def scan_dilution_text(text: str) -> list[str]:
    if not text:
        return []
    return [label for label, pat in DILUTION_PATTERNS if pat.search(text)]


def _extract_quote_price_and_chg(q: dict[str, Any]) -> tuple[float | None, float | None, float | None]:
    state = (q.get("marketState") or "").upper()
    reg_p = q.get("regularMarketPrice")
    reg_c = q.get("regularMarketChange")
    reg_cp = q.get("regularMarketChangePercent")

    if state == "PRE" and q.get("preMarketPrice") is not None:
        return q.get("preMarketPrice"), q.get("preMarketChange"), q.get("preMarketChangePercent")
    if state in ("POST", "POSTPOST") and q.get("postMarketPrice") is not None:
        return q.get("postMarketPrice"), q.get("postMarketChange"), q.get("postMarketChangePercent")
    return reg_p, reg_c, reg_cp


class YahooClient:
    def __init__(self) -> None:
        self.session: aiohttp.ClientSession | None = None
        self._crumb: str | None = None
        self._crumb_lock = asyncio.Lock()
        self._yf_sem = asyncio.Semaphore(4)
        self._http_sem = asyncio.Semaphore(4)
        self._backoff_until: float = 0.0

        # Caches
        self._fund_cache: TTLCache[str, dict[str, Any]] = TTLCache(maxsize=1000, ttl=900)
        self._fin_cache: TTLCache[str, dict[str, Any]] = TTLCache(maxsize=600, ttl=21600)
        self._opt_cache: TTLCache[str, dict[str, Any]] = TTLCache(maxsize=400, ttl=120)
        self._hist_cache: TTLCache[str, list[dict[str, Any]]] = TTLCache(maxsize=1000, ttl=20)
        self._imap_cache: TTLCache[str, dict[str, Any]] = TTLCache(maxsize=4, ttl=21600)
        self._supply_chain: dict[str, Any] = {}
        self.validated_imap_themes: dict[str, list[str]] = {}
        self._yf_data: YfData | None = None

    async def start(self) -> None:
        jar = aiohttp.CookieJar(unsafe=True)
        connector = aiohttp.TCPConnector(limit=32, ttl_dns_cache=300)
        self.session = aiohttp.ClientSession(headers=HEADERS, cookie_jar=jar, connector=connector)
        self._yf_data = YfData()
        self._load_supply_chain()
        self._validate_imap_industries()

    async def close(self) -> None:
        if self.session and not self.session.closed:
            await self.session.close()

    def _load_supply_chain(self) -> None:
        if SUPPLY_CHAIN_PATH.exists():
            try:
                self._supply_chain = json.loads(SUPPLY_CHAIN_PATH.read_text(encoding="utf-8"))
            except Exception as exc:
                logger.warning("Failed to load supply_chain.json: %s", exc)
                self._supply_chain = {}

    def _validate_imap_industries(self) -> None:
        raw_map = EQUITY_SCREENER_EQ_MAP.get("industry", {})
        valid_industries: set[str] = set()
        if isinstance(raw_map, dict):
            for vals in raw_map.values():
                if isinstance(vals, (set, list, tuple)):
                    valid_industries.update(vals)
        elif isinstance(raw_map, (set, list, tuple)):
            valid_industries.update(raw_map)

        validated: dict[str, list[str]] = {}
        for theme, inds in IMAP_THEME_SPEC.items():
            kept = []
            for ind in inds:
                if not valid_industries or ind in valid_industries:
                    kept.append(ind)
                else:
                    logger.warning("Dropping invalid IMAP industry '%s' for theme '%s'", ind, theme)
            if kept:
                validated[theme] = kept
        self.validated_imap_themes = validated

    def is_backed_off(self) -> bool:
        return time.time() < self._backoff_until

    def trigger_backoff(self, seconds: int = 300) -> None:
        self._backoff_until = max(self._backoff_until, time.time() + seconds)
        logger.warning("Yahoo HTTP 429 encountered — global backoff active for %ds", seconds)

    async def _refresh_crumb(self) -> str | None:
        async with self._crumb_lock:
            if self.session is None:
                return None
            try:
                timeout = aiohttp.ClientTimeout(total=5)
                async with self.session.get("https://fc.yahoo.com", timeout=timeout) as _:
                    pass
                async with self.session.get(
                    "https://query1.finance.yahoo.com/v1/test/getcrumb", timeout=timeout
                ) as resp:
                    if resp.status == 200:
                        text = (await resp.text()).strip()
                        if text and "<" not in text:
                            self._crumb = text
                            return self._crumb
            except Exception as exc:
                logger.warning("Crumb refresh failed: %s", exc)
            return self._crumb

    async def quote_batch(self, symbols: list[str]) -> dict[str, dict[str, Any]]:
        if not symbols:
            return {}
        results: dict[str, dict[str, Any]] = {}
        # Map original symbol -> yahoo symbol
        orig_to_yf: dict[str, str] = {}
        yf_to_orig: dict[str, str] = {}
        for s in symbols:
            ys = to_yahoo_symbol(s)
            orig_to_yf[s] = ys
            yf_to_orig[ys] = s

        unique_yf = list(dict.fromkeys(orig_to_yf.values()))
        chunks = [unique_yf[i : i + 200] for i in range(0, len(unique_yf), 200)]
        url = "https://query1.finance.yahoo.com/v7/finance/quote"

        async def fetch_chunk(chunk: list[str]) -> list[dict[str, Any]]:
            if self.is_backed_off():
                return []

            def _yf_call() -> list[dict[str, Any]]:
                yd = self._yf_data or YfData()
                raw = yd.get_raw_json(url, params={"symbols": ",".join(chunk), "fields": QUOTE_FIELDS})
                return raw.get("quoteResponse", {}).get("result", [])

            try:
                async with self._yf_sem:
                    return await asyncio.to_thread(_yf_call)
            except Exception as exc:
                msg = str(exc)
                if "429" in msg or "Too Many Requests" in msg:
                    self.trigger_backoff(300)
                    return []
                logger.debug("quote_batch YfData error: %s", exc)
                # Fallback to aiohttp with crumb
                if self.session is not None:
                    try:
                        async with self._http_sem:
                            if not self._crumb:
                                await self._refresh_crumb()
                            params: dict[str, str] = {"symbols": ",".join(chunk), "fields": QUOTE_FIELDS}
                            if self._crumb:
                                params["crumb"] = self._crumb
                            async with self.session.get(url, params=params, timeout=aiohttp.ClientTimeout(total=5)) as resp:
                                if resp.status == 429:
                                    self.trigger_backoff(300)
                                    return []
                                if resp.status == 200:
                                    data = await resp.json()
                                    return data.get("quoteResponse", {}).get("result", [])
                    except Exception:
                        pass
                return []

        chunk_results = await asyncio.gather(*(fetch_chunk(c) for c in chunks))
        for items in chunk_results:
            for q in items:
                ys = q.get("symbol")
                if not ys:
                    continue
                orig = yf_to_orig.get(ys, ys)
                price, chg, chgp = _extract_quote_price_and_chg(q)
                bid_size = q.get("bidSize")
                ask_size = q.get("askSize")
                results[orig] = sanitize_json(
                    {
                        "symbol": orig,
                        "yahoo_symbol": ys,
                        "shortName": q.get("shortName") or q.get("longName"),
                        "longName": q.get("longName") or q.get("shortName"),
                        "quoteType": q.get("quoteType"),
                        "exchange": q.get("exchange"),
                        "marketState": q.get("marketState"),
                        "price": price,
                        "change": chg,
                        "changePercent": chgp,
                        "regularPrice": q.get("regularMarketPrice"),
                        "regularChange": q.get("regularMarketChange"),
                        "regularChangePercent": q.get("regularMarketChangePercent"),
                        "preMarketPrice": q.get("preMarketPrice"),
                        "preMarketChangePercent": q.get("preMarketChangePercent"),
                        "postMarketPrice": q.get("postMarketPrice"),
                        "postMarketChangePercent": q.get("postMarketChangePercent"),
                        "volume": q.get("regularMarketVolume"),
                        "dayHigh": q.get("regularMarketDayHigh"),
                        "dayLow": q.get("regularMarketDayLow"),
                        "open": q.get("regularMarketOpen"),
                        "prevClose": q.get("regularMarketPreviousClose"),
                        "avgVol10d": q.get("averageDailyVolume10Day"),
                        "avgVol3m": q.get("averageDailyVolume3Month"),
                        "marketCap": q.get("marketCap"),
                        "sharesOutstanding": q.get("sharesOutstanding"),
                        "floatShares": q.get("floatShares"),
                        "bid": q.get("bid"),
                        "ask": q.get("ask"),
                        "bidSize": (int(bid_size) * 100) if bid_size is not None else None,
                        "askSize": (int(ask_size) * 100) if ask_size is not None else None,
                        "fiftyTwoWeekHigh": q.get("fiftyTwoWeekHigh"),
                        "fiftyTwoWeekLow": q.get("fiftyTwoWeekLow"),
                        "fiftyTwoWeekChangePercent": q.get("fiftyTwoWeekChangePercent"),
                        "trailingPE": q.get("trailingPE"),
                        "forwardPE": q.get("forwardPE"),
                        "rvol": rvol(q.get("regularMarketVolume"), q.get("averageDailyVolume10Day")),
                        "ts": int(time.time() * 1000),
                    }
                )
        return results

    async def chart(
        self, symbol: str, interval: str = "1m", range_str: str | None = None, prepost: bool = True
    ) -> list[dict[str, Any]]:
        iv_map = {"1h": "60m", "1D": "1d", "1d": "1d"}
        yf_iv = iv_map.get(interval, interval)
        if yf_iv not in ("1m", "2m", "5m", "15m", "30m", "60m", "1d"):
            yf_iv = "1m"

        if not range_str:
            if yf_iv == "1m":
                range_str = "1d"
            elif yf_iv in ("2m", "5m", "15m"):
                range_str = "5d"
            elif yf_iv in ("30m", "60m"):
                range_str = "1mo"
            else:
                range_str = "1y"

        cache_key = f"{symbol}:{yf_iv}:{range_str}:{prepost}"
        if cache_key in self._hist_cache:
            return self._hist_cache[cache_key]

        ys = to_yahoo_symbol(symbol)
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{ys}"
        params = {
            "interval": yf_iv,
            "range": range_str,
            "includePrePost": "true" if prepost else "false",
        }
        payload = None
        try:
            def _fetch_chart() -> dict[str, Any]:
                yd = self._yf_data or YfData()
                return yd.get_raw_json(url, params=params)

            async with self._yf_sem:
                payload = await asyncio.to_thread(_fetch_chart)
        except Exception as exc:
            msg = str(exc)
            if "429" in msg or "Too Many Requests" in msg:
                self.trigger_backoff(300)
                return []
            logger.debug("chart YfData error %s: %s", symbol, exc)
            if self.session is not None:
                try:
                    async with self._http_sem:
                        async with self.session.get(url, params=params, timeout=aiohttp.ClientTimeout(total=5)) as resp:
                            if resp.status == 200:
                                payload = await resp.json()
                except Exception:
                    return []
        if not isinstance(payload, dict):
            return []

        res_list = payload.get("chart", {}).get("result") or []
        if not res_list:
            return []
        res = res_list[0]
        timestamps = res.get("timestamp") or []
        quote = (res.get("indicators", {}).get("quote") or [{}])[0]
        opens = quote.get("open") or []
        highs = quote.get("high") or []
        lows = quote.get("low") or []
        closes = quote.get("close") or []
        vols = quote.get("volume") or []

        bars: list[dict[str, Any]] = []
        last_t = -1
        for i, t in enumerate(timestamps):
            if t is None or t <= last_t:
                continue
            c = closes[i] if i < len(closes) else None
            o = opens[i] if i < len(opens) else None
            h = highs[i] if i < len(highs) else None
            l = lows[i] if i < len(lows) else None
            v = vols[i] if i < len(vols) else 0
            if c is None:
                continue
            last_t = int(t)
            bars.append(
                {
                    "time": last_t,
                    "open": float(o if o is not None else c),
                    "high": float(h if h is not None else c),
                    "low": float(l if l is not None else c),
                    "close": float(c),
                    "volume": float(v if v is not None else 0),
                }
            )
        clean = sanitize_json(bars)
        self._hist_cache[cache_key] = clean
        return clean

    async def indicators(self, symbol: str, interval: str = "1m", range_str: str | None = None) -> dict[str, Any]:
        bars = await self.chart(symbol, interval=interval, range_str=range_str, prepost=True)
        is_crypto = "-USD" in symbol.upper() or "=F" in symbol.upper()
        return compute_all_indicators(bars, is_crypto=is_crypto)

    async def levels(self, symbol: str) -> dict[str, Any]:
        bars = await self.chart(symbol, interval="1m", range_str="5d", prepost=True)
        return key_levels(bars)

    async def fundamentals(self, symbol: str) -> dict[str, Any]:
        sym = symbol.upper()
        if sym in self._fund_cache:
            return self._fund_cache[sym]

        ys = to_yahoo_symbol(sym)

        def _fetch() -> dict[str, Any]:
            t = yf.Ticker(ys)
            info: dict[str, Any] = {}
            try:
                info = t.info or {}
            except Exception:
                info = {}

            # Shares history for YoY dilution check
            shares_yoy_growth: float | None = None
            try:
                sh = t.get_shares_full()
                if sh is not None and len(sh) >= 2:
                    s_df = sh.dropna().sort_index()
                    if len(s_df) >= 2:
                        latest = float(s_df.iloc[-1])
                        cutoff = s_df.index[-1] - pd.Timedelta(days=365)
                        older = s_df[s_df.index <= cutoff]
                        base = float(older.iloc[-1]) if len(older) > 0 else float(s_df.iloc[0])
                        if base > 0:
                            shares_yoy_growth = round(((latest - base) / base) * 100.0, 2)
            except Exception:
                pass

            # Cash runway check from quarterly cash flow
            cash_runway_months: float | None = None
            total_cash = info.get("totalCash")
            try:
                qcf = t.quarterly_cashflow
                if qcf is not None and not qcf.empty:
                    ocf_row = None
                    for label in ("Operating Cash Flow", "Total Cash From Operating Activities"):
                        if label in qcf.index:
                            ocf_row = qcf.loc[label].dropna()
                            break
                    if ocf_row is not None and len(ocf_row) > 0:
                        recent_ocf = float(ocf_row.iloc[0])
                        if recent_ocf < 0 and total_cash is not None and total_cash > 0:
                            monthly_burn = abs(recent_ocf) / 3.0
                            if monthly_burn > 0:
                                cash_runway_months = round(float(total_cash) / monthly_burn, 1)
            except Exception:
                pass

            # Recent offering / dilution news & SEC keyword check (via Yahoo Search JSON + fallback)
            offering_news = False
            dilution_keywords_set: set[str] = set()
            dilution_headlines: list[str] = []
            try:
                raw_news: list[dict[str, Any]] = []
                try:
                    yd = self._yf_data or YfData()
                    s_res = yd.get_raw_json(
                        "https://query1.finance.yahoo.com/v1/finance/search",
                        params={"q": ys, "newsCount": 16, "quotesCount": 0},
                    )
                    raw_news = s_res.get("news") or []
                except Exception:
                    raw_news = t.news or []

                now_ts = time.time()
                for item in raw_news[:16]:
                    c = item.get("content", item)
                    title = c.get("title") or ""
                    if not title:
                        continue
                    pub = c.get("pubDate") or c.get("providerPublishTime")
                    recent = True
                    if isinstance(pub, (int, float)):
                        recent = (now_ts - float(pub)) <= 90 * 86400
                    elif isinstance(pub, str):
                        try:
                            dt = datetime.fromisoformat(pub.replace("Z", "+00:00"))
                            recent = (now_ts - dt.timestamp()) <= 90 * 86400
                        except Exception:
                            pass
                    if not recent:
                        continue
                    matched_kw = scan_dilution_text(title)
                    if matched_kw or "OFFERING / DILUTION" in tag_headline(title):
                        offering_news = True
                        for kw in (matched_kw or ["OFFERING / DILUTION"]):
                            dilution_keywords_set.add(kw)
                        if len(dilution_headlines) < 3 and title not in dilution_headlines:
                            dilution_headlines.append(title)
            except Exception:
                pass

            float_shares = info.get("floatShares")
            shares_out = info.get("sharesOutstanding")
            float_pct: float | None = None
            if float_shares and shares_out and float(shares_out) > 0:
                float_pct = round(min(100.0, (float(float_shares) / float(shares_out)) * 100.0), 2)

            risk_flags: list[str] = []
            if shares_yoy_growth is not None and shares_yoy_growth > 20.0:
                risk_flags.append("HIGH DILUTION (>20% YOY)")
                dilution_keywords_set.add(f"+{shares_yoy_growth:.1f}% YOY SHARES")
            if cash_runway_months is not None and cash_runway_months < 12.0:
                risk_flags.append("CASH RUNWAY <12M")
            if offering_news:
                risk_flags.append("ACTIVE OFFERING / SEC FILING")

            dilution_keywords = sorted(dilution_keywords_set)
            dilution_alert = bool(offering_news or (shares_yoy_growth is not None and shares_yoy_growth > 20.0))

            return {
                "symbol": sym,
                "name": info.get("longName") or info.get("shortName") or sym,
                "sector": info.get("sector"),
                "industry": info.get("industry"),
                "country": info.get("country"),
                "city": info.get("city"),
                "website": info.get("website"),
                "employees": info.get("fullTimeEmployees"),
                "summary": info.get("longBusinessSummary"),
                "marketCap": info.get("marketCap"),
                "floatShares": float_shares,
                "sharesOutstanding": shares_out,
                "floatPct": float_pct,
                "sharesShort": info.get("sharesShort"),
                "shortPercentOfFloat": info.get("shortPercentOfFloat"),
                "shortRatio": info.get("shortRatio"),
                "heldPercentInsiders": info.get("heldPercentInsiders"),
                "heldPercentInstitutions": info.get("heldPercentInstitutions"),
                "avgVol10d": info.get("averageDailyVolume10Day") or info.get("averageVolume10days"),
                "avgVol3m": info.get("averageVolume"),
                "beta": info.get("beta"),
                "trailingPE": info.get("trailingPE"),
                "forwardPE": info.get("forwardPE"),
                "priceToBook": info.get("priceToBook"),
                "priceToSales": info.get("priceToSalesTrailing12Months"),
                "evToEbitda": info.get("enterpriseToEbitda"),
                "evToRevenue": info.get("enterpriseToRevenue"),
                "enterpriseValue": info.get("enterpriseValue"),
                "totalCash": total_cash,
                "totalDebt": info.get("totalDebt"),
                "totalRevenue": info.get("totalRevenue"),
                "revenueGrowth": info.get("revenueGrowth"),
                "earningsGrowth": info.get("earningsGrowth"),
                "grossMargins": info.get("grossMargins"),
                "operatingMargins": info.get("operatingMargins"),
                "profitMargins": info.get("profitMargins"),
                "returnOnEquity": info.get("returnOnEquity"),
                "sharesYoyGrowthPct": shares_yoy_growth,
                "cashRunwayMonths": cash_runway_months,
                "dilutionAlert": dilution_alert,
                "dilutionKeywords": dilution_keywords,
                "dilutionHeadlines": dilution_headlines,
                "risk_flags": risk_flags,
            }

        async with self._yf_sem:
            data = await asyncio.to_thread(_fetch)

        # Compute ATR(14) from daily bars via chart endpoint
        daily_bars = await self.chart(sym, interval="1d", range_str="3mo", prepost=False)
        atr14 = None
        if len(daily_bars) >= 15:
            df_d = pd.DataFrame(daily_bars)
            atr_s = atr(df_d, 14)
            if not atr_s.dropna().empty:
                atr14 = round(float(atr_s.dropna().iloc[-1]), 4)
        data["atr14"] = atr14
        clean = sanitize_json(data)
        self._fund_cache[sym] = clean
        return clean

    async def financials(self, symbol: str, freq: str = "annual") -> dict[str, Any]:
        sym = symbol.upper()
        freq = "quarterly" if freq == "quarterly" else "annual"
        key = f"{sym}:{freq}"
        if key in self._fin_cache:
            return self._fin_cache[key]

        ys = to_yahoo_symbol(sym)

        def _df_to_table(df: pd.DataFrame | None) -> dict[str, Any]:
            if df is None or df.empty:
                return {"periods": [], "rows": []}
            cols = [c.strftime("%Y-%m-%d") if hasattr(c, "strftime") else str(c) for c in df.columns[:4]]
            rows = []
            for idx_name, s in df.iterrows():
                vals = [s.iloc[i] if i < len(s) else None for i in range(len(cols))]
                rows.append({"metric": str(idx_name), "values": vals})
            return {"periods": cols, "rows": rows}

        def _fetch() -> dict[str, Any]:
            t = yf.Ticker(ys)
            if freq == "quarterly":
                inc = t.quarterly_income_stmt
                bal = t.quarterly_balance_sheet
                cf = t.quarterly_cashflow
            else:
                inc = t.income_stmt
                bal = t.balance_sheet
                cf = t.cashflow

            cash_runway_months = None
            try:
                qbal = t.quarterly_balance_sheet
                qcf = t.quarterly_cashflow
                cash = None
                if qbal is not None and not qbal.empty:
                    for lbl in ("Cash And Cash Equivalents", "Cash Cash Equivalents And Short Term Investments"):
                        if lbl in qbal.index and not qbal.loc[lbl].dropna().empty:
                            cash = float(qbal.loc[lbl].dropna().iloc[0])
                            break
                ocf = None
                if qcf is not None and not qcf.empty:
                    for lbl in ("Operating Cash Flow", "Total Cash From Operating Activities"):
                        if lbl in qcf.index and not qcf.loc[lbl].dropna().empty:
                            ocf = float(qcf.loc[lbl].dropna().iloc[0])
                            break
                if cash is not None and ocf is not None and ocf < 0:
                    cash_runway_months = round(cash / (abs(ocf) / 3.0), 1)
            except Exception:
                pass

            return {
                "symbol": sym,
                "freq": freq,
                "income": _df_to_table(inc),
                "balance": _df_to_table(bal),
                "cashflow": _df_to_table(cf),
                "cashRunwayMonths": cash_runway_months,
            }

        async with self._yf_sem:
            res = sanitize_json(await asyncio.to_thread(_fetch))
        self._fin_cache[key] = res
        return res

    async def earnings(self, symbol: str) -> dict[str, Any]:
        sym = symbol.upper()
        key = f"ern:{sym}"
        if key in self._fin_cache:
            return self._fin_cache[key]
        ys = to_yahoo_symbol(sym)

        def _fetch() -> dict[str, Any]:
            t = yf.Ticker(ys)
            history = []
            try:
                eh = t.earnings_history
                if eh is not None and not eh.empty:
                    for dt, row in eh.iterrows():
                        history.append(
                            {
                                "date": dt.strftime("%Y-%m-%d") if hasattr(dt, "strftime") else str(dt),
                                "epsEstimate": row.get("epsEstimate"),
                                "epsActual": row.get("epsActual"),
                                "epsDifference": row.get("epsDifference"),
                                "surprisePercent": row.get("surprisePercent"),
                            }
                        )
            except Exception:
                pass

            upcoming_date = None
            days_until = None
            try:
                cal = t.calendar
                if isinstance(cal, dict):
                    ed = cal.get("Earnings Date")
                    if isinstance(ed, list) and ed:
                        dt_obj = ed[0]
                    else:
                        dt_obj = ed
                    if dt_obj is not None:
                        upcoming_date = dt_obj.strftime("%Y-%m-%d") if hasattr(dt_obj, "strftime") else str(dt_obj)
                        if hasattr(dt_obj, "date"):
                            days_until = (dt_obj.date() - datetime.now(timezone.utc).date()).days
                        else:
                            try:
                                d_parsed = datetime.strptime(upcoming_date[:10], "%Y-%m-%d").date()
                                days_until = (d_parsed - datetime.now(timezone.utc).date()).days
                            except Exception:
                                pass
            except Exception:
                pass

            # Also pull quarterly revenue vs earnings if available
            rev_hist = []
            try:
                qi = t.quarterly_income_stmt
                if qi is not None and not qi.empty:
                    for col in qi.columns[:4]:
                        rev = qi.loc["Total Revenue", col] if "Total Revenue" in qi.index else None
                        ni = qi.loc["Net Income", col] if "Net Income" in qi.index else None
                        rev_hist.append(
                            {
                                "period": col.strftime("%Y-%m-%d") if hasattr(col, "strftime") else str(col),
                                "revenue": rev,
                                "netIncome": ni,
                            }
                        )
            except Exception:
                pass

            return {
                "symbol": sym,
                "upcomingDate": upcoming_date,
                "daysUntil": days_until,
                "epsHistory": history,
                "quarterlyPerformance": rev_hist,
            }

        async with self._yf_sem:
            res = sanitize_json(await asyncio.to_thread(_fetch))
        self._fin_cache[key] = res
        return res

    async def analysts(self, symbol: str) -> dict[str, Any]:
        sym = symbol.upper()
        key = f"anr:{sym}"
        if key in self._fin_cache:
            return self._fin_cache[key]
        ys = to_yahoo_symbol(sym)

        def _fetch() -> dict[str, Any]:
            t = yf.Ticker(ys)
            info = {}
            try:
                info = t.info or {}
            except Exception:
                pass

            recs = []
            try:
                rs = t.recommendations
                if rs is not None and not rs.empty:
                    recs = rs.to_dict(orient="records")
            except Exception:
                pass

            upgrades = []
            try:
                ud = t.upgrades_downgrades
                if ud is not None and not ud.empty:
                    ud_head = ud.head(15).reset_index()
                    for row in ud_head.to_dict(orient="records"):
                        dt_val = row.get("GradeDate") or row.get("index")
                        upgrades.append(
                            {
                                "date": dt_val.strftime("%Y-%m-%d") if hasattr(dt_val, "strftime") else str(dt_val)[:10],
                                "firm": row.get("Firm"),
                                "toGrade": row.get("ToGrade"),
                                "fromGrade": row.get("FromGrade"),
                                "action": row.get("Action"),
                            }
                        )
            except Exception:
                pass

            return {
                "symbol": sym,
                "currentPrice": info.get("currentPrice") or info.get("regularMarketPrice"),
                "targetMean": info.get("targetMeanPrice"),
                "targetHigh": info.get("targetHighPrice"),
                "targetLow": info.get("targetLowPrice"),
                "targetMedian": info.get("targetMedianPrice"),
                "recommendationKey": info.get("recommendationKey"),
                "numberOfAnalysts": info.get("numberOfAnalystOpinions"),
                "summary": recs,
                "upgradesDowngrades": upgrades,
            }

        async with self._yf_sem:
            res = sanitize_json(await asyncio.to_thread(_fetch))
        self._fin_cache[key] = res
        return res

    async def holders(self, symbol: str) -> dict[str, Any]:
        sym = symbol.upper()
        key = f"hds:{sym}"
        if key in self._fin_cache:
            return self._fin_cache[key]
        ys = to_yahoo_symbol(sym)

        def _fetch() -> dict[str, Any]:
            t = yf.Ticker(ys)
            major = {}
            try:
                mh = t.major_holders
                if mh is not None and not mh.empty:
                    for idx_name, row in mh.iterrows():
                        major[str(idx_name)] = row.iloc[0] if len(row) > 0 else None
            except Exception:
                pass

            inst = []
            try:
                ih = t.institutional_holders
                if ih is not None and not ih.empty:
                    inst = ih.head(15).to_dict(orient="records")
            except Exception:
                pass

            insiders = []
            try:
                ins = t.insider_transactions
                if ins is not None and not ins.empty:
                    insiders = ins.head(20).to_dict(orient="records")
            except Exception:
                pass

            return {
                "symbol": sym,
                "major": major,
                "institutional": inst,
                "insiders": insiders,
            }

        async with self._yf_sem:
            res = sanitize_json(await asyncio.to_thread(_fetch))
        self._fin_cache[key] = res
        return res

    async def dividends_and_shares(self, symbol: str) -> dict[str, Any]:
        sym = symbol.upper()
        key = f"dvd:{sym}"
        if key in self._fin_cache:
            return self._fin_cache[key]
        ys = to_yahoo_symbol(sym)

        def _fetch() -> dict[str, Any]:
            t = yf.Ticker(ys)
            info = {}
            try:
                info = t.info or {}
            except Exception:
                pass

            divs = []
            try:
                d = t.dividends
                if d is not None and not d.empty:
                    for dt, val in d.tail(20).items():
                        divs.append({"date": dt.strftime("%Y-%m-%d"), "amount": float(val)})
                    divs.reverse()
            except Exception:
                pass

            shares_series = []
            try:
                sh = t.get_shares_full()
                if sh is not None and not sh.empty:
                    sh_s = sh.dropna().sort_index()
                    sh_s = sh_s[~sh_s.index.duplicated(keep="last")]
                    monthly = sh_s.resample("ME").last().dropna().tail(36)
                    for dt, val in monthly.items():
                        shares_series.append({"date": dt.strftime("%Y-%m-%d"), "shares": float(val)})
            except Exception:
                pass

            return {
                "symbol": sym,
                "dividendRate": info.get("dividendRate"),
                "dividendYield": info.get("dividendYield"),
                "payoutRatio": info.get("payoutRatio"),
                "exDividendDate": info.get("exDividendDate"),
                "dividends": divs,
                "shareCountHistory": shares_series,
            }

        async with self._yf_sem:
            res = sanitize_json(await asyncio.to_thread(_fetch))
        self._fin_cache[key] = res
        return res

    async def options_chain(self, symbol: str, expiry: str | None = None) -> dict[str, Any]:
        sym = symbol.upper()
        key = f"opt:{sym}:{expiry or 'first'}"
        if key in self._opt_cache:
            return self._opt_cache[key]
        ys = to_yahoo_symbol(sym)

        def _fetch() -> dict[str, Any]:
            t = yf.Ticker(ys)
            try:
                expirations = list(t.options or [])
            except Exception:
                expirations = []
            if not expirations:
                return {
                    "symbol": sym,
                    "expirations": [],
                    "selectedExpiry": None,
                    "spot": None,
                    "calls": [],
                    "puts": [],
                    "pcrVolume": None,
                    "pcrOI": None,
                }
            sel = expiry if expiry in expirations else expirations[0]
            spot = None
            try:
                spot = t.fast_info.get("lastPrice") or t.info.get("regularMarketPrice")
            except Exception:
                pass

            chain = t.option_chain(sel)
            calls_df = chain.calls if chain and chain.calls is not None else pd.DataFrame()
            puts_df = chain.puts if chain and chain.puts is not None else pd.DataFrame()

            c_vol = float(calls_df["volume"].fillna(0).sum()) if not calls_df.empty else 0.0
            p_vol = float(puts_df["volume"].fillna(0).sum()) if not puts_df.empty else 0.0
            c_oi = float(calls_df["openInterest"].fillna(0).sum()) if not calls_df.empty else 0.0
            p_oi = float(puts_df["openInterest"].fillna(0).sum()) if not puts_df.empty else 0.0

            def _filter_around_spot(df: pd.DataFrame) -> list[dict[str, Any]]:
                if df.empty:
                    return []
                df = df.sort_values("strike").reset_index(drop=True)
                if spot is not None and len(df) > 31:
                    idx = int((df["strike"] - float(spot)).abs().idxmin())
                    lo = max(0, idx - 15)
                    hi = min(len(df), idx + 16)
                    df = df.iloc[lo:hi]
                return df.to_dict(orient="records")

            return {
                "symbol": sym,
                "expirations": expirations,
                "selectedExpiry": sel,
                "spot": spot,
                "calls": _filter_around_spot(calls_df),
                "puts": _filter_around_spot(puts_df),
                "pcrVolume": round(p_vol / c_vol, 3) if c_vol > 0 else None,
                "pcrOI": round(p_oi / c_oi, 3) if c_oi > 0 else None,
            }

        async with self._yf_sem:
            res = sanitize_json(await asyncio.to_thread(_fetch))
        self._opt_cache[key] = res
        return res

    async def options_surface(self, symbol: str, expiry: str | None = None) -> dict[str, Any]:
        sym = symbol.upper()
        key = f"surf:{sym}:{expiry or 'first'}"
        if key in self._opt_cache:
            return self._opt_cache[key]
        ys = to_yahoo_symbol(sym)

        def _fetch() -> dict[str, Any]:
            t = yf.Ticker(ys)
            try:
                expirations = list(t.options or [])
            except Exception:
                expirations = []
            if not expirations:
                return {"symbol": sym, "expirations": [], "selectedExpiry": None, "smile": [], "termStructure": []}
            sel = expiry if expiry in expirations else expirations[0]
            spot = None
            try:
                spot = t.fast_info.get("lastPrice")
            except Exception:
                pass

            # Smile for selected expiry
            smile = []
            try:
                ch = t.option_chain(sel)
                calls = ch.calls
                puts = ch.puts
                if calls is not None and not calls.empty:
                    if spot is not None and len(calls) > 31:
                        calls = calls.sort_values("strike").reset_index(drop=True)
                        idx = int((calls["strike"] - float(spot)).abs().idxmin())
                        calls = calls.iloc[max(0, idx - 15) : min(len(calls), idx + 16)]
                    put_map = {}
                    if puts is not None and not puts.empty:
                        for _, pr in puts.iterrows():
                            put_map[float(pr["strike"])] = pr.get("impliedVolatility")
                    for _, cr in calls.iterrows():
                        k = float(cr["strike"])
                        civ = cr.get("impliedVolatility")
                        piv = put_map.get(k)
                        smile.append(
                            {
                                "strike": k,
                                "callIV": round(float(civ) * 100, 2) if pd.notna(civ) else None,
                                "putIV": round(float(piv) * 100, 2) if piv is not None and pd.notna(piv) else None,
                            }
                        )
            except Exception:
                pass

            # Term structure over first 8 expiries
            term = []
            for exp in expirations[:8]:
                try:
                    ch = t.option_chain(exp)
                    calls = ch.calls
                    if calls is not None and not calls.empty:
                        if spot is not None:
                            idx = int((calls["strike"] - float(spot)).abs().idxmin())
                            iv = calls.loc[idx, "impliedVolatility"]
                        else:
                            iv = calls["impliedVolatility"].median()
                        if pd.notna(iv):
                            term.append({"expiry": exp, "atmIV": round(float(iv) * 100, 2)})
                except Exception:
                    continue

            return {
                "symbol": sym,
                "spot": spot,
                "expirations": expirations,
                "selectedExpiry": sel,
                "smile": smile,
                "termStructure": term,
            }

        async with self._yf_sem:
            res = sanitize_json(await asyncio.to_thread(_fetch))
        self._opt_cache[key] = res
        return res

    async def news(self, symbols: list[str], limit_per_sym: int = 12) -> list[dict[str, Any]]:
        if not symbols:
            return []

        def _fetch_one(sym: str) -> list[dict[str, Any]]:
            ys = to_yahoo_symbol(sym)
            raw: list[dict[str, Any]] = []
            try:
                yd = self._yf_data or YfData()
                res = yd.get_raw_json(
                    "https://query1.finance.yahoo.com/v1/finance/search",
                    params={"q": ys, "newsCount": limit_per_sym, "quotesCount": 0},
                )
                raw = res.get("news") or []
            except Exception:
                try:
                    raw = yf.Ticker(ys).news or []
                except Exception:
                    return []
            out = []
            for item in raw[:limit_per_sym]:
                c = item.get("content", item)
                title = c.get("title") or ""
                if not title:
                    continue
                pub_raw = c.get("pubDate") or c.get("providerPublishTime")
                ts_ms = None
                pub_str = ""
                if isinstance(pub_raw, (int, float)):
                    ts_ms = int(float(pub_raw) * 1000)
                    pub_str = datetime.fromtimestamp(float(pub_raw), tz=timezone.utc).isoformat()
                elif isinstance(pub_raw, str):
                    pub_str = pub_raw
                    try:
                        ts_ms = int(datetime.fromisoformat(pub_raw.replace("Z", "+00:00")).timestamp() * 1000)
                    except Exception:
                        ts_ms = int(time.time() * 1000)
                provider = c.get("provider")
                if isinstance(provider, dict):
                    source = provider.get("displayName") or "Yahoo Finance"
                else:
                    source = c.get("publisher") or "Yahoo Finance"
                canon = c.get("canonicalUrl")
                if isinstance(canon, dict):
                    url = canon.get("url")
                else:
                    url = c.get("link")
                out.append(
                    {
                        "id": item.get("uuid") or item.get("id") or f"{sym}:{hash(title)}",
                        "symbol": sym.upper(),
                        "title": title,
                        "source": source,
                        "url": url,
                        "pubDate": pub_str,
                        "ts": ts_ms or int(time.time() * 1000),
                        "tags": tag_headline(title),
                    }
                )
            return out

        async def _run(sym: str) -> list[dict[str, Any]]:
            async with self._yf_sem:
                return await asyncio.to_thread(_fetch_one, sym)

        batches = await asyncio.gather(*(_run(s) for s in symbols[:12]))
        merged: list[dict[str, Any]] = []
        seen_titles: set[str] = set()
        for lst in batches:
            for item in lst:
                key = item["title"].strip().lower()
                if key not in seen_titles:
                    seen_titles.add(key)
                    merged.append(item)
        merged.sort(key=lambda x: x.get("ts") or 0, reverse=True)
        return sanitize_json(merged)

    async def halts(self) -> list[dict[str, Any]]:
        if self.session is None:
            return []
        try:
            async with self._http_sem:
                timeout = aiohttp.ClientTimeout(total=5)
                async with self.session.get(HALTS_URL, timeout=timeout) as resp:
                    if resp.status != 200:
                        return []
                    text = await resp.text(encoding="utf-8", errors="replace")
            text = text.lstrip("\ufeff").strip()
            root = ET.fromstring(text)
            ns = {"ndaq": "http://www.nasdaqtrader.com/"}
            rows: list[dict[str, Any]] = []
            for item in root.findall("./channel/item"):
                def _gt(tag: str) -> str:
                    el = item.find(f"ndaq:{tag}", ns)
                    return (el.text or "").strip() if el is not None and el.text else ""

                rows.append(
                    {
                        "haltDate": _gt("HaltDate"),
                        "haltTime": _gt("HaltTime"),
                        "symbol": _gt("IssueSymbol"),
                        "name": _gt("IssueName"),
                        "market": _gt("Market"),
                        "reasonCode": _gt("ReasonCode"),
                        "pauseThresholdPrice": _gt("PauseThresholdPrice"),
                        "resumptionDate": _gt("ResumptionDate"),
                        "resumptionQuoteTime": _gt("ResumptionQuoteTime"),
                        "resumptionTradeTime": _gt("ResumptionTradeTime"),
                    }
                )
            return sanitize_json(rows)
        except Exception as exc:
            logger.warning("Halts RSS fetch/parse failed: %s", exc)
            return []

    async def peers(self, symbol: str) -> list[str]:
        if self.session is None:
            return []
        ys = to_yahoo_symbol(symbol)
        url = f"https://query2.finance.yahoo.com/v6/finance/recommendationsbysymbol/{ys}"
        try:
            async with self._http_sem:
                timeout = aiohttp.ClientTimeout(total=5)
                async with self.session.get(url, timeout=timeout) as resp:
                    if resp.status != 200:
                        return []
                    data = await resp.json()
            res = data.get("finance", {}).get("result") or []
            if not res:
                return []
            recs = res[0].get("recommendedSymbols") or []
            return [r["symbol"] for r in recs if r.get("symbol")]
        except Exception:
            return []

    async def imap_membership(self) -> dict[str, Any]:
        if "imap" in self._imap_cache:
            return self._imap_cache["imap"]

        def _build() -> dict[str, Any]:
            tree: dict[str, dict[str, list[dict[str, Any]]]] = {}
            for theme, industries in self.validated_imap_themes.items():
                theme_bucket: dict[str, list[dict[str, Any]]] = {}
                for ind in industries:
                    try:
                        q = EquityQuery(
                            "and",
                            [
                                EquityQuery("is-in", ["exchange", "NMS", "NCM", "NGM"]),
                                EquityQuery("eq", ["industry", ind]),
                            ],
                        )
                        res = yf.screen(q, size=15, sortField="intradaymarketcap", sortAsc=False)
                        quotes = res.get("quotes") or []
                        members = []
                        for item in quotes:
                            members.append(
                                {
                                    "symbol": item.get("symbol"),
                                    "name": item.get("shortName") or item.get("longName") or item.get("symbol"),
                                    "marketCap": item.get("marketCap") or 1_000_000_000,
                                    "changePercent": item.get("regularMarketChangePercent"),
                                }
                            )
                        if members:
                            theme_bucket[ind] = members
                    except Exception as exc:
                        logger.debug("IMAP query failed for %s: %s", ind, exc)
                if theme_bucket:
                    tree[theme] = theme_bucket
            return {"themes": tree, "updated_at": time.time()}

        async with self._yf_sem:
            res = sanitize_json(await asyncio.to_thread(_build))
        self._imap_cache["imap"] = res
        return res

    def supply_chain(self, symbol: str, fund: dict[str, Any] | None = None) -> dict[str, Any]:
        sym = symbol.upper()
        if sym in self._supply_chain:
            entry = self._supply_chain[sym]
            return sanitize_json(
                {
                    "symbol": sym,
                    "covered": True,
                    "badge": "CURATED REFERENCE · APPROX",
                    **entry,
                }
            )
        country = (fund or {}).get("country") or "Unknown"
        city = (fund or {}).get("city") or ""
        return sanitize_json(
            {
                "symbol": sym,
                "covered": False,
                "badge": "HQ ONLY · NO SUPPLY-CHAIN COVERAGE",
                "hq": {"country": country, "city": city, "lat": None, "lon": None},
                "geo_revenue": [],
                "suppliers": [],
                "customers": [],
                "message": "No curated supply-chain coverage for this ticker",
            }
        )
