from __future__ import annotations

import asyncio
import base64
import json
import logging
import os
import random
import struct
import time
import uuid
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import aiohttp
import websockets

from analytics import market_session, safe_json_dumps, sanitize_json
from market_data import YahooClient
from nasdaq_universe import Universe, to_yahoo_symbol

logger = logging.getLogger("realtime_engine")

DATA_DIR = Path(__file__).resolve().parent / "data"
LEDGER_FILE = DATA_DIR / "paper_ledger.json"
EQS_CACHE_FILE = DATA_DIR / "eqs_enrichment.json"

VENUES = ["NSDQ", "ARCA", "EDGX", "BATS", "IEX", "MEMX"]
BASELINE_SYMBOLS = ["QQQ", "TQQQ", "SQQQ", "NVDA", "TSLA", "BTC-USD"]


# ---------------------------------------------------------------------------
# Hand-rolled Yahoo Finance Protobuf PricingData Decoder
# ---------------------------------------------------------------------------
def _read_varint(buf: bytes, pos: int) -> tuple[int, int]:
    result = 0
    shift = 0
    while pos < len(buf):
        b = buf[pos]
        pos += 1
        result |= (b & 0x7F) << shift
        if not (b & 0x80):
            return result, pos
        shift += 7
    return result, pos


def _zigzag(n: int) -> int:
    return (n >> 1) ^ -(n & 1)


def decode_yahoo_pricing(b64_msg: str) -> dict[str, Any]:
    buf = base64.b64decode(b64_msg)
    pos = 0
    raw: dict[int, Any] = {}
    while pos < len(buf):
        tag, pos = _read_varint(buf, pos)
        field_num = tag >> 3
        wire_type = tag & 0x07
        if wire_type == 0:
            val, pos = _read_varint(buf, pos)
            raw[field_num] = val
        elif wire_type == 1:
            if pos + 8 <= len(buf):
                raw[field_num] = struct.unpack_from("<d", buf, pos)[0]
            pos += 8
        elif wire_type == 2:
            length, pos = _read_varint(buf, pos)
            end = min(len(buf), pos + length)
            raw[field_num] = buf[pos:end].decode("utf-8", errors="replace")
            pos = end
        elif wire_type == 5:
            if pos + 4 <= len(buf):
                raw[field_num] = struct.unpack_from("<f", buf, pos)[0]
            pos += 4
        else:
            break

    now_ms = int(time.time() * 1000)

    def _s64(fn: int) -> int | None:
        v = raw.get(fn)
        if v is None or not isinstance(v, int):
            return None
        return _zigzag(v)

    # Sanity-check timestamp (field 3): Yahoo uses sint64 or int64 ms
    ts_ms = now_ms
    if 3 in raw and isinstance(raw[3], int):
        zz = _zigzag(raw[3])
        if 1_000_000_000_000 <= zz <= 3_500_000_000_000:
            ts_ms = zz
        elif 1_000_000_000_000 <= raw[3] <= 3_500_000_000_000:
            ts_ms = raw[3]

    def _flt(fn: int) -> float | None:
        v = raw.get(fn)
        if isinstance(v, (int, float)):
            return float(v)
        return None

    return {
        "symbol": raw.get(1),
        "price": _flt(2),
        "ts": ts_ms,
        "currency": raw.get(4),
        "exchange": raw.get(5),
        "quoteType": raw.get(6),
        "marketHours": raw.get(7),
        "changePercent": _flt(8),
        "dayVolume": _s64(9) if (_s64(9) or 0) >= 0 else raw.get(9),
        "dayHigh": _flt(10),
        "dayLow": _flt(11),
        "change": _flt(12),
        "shortName": raw.get(13),
        "open": _flt(15),
        "prevClose": _flt(16),
        "lastSize": _s64(22) if (_s64(22) or 0) >= 0 else raw.get(22),
        "bid": _flt(23),
        "bidSize": _s64(24) if (_s64(24) or 0) >= 0 else raw.get(24),
        "ask": _flt(25),
        "askSize": _s64(26) if (_s64(26) or 0) >= 0 else raw.get(26),
        "priceHint": _s64(27),
        "vol24hr": _s64(28),
        "lastMarket": raw.get(31),
        "marketCap": _flt(33),
    }


@dataclass(eq=False)
class ClientConn:
    ws: Any
    subscriptions: set[str] = field(default_factory=set)
    scanner_filter: dict[str, str] = field(
        default_factory=lambda: {
            "tier": "all",
            "price": "all",
            "chg": "all",
            "rvol": "all",
            "floatMax": "all",
            "sort": "chg",
        }
    )
    queue: asyncio.Queue[str] = field(default_factory=lambda: asyncio.Queue(maxsize=400))


class PaperBroker:
    def __init__(self, engine: "RealtimeEngine") -> None:
        self.engine = engine
        self.cash_equity_start: float = 100_000.0
        self.realized_pnl: float = 0.0
        self.positions: dict[str, dict[str, Any]] = {}
        self.orders: list[dict[str, Any]] = []
        self.fills: list[dict[str, Any]] = []
        self.closed_trades: list[dict[str, Any]] = []
        self.equity_curve: list[dict[str, Any]] = []
        self._load()

    def _load(self) -> None:
        if not LEDGER_FILE.exists():
            return
        try:
            data = json.loads(LEDGER_FILE.read_text(encoding="utf-8"))
            self.realized_pnl = float(data.get("realized_pnl", 0.0))
            self.positions = data.get("positions", {})
            self.orders = data.get("orders", [])[-200:]
            self.fills = data.get("fills", [])[-300:]
            self.closed_trades = data.get("closed_trades", [])[-300:]
            self.equity_curve = data.get("equity_curve", [])[-300:]
        except Exception as exc:
            logger.warning("Failed to load paper_ledger.json: %s", exc)

    def save(self) -> None:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        payload = sanitize_json(
            {
                "realized_pnl": self.realized_pnl,
                "positions": self.positions,
                "orders": self.orders[-200:],
                "fills": self.fills[-300:],
                "closed_trades": self.closed_trades[-300:],
                "equity_curve": self.equity_curve[-300:],
            }
        )
        tmp = LEDGER_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        tmp.replace(LEDGER_FILE)

    def _ref_price(self, symbol: str, side: str, slippage: float = 0.0) -> tuple[float | None, bool]:
        q = self.engine.quotes.get(symbol, {})
        sess = market_session()
        closed = not sess["is_market_open"]
        bid = q.get("bid")
        ask = q.get("ask")
        last = q.get("price") or q.get("regularPrice")
        slip = max(0.0, float(slippage or 0.0))
        if side == "BUY":
            px = ask if (ask and ask > 0) else (last or ask or bid)
            if px is not None and px > 0:
                px = float(px) + slip
        else:
            px = bid if (bid and bid > 0) else (last or bid or ask)
            if px is not None and px > 0:
                px = max(0.0001, float(px) - slip)
        return (round(float(px), 4) if px is not None and px > 0 else None), closed

    def _apply_fill(
        self,
        symbol: str,
        side: str,
        qty: int,
        fill_price: float,
        order_id: str,
        order_type: str,
        stop_loss: float | None = None,
        take_profit: float | None = None,
        closed_market: bool = False,
    ) -> dict[str, Any]:
        signed_qty = qty if side == "BUY" else -qty
        pos = self.positions.get(symbol)
        now_ms = int(time.time() * 1000)
        trade_pnl = 0.0

        if pos is None or pos["qty"] == 0:
            self.positions[symbol] = {
                "symbol": symbol,
                "qty": signed_qty,
                "avgEntry": round(fill_price, 4),
                "stopLoss": stop_loss,
                "takeProfit": take_profit,
                "openedAt": now_ms,
            }
        else:
            cur_qty = int(pos["qty"])
            cur_avg = float(pos["avgEntry"])
            if (cur_qty > 0 and signed_qty > 0) or (cur_qty < 0 and signed_qty < 0):
                # Adding to same direction
                new_qty = cur_qty + signed_qty
                new_avg = ((abs(cur_qty) * cur_avg) + (abs(signed_qty) * fill_price)) / abs(new_qty)
                pos["qty"] = new_qty
                pos["avgEntry"] = round(new_avg, 4)
                if stop_loss is not None:
                    pos["stopLoss"] = stop_loss
                if take_profit is not None:
                    pos["takeProfit"] = take_profit
            else:
                # Reducing, closing, or crossing through zero
                close_qty = min(abs(cur_qty), abs(signed_qty))
                if cur_qty > 0:
                    trade_pnl = (fill_price - cur_avg) * close_qty
                else:
                    trade_pnl = (cur_avg - fill_price) * close_qty
                self.realized_pnl += trade_pnl
                pos_stop = pos.get("stopLoss")
                pos_tp = pos.get("takeProfit")
                r_mult: float | None = None
                if pos_stop is not None and abs(cur_avg - float(pos_stop)) > 1e-6:
                    risk_per_sh = abs(cur_avg - float(pos_stop))
                    pts = (fill_price - cur_avg) if cur_qty > 0 else (cur_avg - fill_price)
                    r_mult = round(pts / risk_per_sh, 2)
                self.closed_trades.append(
                    {
                        "id": str(uuid.uuid4())[:8],
                        "symbol": symbol,
                        "qty": close_qty,
                        "sideClosed": "LONG" if cur_qty > 0 else "SHORT",
                        "entryPrice": cur_avg,
                        "stopPrice": float(pos_stop) if pos_stop is not None else None,
                        "targetPrice": float(pos_tp) if pos_tp is not None else None,
                        "exitPrice": round(fill_price, 4),
                        "pnl": round(trade_pnl, 2),
                        "rMultiple": r_mult,
                        "ts": now_ms,
                    }
                )
                rem_qty = cur_qty + signed_qty
                if rem_qty == 0:
                    self.positions.pop(symbol, None)
                elif (cur_qty > 0 and rem_qty < 0) or (cur_qty < 0 and rem_qty > 0):
                    # Crossed through zero
                    self.positions[symbol] = {
                        "symbol": symbol,
                        "qty": rem_qty,
                        "avgEntry": round(fill_price, 4),
                        "stopLoss": stop_loss,
                        "takeProfit": take_profit,
                        "openedAt": now_ms,
                    }
                else:
                    pos["qty"] = rem_qty

        fill = {
            "id": str(uuid.uuid4())[:8],
            "orderId": order_id,
            "symbol": symbol,
            "side": side,
            "qty": qty,
            "price": round(fill_price, 4),
            "type": order_type,
            "realizedPnl": round(trade_pnl, 2),
            "closedMarket": closed_market,
            "ts": now_ms,
        }
        self.fills.insert(0, fill)
        self.fills = self.fills[:300]

        snapshot = self.portfolio_snapshot()
        self.equity_curve.append(
            {
                "ts": now_ms,
                "equity": snapshot["stats"]["equity"],
                "realizedPnl": snapshot["stats"]["realizedPnl"],
            }
        )
        self.equity_curve = self.equity_curve[-300:]
        self.save()
        return fill

    async def place_order(self, payload: dict[str, Any]) -> dict[str, Any]:
        symbol = str(payload.get("symbol", "")).strip().upper()
        side = str(payload.get("side", "BUY")).strip().upper()
        qty = int(payload.get("qty", 0))
        otype = str(payload.get("type", "MKT")).strip().upper()
        limit_price = payload.get("limitPrice")
        stop_price = payload.get("stopPrice")
        stop_loss = payload.get("stopLoss")
        take_profit = payload.get("takeProfit")
        slippage = float(payload.get("slippage") or 0.0)

        if not symbol or qty <= 0 or side not in ("BUY", "SELL"):
            raise ValueError("Invalid order parameters")
        if otype not in ("MKT", "LMT", "STP"):
            raise ValueError("Order type must be MKT, LMT, or STP")

        # Ensure we have a quote for the symbol
        if symbol not in self.engine.quotes or self.engine.quotes[symbol].get("price") is None:
            fetched = await self.engine.yahoo.quote_batch([symbol])
            if symbol in fetched:
                self.engine.update_quote_snapshot(symbol, fetched[symbol])

        order_id = str(uuid.uuid4())[:8]
        now_ms = int(time.time() * 1000)

        if otype == "MKT":
            px, closed = self._ref_price(symbol, side, slippage=slippage)
            if px is None:
                raise ValueError(f"No reference price available for {symbol}")
            fill = self._apply_fill(
                symbol,
                side,
                qty,
                px,
                order_id,
                "MKT",
                stop_loss=float(stop_loss) if stop_loss else None,
                take_profit=float(take_profit) if take_profit else None,
                closed_market=closed,
            )
            order = {
                "id": order_id,
                "symbol": symbol,
                "side": side,
                "qty": qty,
                "type": "MKT",
                "status": "FILLED",
                "fillPrice": fill["price"],
                "closedMarket": closed,
                "ts": now_ms,
            }
            self.orders.insert(0, order)
            self.orders = self.orders[:200]
            self.save()
            await self.engine.broadcast_portfolio()
            return {"order": order, "fill": fill, "portfolio": self.portfolio_snapshot()}

        # LMT / STP working order
        order = {
            "id": order_id,
            "symbol": symbol,
            "side": side,
            "qty": qty,
            "type": otype,
            "limitPrice": float(limit_price) if limit_price else None,
            "stopPrice": float(stop_price) if stop_price else None,
            "stopLoss": float(stop_loss) if stop_loss else None,
            "takeProfit": float(take_profit) if take_profit else None,
            "status": "WORKING",
            "ts": now_ms,
        }
        self.orders.insert(0, order)
        self.orders = self.orders[:200]
        self.save()
        await self.engine.broadcast_portfolio()
        return {"order": order, "portfolio": self.portfolio_snapshot()}

    async def flatten(self, symbol: str | None = None, slippage: float = 0.0) -> dict[str, Any]:
        targets = [symbol.upper()] if symbol else list(self.positions.keys())
        fills = []
        for sym in targets:
            pos = self.positions.get(sym)
            if not pos or pos["qty"] == 0:
                continue
            qty = abs(int(pos["qty"]))
            side = "SELL" if pos["qty"] > 0 else "BUY"
            px, closed = self._ref_price(sym, side, slippage=slippage)
            if px is None:
                px = float(pos["avgEntry"])
            oid = str(uuid.uuid4())[:8]
            fill = self._apply_fill(sym, side, qty, px, oid, "FLATTEN", closed_market=closed)
            self.orders.insert(
                0,
                {
                    "id": oid,
                    "symbol": sym,
                    "side": side,
                    "qty": qty,
                    "type": "FLATTEN",
                    "status": "FILLED",
                    "fillPrice": fill["price"],
                    "ts": int(time.time() * 1000),
                },
            )
            fills.append(fill)
        self.save()
        await self.engine.broadcast_portfolio()
        return {"fills": fills, "portfolio": self.portfolio_snapshot()}

    async def close_half(self, symbol: str, slippage: float = 0.0) -> dict[str, Any]:
        sym = symbol.upper()
        pos = self.positions.get(sym)
        if not pos or pos["qty"] == 0:
            return {"fills": [], "portfolio": self.portfolio_snapshot()}
        half_qty = max(1, abs(int(pos["qty"])) // 2)
        side = "SELL" if pos["qty"] > 0 else "BUY"
        px, closed = self._ref_price(sym, side, slippage=slippage)
        if px is None:
            px = float(pos["avgEntry"])
        oid = str(uuid.uuid4())[:8]
        fill = self._apply_fill(sym, side, half_qty, px, oid, "CLOSE_50", closed_market=closed)
        self.orders.insert(
            0,
            {
                "id": oid,
                "symbol": sym,
                "side": side,
                "qty": half_qty,
                "type": "CLOSE_50",
                "status": "FILLED",
                "fillPrice": fill["price"],
                "ts": int(time.time() * 1000),
            },
        )
        self.save()
        await self.engine.broadcast_portfolio()
        return {"fills": [fill], "portfolio": self.portfolio_snapshot()}

    async def cancel_all(self) -> dict[str, Any]:
        for o in self.orders:
            if o.get("status") == "WORKING":
                o["status"] = "CANCELLED"
        self.save()
        await self.engine.broadcast_portfolio()
        return {"portfolio": self.portfolio_snapshot()}

    async def on_tick(self, symbol: str, price: float) -> None:
        changed = False
        # Evaluate working LMT/STP orders
        for o in self.orders:
            if o.get("status") != "WORKING" or o.get("symbol") != symbol:
                continue
            side = o["side"]
            otype = o["type"]
            triggered = False
            if otype == "LMT" and o.get("limitPrice"):
                lp = float(o["limitPrice"])
                if (side == "BUY" and price <= lp) or (side == "SELL" and price >= lp):
                    triggered = True
            elif otype == "STP" and o.get("stopPrice"):
                sp = float(o["stopPrice"])
                if (side == "BUY" and price >= sp) or (side == "SELL" and price <= sp):
                    triggered = True
            if triggered:
                o["status"] = "FILLED"
                o["fillPrice"] = round(price, 4)
                self._apply_fill(
                    symbol,
                    side,
                    int(o["qty"]),
                    price,
                    o["id"],
                    otype,
                    stop_loss=o.get("stopLoss"),
                    take_profit=o.get("takeProfit"),
                )
                changed = True

        # Evaluate bracket stopLoss / takeProfit on open position
        pos = self.positions.get(symbol)
        if pos and pos["qty"] != 0:
            qty = int(pos["qty"])
            sl = pos.get("stopLoss")
            tp = pos.get("takeProfit")
            hit_reason = None
            if qty > 0:
                if sl and price <= float(sl):
                    hit_reason = "STOP_LOSS"
                elif tp and price >= float(tp):
                    hit_reason = "TAKE_PROFIT"
            else:
                if sl and price >= float(sl):
                    hit_reason = "STOP_LOSS"
                elif tp and price <= float(tp):
                    hit_reason = "TAKE_PROFIT"
            if hit_reason:
                side = "SELL" if qty > 0 else "BUY"
                oid = str(uuid.uuid4())[:8]
                self._apply_fill(symbol, side, abs(qty), price, oid, hit_reason)
                self.orders.insert(
                    0,
                    {
                        "id": oid,
                        "symbol": symbol,
                        "side": side,
                        "qty": abs(qty),
                        "type": hit_reason,
                        "status": "FILLED",
                        "fillPrice": round(price, 4),
                        "ts": int(time.time() * 1000),
                    },
                )
                changed = True

        if changed:
            self.save()
            await self.engine.broadcast_portfolio()

    def portfolio_snapshot(self) -> dict[str, Any]:
        pos_list = []
        unrealized_total = 0.0
        for sym, pos in self.positions.items():
            qty = int(pos["qty"])
            avg = float(pos["avgEntry"])
            q = self.engine.quotes.get(sym, {})
            last = float(q.get("price") or q.get("regularPrice") or avg)
            unrl = (last - avg) * qty
            cost = avg * abs(qty)
            unrl_pct = (unrl / cost * 100.0) if cost > 0 else 0.0
            unrealized_total += unrl
            pos_list.append(
                {
                    "symbol": sym,
                    "qty": qty,
                    "avgEntry": round(avg, 4),
                    "last": round(last, 4),
                    "unrealizedPnl": round(unrl, 2),
                    "unrealizedPct": round(unrl_pct, 2),
                    "stopLoss": pos.get("stopLoss"),
                    "takeProfit": pos.get("takeProfit"),
                    "openedAt": pos.get("openedAt"),
                }
            )

        wins = [t for t in self.closed_trades if t["pnl"] > 0]
        losses = [t for t in self.closed_trades if t["pnl"] < 0]
        gross_win = sum(t["pnl"] for t in wins)
        gross_loss = abs(sum(t["pnl"] for t in losses))
        win_rate = (len(wins) / len(self.closed_trades) * 100.0) if self.closed_trades else 0.0
        profit_factor = (gross_win / gross_loss) if gross_loss > 0 else (99.9 if gross_win > 0 else 0.0)

        return sanitize_json(
            {
                "paper": True,
                "positions": pos_list,
                "orders": self.orders[:100],
                "fills": self.fills[:100],
                "closedTrades": self.closed_trades[-200:][::-1],
                "equityCurve": self.equity_curve,
                "stats": {
                    "realizedPnl": round(self.realized_pnl, 2),
                    "unrealizedPnl": round(unrealized_total, 2),
                    "totalPnl": round(self.realized_pnl + unrealized_total, 2),
                    "equity": round(self.cash_equity_start + self.realized_pnl + unrealized_total, 2),
                    "winRate": round(win_rate, 1),
                    "profitFactor": round(profit_factor, 2),
                    "tradeCount": len(self.closed_trades),
                },
            }
        )


class RealtimeEngine:
    def __init__(self, universe: Universe, yahoo: YahooClient) -> None:
        self.universe = universe
        self.yahoo = yahoo
        self.broker = PaperBroker(self)

        # Feed config from env
        self.polygon_key = os.getenv("POLYGON_API_KEY", "").strip()
        self.alpaca_key = os.getenv("ALPACA_API_KEY", "").strip()
        self.alpaca_secret = os.getenv("ALPACA_SECRET_KEY", "").strip()
        self.alpaca_feed = os.getenv("ALPACA_FEED", "iex").strip().lower() or "iex"

        self.scan_full_interval = int(os.getenv("SCAN_FULL_INTERVAL", "90"))
        self.scan_hot_interval = int(os.getenv("SCAN_HOT_INTERVAL", "15"))
        self.quote_poll_interval = int(os.getenv("QUOTE_POLL_INTERVAL", "3"))

        self.active_feed_name = "yahoo"
        self.feed_connected = False
        self.last_tick_ts = 0

        # Market state stores
        self.quotes: dict[str, dict[str, Any]] = {}
        self.trade_buffers: dict[str, deque[dict[str, Any]]] = {}
        self.price_history: dict[str, deque[tuple[float, float]]] = {}
        self._last_trade_side: dict[str, str] = {}
        self._last_trade_price: dict[str, float] = {}
        self._last_depth_emit: dict[str, float] = {}

        # Coalescing buffers for WS broadcast
        self._pending_ticks: dict[str, dict[str, Any]] = {}
        self._pending_depths: dict[str, dict[str, Any]] = {}
        self._pending_trades: list[dict[str, Any]] = []

        # Scanner / Halts / News / EQS enrichment state
        self.halts_rows: list[dict[str, Any]] = []
        self.news_items: list[dict[str, Any]] = []
        self._seen_news_keys: set[str] = set()
        self.rev_growth_cache: dict[str, float | None] = {}
        self.scanner_covered_count: int = 0
        self.scanner_last_ts: int = 0

        # Clients & subscriptions
        self.clients: set[ClientConn] = set()
        self.ref_counts: dict[str, int] = {s: 1 for s in BASELINE_SYMBOLS}
        self._sub_change_event = asyncio.Event()

        # Replay state
        self._replay_task: asyncio.Task[None] | None = None
        self.replay_active: bool = False
        self.replay_symbol: str | None = None

        self._tasks: list[asyncio.Task[None]] = []
        self._load_eqs_enrichment()

    def _load_eqs_enrichment(self) -> None:
        if EQS_CACHE_FILE.exists():
            try:
                data = json.loads(EQS_CACHE_FILE.read_text(encoding="utf-8"))
                if (time.time() - float(data.get("ts", 0))) < 86400:
                    self.rev_growth_cache = data.get("rev_growth", {})
            except Exception:
                pass

    def _save_eqs_enrichment(self) -> None:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        payload = sanitize_json({"ts": time.time(), "rev_growth": self.rev_growth_cache})
        EQS_CACHE_FILE.write_text(json.dumps(payload), encoding="utf-8")

    def active_subscriptions(self) -> set[str]:
        return {sym for sym, cnt in self.ref_counts.items() if cnt > 0}

    def add_client_subscriptions(self, client: ClientConn, symbols: list[str]) -> None:
        changed = False
        for raw in symbols:
            sym = raw.strip().upper()
            if not sym or sym in client.subscriptions:
                continue
            client.subscriptions.add(sym)
            prev = self.ref_counts.get(sym, 0)
            self.ref_counts[sym] = prev + 1
            if prev == 0:
                changed = True
        if changed:
            self._sub_change_event.set()

    def remove_client_subscriptions(self, client: ClientConn, symbols: list[str]) -> None:
        changed = False
        for raw in symbols:
            sym = raw.strip().upper()
            if sym not in client.subscriptions:
                continue
            client.subscriptions.discard(sym)
            cnt = self.ref_counts.get(sym, 0) - 1
            if cnt <= 0 and sym not in BASELINE_SYMBOLS:
                self.ref_counts.pop(sym, None)
                changed = True
            else:
                self.ref_counts[sym] = max(cnt, 1 if sym in BASELINE_SYMBOLS else 0)
        if changed:
            self._sub_change_event.set()

    def unregister_client(self, client: ClientConn) -> None:
        if client in self.clients:
            self.remove_client_subscriptions(client, list(client.subscriptions))
            self.clients.discard(client)

    def _enqueue(self, client: ClientConn, msg_str: str) -> None:
        try:
            client.queue.put_nowait(msg_str)
        except asyncio.QueueFull:
            try:
                client.queue.get_nowait()
                client.queue.put_nowait(msg_str)
            except Exception:
                pass

    def broadcast_all(self, payload: dict[str, Any]) -> None:
        if not self.clients:
            return
        msg_str = safe_json_dumps(payload)
        for c in list(self.clients):
            self._enqueue(c, msg_str)

    def broadcast_subscribed(self, symbol: str, payload: dict[str, Any]) -> None:
        if not self.clients:
            return
        msg_str = safe_json_dumps(payload)
        for c in list(self.clients):
            if symbol in c.subscriptions or symbol in BASELINE_SYMBOLS:
                self._enqueue(c, msg_str)

    async def broadcast_portfolio(self) -> None:
        self.broadcast_all({"type": "portfolio", **self.broker.portfolio_snapshot()})

    def _record_price_history(self, symbol: str, price: float, ts_sec: float | None = None) -> None:
        if price <= 0:
            return
        now = ts_sec or time.time()
        hist = self.price_history.setdefault(symbol, deque(maxlen=600))
        if not hist or (now - hist[-1][0]) >= 5.0:
            hist.append((now, price))

    def compute_chg5m(self, symbol: str) -> float | None:
        hist = self.price_history.get(symbol)
        if not hist or len(hist) < 2:
            return None
        now = time.time()
        latest_ts, latest_px = hist[-1]
        oldest_ts, _ = hist[0]
        # Require at least 4 minutes (240s) of history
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

    def update_quote_snapshot(self, symbol: str, q: dict[str, Any]) -> None:
        existing = self.quotes.get(symbol, {})
        merged = {**existing}
        for k, v in q.items():
            if v is not None:
                merged[k] = v
        # Ensure universe tier metadata is attached
        u_row = self.universe.get(symbol)
        if u_row:
            merged.setdefault("tier", u_row["tier"])
            merged.setdefault("etf", u_row["etf"])
            merged.setdefault("longName", u_row["name"])
            merged.setdefault("shortName", u_row["name"])
        self.quotes[symbol] = merged
        px = merged.get("price")
        if px is not None and px > 0:
            self._record_price_history(symbol, float(px))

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
        minute_bucket = int(time.time() // 60)

        bids: list[dict[str, Any]] = []
        asks: list[dict[str, Any]] = []
        total_bid = 0
        total_ask = 0
        dec = 2 if last >= 1.0 else 4

        for lvl in range(10):
            bp = round(max(tick, bid0 - lvl * tick), dec)
            ap = round(ask0 + lvl * tick, dec)
            if lvl == 0:
                bs = b_sz0
                as_ = a_sz0
                b_venue = "NSDQ"
                a_venue = "NSDQ"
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
                "type": "depth",
                "symbol": symbol,
                "bids": bids,
                "asks": asks,
                "imbalance": imbalance,
                "modeled": True,
                "ts": int(time.time() * 1000),
            }
        )

    def _infer_side(self, symbol: str, price: float, bid: float | None, ask: float | None) -> str:
        if ask and ask > 0 and price >= ask:
            side = "buy"
        elif bid and bid > 0 and price <= bid:
            side = "sell"
        elif bid and ask and bid > 0 and ask > 0:
            mid = (bid + ask) / 2.0
            if price > mid:
                side = "buy"
            elif price < mid:
                side = "sell"
            else:
                prev = self._last_trade_price.get(symbol)
                if prev is not None and price > prev:
                    side = "buy"
                elif prev is not None and price < prev:
                    side = "sell"
                else:
                    side = self._last_trade_side.get(symbol, "mid")
        else:
            prev = self._last_trade_price.get(symbol)
            if prev is not None and price > prev:
                side = "buy"
            elif prev is not None and price < prev:
                side = "sell"
            else:
                side = self._last_trade_side.get(symbol, "mid")
        self._last_trade_price[symbol] = price
        self._last_trade_side[symbol] = side
        return side

    async def process_incoming_tick(
        self,
        symbol: str,
        price: float,
        ts_ms: int | None = None,
        volume: int | None = None,
        change: float | None = None,
        change_pct: float | None = None,
        day_high: float | None = None,
        day_low: float | None = None,
        prev_close: float | None = None,
        bid: float | None = None,
        ask: float | None = None,
        bid_size: int | None = None,
        ask_size: int | None = None,
        trade_size: int | None = None,
        exchange: str | None = None,
        derived: bool = True,
        source: str = "yahoo",
    ) -> None:
        if price <= 0:
            return
        now_ms = ts_ms or int(time.time() * 1000)
        self.last_tick_ts = int(time.time() * 1000)

        prev_q = self.quotes.get(symbol, {})
        prev_vol = prev_q.get("volume") or 0

        eff_bid = bid if (bid and bid > 0) else prev_q.get("bid")
        eff_ask = ask if (ask and ask > 0) else prev_q.get("ask")
        eff_prev = prev_close if (prev_close and prev_close > 0) else prev_q.get("prevClose")
        if change is None and eff_prev:
            change = price - float(eff_prev)
        if change_pct is None and eff_prev:
            change_pct = (price - float(eff_prev)) / float(eff_prev) * 100.0

        updated = {
            **prev_q,
            "symbol": symbol,
            "price": price,
            "change": change if change is not None else prev_q.get("change"),
            "changePercent": change_pct if change_pct is not None else prev_q.get("changePercent"),
            "volume": volume if volume is not None else prev_q.get("volume"),
            "dayHigh": day_high if day_high is not None else max(price, float(prev_q.get("dayHigh") or price)),
            "dayLow": day_low if day_low is not None else min(price, float(prev_q.get("dayLow") or price)),
            "prevClose": eff_prev,
            "bid": eff_bid,
            "ask": eff_ask,
            "bidSize": bid_size if bid_size is not None else prev_q.get("bidSize"),
            "askSize": ask_size if ask_size is not None else prev_q.get("askSize"),
            "ts": now_ms,
            "source": source,
        }
        self.quotes[symbol] = updated
        self._record_price_history(symbol, price, now_ms / 1000.0)

        tick_msg = sanitize_json(
            {
                "type": "tick",
                "symbol": symbol,
                "price": price,
                "change": updated.get("change"),
                "changePercent": updated.get("changePercent"),
                "volume": updated.get("volume"),
                "dayHigh": updated.get("dayHigh"),
                "dayLow": updated.get("dayLow"),
                "prevClose": updated.get("prevClose"),
                "bid": updated.get("bid"),
                "ask": updated.get("ask"),
                "bidSize": updated.get("bidSize"),
                "askSize": updated.get("askSize"),
                "ts": now_ms,
                "source": source,
            }
        )
        self._pending_ticks[symbol] = tick_msg

        # Determine if we should emit a trade print
        # Guard against Yahoo crypto streams leaking 24h volume (100B+) into lastSize
        clean_trade_sz = trade_size
        if derived and clean_trade_sz and (clean_trade_sz >= 1_000_000 or (volume and clean_trade_sz >= volume * 0.5)):
            clean_trade_sz = None

        emit_sz = 0
        if clean_trade_sz and clean_trade_sz > 0:
            emit_sz = int(clean_trade_sz)
        elif volume is not None and prev_vol and 0 < (volume - prev_vol) < 5_000_000:
            emit_sz = int(volume - prev_vol)
        elif derived and price != self._last_trade_price.get(symbol):
            emit_sz = 1 if price >= 1000 else 100

        if emit_sz > 0:
            side = self._infer_side(symbol, price, eff_bid, eff_ask)
            block = (emit_sz >= 5000) or (price * emit_sz >= 50000.0)
            trade_item = sanitize_json(
                {
                    "symbol": symbol,
                    "price": price,
                    "size": emit_sz,
                    "ts": now_ms,
                    "side": side,
                    "exchange": exchange or "NSDQ",
                    "block": block,
                    "derived": derived,
                    "source": source,
                }
            )
            buf = self.trade_buffers.setdefault(symbol, deque(maxlen=5000))
            buf.append(trade_item)
            self._pending_trades.append(trade_item)

        # Throttled depth generation (max 4/sec per symbol)
        now = time.time()
        if (now - self._last_depth_emit.get(symbol, 0.0)) >= 0.25:
            self._last_depth_emit[symbol] = now
            self._pending_depths[symbol] = self.generate_modeled_depth(symbol)

        await self.broker.on_tick(symbol, price)

    # -----------------------------------------------------------------------
    # Scanner Computation (Full-Nasdaq + NTS Core Small/Micro-Cap Strategy)
    # -----------------------------------------------------------------------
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
        for sym, meta in self.universe.by_symbol.items():
            q = self.quotes.get(sym)
            if not q:
                continue
            px = q.get("price") or q.get("regularPrice")
            if px is None or px <= 0:
                continue
            mcap = q.get("marketCap")

            # Exclude ETFs when scanning specific equity cap tiers or low-float rules
            if meta["etf"] and (tier in ("nts", "micro", "small") or float_max != "all"):
                continue

            # Market Cap Tier filter
            if tier == "nts" and (mcap is None or mcap < 20_000_000 or mcap > 500_000_000):
                continue
            if tier == "micro" and (mcap is None or mcap >= 300_000_000):
                continue
            if tier == "small" and (mcap is None or mcap < 300_000_000 or mcap > 2_000_000_000):
                continue
            if tier == "large" and (mcap is None or mcap <= 2_000_000_000):
                continue

            # Price filter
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

            # Change % minimum filter (checks intraday / premarket move)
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

            if sort_by == "lowfloat":
                if chg is None or chg <= 0 or flt is None:
                    continue

            float_badge: str | None = None
            if flt is not None and flt > 0:
                if flt < 10_000_000:
                    float_badge = "<10M"
                elif flt < 20_000_000:
                    float_badge = "<20M"
                elif flt < 50_000_000:
                    float_badge = "<50M"

            chg5m = self.compute_chg5m(sym)
            dollar_vol = float(px) * float(vol or 0)
            rows.append(
                {
                    "symbol": sym,
                    "name": meta["name"],
                    "price": px,
                    "changePercent": chg,
                    "preMarketChangePercent": pm_chg,
                    "chg5m": chg5m,
                    "volume": vol,
                    "rvol": rv,
                    "floatShares": flt,
                    "floatFallback": flt_fallback,
                    "floatBadge": float_badge,
                    "marketCap": mcap,
                    "tier": meta["tier"],
                    "etf": meta["etf"],
                    "dollarVol": dollar_vol,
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

    def compute_movers(self, ndx100_only: bool = False, limit: int = 30) -> dict[str, Any]:
        pool: list[dict[str, Any]] = []
        for sym, meta in self.universe.by_symbol.items():
            q = self.quotes.get(sym)
            if not q:
                continue
            px = q.get("price") or q.get("regularPrice")
            if px is None:
                continue
            if ndx100_only and (meta["tier"] != "Q" or meta["etf"]):
                continue
            pool.append(
                {
                    "symbol": sym,
                    "name": meta["name"],
                    "price": px,
                    "changePercent": q.get("changePercent"),
                    "volume": q.get("volume") or 0,
                    "dollarVol": float(px) * float(q.get("volume") or 0),
                    "marketCap": q.get("marketCap") or 0,
                    "rvol": q.get("rvol"),
                    "tier": meta["tier"],
                }
            )
        if ndx100_only:
            pool.sort(key=lambda r: r["marketCap"], reverse=True)
            pool = pool[:100]

        gainers = sorted(
            [r for r in pool if r["changePercent"] is not None],
            key=lambda r: r["changePercent"],
            reverse=True,
        )[:limit]
        losers = sorted(
            [r for r in pool if r["changePercent"] is not None],
            key=lambda r: r["changePercent"],
        )[:limit]
        active = sorted(pool, key=lambda r: r["volume"], reverse=True)[:limit]
        return sanitize_json(
            {
                "scope": "NDX-100 (approx)" if ndx100_only else "FULL NASDAQ",
                "gainers": gainers,
                "losers": losers,
                "active": active,
            }
        )

    def compute_eqs(
        self,
        mcap_min: float | None = None,
        mcap_max: float | None = None,
        price_min: float | None = None,
        price_max: float | None = None,
        vol_min: float | None = None,
        float_max: float | None = None,
        pe_max: float | None = None,
        limit: int = 300,
    ) -> list[dict[str, Any]]:
        rows: list[dict[str, Any]] = []
        for sym, meta in self.universe.by_symbol.items():
            q = self.quotes.get(sym)
            if not q:
                continue
            px = q.get("price") or q.get("regularPrice")
            if px is None or px <= 0:
                continue
            mcap = q.get("marketCap")
            vol = q.get("volume") or 0
            flt = q.get("floatShares") or q.get("sharesOutstanding")
            pe = q.get("forwardPE") or q.get("trailingPE")

            if mcap_min is not None and (mcap is None or mcap < mcap_min):
                continue
            if mcap_max is not None and (mcap is None or mcap > mcap_max):
                continue
            if price_min is not None and px < price_min:
                continue
            if price_max is not None and px > price_max:
                continue
            if vol_min is not None and vol < vol_min:
                continue
            if float_max is not None and (flt is None or flt > float_max):
                continue
            if pe_max is not None and (pe is None or pe > pe_max or pe <= 0):
                continue

            rows.append(
                {
                    "symbol": sym,
                    "name": meta["name"],
                    "tier": meta["tier"],
                    "price": px,
                    "changePercent": q.get("changePercent"),
                    "chg5m": self.compute_chg5m(sym),
                    "volume": vol,
                    "dollarVol": float(px) * float(vol),
                    "rvol": q.get("rvol"),
                    "floatShares": flt,
                    "marketCap": mcap,
                    "forwardPE": q.get("forwardPE"),
                    "trailingPE": q.get("trailingPE"),
                    "fiftyTwoWeekChangePercent": q.get("fiftyTwoWeekChangePercent"),
                    "revGrowth": self.rev_growth_cache.get(sym),
                }
            )
        rows.sort(key=lambda r: r["dollarVol"], reverse=True)
        return sanitize_json(rows[:limit])

    # -----------------------------------------------------------------------
    # Background Loops & Feeds
    # -----------------------------------------------------------------------
    async def start(self) -> None:
        self._tasks = [
            asyncio.create_task(self._flush_loop(), name="flush_loop"),
            asyncio.create_task(self._status_loop(), name="status_loop"),
            asyncio.create_task(self._portfolio_loop(), name="portfolio_loop"),
            asyncio.create_task(self._feed_supervisor(), name="feed_supervisor"),
            asyncio.create_task(self._quote_poller_loop(), name="quote_poller"),
            asyncio.create_task(self._scanner_full_loop(), name="scanner_full"),
            asyncio.create_task(self._scanner_hot_loop(), name="scanner_hot"),
            asyncio.create_task(self._halts_loop(), name="halts_loop"),
            asyncio.create_task(self._news_loop(), name="news_loop"),
        ]

    async def stop(self) -> None:
        await self.stop_replay()
        for t in self._tasks:
            t.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)

    async def _flush_loop(self) -> None:
        tick_counter = 0
        while True:
            await asyncio.sleep(0.05)  # 50ms base tick for trades
            tick_counter += 1
            if self._pending_trades:
                items = self._pending_trades[:]
                self._pending_trades.clear()
                # Group by symbol
                by_sym: dict[str, list[dict[str, Any]]] = {}
                for it in items:
                    by_sym.setdefault(it["symbol"], []).append(it)
                for sym, sym_items in by_sym.items():
                    self.broadcast_subscribed(sym, {"type": "trades", "items": sym_items})

            if tick_counter % 2 == 0 and self._pending_ticks:  # 100ms
                ticks = list(self._pending_ticks.items())
                self._pending_ticks.clear()
                for sym, msg in ticks:
                    self.broadcast_subscribed(sym, msg)

            if tick_counter % 5 == 0 and self._pending_depths:  # 250ms
                depths = list(self._pending_depths.items())
                self._pending_depths.clear()
                for sym, msg in depths:
                    self.broadcast_subscribed(sym, msg)

    async def _status_loop(self) -> None:
        while True:
            await asyncio.sleep(2)
            sess = market_session()
            age = (int(time.time() * 1000) - self.last_tick_ts) if self.last_tick_ts else None
            self.broadcast_all(
                {
                    "type": "status",
                    "feed": self.active_feed_name,
                    "connected": self.feed_connected,
                    "session": sess,
                    "subscribed": sorted(self.active_subscriptions()),
                    "lastTickAgeMs": age,
                    "replay": {"active": self.replay_active, "symbol": self.replay_symbol},
                }
            )

    async def _portfolio_loop(self) -> None:
        while True:
            await asyncio.sleep(1)
            if self.broker.positions:
                await self.broadcast_portfolio()

    async def _feed_supervisor(self) -> None:
        # Priority: Polygon > Alpaca > Yahoo
        if self.polygon_key:
            ok = await self._run_polygon_feed()
            if not ok:
                logger.warning("Polygon feed failed/unauthorized — falling back")
        if self.alpaca_key and self.alpaca_secret:
            ok = await self._run_alpaca_feed()
            if not ok:
                logger.warning("Alpaca feed failed/unauthorized — falling back to Yahoo WS")
        await self._run_yahoo_feed()

    async def _run_yahoo_feed(self) -> None:
        self.active_feed_name = "yahoo"
        backoff = 1.0
        uri = "wss://streamer.finance.yahoo.com/?version=2"
        headers = {
            "Origin": "https://finance.yahoo.com",
            "User-Agent": "Mozilla/5.0",
        }
        while True:
            try:
                async with websockets.connect(uri, additional_headers=headers, ping_interval=20, ping_timeout=15) as ws:
                    self.feed_connected = True
                    backoff = 1.0
                    cur_subs = {to_yahoo_symbol(s): s for s in self.active_subscriptions()}
                    if cur_subs:
                        await ws.send(json.dumps({"subscribe": list(cur_subs.keys())}))
                    logger.info("Connected to Yahoo WS (%d initial symbols)", len(cur_subs))

                    async def sub_watcher() -> None:
                        nonlocal cur_subs
                        while True:
                            await self._sub_change_event.wait()
                            self._sub_change_event.clear()
                            desired = {to_yahoo_symbol(s): s for s in self.active_subscriptions()}
                            to_add = [ys for ys in desired if ys not in cur_subs]
                            to_rem = [ys for ys in cur_subs if ys not in desired]
                            if to_add:
                                await ws.send(json.dumps({"subscribe": to_add}))
                            if to_rem:
                                await ws.send(json.dumps({"unsubscribe": to_rem}))
                            cur_subs = desired

                    watcher_task = asyncio.create_task(sub_watcher())
                    try:
                        async for raw_msg in ws:
                            try:
                                data = json.loads(raw_msg)
                                b64 = data.get("message")
                                if not b64:
                                    continue
                                dec = decode_yahoo_pricing(b64)
                                ys = dec.get("symbol")
                                px = dec.get("price")
                                if not ys or px is None:
                                    continue
                                orig_sym = cur_subs.get(ys, ys)
                                await self.process_incoming_tick(
                                    symbol=orig_sym,
                                    price=float(px),
                                    ts_ms=dec.get("ts"),
                                    volume=dec.get("dayVolume"),
                                    change=dec.get("change"),
                                    change_pct=dec.get("changePercent"),
                                    day_high=dec.get("dayHigh"),
                                    day_low=dec.get("dayLow"),
                                    prev_close=dec.get("prevClose"),
                                    bid=dec.get("bid"),
                                    ask=dec.get("ask"),
                                    bid_size=(int(dec["bidSize"]) * 100) if dec.get("bidSize") else None,
                                    ask_size=(int(dec["askSize"]) * 100) if dec.get("askSize") else None,
                                    trade_size=dec.get("lastSize"),
                                    exchange=dec.get("lastMarket") or dec.get("exchange"),
                                    derived=True,
                                    source="yahoo",
                                )
                            except Exception as msg_exc:
                                logger.debug("Yahoo WS decode error: %s", msg_exc)
                    finally:
                        watcher_task.cancel()
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                self.feed_connected = False
                logger.warning("Yahoo WS disconnected (%s); reconnecting in %.1fs", exc, backoff)
                await asyncio.sleep(backoff)
                backoff = min(30.0, backoff * 2.0)

    async def _run_alpaca_feed(self) -> bool:
        self.active_feed_name = f"alpaca-{self.alpaca_feed}"
        uri = f"wss://stream.data.alpaca.markets/v2/{self.alpaca_feed}"
        auth_failed = False
        backoff = 1.0
        while not auth_failed:
            try:
                async with websockets.connect(uri, ping_interval=20) as ws:
                    await ws.send(json.dumps({"action": "auth", "key": self.alpaca_key, "secret": self.alpaca_secret}))
                    auth_resp = json.loads(await asyncio.wait_for(ws.recv(), timeout=10))
                    if any(m.get("T") == "error" for m in (auth_resp if isinstance(auth_resp, list) else [auth_resp])):
                        auth_failed = True
                        return False
                    self.feed_connected = True
                    backoff = 1.0
                    cur_subs = {s for s in self.active_subscriptions() if "-USD" not in s and not s.startswith("^")}
                    if cur_subs:
                        await ws.send(json.dumps({"action": "subscribe", "trades": list(cur_subs), "quotes": list(cur_subs)}))
                    async for raw_msg in ws:
                        msgs = json.loads(raw_msg)
                        for m in msgs:
                            mt = m.get("T")
                            sym = m.get("S")
                            if not sym:
                                continue
                            if mt == "t":
                                await self.process_incoming_tick(
                                    symbol=sym,
                                    price=float(m["p"]),
                                    trade_size=int(m.get("s", 100)),
                                    exchange=m.get("x"),
                                    derived=False,
                                    source="alpaca",
                                )
                            elif mt == "q":
                                q = self.quotes.get(sym, {})
                                px = q.get("price") or ((float(m["bp"]) + float(m["ap"])) / 2.0)
                                await self.process_incoming_tick(
                                    symbol=sym,
                                    price=float(px),
                                    bid=float(m["bp"]),
                                    bid_size=int(m.get("bs", 1)) * 100,
                                    ask=float(m["ap"]),
                                    ask_size=int(m.get("as", 1)) * 100,
                                    derived=False,
                                    source="alpaca",
                                )
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                self.feed_connected = False
                logger.warning("Alpaca WS error: %s", exc)
                await asyncio.sleep(backoff)
                backoff = min(30.0, backoff * 2.0)
                if backoff >= 16:
                    return False
        return False

    async def _run_polygon_feed(self) -> bool:
        self.active_feed_name = "polygon"
        ex_map: dict[int, str] = {}
        if self.yahoo.session:
            try:
                async with self.yahoo.session.get(
                    f"https://api.polygon.io/v3/reference/exchanges?apiKey={self.polygon_key}",
                    timeout=aiohttp.ClientTimeout(total=8),
                ) as resp:
                    if resp.status == 200:
                        data = await resp.json()
                        for ex in data.get("results", []):
                            if ex.get("id"):
                                ex_map[int(ex["id"])] = ex.get("mic") or ex.get("name") or str(ex["id"])
            except Exception:
                pass

        uri = "wss://socket.polygon.io/stocks"
        backoff = 1.0
        while True:
            try:
                async with websockets.connect(uri, ping_interval=20) as ws:
                    await ws.send(json.dumps({"action": "auth", "params": self.polygon_key}))
                    resp = json.loads(await asyncio.wait_for(ws.recv(), timeout=10))
                    if any(m.get("status") == "auth_failed" for m in (resp if isinstance(resp, list) else [resp])):
                        return False
                    self.feed_connected = True
                    backoff = 1.0
                    subs = [s for s in self.active_subscriptions() if "-USD" not in s and not s.startswith("^")]
                    if subs:
                        params = ",".join([f"T.{s},Q.{s}" for s in subs])
                        await ws.send(json.dumps({"action": "subscribe", "params": params}))
                    async for raw_msg in ws:
                        for m in json.loads(raw_msg):
                            ev = m.get("ev")
                            sym = m.get("sym")
                            if not sym:
                                continue
                            if ev == "T":
                                await self.process_incoming_tick(
                                    symbol=sym,
                                    price=float(m["p"]),
                                    ts_ms=int(m.get("t", time.time() * 1000)),
                                    trade_size=int(m.get("s", 100)),
                                    exchange=ex_map.get(m.get("x"), "NSDQ"),
                                    derived=False,
                                    source="polygon",
                                )
                            elif ev == "Q":
                                q = self.quotes.get(sym, {})
                                px = q.get("price") or ((float(m["bp"]) + float(m["ap"])) / 2.0)
                                await self.process_incoming_tick(
                                    symbol=sym,
                                    price=float(px),
                                    bid=float(m["bp"]),
                                    bid_size=int(m.get("bs", 1)) * 100,
                                    ask=float(m["ap"]),
                                    ask_size=int(m.get("as", 1)) * 100,
                                    derived=False,
                                    source="polygon",
                                )
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                self.feed_connected = False
                logger.warning("Polygon WS error: %s", exc)
                await asyncio.sleep(backoff)
                backoff = min(30.0, backoff * 2.0)
                if backoff >= 16:
                    return False

    async def _quote_poller_loop(self) -> None:
        while True:
            sess = market_session()
            interval = self.quote_poll_interval if sess["is_extended"] else 30
            if self.yahoo.is_backed_off():
                interval *= 2
            try:
                syms = list(self.active_subscriptions())
                # Add top 10 movers from scanner
                top_movers = [r["symbol"] for r in self.compute_scanner_rows(limit=10)]
                merged = list(dict.fromkeys(syms + BASELINE_SYMBOLS + top_movers))[:40]
                if merged:
                    batch = await self.yahoo.quote_batch(merged)
                    for sym, q in batch.items():
                        self.update_quote_snapshot(sym, q)
                        if sym in self.active_subscriptions() and q.get("price"):
                            self._pending_ticks[sym] = sanitize_json(
                                {
                                    "type": "tick",
                                    "symbol": sym,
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
                                    "source": "poll",
                                }
                            )
                            self._pending_depths[sym] = self.generate_modeled_depth(sym)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.debug("QuotePoller error: %s", exc)
            await asyncio.sleep(interval)

    async def _push_scanner_to_clients(self) -> None:
        if not self.clients:
            return
        cache_by_filter: dict[tuple[str, str, str, str, str, str], list[dict[str, Any]]] = {}
        u_count = len(self.universe.symbols)
        for c in list(self.clients):
            flt = c.scanner_filter
            key = (
                flt.get("tier", "all"),
                flt.get("price", "all"),
                flt.get("sort", "chg"),
                flt.get("chg", "all"),
                flt.get("rvol", "all"),
                flt.get("floatMax", "all"),
            )
            if key not in cache_by_filter:
                cache_by_filter[key] = self.compute_scanner_rows(
                    tier=key[0],
                    price_filter=key[1],
                    sort_by=key[2],
                    limit=100,
                    chg_min=key[3],
                    rvol_min=key[4],
                    float_max=key[5],
                )
            self._enqueue(
                c,
                safe_json_dumps(
                    {
                        "type": "scanner_update",
                        "rows": cache_by_filter[key],
                        "ts": self.scanner_last_ts,
                        "universeCount": u_count,
                        "coveredCount": self.scanner_covered_count,
                        "filter": flt,
                    }
                ),
            )

    async def _scanner_full_loop(self) -> None:
        # Initial brief delay to allow server startup to complete
        await asyncio.sleep(1.0)
        while True:
            try:
                all_syms = [r["symbol"] for r in self.universe.symbols]
                if all_syms and not self.yahoo.is_backed_off():
                    t0 = time.time()
                    # Batch in groups of 1000 concurrently (5 chunks of 200 per batch)
                    covered = 0
                    for i in range(0, len(all_syms), 1000):
                        if self.yahoo.is_backed_off():
                            break
                        group = all_syms[i : i + 1000]
                        res = await self.yahoo.quote_batch(group)
                        for sym, q in res.items():
                            self.update_quote_snapshot(sym, q)
                        covered += len(res)
                        await asyncio.sleep(0.1)
                    self.scanner_covered_count = len(self.quotes)
                    self.scanner_last_ts = int(time.time() * 1000)
                    logger.info(
                        "Full Nasdaq sweep finished: fetched=%d total_cached=%d in %.1fs",
                        covered,
                        self.scanner_covered_count,
                        time.time() - t0,
                    )
                    await self._push_scanner_to_clients()
                    # Kick off EQS revGrowth enrichment once if empty
                    if not self.rev_growth_cache:
                        asyncio.create_task(self._enrich_eqs_rev_growth())
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("Full scanner loop error: %s", exc)

            sess = market_session()
            interval = self.scan_full_interval if sess["is_extended"] else 600
            if self.yahoo.is_backed_off():
                interval *= 2
            await asyncio.sleep(interval)

    async def _scanner_hot_loop(self) -> None:
        await asyncio.sleep(6.0)
        while True:
            sess = market_session()
            interval = self.scan_hot_interval if sess["is_extended"] else 120
            if self.yahoo.is_backed_off():
                interval *= 2
            try:
                if self.quotes and not self.yahoo.is_backed_off():
                    # Top 300 candidates by abs(chg%), rvol, or dollar vol + subscribed
                    candidates = list(self.quotes.values())
                    by_chg = sorted(
                        candidates,
                        key=lambda q: abs(float(q.get("changePercent") or 0)),
                        reverse=True,
                    )[:150]
                    by_vol = sorted(
                        candidates,
                        key=lambda q: float(q.get("price") or 0) * float(q.get("volume") or 0),
                        reverse=True,
                    )[:150]
                    syms = list(
                        dict.fromkeys(
                            list(self.active_subscriptions())
                            + [q["symbol"] for q in by_chg if q.get("symbol")]
                            + [q["symbol"] for q in by_vol if q.get("symbol")]
                        )
                    )[:300]
                    if syms:
                        res = await self.yahoo.quote_batch(syms)
                        for sym, q in res.items():
                            self.update_quote_snapshot(sym, q)
                        self.scanner_last_ts = int(time.time() * 1000)
                        await self._push_scanner_to_clients()
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.debug("Hot scanner error: %s", exc)
            await asyncio.sleep(interval)

    async def _enrich_eqs_rev_growth(self) -> None:
        try:
            top = self.compute_eqs(limit=150)
            syms = [r["symbol"] for r in top if r["symbol"] not in self.rev_growth_cache]
            for sym in syms[:30]:
                if self.yahoo.is_backed_off():
                    break
                try:
                    f = await self.yahoo.fundamentals(sym)
                    self.rev_growth_cache[sym] = f.get("revenueGrowth")
                except Exception:
                    self.rev_growth_cache[sym] = None
                await asyncio.sleep(1.0)
            self._save_eqs_enrichment()
        except Exception:
            pass

    async def _halts_loop(self) -> None:
        last_sig = ""
        while True:
            try:
                rows = await self.yahoo.halts()
                sig = json.dumps(rows[:20], sort_keys=True)
                self.halts_rows = rows
                if sig != last_sig:
                    last_sig = sig
                    self.broadcast_all({"type": "halts", "rows": rows})
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.debug("Halts loop error: %s", exc)
            await asyncio.sleep(30)

    async def _news_loop(self) -> None:
        await asyncio.sleep(2.0)
        while True:
            try:
                movers = [r["symbol"] for r in self.compute_scanner_rows(limit=8)]
                syms = list(dict.fromkeys(["QQQ"] + list(self.active_subscriptions())[:4] + movers))[:10]
                items = await self.yahoo.news(syms, limit_per_sym=6)
                new_items = []
                for it in items:
                    k = it["title"].strip().lower()
                    if k not in self._seen_news_keys:
                        self._seen_news_keys.add(k)
                        new_items.append(it)
                if items:
                    self.news_items = items[:80]
                if new_items:
                    self.broadcast_all({"type": "news", "items": new_items})
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.debug("News loop error: %s", exc)
            await asyncio.sleep(60)

    # -----------------------------------------------------------------------
    # Explicit Opt-in Replay Engine
    # -----------------------------------------------------------------------
    async def start_replay(self, symbol: str, speed: float = 4.0) -> dict[str, Any]:
        await self.stop_replay()
        sym = symbol.strip().upper()
        bars = await self.yahoo.chart(sym, interval="1m", range_str="1d", prepost=True)
        if not bars:
            raise ValueError(f"No historical 1m bars available to replay for {sym}")

        self.replay_active = True
        self.replay_symbol = sym
        speed = max(0.5, min(20.0, float(speed)))

        async def _runner() -> None:
            try:
                prev_close = bars[0]["open"]
                cum_vol = 0
                day_h = bars[0]["high"]
                day_l = bars[0]["low"]
                for bar in bars[-120:]:
                    if not self.replay_active:
                        break
                    o, h, l, c = bar["open"], bar["high"], bar["low"], bar["close"]
                    v = max(100, int(bar.get("volume") or 400))
                    day_h = max(day_h, h)
                    day_l = min(day_l, l)
                    seq = [o, l, h, c] if c >= o else [o, h, l, c]
                    slice_v = max(100, v // 4)
                    for px in seq:
                        if not self.replay_active:
                            break
                        cum_vol += slice_v
                        tick_sz = 0.01 if px >= 1.0 else 0.0001
                        await self.process_incoming_tick(
                            symbol=sym,
                            price=float(px),
                            ts_ms=int(time.time() * 1000),
                            volume=cum_vol,
                            prev_close=prev_close,
                            day_high=day_h,
                            day_low=day_l,
                            bid=round(px - tick_sz, 4),
                            ask=round(px + tick_sz, 4),
                            bid_size=300,
                            ask_size=300,
                            trade_size=slice_v,
                            exchange="REPLAY",
                            derived=False,
                            source="replay",
                        )
                        await asyncio.sleep(0.25 / speed)
            except asyncio.CancelledError:
                pass
            finally:
                self.replay_active = False
                self.replay_symbol = None

        self._replay_task = asyncio.create_task(_runner(), name=f"replay_{sym}")
        return {"active": True, "symbol": sym, "speed": speed, "bars": min(120, len(bars))}

    async def stop_replay(self) -> dict[str, Any]:
        self.replay_active = False
        self.replay_symbol = None
        if self._replay_task and not self._replay_task.done():
            self._replay_task.cancel()
            await asyncio.gather(self._replay_task, return_exceptions=True)
        self._replay_task = None
        return {"active": False, "symbol": None}
