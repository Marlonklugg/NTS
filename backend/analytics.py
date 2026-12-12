from __future__ import annotations

import json
import math
from datetime import date, datetime, time as dtime, timedelta
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

try:
    from fastapi import Response
except ImportError:  # Optional in standalone Streamlit Cloud mode
    class Response:  # type: ignore[no-redef]
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            pass

ET_TZ = ZoneInfo("America/New_York")

# Hardcoded NYSE/NASDAQ market holidays for 2026-2027
US_MARKET_HOLIDAYS: dict[date, str] = {
    # 2026
    date(2026, 1, 1): "New Year's Day",
    date(2026, 1, 19): "Martin Luther King Jr. Day",
    date(2026, 2, 16): "Presidents' Day",
    date(2026, 4, 3): "Good Friday",
    date(2026, 5, 25): "Memorial Day",
    date(2026, 6, 19): "Juneteenth",
    date(2026, 7, 3): "Independence Day (Observed)",
    date(2026, 9, 7): "Labor Day",
    date(2026, 11, 26): "Thanksgiving Day",
    date(2026, 12, 25): "Christmas Day",
    # 2027
    date(2027, 1, 1): "New Year's Day",
    date(2027, 1, 18): "Martin Luther King Jr. Day",
    date(2027, 2, 15): "Presidents' Day",
    date(2027, 3, 26): "Good Friday",
    date(2027, 5, 31): "Memorial Day",
    date(2027, 6, 18): "Juneteenth (Observed)",
    date(2027, 7, 5): "Independence Day (Observed)",
    date(2027, 9, 6): "Labor Day",
    date(2027, 11, 25): "Thanksgiving Day",
    date(2027, 12, 24): "Christmas Day (Observed)",
}


def sanitize_json(obj: Any) -> Any:
    """Recursively convert NaN, Infinity, numpy, pandas, Decimal, and datetime objects into valid JSON primitives."""
    if obj is None:
        return None
    if isinstance(obj, bool):
        return obj
    if isinstance(obj, (str, int)):
        return obj
    if isinstance(obj, float):
        if math.isnan(obj) or math.isinf(obj):
            return None
        return obj
    if isinstance(obj, Decimal):
        f = float(obj)
        if math.isnan(f) or math.isinf(f):
            return None
        return f
    if isinstance(obj, np.bool_):
        return bool(obj)
    if isinstance(obj, np.integer):
        return int(obj)
    if isinstance(obj, np.floating):
        f = float(obj)
        if math.isnan(f) or math.isinf(f):
            return None
        return f
    if isinstance(obj, np.ndarray):
        return [sanitize_json(x) for x in obj.tolist()]
    if isinstance(obj, pd.Timestamp):
        if pd.isna(obj):
            return None
        return obj.isoformat()
    if obj is pd.NaT:
        return None
    if isinstance(obj, (datetime, date)):
        return obj.isoformat()
    if isinstance(obj, pd.Series):
        return [sanitize_json(x) for x in obj.tolist()]
    if isinstance(obj, pd.DataFrame):
        return [sanitize_json(rec) for rec in obj.to_dict(orient="records")]
    if isinstance(obj, dict):
        return {str(k): sanitize_json(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple, set)):
        return [sanitize_json(x) for x in obj]
    if isinstance(obj, bytes):
        return obj.decode("utf-8", errors="replace")
    # Check generic pandas NA / nan
    try:
        if pd.isna(obj):
            return None
    except Exception:
        pass
    return str(obj)


class SafeJSONResponse(Response):
    media_type = "application/json"

    def render(self, content: Any) -> bytes:
        clean = sanitize_json(content)
        return json.dumps(clean, allow_nan=False, separators=(",", ":")).encode("utf-8")


def safe_json_dumps(content: Any) -> str:
    return json.dumps(sanitize_json(content), allow_nan=False, separators=(",", ":"))


def _is_trading_day(d: date) -> bool:
    return d.weekday() < 5 and d not in US_MARKET_HOLIDAYS


def _next_trading_day(d: date) -> date:
    cur = d + timedelta(days=1)
    while not _is_trading_day(cur):
        cur += timedelta(days=1)
    return cur


def market_session(now: datetime | None = None) -> dict[str, Any]:
    if now is None:
        now_et = datetime.now(ET_TZ)
    else:
        now_et = now.astimezone(ET_TZ) if now.tzinfo else now.replace(tzinfo=ET_TZ)

    today = now_et.date()
    t = now_et.time()
    holiday_name = US_MARKET_HOLIDAYS.get(today)
    trading_day = _is_trading_day(today)

    if not trading_day:
        phase = "CLOSED"
        is_open = False
        is_extended = False
        nxt_day = _next_trading_day(today)
        nxt_dt = datetime.combine(nxt_day, dtime(4, 0), tzinfo=ET_TZ)
        next_label = "PRE-MARKET OPEN"
    elif t < dtime(4, 0):
        phase = "CLOSED"
        is_open = False
        is_extended = False
        nxt_dt = datetime.combine(today, dtime(4, 0), tzinfo=ET_TZ)
        next_label = "PRE-MARKET OPEN"
    elif t < dtime(9, 30):
        phase = "PRE-MARKET"
        is_open = False
        is_extended = True
        nxt_dt = datetime.combine(today, dtime(9, 30), tzinfo=ET_TZ)
        next_label = "OPENING BELL"
    elif t < dtime(9, 35):
        phase = "OPENING BELL"
        is_open = True
        is_extended = True
        nxt_dt = datetime.combine(today, dtime(9, 35), tzinfo=ET_TZ)
        next_label = "REGULAR SESSION"
    elif t < dtime(16, 0):
        phase = "REGULAR"
        is_open = True
        is_extended = True
        nxt_dt = datetime.combine(today, dtime(16, 0), tzinfo=ET_TZ)
        next_label = "CLOSING BELL / AFTER-HOURS"
    elif t < dtime(20, 0):
        phase = "AFTER-HOURS"
        is_open = False
        is_extended = True
        nxt_dt = datetime.combine(today, dtime(20, 0), tzinfo=ET_TZ)
        next_label = "SESSION CLOSE"
    else:
        phase = "CLOSED"
        is_open = False
        is_extended = False
        nxt_day = _next_trading_day(today)
        nxt_dt = datetime.combine(nxt_day, dtime(4, 0), tzinfo=ET_TZ)
        next_label = "PRE-MARKET OPEN"

    seconds_to_next = max(0, int((nxt_dt - now_et).total_seconds()))
    return {
        "phase": phase,
        "is_market_open": is_open,
        "is_extended": is_extended,
        "is_trading_day": trading_day,
        "holiday_name": holiday_name,
        "et_time": now_et.isoformat(),
        "next_transition": nxt_dt.isoformat(),
        "next_label": next_label,
        "seconds_to_next": seconds_to_next,
    }


def bars_to_dataframe(bars: list[dict[str, Any]]) -> pd.DataFrame:
    if not bars:
        return pd.DataFrame(columns=["time", "open", "high", "low", "close", "volume"])
    df = pd.DataFrame(bars)
    for col in ("open", "high", "low", "close", "volume"):
        if col in df.columns:
            df[col] = pd.to_numeric(df[col], errors="coerce")
        else:
            df[col] = np.nan
    df["time"] = pd.to_numeric(df["time"], errors="coerce").astype("int64")
    df = df.dropna(subset=["close"]).sort_values("time").reset_index(drop=True)
    df["volume"] = df["volume"].fillna(0.0)
    return df


def vwap_bands(df: pd.DataFrame, is_crypto: bool = False) -> dict[str, list[float | None]]:
    n = len(df)
    if n == 0:
        return {"vwap": [], "upper1": [], "lower1": [], "upper2": [], "lower2": []}

    dt_et = pd.to_datetime(df["time"], unit="s", utc=True).dt.tz_convert(ET_TZ)
    dates = dt_et.dt.date
    times = dt_et.dt.time

    # Determine session anchor
    if is_crypto:
        session_id = dates
    else:
        # Each date's regular session starts at 09:30 ET; bars before 09:30 group with pre-market of that date
        # Wait: standard intraday scalping VWAP resets at 09:30 ET if regular session bars exist,
        # otherwise resets at midnight ET for pre-market.
        session_id = dates.astype(str) + np.where(times >= dtime(9, 30), "_REG", "_PRE")

    typical = (df["high"].fillna(df["close"]) + df["low"].fillna(df["close"]) + df["close"]) / 3.0
    vol = df["volume"].clip(lower=0.0)
    pv = typical * vol
    pv2 = (typical ** 2) * vol

    cum_vol = vol.groupby(session_id).cumsum()
    cum_pv = pv.groupby(session_id).cumsum()
    cum_pv2 = pv2.groupby(session_id).cumsum()

    with np.errstate(divide="ignore", invalid="ignore"):
        vwap = np.where(cum_vol > 0, cum_pv / cum_vol, np.nan)
        variance = np.where(cum_vol > 0, np.maximum(0.0, (cum_pv2 / cum_vol) - (vwap ** 2)), np.nan)
        std = np.sqrt(variance)

    upper1 = vwap + std
    lower1 = vwap - std
    upper2 = vwap + 2.0 * std
    lower2 = vwap - 2.0 * std

    return {
        "vwap": sanitize_json(vwap.tolist()),
        "upper1": sanitize_json(upper1.tolist()),
        "lower1": sanitize_json(lower1.tolist()),
        "upper2": sanitize_json(upper2.tolist()),
        "lower2": sanitize_json(lower2.tolist()),
    }


def ema(series: pd.Series, span: int) -> pd.Series:
    return series.ewm(span=span, adjust=False).mean()


def sma(series: pd.Series, window: int) -> pd.Series:
    return series.rolling(window=window, min_periods=window).mean()


def bollinger(series: pd.Series, window: int = 20, num_std: float = 2.0) -> tuple[pd.Series, pd.Series, pd.Series]:
    mid = series.rolling(window=window, min_periods=window).mean()
    std = series.rolling(window=window, min_periods=window).std(ddof=0)
    return mid + num_std * std, mid, mid - num_std * std


def rsi(series: pd.Series, period: int = 14) -> pd.Series:
    delta = series.diff()
    gain = delta.clip(lower=0.0)
    loss = (-delta).clip(lower=0.0)
    avg_gain = gain.ewm(alpha=1.0 / period, adjust=False, min_periods=period).mean()
    avg_loss = loss.ewm(alpha=1.0 / period, adjust=False, min_periods=period).mean()
    with np.errstate(divide="ignore", invalid="ignore"):
        rs = avg_gain / avg_loss
        val = 100.0 - (100.0 / (1.0 + rs))
        val = np.where(avg_loss == 0, np.where(avg_gain > 0, 100.0, 50.0), val)
    return pd.Series(val, index=series.index)


def macd(series: pd.Series, fast: int = 12, slow: int = 26, signal: int = 9) -> tuple[pd.Series, pd.Series, pd.Series]:
    ema_fast = series.ewm(span=fast, adjust=False).mean()
    ema_slow = series.ewm(span=slow, adjust=False).mean()
    macd_line = ema_fast - ema_slow
    signal_line = macd_line.ewm(span=signal, adjust=False).mean()
    hist = macd_line - signal_line
    return macd_line, signal_line, hist


def atr(df: pd.DataFrame, period: int = 14) -> pd.Series:
    if len(df) < 2:
        return pd.Series([np.nan] * len(df), index=df.index)
    high = df["high"]
    low = df["low"]
    prev_close = df["close"].shift(1)
    tr = pd.concat(
        [
            high - low,
            (high - prev_close).abs(),
            (low - prev_close).abs(),
        ],
        axis=1,
    ).max(axis=1)
    return tr.ewm(alpha=1.0 / period, adjust=False, min_periods=period).mean()


def rvol(day_vol: float | int | None, avg_10d_vol: float | int | None) -> float | None:
    if day_vol is None or avg_10d_vol is None or avg_10d_vol <= 0:
        return None
    return round(float(day_vol) / float(avg_10d_vol), 2)


def compute_all_indicators(bars: list[dict[str, Any]], is_crypto: bool = False) -> dict[str, Any]:
    df = bars_to_dataframe(bars)
    if df.empty:
        return {
            "times": [],
            "vwap": [],
            "upper1": [],
            "lower1": [],
            "upper2": [],
            "lower2": [],
            "ema9": [],
            "ema20": [],
            "sma50": [],
            "sma200": [],
            "bb_upper": [],
            "bb_mid": [],
            "bb_lower": [],
            "rsi14": [],
            "macd": [],
            "macd_signal": [],
            "macd_hist": [],
        }

    close = df["close"]
    vw = vwap_bands(df, is_crypto=is_crypto)
    bb_u, bb_m, bb_l = bollinger(close, 20, 2.0)
    m_line, m_sig, m_hist = macd(close, 12, 26, 9)

    return sanitize_json(
        {
            "times": df["time"].tolist(),
            **vw,
            "ema9": ema(close, 9).tolist(),
            "ema20": ema(close, 20).tolist(),
            "sma50": sma(close, 50).tolist(),
            "sma200": sma(close, 200).tolist(),
            "bb_upper": bb_u.tolist(),
            "bb_mid": bb_m.tolist(),
            "bb_lower": bb_l.tolist(),
            "rsi14": rsi(close, 14).tolist(),
            "macd": m_line.tolist(),
            "macd_signal": m_sig.tolist(),
            "macd_hist": m_hist.tolist(),
        }
    )


def key_levels(bars_5d_1m: list[dict[str, Any]]) -> dict[str, Any]:
    df = bars_to_dataframe(bars_5d_1m)
    empty = {
        "pmh": None,
        "pml": None,
        "pdh": None,
        "pdl": None,
        "pdc": None,
        "orb5_high": None,
        "orb5_low": None,
        "session_date": None,
        "prev_date": None,
    }
    if df.empty:
        return empty

    dt_et = pd.to_datetime(df["time"], unit="s", utc=True).dt.tz_convert(ET_TZ)
    df["et_date"] = dt_et.dt.date
    df["et_time"] = dt_et.dt.time

    unique_dates = sorted(df["et_date"].unique())
    if not unique_dates:
        return empty

    latest_date = unique_dates[-1]
    prev_date = unique_dates[-2] if len(unique_dates) >= 2 else None

    today_df = df[df["et_date"] == latest_date]
    pm_df = today_df[(today_df["et_time"] >= dtime(4, 0)) & (today_df["et_time"] < dtime(9, 30))]
    orb_df = today_df[(today_df["et_time"] >= dtime(9, 30)) & (today_df["et_time"] < dtime(9, 35))]

    pmh = float(pm_df["high"].max()) if not pm_df.empty else None
    pml = float(pm_df["low"].min()) if not pm_df.empty else None
    orb5_high = float(orb_df["high"].max()) if not orb_df.empty else None
    orb5_low = float(orb_df["low"].min()) if not orb_df.empty else None

    pdh = pdl = pdc = None
    if prev_date is not None:
        prev_df = df[df["et_date"] == prev_date]
        prev_reg = prev_df[(prev_df["et_time"] >= dtime(9, 30)) & (prev_df["et_time"] < dtime(16, 0))]
        if prev_reg.empty:
            prev_reg = prev_df
        if not prev_reg.empty:
            pdh = float(prev_reg["high"].max())
            pdl = float(prev_reg["low"].min())
            pdc = float(prev_reg["close"].iloc[-1])

    return sanitize_json(
        {
            "pmh": pmh,
            "pml": pml,
            "pdh": pdh,
            "pdl": pdl,
            "pdc": pdc,
            "orb5_high": orb5_high,
            "orb5_low": orb5_low,
            "session_date": latest_date.isoformat(),
            "prev_date": prev_date.isoformat() if prev_date else None,
        }
    )
