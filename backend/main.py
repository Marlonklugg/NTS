from __future__ import annotations

import asyncio
import json
import logging
import os
from contextlib import asynccontextmanager
from typing import Any

import aiohttp
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from analytics import SafeJSONResponse, market_session, safe_json_dumps, sanitize_json
from market_data import YahooClient
from nasdaq_universe import Universe
from realtime_engine import ClientConn, RealtimeEngine

load_dotenv()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("main")

universe = Universe()
yahoo = YahooClient()
engine = RealtimeEngine(universe, yahoo)
_bg_universe_task: asyncio.Task[None] | None = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global _bg_universe_task
    await yahoo.start()
    if yahoo.session is not None:
        await universe.initialize(yahoo.session)
        _bg_universe_task = asyncio.create_task(universe.background_refresh_loop(yahoo.session))
    await engine.start()
    logger.info("Bloomberg Full-Nasdaq Terminal Backend READY (universe=%d)", len(universe.symbols))
    try:
        yield
    finally:
        if _bg_universe_task:
            _bg_universe_task.cancel()
        await engine.stop()
        await yahoo.close()


app = FastAPI(
    title="NTS — Nasdaq Trading System API",
    default_response_class=SafeJSONResponse,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s: %s", request.url.path, exc)
    return SafeJSONResponse(
        status_code=500,
        content={"error": "internal_error", "detail": str(exc)},
    )


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    return SafeJSONResponse(
        status_code=exc.status_code,
        content={"error": "http_error", "detail": exc.detail},
    )


# ---------------------------------------------------------------------------
# Universe & Session
# ---------------------------------------------------------------------------
@app.get("/api/health")
async def health():
    return {
        "ok": True,
        "feed": engine.active_feed_name,
        "feedConnected": engine.feed_connected,
        "universeTotal": len(universe.symbols),
        "quotesCached": len(engine.quotes),
        "session": market_session(),
        "replay": {"active": engine.replay_active, "symbol": engine.replay_symbol},
    }


@app.get("/api/universe/stats")
async def universe_stats():
    return universe.stats()


@app.get("/api/universe/search")
async def universe_search(q: str = Query(""), limit: int = Query(20, ge=1, le=100)):
    return universe.search(q, limit=limit)


@app.get("/api/universe/all")
async def universe_all():
    return {"symbols": universe.all_compact(), "total": len(universe.symbols)}


@app.get("/api/session")
async def get_session():
    return market_session()


# ---------------------------------------------------------------------------
# Quotes, History & Ticks
# ---------------------------------------------------------------------------
@app.get("/api/quote/{symbol}")
async def get_quote(symbol: str):
    sym = symbol.strip().upper()
    q = engine.quotes.get(sym)
    if not q or q.get("price") is None:
        batch = await yahoo.quote_batch([sym])
        if sym in batch:
            engine.update_quote_snapshot(sym, batch[sym])
            q = engine.quotes.get(sym)
    if not q:
        raise HTTPException(status_code=404, detail=f"Quote not found for {sym}")
    return {**q, "chg5m": engine.compute_chg5m(sym)}


@app.get("/api/quotes")
async def get_quotes(symbols: str = Query("")):
    syms = [s.strip().upper() for s in symbols.split(",") if s.strip()]
    if not syms:
        return {"quotes": {}}
    missing = [s for s in syms if s not in engine.quotes]
    if missing:
        batch = await yahoo.quote_batch(missing)
        for s, q in batch.items():
            engine.update_quote_snapshot(s, q)
    out = {s: {**engine.quotes[s], "chg5m": engine.compute_chg5m(s)} for s in syms if s in engine.quotes}
    return {"quotes": out}


@app.get("/api/history/{symbol}")
async def get_history(
    symbol: str,
    interval: str = Query("1m"),
    range: str | None = Query(None),
    prepost: bool = Query(True),
):
    sym = symbol.strip().upper()
    bars = await yahoo.chart(sym, interval=interval, range_str=range, prepost=prepost)
    return {"symbol": sym, "interval": interval, "bars": bars}


@app.get("/api/ticks/{symbol}")
async def get_ticks(symbol: str, limit: int = Query(200, ge=1, le=5000)):
    sym = symbol.strip().upper()
    buf = list(engine.trade_buffers.get(sym, []))
    return {"symbol": sym, "trades": buf[-limit:][::-1]}


# ---------------------------------------------------------------------------
# Analytics & Levels
# ---------------------------------------------------------------------------
@app.get("/api/indicators/{symbol}")
async def get_indicators(symbol: str, interval: str = Query("1m"), range: str | None = Query(None)):
    sym = symbol.strip().upper()
    return await yahoo.indicators(sym, interval=interval, range_str=range)


@app.get("/api/levels/{symbol}")
async def get_levels(symbol: str):
    sym = symbol.strip().upper()
    return await yahoo.levels(sym)


# ---------------------------------------------------------------------------
# Scanner, Halts, News, Movers
# ---------------------------------------------------------------------------
@app.get("/api/scanner")
async def get_scanner(
    tier: str = Query("all"),
    price: str = Query("all"),
    chg: str = Query("all"),
    rvol: str = Query("all"),
    floatMax: str = Query("all"),
    sort: str = Query("chg"),
    limit: int = Query(100, ge=1, le=500),
):
    rows = engine.compute_scanner_rows(
        tier=tier,
        price_filter=price,
        sort_by=sort,
        limit=limit,
        chg_min=chg,
        rvol_min=rvol,
        float_max=floatMax,
    )
    return {
        "rows": rows,
        "universeCount": len(universe.symbols),
        "coveredCount": len(engine.quotes),
        "ts": engine.scanner_last_ts,
        "filter": {
            "tier": tier,
            "price": price,
            "chg": chg,
            "rvol": rvol,
            "floatMax": floatMax,
            "sort": sort,
        },
    }


@app.get("/api/halts")
async def get_halts():
    if not engine.halts_rows:
        engine.halts_rows = await yahoo.halts()
    return {"rows": engine.halts_rows}


@app.get("/api/news")
async def get_news(symbols: str = Query("")):
    syms = [s.strip().upper() for s in symbols.split(",") if s.strip()]
    if not syms:
        syms = ["QQQ", "NVDA", "TSLA"]
    items = await yahoo.news(syms, limit_per_sym=12)
    return {"items": items}


@app.get("/api/news/top")
async def get_news_top():
    if engine.news_items:
        return {"items": engine.news_items}
    movers = [r["symbol"] for r in engine.compute_scanner_rows(limit=6)]
    syms = list(dict.fromkeys(["QQQ", "NVDA", "TSLA"] + movers))[:8]
    items = await yahoo.news(syms, limit_per_sym=6)
    engine.news_items = items
    return {"items": items}


@app.get("/api/movers")
async def get_movers(scope: str = Query("all"), limit: int = Query(30, ge=5, le=100)):
    return engine.compute_movers(ndx100_only=(scope.lower() == "ndx100"), limit=limit)


# ---------------------------------------------------------------------------
# Equity Research & Fundamentals
# ---------------------------------------------------------------------------
@app.get("/api/fundamentals/{symbol}")
async def get_fundamentals(symbol: str):
    sym = symbol.strip().upper()
    return await yahoo.fundamentals(sym)


@app.get("/api/financials/{symbol}")
async def get_financials(symbol: str, freq: str = Query("annual")):
    sym = symbol.strip().upper()
    return await yahoo.financials(sym, freq=freq)


@app.get("/api/earnings/{symbol}")
async def get_earnings(symbol: str):
    sym = symbol.strip().upper()
    return await yahoo.earnings(sym)


@app.get("/api/analysts/{symbol}")
async def get_analysts(symbol: str):
    sym = symbol.strip().upper()
    return await yahoo.analysts(sym)


@app.get("/api/holders/{symbol}")
async def get_holders(symbol: str):
    sym = symbol.strip().upper()
    return await yahoo.holders(sym)


@app.get("/api/dividends/{symbol}")
async def get_dividends(symbol: str):
    sym = symbol.strip().upper()
    return await yahoo.dividends_and_shares(sym)


# ---------------------------------------------------------------------------
# Options
# ---------------------------------------------------------------------------
@app.get("/api/options/{symbol}")
async def get_options(symbol: str, expiry: str | None = Query(None)):
    sym = symbol.strip().upper()
    return await yahoo.options_chain(sym, expiry=expiry)


@app.get("/api/options/{symbol}/surface")
async def get_options_surface(symbol: str, expiry: str | None = Query(None)):
    sym = symbol.strip().upper()
    return await yahoo.options_surface(sym, expiry=expiry)


# ---------------------------------------------------------------------------
# Market Overview, Indices, Macro, IMAP
# ---------------------------------------------------------------------------
@app.get("/api/indices")
async def get_indices():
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
    quotes = await yahoo.quote_batch(syms)
    rows = []
    for s in syms:
        q = quotes.get(s, {})
        rows.append(
            {
                "symbol": s,
                "label": labels.get(s, s),
                "price": q.get("price"),
                "change": q.get("change"),
                "changePercent": q.get("changePercent"),
                "dayHigh": q.get("dayHigh"),
                "dayLow": q.get("dayLow"),
                "prevClose": q.get("prevClose"),
                "marketState": q.get("marketState"),
            }
        )
    return {"indices": rows}


@app.get("/api/macro")
async def get_macro():
    yield_syms = ["^IRX", "^FVX", "^TNX", "^TYX"]
    asset_syms = ["DX-Y.NYB", "GC=F", "CL=F", "BTC-USD"]
    quotes = await yahoo.quote_batch(yield_syms + asset_syms)

    # Note: Yahoo reports ^IRX (13W), ^FVX (5Y), ^TNX (10Y), ^TYX (30Y) directly as % yield (e.g. 4.25)
    def _y(sym: str) -> float | None:
        p = quotes.get(sym, {}).get("price")
        return round(float(p), 3) if p is not None else None

    y3m = _y("^IRX")
    y5y = _y("^FVX")
    y10y = _y("^TNX")
    y30y = _y("^TYX")
    spread_10_3m = round(y10y - y3m, 3) if (y10y is not None and y3m is not None) else None

    curve = [
        {"tenor": "3M", "symbol": "^IRX", "yield": y3m, "change": quotes.get("^IRX", {}).get("change")},
        {"tenor": "5Y", "symbol": "^FVX", "yield": y5y, "change": quotes.get("^FVX", {}).get("change")},
        {"tenor": "10Y", "symbol": "^TNX", "yield": y10y, "change": quotes.get("^TNX", {}).get("change")},
        {"tenor": "30Y", "symbol": "^TYX", "yield": y30y, "change": quotes.get("^TYX", {}).get("change")},
    ]
    asset_labels = {"DX-Y.NYB": "US DOLLAR INDEX (DXY)", "GC=F": "GOLD FUTURES", "CL=F": "WTI CRUDE OIL", "BTC-USD": "BITCOIN SPOT"}
    assets = []
    for s in asset_syms:
        q = quotes.get(s, {})
        assets.append(
            {
                "symbol": s,
                "label": asset_labels[s],
                "price": q.get("price"),
                "change": q.get("change"),
                "changePercent": q.get("changePercent"),
            }
        )
    return {"curve": curve, "spread10Y3M": spread_10_3m, "assets": assets}


@app.get("/api/imap")
async def get_imap():
    base = await yahoo.imap_membership()
    themes = base.get("themes", {})
    out_themes = []
    for theme_name, industries in themes.items():
        ind_children = []
        theme_mcap = 0.0
        theme_weighted_chg = 0.0
        for ind_name, members in industries.items():
            stock_children = []
            ind_mcap = 0.0
            ind_weighted_chg = 0.0
            for m in members:
                sym = m["symbol"]
                live_q = engine.quotes.get(sym, {})
                mcap = float(live_q.get("marketCap") or m.get("marketCap") or 1e9)
                chg = live_q.get("changePercent")
                if chg is None:
                    chg = m.get("changePercent")
                chg_val = float(chg) if chg is not None else 0.0
                ind_mcap += mcap
                ind_weighted_chg += mcap * chg_val
                stock_children.append(
                    {
                        "name": sym,
                        "fullName": m.get("name"),
                        "value": mcap,
                        "changePercent": round(chg_val, 2),
                    }
                )
            ind_chg = (ind_weighted_chg / ind_mcap) if ind_mcap > 0 else 0.0
            theme_mcap += ind_mcap
            theme_weighted_chg += ind_weighted_chg
            ind_children.append(
                {
                    "name": ind_name,
                    "value": ind_mcap,
                    "changePercent": round(ind_chg, 2),
                    "children": stock_children,
                }
            )
        t_chg = (theme_weighted_chg / theme_mcap) if theme_mcap > 0 else 0.0
        out_themes.append(
            {
                "name": theme_name,
                "value": theme_mcap,
                "changePercent": round(t_chg, 2),
                "children": ind_children,
            }
        )
    return {"themes": out_themes, "updated_at": base.get("updated_at")}


# ---------------------------------------------------------------------------
# Relative Value, Screener, COMP, SPLC
# ---------------------------------------------------------------------------
@app.get("/api/rv/{symbol}")
async def get_rv(symbol: str):
    sym = symbol.strip().upper()
    peers = await yahoo.peers(sym)
    all_syms = list(dict.fromkeys([sym] + peers))[:10]
    quotes = await yahoo.quote_batch(all_syms)

    # Fetch fundamentals for primary and top 5 peers for EV/EBITDA & margins
    rows = []
    for s in all_syms:
        q = {**engine.quotes.get(s, {}), **quotes.get(s, {})}
        rows.append(
            {
                "symbol": s,
                "name": q.get("shortName") or s,
                "isTarget": s == sym,
                "price": q.get("price"),
                "changePercent": q.get("changePercent"),
                "marketCap": q.get("marketCap"),
                "trailingPE": q.get("trailingPE"),
                "forwardPE": q.get("forwardPE"),
                "rvol": q.get("rvol"),
                "fiftyTwoWeekChangePercent": q.get("fiftyTwoWeekChangePercent"),
            }
        )

    def _stats(field: str) -> dict[str, float | None]:
        vals = sorted([float(r[field]) for r in rows if r.get(field) is not None])
        if not vals:
            return {"mean": None, "median": None}
        mid = len(vals) // 2
        med = vals[mid] if len(vals) % 2 == 1 else (vals[mid - 1] + vals[mid]) / 2.0
        return {"mean": round(sum(vals) / len(vals), 2), "median": round(med, 2)}

    return {
        "symbol": sym,
        "rows": rows,
        "summary": {
            "changePercent": _stats("changePercent"),
            "trailingPE": _stats("trailingPE"),
            "forwardPE": _stats("forwardPE"),
            "marketCap": _stats("marketCap"),
        },
    }


@app.get("/api/eqs")
async def get_eqs(
    mcap_min: float | None = Query(None),
    mcap_max: float | None = Query(None),
    price_min: float | None = Query(None),
    price_max: float | None = Query(None),
    vol_min: float | None = Query(None),
    float_max: float | None = Query(None),
    pe_max: float | None = Query(None),
    limit: int = Query(300, ge=10, le=500),
):
    rows = engine.compute_eqs(
        mcap_min=mcap_min,
        mcap_max=mcap_max,
        price_min=price_min,
        price_max=price_max,
        vol_min=vol_min,
        float_max=float_max,
        pe_max=pe_max,
        limit=limit,
    )
    return {"rows": rows, "coveredCount": len(engine.quotes), "universeCount": len(universe.symbols)}


@app.get("/api/comp")
async def get_comp(symbols: str = Query("TSLA,^NDX,^IXIC,^SOX"), range: str = Query("1mo")):
    syms = [s.strip().upper() for s in symbols.split(",") if s.strip()][:5]
    iv = "5m" if range == "1d" else ("15m" if range == "5d" else "1d")
    series = {}
    bars_list = await asyncio.gather(*(yahoo.chart(s, interval=iv, range_str=range, prepost=False) for s in syms))
    for s, bars in zip(syms, bars_list):
        if not bars:
            series[s] = []
            continue
        base = bars[0]["close"]
        if not base or base <= 0:
            series[s] = []
            continue
        series[s] = [
            {"time": b["time"], "pct": round(((b["close"] - base) / base) * 100.0, 3), "close": b["close"]}
            for b in bars
        ]
    return {"symbols": syms, "range": range, "series": series}


@app.get("/api/splc/{symbol}")
async def get_splc(symbol: str):
    sym = symbol.strip().upper()
    fund = await yahoo.fundamentals(sym)
    return yahoo.supply_chain(sym, fund)


# ---------------------------------------------------------------------------
# ASKB AI Assistant & Replay
# ---------------------------------------------------------------------------
@app.post("/api/askb")
async def ask_bloomberg(request: Request):
    body = await request.json()
    sym = str(body.get("symbol", "NVDA")).strip().upper()
    question = str(body.get("question", "Summarize scalp setup, float/dilution risk, and catalysts.")).strip()

    q = engine.quotes.get(sym)
    if not q:
        b = await yahoo.quote_batch([sym])
        q = b.get(sym, {})
    fund, lvls, news = await asyncio.gather(
        yahoo.fundamentals(sym),
        yahoo.levels(sym),
        yahoo.news([sym], limit_per_sym=5),
    )

    context = sanitize_json(
        {
            "symbol": sym,
            "quote": {
                "price": q.get("price"),
                "changePercent": q.get("changePercent"),
                "rvol": q.get("rvol"),
                "volume": q.get("volume"),
                "marketCap": q.get("marketCap"),
            },
            "fundamentals": {
                "sector": fund.get("sector"),
                "industry": fund.get("industry"),
                "floatShares": fund.get("floatShares"),
                "shortPercentOfFloat": fund.get("shortPercentOfFloat"),
                "atr14": fund.get("atr14"),
                "cashRunwayMonths": fund.get("cashRunwayMonths"),
                "sharesYoyGrowthPct": fund.get("sharesYoyGrowthPct"),
                "risk_flags": fund.get("risk_flags"),
            },
            "levels": lvls,
            "headlines": [n.get("title") for n in news[:5]],
        }
    )

    gemini_key = os.getenv("GEMINI_API_KEY", "").strip()
    if gemini_key and yahoo.session is not None:
        try:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={gemini_key}"
            prompt = (
                "You are ASKB by Bloomberg, an institutional Nasdaq equity & scalp trading terminal assistant. "
                "Answer concisely in crisp bullet points using ONLY the provided live JSON context. "
                f"User question: {question}\n\nContext JSON:\n{json.dumps(context)}"
            )
            async with yahoo.session.post(
                url,
                json={"contents": [{"parts": [{"text": prompt}]}]},
                timeout=aiohttp.ClientTimeout(total=15),
            ) as resp:
                if resp.status == 200:
                    data = await resp.json()
                    text = (
                        data.get("candidates", [{}])[0]
                        .get("content", {})
                        .get("parts", [{}])[0]
                        .get("text", "")
                    )
                    if text:
                        return {"symbol": sym, "mode": "GEMINI-2.5-FLASH", "answer": text, "context": context}
        except Exception as exc:
            logger.warning("Gemini ASKB failed, falling back to rule engine: %s", exc)

    # Deterministic rule-based report
    px = q.get("price")
    chg = q.get("changePercent")
    rv = q.get("rvol")
    flt = fund.get("floatShares")
    si = fund.get("shortPercentOfFloat")
    flags = fund.get("risk_flags") or []
    lines = [
        f"TICKER: {sym} | {fund.get('name') or sym} ({fund.get('sector') or 'N/A'} / {fund.get('industry') or 'N/A'})",
        f"TAPE SNAPSHOT: Last ${px if px is not None else '—'} | Day Chg {chg if chg is not None else '—'}% | RVOL {rv if rv is not None else '—'}x | ATR(14) {fund.get('atr14') or '—'}",
        f"STRUCTURE & FLOAT: Float {flt if flt is not None else '—'} | Short % Float {round(si*100,2) if si else '—'}% | YoY Share Growth {fund.get('sharesYoyGrowthPct') or '—'}%",
        f"KEY LEVELS: PMH {lvls.get('pmh') or '—'} / PML {lvls.get('pml') or '—'} | PDH {lvls.get('pdh') or '—'} / PDL {lvls.get('pdl') or '—'} / PDC {lvls.get('pdc') or '—'} | ORB5 {lvls.get('orb5_high') or '—'}–{lvls.get('orb5_low') or '—'}",
        f"RISK FLAGS: {', '.join(flags) if flags else 'None detected'}",
        "LATEST CATALYSTS:",
    ]
    for h in context["headlines"][:4]:
        lines.append(f"  • {h}")
    if not context["headlines"]:
        lines.append("  • No recent headlines returned.")

    return {
        "symbol": sym,
        "mode": "RULE ENGINE (set GEMINI_API_KEY for LLM)",
        "answer": "\n".join(lines),
        "context": context,
    }


@app.post("/api/replay")
async def start_replay(request: Request):
    body = await request.json()
    sym = str(body.get("symbol", "TSLA")).strip().upper()
    speed = float(body.get("speed", 4.0))
    try:
        return await engine.start_replay(sym, speed=speed)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.delete("/api/replay")
async def stop_replay():
    return await engine.stop_replay()


# ---------------------------------------------------------------------------
# Paper Trading Execution & Portfolio
# ---------------------------------------------------------------------------
@app.get("/api/portfolio")
async def get_portfolio():
    return engine.broker.portfolio_snapshot()


@app.post("/api/orders")
async def post_order(request: Request):
    body = await request.json()
    try:
        return await engine.broker.place_order(body)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/flatten")
async def post_flatten(request: Request):
    try:
        body = await request.json()
    except Exception:
        body = {}
    sym = body.get("symbol") if isinstance(body, dict) else None
    slippage = float(body.get("slippage") or 0.0) if isinstance(body, dict) else 0.0
    return await engine.broker.flatten(symbol=sym, slippage=slippage)


@app.post("/api/close_half")
async def post_close_half(request: Request):
    body = await request.json()
    sym = str(body.get("symbol", "")).strip().upper()
    slippage = float(body.get("slippage") or 0.0)
    if not sym:
        raise HTTPException(status_code=400, detail="symbol required")
    return await engine.broker.close_half(sym, slippage=slippage)


@app.post("/api/cancel_all")
async def post_cancel_all():
    return await engine.broker.cancel_all()


# ---------------------------------------------------------------------------
# WebSocket Hub (/ws/stream)
# ---------------------------------------------------------------------------
@app.websocket("/ws/stream")
async def ws_stream(ws: WebSocket):
    await ws.accept()
    client = ClientConn(ws=ws)
    engine.clients.add(client)

    async def writer() -> None:
        try:
            while True:
                msg = await client.queue.get()
                await ws.send_text(msg)
        except asyncio.CancelledError:
            pass
        except Exception:
            pass

    writer_task = asyncio.create_task(writer())

    # Send initial hello, portfolio, halts, news, and initial scanner snapshot
    try:
        await client.queue.put(
            safe_json_dumps(
                {
                    "type": "hello",
                    "feed": engine.active_feed_name,
                    "connected": engine.feed_connected,
                    "session": market_session(),
                    "serverTime": int(__import__("time").time() * 1000),
                }
            )
        )
        await client.queue.put(safe_json_dumps({"type": "portfolio", **engine.broker.portfolio_snapshot()}))
        if engine.halts_rows:
            await client.queue.put(safe_json_dumps({"type": "halts", "rows": engine.halts_rows}))
        if engine.news_items:
            await client.queue.put(safe_json_dumps({"type": "news", "items": engine.news_items[:30]}))

        while True:
            raw = await ws.receive_text()
            try:
                msg = json.loads(raw)
            except Exception:
                continue
            action = msg.get("action")
            if action == "subscribe":
                syms = msg.get("symbols") or []
                engine.add_client_subscriptions(client, syms)
                # Immediately push modeled depth + latest quote if known
                for s in syms:
                    su = s.strip().upper()
                    if su in engine.quotes:
                        q = engine.quotes[su]
                        await client.queue.put(
                            safe_json_dumps(
                                {
                                    "type": "tick",
                                    "symbol": su,
                                    "price": q.get("price"),
                                    "change": q.get("change"),
                                    "changePercent": q.get("changePercent"),
                                    "volume": q.get("volume"),
                                    "dayHigh": q.get("dayHigh"),
                                    "dayLow": q.get("dayLow"),
                                    "prevClose": q.get("prevClose"),
                                    "bid": q.get("bid"),
                                    "ask": q.get("ask"),
                                    "bidSize": q.get("bidSize"),
                                    "askSize": q.get("askSize"),
                                    "ts": q.get("ts"),
                                    "source": q.get("source") or "snapshot",
                                }
                            )
                        )
                        await client.queue.put(safe_json_dumps(engine.generate_modeled_depth(su)))
            elif action == "unsubscribe":
                engine.remove_client_subscriptions(client, msg.get("symbols") or [])
            elif action == "scanner_filter":
                flt = {
                    "tier": str(msg.get("tier", "all")),
                    "price": str(msg.get("price", "all")),
                    "chg": str(msg.get("chg", "all")),
                    "rvol": str(msg.get("rvol", "all")),
                    "floatMax": str(msg.get("floatMax", "all")),
                    "sort": str(msg.get("sort", "chg")),
                }
                client.scanner_filter = flt
                rows = engine.compute_scanner_rows(
                    tier=flt["tier"],
                    price_filter=flt["price"],
                    sort_by=flt["sort"],
                    limit=100,
                    chg_min=flt["chg"],
                    rvol_min=flt["rvol"],
                    float_max=flt["floatMax"],
                )
                await client.queue.put(
                    safe_json_dumps(
                        {
                            "type": "scanner_update",
                            "rows": rows,
                            "ts": engine.scanner_last_ts,
                            "universeCount": len(universe.symbols),
                            "coveredCount": len(engine.quotes),
                            "filter": flt,
                        }
                    )
                )
            elif action == "ping":
                await client.queue.put(safe_json_dumps({"type": "pong", "ts": msg.get("ts")}))
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.debug("WS client error: %s", exc)
    finally:
        writer_task.cancel()
        engine.unregister_client(client)
