import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AreaData,
  BarData,
  CandlestickData,
  ColorType,
  CrosshairMode,
  HistogramData,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  LineData,
  LineStyle,
  LogicalRange,
  SeriesMarker,
  Time,
  UTCTimestamp,
  createChart,
} from "lightweight-charts";
import { useSymbolSubscription } from "../../hooks/useWebSocket";
import { apiGet } from "../../lib/api";
import { toEtChartTime } from "../../lib/chartTime";
import { fmtCompact, fmtPrice } from "../../lib/format";
import { useTradingStore } from "../../store/tradingStore";
import { NtsTradePlan, PaperFill, PaperPosition, TradePrint } from "../../types";
import { FunctionComponentProps } from "./registry";

type Timeframe = "1s" | "5s" | "15s" | "1m" | "2m" | "5m" | "15m" | "1h" | "1D";
type ChartStyle = "CANDLE" | "BAR" | "AREA";
type OverlayKey =
  | "VWAP"
  | "STD1"
  | "STD2"
  | "PM"
  | "PD"
  | "ORB"
  | "EMA9"
  | "EMA20"
  | "SMA50"
  | "SMA200"
  | "BB"
  | "RSI"
  | "MACD";

interface OhlcvBar {
  time: UTCTimestamp;
  rawSec: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface IndicatorPayload {
  times: number[];
  vwap: (number | null)[];
  upper1: (number | null)[];
  lower1: (number | null)[];
  upper2: (number | null)[];
  lower2: (number | null)[];
  ema9: (number | null)[];
  ema20: (number | null)[];
  sma50: (number | null)[];
  sma200: (number | null)[];
  bb_upper: (number | null)[];
  bb_mid: (number | null)[];
  bb_lower: (number | null)[];
  rsi14: (number | null)[];
  macd: (number | null)[];
  macd_signal: (number | null)[];
  macd_hist: (number | null)[];
}

interface KeyLevelsPayload {
  pmh: number | null;
  pml: number | null;
  pdh: number | null;
  pdl: number | null;
  pdc: number | null;
  orb5_high: number | null;
  orb5_low: number | null;
}

interface OhlcvHud {
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
  vwap: number | null;
  isVolSurge: boolean;
}

const TIMEFRAMES: Timeframe[] = ["1s", "5s", "15s", "1m", "2m", "5m", "15m", "1h", "1D"];
const TF_SECONDS: Record<Timeframe, number> = {
  "1s": 1,
  "5s": 5,
  "15s": 15,
  "1m": 60,
  "2m": 120,
  "5m": 300,
  "15m": 900,
  "1h": 3600,
  "1D": 86400,
};

const STYLES: ChartStyle[] = ["CANDLE", "BAR", "AREA"];

const OVERLAY_META: { key: OverlayKey; label: string; activeColor: string }[] = [
  { key: "VWAP", label: "VWAP", activeColor: "#00C8FF" },
  { key: "STD1", label: "±1σ", activeColor: "#00C8FF" },
  { key: "STD2", label: "±2σ", activeColor: "#00C8FF" },
  { key: "PM", label: "PMH/L", activeColor: "#FF9900" },
  { key: "PD", label: "PDH/L/C", activeColor: "#B366FF" },
  { key: "ORB", label: "ORB 5m", activeColor: "#00FF66" },
  { key: "EMA9", label: "EMA9", activeColor: "#FF9900" },
  { key: "EMA20", label: "EMA20", activeColor: "#B366FF" },
  { key: "SMA50", label: "SMA50", activeColor: "#FFFFFF" },
  { key: "SMA200", label: "SMA200", activeColor: "#FF3333" },
  { key: "BB", label: "BB", activeColor: "#00C8FF" },
  { key: "RSI", label: "RSI", activeColor: "#B366FF" },
  { key: "MACD", label: "MACD", activeColor: "#00C8FF" },
];

function defaultOverlays(isGpo: boolean): Record<OverlayKey, boolean> {
  return {
    VWAP: isGpo,
    STD1: isGpo,
    STD2: isGpo,
    PM: isGpo,
    PD: isGpo,
    ORB: isGpo,
    EMA9: isGpo,
    EMA20: isGpo,
    SMA50: false,
    SMA200: false,
    BB: false,
    RSI: false,
    MACD: false,
  };
}

function toEpochSec(ts: number): number {
  return ts > 1e12 ? Math.floor(ts / 1000) : Math.floor(ts);
}

function isSubMinuteTf(tf: Timeframe): boolean {
  return tf === "1s" || tf === "5s" || tf === "15s";
}

function buildBarsFromTrades(trades: TradePrint[], tfSec: number): OhlcvBar[] {
  if (!trades.length) return [];
  const sorted = [...trades].sort((a, b) => a.ts - b.ts);
  const bars: OhlcvBar[] = [];

  for (const t of sorted) {
    if (!Number.isFinite(t.price) || t.price <= 0) continue;
    const rawSec = Math.floor(toEpochSec(t.ts) / tfSec) * tfSec;
    const chartTime = toEtChartTime(rawSec) as UTCTimestamp;
    const size = Number.isFinite(t.size) ? Math.max(0, t.size) : 0;
    const last = bars[bars.length - 1];

    if (!last) {
      bars.push({
        time: chartTime,
        rawSec,
        open: t.price,
        high: t.price,
        low: t.price,
        close: t.price,
        volume: size,
      });
    } else if (chartTime === last.time) {
      last.high = Math.max(last.high, t.price);
      last.low = Math.min(last.low, t.price);
      last.close = t.price;
      last.volume += size;
    } else if (chartTime > last.time) {
      bars.push({
        time: chartTime,
        rawSec,
        open: t.price,
        high: t.price,
        low: t.price,
        close: t.price,
        volume: size,
      });
    }
  }
  return bars;
}

function computeClientIndicators(bars: OhlcvBar[]): IndicatorPayload {
  const n = bars.length;
  const times = bars.map((b) => b.rawSec);
  if (n === 0) {
    return {
      times: [],
      vwap: [],
      upper1: [],
      lower1: [],
      upper2: [],
      lower2: [],
      ema9: [],
      ema20: [],
      sma50: [],
      sma200: [],
      bb_upper: [],
      bb_mid: [],
      bb_lower: [],
      rsi14: [],
      macd: [],
      macd_signal: [],
      macd_hist: [],
    };
  }

  const closes = bars.map((b) => b.close);

  const calcEma = (vals: number[], period: number): (number | null)[] => {
    const out: (number | null)[] = new Array(vals.length).fill(null);
    const k = 2 / (period + 1);
    let prev = vals[0];
    out[0] = prev;
    for (let i = 1; i < vals.length; i++) {
      prev = vals[i] * k + prev * (1 - k);
      out[i] = prev;
    }
    return out;
  };

  const calcSma = (vals: number[], period: number): (number | null)[] => {
    const out: (number | null)[] = new Array(vals.length).fill(null);
    let sum = 0;
    for (let i = 0; i < vals.length; i++) {
      sum += vals[i];
      if (i >= period) sum -= vals[i - period];
      if (i >= period - 1) out[i] = sum / period;
    }
    return out;
  };

  // VWAP + bands
  const vwap: (number | null)[] = new Array(n).fill(null);
  const upper1: (number | null)[] = new Array(n).fill(null);
  const lower1: (number | null)[] = new Array(n).fill(null);
  const upper2: (number | null)[] = new Array(n).fill(null);
  const lower2: (number | null)[] = new Array(n).fill(null);
  let cumVol = 0;
  let cumPv = 0;
  let cumPv2 = 0;
  for (let i = 0; i < n; i++) {
    const b = bars[i];
    const typ = (b.high + b.low + b.close) / 3;
    const v = Math.max(0, b.volume);
    cumVol += v;
    cumPv += typ * v;
    cumPv2 += typ * typ * v;
    if (cumVol > 0) {
      const vw = cumPv / cumVol;
      const variance = Math.max(0, cumPv2 / cumVol - vw * vw);
      const sd = Math.sqrt(variance);
      vwap[i] = vw;
      upper1[i] = vw + sd;
      lower1[i] = vw - sd;
      upper2[i] = vw + 2 * sd;
      lower2[i] = vw - 2 * sd;
    }
  }

  // Bollinger 20, 2
  const bb_mid = calcSma(closes, 20);
  const bb_upper: (number | null)[] = new Array(n).fill(null);
  const bb_lower: (number | null)[] = new Array(n).fill(null);
  for (let i = 19; i < n; i++) {
    const mean = bb_mid[i]!;
    let sq = 0;
    for (let j = i - 19; j <= i; j++) {
      const d = closes[j] - mean;
      sq += d * d;
    }
    const sd = Math.sqrt(sq / 20);
    bb_upper[i] = mean + 2 * sd;
    bb_lower[i] = mean - 2 * sd;
  }

  // RSI 14
  const rsi14: (number | null)[] = new Array(n).fill(null);
  if (n > 14) {
    let avgGain = 0;
    let avgLoss = 0;
    for (let i = 1; i <= 14; i++) {
      const diff = closes[i] - closes[i - 1];
      if (diff >= 0) avgGain += diff;
      else avgLoss += -diff;
    }
    avgGain /= 14;
    avgLoss /= 14;
    rsi14[14] = avgLoss === 0 ? (avgGain > 0 ? 100 : 50) : 100 - 100 / (1 + avgGain / avgLoss);
    for (let i = 15; i < n; i++) {
      const diff = closes[i] - closes[i - 1];
      const g = diff > 0 ? diff : 0;
      const l = diff < 0 ? -diff : 0;
      avgGain = (avgGain * 13 + g) / 14;
      avgLoss = (avgLoss * 13 + l) / 14;
      rsi14[i] = avgLoss === 0 ? (avgGain > 0 ? 100 : 50) : 100 - 100 / (1 + avgGain / avgLoss);
    }
  }

  // MACD 12, 26, 9
  const ema12 = calcEma(closes, 12);
  const ema26 = calcEma(closes, 26);
  const macdRaw = closes.map((_, i) => (ema12[i] ?? 0) - (ema26[i] ?? 0));
  const macdSig = calcEma(macdRaw, 9);
  const macdHist = macdRaw.map((m, i) => m - (macdSig[i] ?? 0));

  return {
    times,
    vwap,
    upper1,
    lower1,
    upper2,
    lower2,
    ema9: calcEma(closes, 9),
    ema20: calcEma(closes, 20),
    sma50: calcSma(closes, 50),
    sma200: calcSma(closes, 200),
    bb_upper,
    bb_mid,
    bb_lower,
    rsi14,
    macd: macdRaw,
    macd_signal: macdSig,
    macd_hist: macdHist,
  };
}

function toLineSeriesData(times: UTCTimestamp[], vals?: (number | null)[]): LineData[] {
  if (!vals || vals.length === 0) return [];
  const out: LineData[] = [];
  const len = Math.min(times.length, vals.length);
  for (let i = 0; i < len; i++) {
    const v = vals[i];
    if (v !== null && v !== undefined && Number.isFinite(v)) {
      out.push({ time: times[i], value: v });
    }
  }
  return out;
}

function computeVolumeHistogram(bars: OhlcvBar[]): { data: HistogramData[]; surgeFlags: boolean[] } {
  const data: HistogramData[] = [];
  const surgeFlags: boolean[] = [];
  let rollingSum = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const windowLen = Math.min(i, 20);
    const avg20 = windowLen > 0 ? rollingSum / windowLen : 0;
    const isSurge = avg20 > 0 && b.volume >= 2.0 * avg20;
    surgeFlags.push(isSurge);
    const up = b.close >= b.open;
    data.push({
      time: b.time,
      value: b.volume,
      color: isSurge
        ? up
          ? "#00FF66"
          : "#FF3333"
        : up
        ? "rgba(0, 255, 102, 0.28)"
        : "rgba(255, 51, 51, 0.28)",
    });
    rollingSum += b.volume;
    if (i >= 20) {
      rollingSum -= bars[i - 20].volume;
    }
  }
  return { data, surgeFlags };
}

type MainSeriesAny = ISeriesApi<"Candlestick"> | ISeriesApi<"Bar"> | ISeriesApi<"Area">;

const ScalpChart: React.FC<FunctionComponentProps> = ({ symbol, panel }) => {
  useSymbolSubscription([symbol]);

  const isGpo = panel.fn === "GPO";
  const [timeframe, setTimeframe] = useState<Timeframe>("1m");
  const [chartStyle, setChartStyle] = useState<ChartStyle>("CANDLE");
  const [overlays, setOverlays] = useState<Record<OverlayKey, boolean>>(() => defaultOverlays(isGpo));
  const [loading, setLoading] = useState<boolean>(false);
  const [waitingForTicks, setWaitingForTicks] = useState<boolean>(false);
  const [levelsState, setLevelsState] = useState<KeyLevelsPayload | null>(null);
  const [hud, setHud] = useState<OhlcvHud>({
    open: null,
    high: null,
    low: null,
    close: null,
    volume: null,
    vwap: null,
    isVolSurge: false,
  });

  const quote = useTradingStore((s) => s.quotes[symbol]);
  const position = useTradingStore((s) =>
    s.portfolio.positions.find((p) => p.symbol === symbol && p.qty !== 0)
  );
  const fills = useTradingStore((s) => s.portfolio.fills);
  const tradePlan = useTradingStore((s) =>
    s.tradePlan && s.tradePlan.symbol === symbol ? s.tradePlan : null
  );
  const setTradePlan = useTradingStore((s) => s.setTradePlan);

  const mainContainerRef = useRef<HTMLDivElement | null>(null);
  const oscContainerRef = useRef<HTMLDivElement | null>(null);

  const mainChartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<MainSeriesAny | null>(null);
  const volSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const overlaySeriesRef = useRef<Record<string, ISeriesApi<"Line">>>({});
  const priceLinesRef = useRef<IPriceLine[]>([]);

  const oscChartRef = useRef<IChartApi | null>(null);
  const oscSeriesRef = useRef<{
    rsi?: ISeriesApi<"Line">;
    macd?: ISeriesApi<"Line">;
    macdSig?: ISeriesApi<"Line">;
    macdHist?: ISeriesApi<"Histogram">;
    rsiLines: IPriceLine[];
  }>({ rsiLines: [] });

  const barsRef = useRef<OhlcvBar[]>([]);
  const timeToVwapRef = useRef<Map<number, number>>(new Map());
  const timeToSurgeRef = useRef<Map<number, boolean>>(new Map());
  const latestVwapRef = useRef<number | null>(null);
  const indicatorsRef = useRef<IndicatorPayload | null>(null);
  const levelsRef = useRef<KeyLevelsPayload | null>(null);
  const positionRef = useRef<PaperPosition | undefined>(position);
  const tradePlanRef = useRef<NtsTradePlan | null>(tradePlan);
  const fillsRef = useRef<PaperFill[]>(fills);
  const timeframeRef = useRef<Timeframe>(timeframe);
  const chartStyleRef = useRef<ChartStyle>(chartStyle);
  const overlaysRef = useRef<Record<OverlayKey, boolean>>(overlays);
  const isSyncingRangeRef = useRef<boolean>(false);
  const isLoadingRef = useRef<boolean>(false);
  const lastProcessedTradeTsRef = useRef<number>(0);

  positionRef.current = position;
  tradePlanRef.current = tradePlan;
  fillsRef.current = fills;
  timeframeRef.current = timeframe;
  chartStyleRef.current = chartStyle;
  overlaysRef.current = overlays;

  // Reset overlay defaults when switching between GP and GPO
  const prevFnRef = useRef<string>(panel.fn);
  useEffect(() => {
    if (prevFnRef.current !== panel.fn) {
      prevFnRef.current = panel.fn;
      setOverlays(defaultOverlays(panel.fn === "GPO"));
    }
  }, [panel.fn]);

  const showOsc = overlays.RSI || overlays.MACD;

  const toggleOverlay = (key: OverlayKey) => {
    setOverlays((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const clearPriceLines = useCallback(() => {
    const series = mainSeriesRef.current;
    if (!series) {
      priceLinesRef.current = [];
      return;
    }
    for (const pl of priceLinesRef.current) {
      try {
        series.removePriceLine(pl);
      } catch {}
    }
    priceLinesRef.current = [];
  }, []);

  const syncPriceLines = useCallback(() => {
    clearPriceLines();
    const series = mainSeriesRef.current;
    if (!series) return;

    const lv = levelsRef.current;
    const ov = overlaysRef.current;
    const nextLines: IPriceLine[] = [];

    const addLine = (price: number | null | undefined, title: string, color: string, lineStyle: LineStyle, lineWidth: 1 | 2 | 3 | 4 = 1) => {
      if (price === null || price === undefined || !Number.isFinite(price) || price <= 0) return;
      nextLines.push(
        series.createPriceLine({
          price,
          color,
          lineWidth,
          lineStyle,
          axisLabelVisible: true,
          title,
        })
      );
    };

    if (lv) {
      if (ov.PM) {
        addLine(lv.pmh, "PMH", "#FF9900", LineStyle.Dashed, 2);
        addLine(lv.pml, "PML", "#B87300", LineStyle.Dashed, 1);
      }
      if (ov.PD) {
        addLine(lv.pdh, "PDH", "#B366FF", LineStyle.Dashed, 1);
        addLine(lv.pdl, "PDL", "#9955DD", LineStyle.Dashed, 1);
        addLine(lv.pdc, "PDC", "#7A7A7A", LineStyle.Dashed, 1);
      }
      if (ov.ORB) {
        addLine(lv.orb5_high, "ORB 5m H", "#00FF66", LineStyle.Dashed, 1);
        addLine(lv.orb5_low, "ORB 5m L", "#FF5555", LineStyle.Dashed, 1);
      }
    }

    // Live NTS Trade Plan lines plotted from Monitor 2 EMSX [PLOT ON CHART]
    const plan = tradePlanRef.current;
    if (plan && plan.symbol === symbol) {
      addLine(plan.entry, "PLAN ENTRY", "#FFFFFF", LineStyle.Solid, 2);
      addLine(plan.stop, "PLAN STOP", "#FF3333", LineStyle.Dashed, 2);
      addLine(plan.target, "PLAN TARGET", "#00FF66", LineStyle.Dashed, 2);
    }

    const pos = positionRef.current;
    if (pos && pos.qty !== 0) {
      const sideLabel = pos.qty > 0 ? "LONG" : "SHORT";
      addLine(pos.avgEntry, `ENTRY ${sideLabel} ${Math.abs(pos.qty)}`, "#FFFFFF", LineStyle.Solid, 2);
      addLine(pos.stopLoss, "STOP", "#FF3333", LineStyle.Dashed, 2);
      addLine(pos.takeProfit, "TARGET", "#00FF66", LineStyle.Dashed, 2);
    }

    priceLinesRef.current = nextLines;

    // Plot candle buy/sell execution markers from paper fills for this symbol
    try {
      const bars = barsRef.current;
      const symFills = (fillsRef.current || []).filter((f) => f.symbol === symbol);
      if (bars.length > 0 && symFills.length > 0) {
        const tfSec = TF_SECONDS[timeframeRef.current];
        const barTimeSet = new Set<number>(bars.map((b) => Number(b.time)));
        const markers: SeriesMarker<Time>[] = [];
        for (const f of symFills) {
          const bucketSec = Math.floor(toEpochSec(f.ts) / tfSec) * tfSec;
          const ct = Number(toEtChartTime(bucketSec));
          let matchedTime: number | null = barTimeSet.has(ct) ? ct : null;
          if (matchedTime === null) {
            // Snap to nearest bar within 2 intervals
            let best: number | null = null;
            let bestDist = tfSec * 2 + 1;
            for (const b of bars) {
              const d = Math.abs(Number(b.time) - ct);
              if (d <= bestDist) {
                bestDist = d;
                best = Number(b.time);
              }
            }
            matchedTime = best;
          }
          if (matchedTime !== null) {
            const isBuy = f.side === "BUY";
            markers.push({
              time: matchedTime as UTCTimestamp,
              position: isBuy ? "belowBar" : "aboveBar",
              color: isBuy ? "#00FF66" : "#FF3333",
              shape: isBuy ? "arrowUp" : "arrowDown",
              text: `${f.side} ${f.qty}@${fmtPrice(f.price)}`,
            });
          }
        }
        markers.sort((a, b) => Number(a.time) - Number(b.time));
        series.setMarkers(markers);
      } else {
        series.setMarkers([]);
      }
    } catch {}
  }, [clearPriceLines, symbol]);

  const setMainSeriesData = useCallback((series: MainSeriesAny, style: ChartStyle, bars: OhlcvBar[]) => {
    if (style === "CANDLE") {
      const data: CandlestickData[] = bars.map((b) => ({
        time: b.time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
      }));
      (series as ISeriesApi<"Candlestick">).setData(data);
    } else if (style === "BAR") {
      const data: BarData[] = bars.map((b) => ({
        time: b.time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
      }));
      (series as ISeriesApi<"Bar">).setData(data);
    } else {
      const data: AreaData[] = bars.map((b) => ({
        time: b.time,
        value: b.close,
      }));
      (series as ISeriesApi<"Area">).setData(data);
    }
  }, []);

  const updateMainSeriesBar = useCallback((series: MainSeriesAny, style: ChartStyle, bar: OhlcvBar) => {
    if (style === "CANDLE") {
      (series as ISeriesApi<"Candlestick">).update({
        time: bar.time,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
      });
    } else if (style === "BAR") {
      (series as ISeriesApi<"Bar">).update({
        time: bar.time,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
      });
    } else {
      (series as ISeriesApi<"Area">).update({
        time: bar.time,
        value: bar.close,
      });
    }
  }, []);

  const rebuildMainSeries = useCallback(
    (style: ChartStyle) => {
      const chart = mainChartRef.current;
      if (!chart) return;

      clearPriceLines();
      if (mainSeriesRef.current) {
        try {
          chart.removeSeries(mainSeriesRef.current);
        } catch {}
        mainSeriesRef.current = null;
      }

      const lastClose = barsRef.current[barsRef.current.length - 1]?.close ?? 10;
      const subDollar = lastClose > 0 && lastClose < 1;
      const priceFormat = subDollar
        ? { type: "price" as const, precision: 4, minMove: 0.0001 }
        : { type: "price" as const, precision: 2, minMove: 0.01 };

      let series: MainSeriesAny;
      if (style === "CANDLE") {
        series = chart.addCandlestickSeries({
          upColor: "#00FF66",
          downColor: "#FF3333",
          borderUpColor: "#00FF66",
          borderDownColor: "#FF3333",
          wickUpColor: "#00FF66",
          wickDownColor: "#FF3333",
          priceFormat,
        });
      } else if (style === "BAR") {
        series = chart.addBarSeries({
          upColor: "#00FF66",
          downColor: "#FF3333",
          thinBars: false,
          priceFormat,
        });
      } else {
        series = chart.addAreaSeries({
          lineColor: "#00C8FF",
          topColor: "rgba(0, 200, 255, 0.28)",
          bottomColor: "rgba(0, 200, 255, 0.0)",
          lineWidth: 2,
          priceFormat,
        });
      }

      mainSeriesRef.current = series;
      setMainSeriesData(series, style, barsRef.current);
      syncPriceLines();
    },
    [clearPriceLines, setMainSeriesData, syncPriceLines]
  );

  const renderOverlaysToMainChart = useCallback(() => {
    const chart = mainChartRef.current;
    if (!chart) return;

    // Remove existing overlay line series
    for (const s of Object.values(overlaySeriesRef.current)) {
      try {
        chart.removeSeries(s);
      } catch {}
    }
    overlaySeriesRef.current = {};

    const ind = indicatorsRef.current;
    const bars = barsRef.current;
    if (!ind || bars.length === 0) return;

    // Map raw epoch seconds -> chart ET timestamp using bars or toEtChartTime
    const timeMap = new Map<number, UTCTimestamp>();
    for (const b of bars) {
      timeMap.set(b.rawSec, b.time);
    }
    const indTimes: UTCTimestamp[] = [];
    const validIndices: number[] = [];
    let prevT = -1;
    for (let i = 0; i < ind.times.length; i++) {
      const raw = ind.times[i];
      const ct = (timeMap.get(raw) ?? toEtChartTime(raw)) as UTCTimestamp;
      if (ct > prevT) {
        indTimes.push(ct);
        validIndices.push(i);
        prevT = ct;
      }
    }

    const pick = (arr?: (number | null)[]) =>
      arr ? validIndices.map((idx) => (idx < arr.length ? arr[idx] : null)) : [];

    const addLine = (
      id: string,
      vals: (number | null)[] | undefined,
      color: string,
      lineWidth: 1 | 2 | 3 | 4 = 1,
      lineStyle: LineStyle = LineStyle.Solid,
      showBadge = false,
      title = ""
    ) => {
      const data = toLineSeriesData(indTimes, pick(vals));
      if (data.length === 0) return;
      const s = chart.addLineSeries({
        color,
        lineWidth,
        lineStyle,
        priceLineVisible: false,
        lastValueVisible: showBadge,
        title: showBadge ? title : "",
        crosshairMarkerVisible: false,
      });
      s.setData(data);
      overlaySeriesRef.current[id] = s;
    };

    // Index VWAP values by chartTime for HUD % VS VWAP readout
    const vwapMap = new Map<number, number>();
    const pickedVwap = pick(ind.vwap);
    let latestVw: number | null = null;
    for (let i = 0; i < indTimes.length; i++) {
      const val = pickedVwap[i];
      if (val !== null && val !== undefined && Number.isFinite(val)) {
        vwapMap.set(Number(indTimes[i]), val);
        latestVw = val;
      }
    }
    timeToVwapRef.current = vwapMap;
    latestVwapRef.current = latestVw;

    const ov = overlaysRef.current;
    if (ov.VWAP) addLine("vwap", ind.vwap, "#00C8FF", 2, LineStyle.Solid, true, "VWAP");
    if (ov.STD1) {
      addLine("u1", ind.upper1, "#00C8FF", 1, LineStyle.Dotted);
      addLine("l1", ind.lower1, "#00C8FF", 1, LineStyle.Dotted);
    }
    if (ov.STD2) {
      addLine("u2", ind.upper2, "#0088B8", 1, LineStyle.Dotted);
      addLine("l2", ind.lower2, "#0088B8", 1, LineStyle.Dotted);
    }
    if (ov.EMA9) addLine("ema9", ind.ema9, "#FF9900", 1, LineStyle.Solid);
    if (ov.EMA20) addLine("ema20", ind.ema20, "#B366FF", 1, LineStyle.Solid);
    if (ov.SMA50) addLine("sma50", ind.sma50, "#FFFFFF", 1, LineStyle.Solid);
    if (ov.SMA200) addLine("sma200", ind.sma200, "#FF3333", 1, LineStyle.Solid);
    if (ov.BB) {
      addLine("bbu", ind.bb_upper, "#00C8FF", 1, LineStyle.Dashed);
      addLine("bbm", ind.bb_mid, "#7A7A7A", 1, LineStyle.Dotted);
      addLine("bbl", ind.bb_lower, "#00C8FF", 1, LineStyle.Dashed);
    }
  }, []);

  const renderOscillatorData = useCallback(() => {
    const oscChart = oscChartRef.current;
    if (!oscChart) return;

    // Clear existing osc series
    const cur = oscSeriesRef.current;
    for (const pl of cur.rsiLines) {
      try {
        cur.rsi?.removePriceLine(pl);
      } catch {}
    }
    for (const s of [cur.rsi, cur.macd, cur.macdSig, cur.macdHist]) {
      if (s) {
        try {
          oscChart.removeSeries(s);
        } catch {}
      }
    }
    oscSeriesRef.current = { rsiLines: [] };

    const ind = indicatorsRef.current;
    const bars = barsRef.current;
    if (!ind || bars.length === 0) return;

    const timeMap = new Map<number, UTCTimestamp>();
    for (const b of bars) timeMap.set(b.rawSec, b.time);

    const indTimes: UTCTimestamp[] = [];
    const validIndices: number[] = [];
    let prevT = -1;
    for (let i = 0; i < ind.times.length; i++) {
      const raw = ind.times[i];
      const ct = (timeMap.get(raw) ?? toEtChartTime(raw)) as UTCTimestamp;
      if (ct > prevT) {
        indTimes.push(ct);
        validIndices.push(i);
        prevT = ct;
      }
    }
    const pick = (arr?: (number | null)[]) =>
      arr ? validIndices.map((idx) => (idx < arr.length ? arr[idx] : null)) : [];

    const ov = overlaysRef.current;
    if (ov.MACD) {
      const histVals = pick(ind.macd_hist);
      const histData: HistogramData[] = [];
      for (let i = 0; i < indTimes.length; i++) {
        const v = histVals[i];
        if (v !== null && v !== undefined && Number.isFinite(v)) {
          histData.push({
            time: indTimes[i],
            value: v,
            color: v >= 0 ? "rgba(0, 255, 102, 0.55)" : "rgba(255, 51, 51, 0.55)",
          });
        }
      }
      const histSeries = oscChart.addHistogramSeries({
        priceScaleId: "right",
        priceLineVisible: false,
        lastValueVisible: false,
      });
      histSeries.setData(histData);

      const macdLine = oscChart.addLineSeries({
        color: "#00C8FF",
        lineWidth: 1,
        priceScaleId: "right",
        priceLineVisible: false,
        lastValueVisible: true,
      });
      macdLine.setData(toLineSeriesData(indTimes, pick(ind.macd)));

      const sigLine = oscChart.addLineSeries({
        color: "#FF9900",
        lineWidth: 1,
        priceScaleId: "right",
        priceLineVisible: false,
        lastValueVisible: false,
      });
      sigLine.setData(toLineSeriesData(indTimes, pick(ind.macd_signal)));

      oscSeriesRef.current.macdHist = histSeries;
      oscSeriesRef.current.macd = macdLine;
      oscSeriesRef.current.macdSig = sigLine;
    }

    if (ov.RSI) {
      const priceScaleId = ov.MACD ? "left" : "right";
      if (ov.MACD) {
        oscChart.priceScale("left").applyOptions({ visible: true, borderColor: "#262626" });
      }
      const rsiSeries = oscChart.addLineSeries({
        color: "#B366FF",
        lineWidth: 2,
        priceScaleId,
        priceLineVisible: false,
        lastValueVisible: true,
      });
      rsiSeries.setData(toLineSeriesData(indTimes, pick(ind.rsi14)));
      const l70 = rsiSeries.createPriceLine({
        price: 70,
        color: "#FF3333",
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: "70",
      });
      const l30 = rsiSeries.createPriceLine({
        price: 30,
        color: "#00FF66",
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: "30",
      });
      oscSeriesRef.current.rsi = rsiSeries;
      oscSeriesRef.current.rsiLines = [l70, l30];
    }

    const lr = mainChartRef.current?.timeScale().getVisibleLogicalRange();
    if (lr) {
      isSyncingRangeRef.current = true;
      try {
        oscChart.timeScale().setVisibleLogicalRange(lr);
      } finally {
        isSyncingRangeRef.current = false;
      }
    }
  }, []);

  const renderAllToCharts = useCallback(() => {
    const bars = barsRef.current;
    const mainSeries = mainSeriesRef.current;
    const volSeries = volSeriesRef.current;

    if (mainSeries) {
      setMainSeriesData(mainSeries, chartStyleRef.current, bars);
    }
    if (volSeries) {
      const { data: volData, surgeFlags } = computeVolumeHistogram(bars);
      const surgeMap = new Map<number, boolean>();
      for (let i = 0; i < bars.length; i++) {
        surgeMap.set(Number(bars[i].time), surgeFlags[i]);
      }
      timeToSurgeRef.current = surgeMap;
      volSeries.setData(volData);
    }

    renderOverlaysToMainChart();
    syncPriceLines();
    renderOscillatorData();

    const last = bars[bars.length - 1];
    if (last) {
      setHud({
        open: last.open,
        high: last.high,
        low: last.low,
        close: last.close,
        volume: last.volume,
        vwap: timeToVwapRef.current.get(Number(last.time)) ?? latestVwapRef.current,
        isVolSurge: timeToSurgeRef.current.get(Number(last.time)) ?? false,
      });
    } else {
      setHud({ open: null, high: null, low: null, close: null, volume: null, vwap: null, isVolSurge: false });
    }

    if (bars.length > 0) {
      mainChartRef.current?.timeScale().fitContent();
    }
  }, [renderOscillatorData, renderOverlaysToMainChart, setMainSeriesData, syncPriceLines]);

  // Initialize main chart once
  useEffect(() => {
    const el = mainContainerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: "#000000" },
        textColor: "#9A9A9A",
        fontFamily: '"IBM Plex Mono", "Source Code Pro", ui-monospace, monospace',
        fontSize: 10,
      },
      grid: {
        vertLines: { color: "#141414" },
        horzLines: { color: "#141414" },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "#444444", width: 1, style: LineStyle.Dashed },
        horzLine: { color: "#444444", width: 1, style: LineStyle.Dashed },
      },
      rightPriceScale: {
        borderColor: "#262626",
        scaleMargins: { top: 0.08, bottom: 0.22 },
      },
      timeScale: {
        borderColor: "#262626",
        timeVisible: true,
        secondsVisible: isSubMinuteTf(timeframeRef.current),
        rightOffset: 6,
      },
    });

    const volSeries = chart.addHistogramSeries({
      priceFormat: { type: "volume" },
      priceScaleId: "",
      priceLineVisible: false,
      lastValueVisible: false,
    });
    chart.priceScale("").applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
    });

    mainChartRef.current = chart;
    volSeriesRef.current = volSeries;
    rebuildMainSeries(chartStyleRef.current);

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !mainSeriesRef.current) {
        const last = barsRef.current[barsRef.current.length - 1];
        if (last) {
          setHud({
            open: last.open,
            high: last.high,
            low: last.low,
            close: last.close,
            volume: last.volume,
            vwap: timeToVwapRef.current.get(Number(last.time)) ?? latestVwapRef.current,
            isVolSurge: timeToSurgeRef.current.get(Number(last.time)) ?? false,
          });
        }
        return;
      }
      const bar = barsRef.current.find((b) => b.time === param.time);
      if (bar) {
        setHud({
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
          vwap: timeToVwapRef.current.get(Number(bar.time)) ?? latestVwapRef.current,
          isVolSurge: timeToSurgeRef.current.get(Number(bar.time)) ?? false,
        });
      }
    });

    const mainRangeHandler = (range: LogicalRange | null) => {
      if (isSyncingRangeRef.current || !range || !oscChartRef.current) return;
      isSyncingRangeRef.current = true;
      try {
        oscChartRef.current.timeScale().setVisibleLogicalRange(range);
      } finally {
        isSyncingRangeRef.current = false;
      }
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(mainRangeHandler);

    let rafId = 0;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => {
          const w = Math.floor(rect.width);
          const h = Math.floor(rect.height);
          chart.resize(w, h);
          chart.applyOptions({ width: w, height: h });
        });
      }
    });
    ro.observe(el);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(mainRangeHandler);
      clearPriceLines();
      chart.remove();
      mainChartRef.current = null;
      mainSeriesRef.current = null;
      volSeriesRef.current = null;
      overlaySeriesRef.current = {};
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Manage oscillator chart when RSI or MACD is toggled
  useEffect(() => {
    const el = oscContainerRef.current;
    if (!showOsc || !el) {
      if (oscChartRef.current) {
        oscChartRef.current.remove();
        oscChartRef.current = null;
        oscSeriesRef.current = { rsiLines: [] };
      }
      return;
    }

    const oscChart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: "#000000" },
        textColor: "#9A9A9A",
        fontFamily: '"IBM Plex Mono", "Source Code Pro", ui-monospace, monospace',
        fontSize: 10,
      },
      grid: {
        vertLines: { color: "#141414" },
        horzLines: { color: "#141414" },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "#444444", width: 1, style: LineStyle.Dashed },
        horzLine: { color: "#444444", width: 1, style: LineStyle.Dashed },
      },
      rightPriceScale: { borderColor: "#262626" },
      timeScale: {
        borderColor: "#262626",
        timeVisible: true,
        secondsVisible: isSubMinuteTf(timeframeRef.current),
        rightOffset: 6,
      },
    });

    oscChartRef.current = oscChart;
    renderOscillatorData();

    const oscRangeHandler = (range: LogicalRange | null) => {
      if (isSyncingRangeRef.current || !range || !mainChartRef.current) return;
      isSyncingRangeRef.current = true;
      try {
        mainChartRef.current.timeScale().setVisibleLogicalRange(range);
      } finally {
        isSyncingRangeRef.current = false;
      }
    };
    oscChart.timeScale().subscribeVisibleLogicalRangeChange(oscRangeHandler);

    let oscRafId = 0;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        if (oscRafId) cancelAnimationFrame(oscRafId);
        oscRafId = requestAnimationFrame(() => {
          const w = Math.floor(rect.width);
          const h = Math.floor(rect.height);
          oscChart.resize(w, h);
          oscChart.applyOptions({ width: w, height: h });
        });
      }
    });
    ro.observe(el);

    return () => {
      if (oscRafId) cancelAnimationFrame(oscRafId);
      ro.disconnect();
      oscChart.timeScale().unsubscribeVisibleLogicalRangeChange(oscRangeHandler);
      oscChart.remove();
      oscChartRef.current = null;
      oscSeriesRef.current = { rsiLines: [] };
    };
  }, [showOsc, renderOscillatorData]);

  // Swap main series when chartStyle changes
  useEffect(() => {
    rebuildMainSeries(chartStyle);
  }, [chartStyle, rebuildMainSeries]);

  // Re-render overlays / price lines / oscillator series when toggles, tradePlan, fills, or position change
  useEffect(() => {
    renderOverlaysToMainChart();
    syncPriceLines();
    renderOscillatorData();
  }, [overlays, position, tradePlan, fills, renderOverlaysToMainChart, syncPriceLines, renderOscillatorData]);

  // Update timeScale seconds visibility when timeframe changes
  useEffect(() => {
    const secVis = isSubMinuteTf(timeframe);
    mainChartRef.current?.timeScale().applyOptions({ secondsVisible: secVis });
    oscChartRef.current?.timeScale().applyOptions({ secondsVisible: secVis });
  }, [timeframe]);

  // Fetch data when symbol or timeframe changes
  useEffect(() => {
    let cancelled = false;
    isLoadingRef.current = true;
    barsRef.current = [];
    indicatorsRef.current = null;
    levelsRef.current = null;
    lastProcessedTradeTsRef.current = 0;
    try {
      clearPriceLines();
      mainSeriesRef.current?.setData([]);
      mainSeriesRef.current?.setMarkers([]);
      volSeriesRef.current?.setData([]);
    } catch {}

    const load = async () => {
      setLoading(true);
      try {
        if (isSubMinuteTf(timeframe)) {
          setWaitingForTicks(false);
          const [ticksRes, lvRes] = await Promise.all([
            apiGet<{ trades: TradePrint[] }>(`/api/ticks/${encodeURIComponent(symbol)}?limit=500`).catch(() => ({
              trades: [],
            })),
            apiGet<KeyLevelsPayload>(`/api/levels/${encodeURIComponent(symbol)}`).catch(() => null),
          ]);
          if (cancelled) return;

          const storeTrades = useTradingStore.getState().trades[symbol] || [];
          const restTrades = ticksRes.trades || [];
          const mergedMap = new Map<string, TradePrint>();
          for (const t of [...restTrades, ...storeTrades]) {
            mergedMap.set(`${t.ts}-${t.price}-${t.size}-${t.exchange}`, t);
          }
          const merged = Array.from(mergedMap.values());
          const tfSec = TF_SECONDS[timeframe];
          const bars = buildBarsFromTrades(merged, tfSec);
          if (merged.length > 0) {
            lastProcessedTradeTsRef.current = Math.max(...merged.map((t) => t.ts));
          }

          barsRef.current = bars;
          indicatorsRef.current = computeClientIndicators(bars);
          levelsRef.current = lvRes;
          setLevelsState(lvRes);
          setWaitingForTicks(bars.length === 0);
          renderAllToCharts();
        } else {
          setWaitingForTicks(false);
          const [histRes, indRes, lvRes] = await Promise.all([
            apiGet<{ bars: Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }> }>(
              `/api/history/${encodeURIComponent(symbol)}?interval=${encodeURIComponent(timeframe)}&prepost=true`
            ).catch(() => ({ bars: [] })),
            apiGet<IndicatorPayload>(
              `/api/indicators/${encodeURIComponent(symbol)}?interval=${encodeURIComponent(timeframe)}`
            ).catch(() => null),
            apiGet<KeyLevelsPayload>(`/api/levels/${encodeURIComponent(symbol)}`).catch(() => null),
          ]);
          if (cancelled) return;

          const rawBars = (histRes.bars || []).slice().sort((a, b) => a.time - b.time);
          const cleanBars: OhlcvBar[] = [];
          for (const b of rawBars) {
            if (!Number.isFinite(b.close)) continue;
            const ct = toEtChartTime(b.time) as UTCTimestamp;
            const o = Number.isFinite(b.open) ? b.open : b.close;
            const h = Number.isFinite(b.high) ? b.high : b.close;
            const l = Number.isFinite(b.low) ? b.low : b.close;
            const v = Number.isFinite(b.volume) ? Math.max(0, b.volume) : 0;
            const last = cleanBars[cleanBars.length - 1];
            if (!last) {
              cleanBars.push({ time: ct, rawSec: b.time, open: o, high: h, low: l, close: b.close, volume: v });
            } else if (ct === last.time) {
              last.high = Math.max(last.high, h);
              last.low = Math.min(last.low, l);
              last.close = b.close;
              last.volume += v;
            } else if (ct > last.time) {
              cleanBars.push({ time: ct, rawSec: b.time, open: o, high: h, low: l, close: b.close, volume: v });
            }
          }

          barsRef.current = cleanBars;
          indicatorsRef.current = indRes;
          levelsRef.current = lvRes;
          setLevelsState(lvRes);
          // Rebuild main series so price precision adapts if sub-$1 stock
          rebuildMainSeries(chartStyleRef.current);
          renderAllToCharts();
        }
      } finally {
        if (!cancelled) {
          isLoadingRef.current = false;
          setLoading(false);
        }
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [symbol, timeframe, rebuildMainSeries, renderAllToCharts]);

  // Live real-time tick & trade updates via Zustand subscribe (no full React chart re-renders)
  useEffect(() => {
    let prevQuote = useTradingStore.getState().quotes[symbol];
    let prevTrades = useTradingStore.getState().trades[symbol];

    const applyBarUpdate = (price: number, tsRaw: number, volumeDelta: number) => {
      if (isLoadingRef.current || !Number.isFinite(price) || price <= 0) return;
      const series = mainSeriesRef.current;
      const volSeries = volSeriesRef.current;
      if (!series) return;

      const tf = timeframeRef.current;
      const tfSec = TF_SECONDS[tf];
      const bucketSec = Math.floor(toEpochSec(tsRaw) / tfSec) * tfSec;
      const nextTime = toEtChartTime(bucketSec) as UTCTimestamp;

      const bars = barsRef.current;
      const lastBar = bars[bars.length - 1];
      const lastBarTime = lastBar ? lastBar.time : -1;

      // Strict lightweight-charts v4 out-of-order guard
      if (lastBar && nextTime < lastBarTime) {
        return;
      }

      let updatedBar: OhlcvBar;
      if (lastBar && nextTime === lastBarTime) {
        lastBar.high = Math.max(lastBar.high, price);
        lastBar.low = Math.min(lastBar.low, price);
        lastBar.close = price;
        lastBar.volume += volumeDelta;
        updatedBar = lastBar;
      } else {
        updatedBar = {
          time: nextTime,
          rawSec: bucketSec,
          open: price,
          high: price,
          low: price,
          close: price,
          volume: volumeDelta,
        };
        bars.push(updatedBar);
      }

      updateMainSeriesBar(series, chartStyleRef.current, updatedBar);
      let isSurge = false;
      if (volSeries) {
        const prevSlice = bars.slice(Math.max(0, bars.length - 21), Math.max(0, bars.length - 1));
        const avg20 =
          prevSlice.length > 0 ? prevSlice.reduce((acc, b) => acc + b.volume, 0) / prevSlice.length : 0;
        isSurge = avg20 > 0 && updatedBar.volume >= 2.0 * avg20;
        timeToSurgeRef.current.set(Number(updatedBar.time), isSurge);
        const up = updatedBar.close >= updatedBar.open;
        volSeries.update({
          time: updatedBar.time,
          value: updatedBar.volume,
          color: isSurge
            ? up
              ? "#00FF66"
              : "#FF3333"
            : up
            ? "rgba(0, 255, 102, 0.28)"
            : "rgba(255, 51, 51, 0.28)",
        });
      }
      setHud({
        open: updatedBar.open,
        high: updatedBar.high,
        low: updatedBar.low,
        close: updatedBar.close,
        volume: updatedBar.volume,
        vwap: timeToVwapRef.current.get(Number(updatedBar.time)) ?? latestVwapRef.current,
        isVolSurge: isSurge,
      });
    };

    const unsub = useTradingStore.subscribe((state) => {
      const q = state.quotes[symbol];
      const tr = state.trades[symbol];
      const quoteChanged = q !== prevQuote;
      const tradesChanged = tr !== prevTrades;
      if (!quoteChanged && !tradesChanged) return;

      prevQuote = q;
      prevTrades = tr;

      const subMin = isSubMinuteTf(timeframeRef.current);

      if (tradesChanged && tr && tr.length > 0) {
        // Store keeps newest-first; apply any fresh trades in chronological order
        const fresh = tr.filter((item) => item.ts > lastProcessedTradeTsRef.current);
        if (fresh.length > 0) {
          fresh.sort((a, b) => a.ts - b.ts);
          for (const t of fresh) {
            applyBarUpdate(t.price, t.ts, Math.max(0, t.size || 0));
            if (t.ts > lastProcessedTradeTsRef.current) {
              lastProcessedTradeTsRef.current = t.ts;
            }
          }
          if (subMin && barsRef.current.length > 0) {
            setWaitingForTicks(false);
          }
          return;
        }
      }

      if (quoteChanged && q && q.price && q.ts) {
        // For sub-minute tick charts, only update from live quote if we already have ticks
        if (subMin && barsRef.current.length === 0) return;
        applyBarUpdate(q.price, q.ts, 0);
      }
    });

    return () => unsub();
  }, [symbol, updateMainSeriesBar]);

  const activeOverlaysCount = useMemo(
    () => Object.values(overlays).filter(Boolean).length,
    [overlays]
  );

  const changeColor =
    (quote?.change ?? 0) > 0
      ? "text-[#00FF66]"
      : (quote?.change ?? 0) < 0
      ? "text-[#FF3333]"
      : "text-white";

  const refPrice = hud.close ?? quote?.price ?? null;
  const effVwap = hud.vwap ?? latestVwapRef.current;
  const pctVsVwap =
    refPrice != null && effVwap != null && effVwap > 0 ? ((refPrice - effVwap) / effVwap) * 100 : null;
  const pmhVal = levelsState?.pmh ?? null;
  const pctToPmh =
    refPrice != null && pmhVal != null && pmhVal > 0 ? ((refPrice - pmhVal) / pmhVal) * 100 : null;

  return (
    <div className="w-full h-full flex flex-col bg-black text-white select-none overflow-hidden">
      {/* Top Toolbar: Timeframes + Styles + Key Level Quick Legend */}
      <div className="flex flex-wrap items-center justify-between gap-1 px-1.5 py-1 bg-[#0A0A0A] border-b border-[#262626] shrink-0">
        <div className="flex items-center gap-0.5 flex-wrap">
          {TIMEFRAMES.map((tf) => {
            const active = timeframe === tf;
            return (
              <button
                key={tf}
                onClick={() => setTimeframe(tf)}
                className={`px-1.5 py-0.5 text-[10px] font-bold border ${
                  active
                    ? "bg-[#FF9900] text-black border-[#FF9900]"
                    : "bg-[#121212] text-[#A3A3A3] border-[#262626] hover:text-white hover:border-[#555555]"
                }`}
              >
                {tf}
              </button>
            );
          })}
          <span className="mx-1 h-3 w-px bg-[#262626]" />
          {STYLES.map((st) => {
            const active = chartStyle === st;
            return (
              <button
                key={st}
                onClick={() => setChartStyle(st)}
                className={`px-1.5 py-0.5 text-[10px] font-bold border ${
                  active
                    ? "bg-[#00C8FF] text-black border-[#00C8FF]"
                    : "bg-[#121212] text-[#A3A3A3] border-[#262626] hover:text-white"
                }`}
              >
                {st}
              </button>
            );
          })}
        </div>

        {/* Key Levels Quick Badges */}
        <div className="flex items-center gap-1.5 font-mono text-[10px] tabular-nums">
          {effVwap != null && (
            <span className="px-1 bg-[#061820] border border-[#00C8FF] text-[#00C8FF]">
              VWAP {fmtPrice(effVwap)}
            </span>
          )}
          {pmhVal != null && (
            <span className="px-1 bg-[#1A1000] border border-[#FF9900] text-[#FF9900]">
              PMH {fmtPrice(pmhVal)}
            </span>
          )}
          {levelsState?.pdh != null && (
            <span className="hidden md:inline px-1 bg-[#140A20] border border-[#B366FF] text-[#B366FF]">
              PDH {fmtPrice(levelsState.pdh)}
            </span>
          )}
          {tradePlan && (
            <button
              type="button"
              onClick={() => setTradePlan(null)}
              title="Clear plotted NTS trade plan lines"
              className="px-1 bg-[#121212] border border-white text-white hover:border-[#FF3333] hover:text-[#FF3333] font-bold"
            >
              CLEAR PLAN ×
            </button>
          )}
        </div>
      </div>

      {/* Overlay Toggles Bar */}
      <div className="flex items-center gap-1 px-1.5 py-0.5 bg-[#0A0A0A] border-b border-[#262626] overflow-x-auto shrink-0">
        <span className="text-[9px] text-[#7A7A7A] font-bold mr-0.5 shrink-0">
          NTS LEVELS ({activeOverlaysCount})
        </span>
        {OVERLAY_META.map(({ key, label, activeColor }) => {
          const on = overlays[key];
          return (
            <button
              key={key}
              onClick={() => toggleOverlay(key)}
              style={on ? { borderColor: activeColor, color: activeColor } : undefined}
              className={`px-1.5 py-0.5 text-[9px] font-bold border shrink-0 ${
                on
                  ? "bg-[#121212]"
                  : "bg-black text-[#666666] border-[#262626] hover:text-[#B3B3B3]"
              }`}
            >
              {label}
            </button>
          );
        })}
        {position && position.qty !== 0 && (
          <span className="ml-auto px-1.5 py-0.5 text-[9px] font-bold border border-[#00FF66] bg-[#002410] text-[#00FF66] tabular-nums shrink-0">
            POS {position.qty > 0 ? "L" : "S"} {Math.abs(position.qty)} @ {fmtPrice(position.avgEntry)}
          </span>
        )}
      </div>

      {/* Main Chart Container */}
      <div className="relative flex-1 min-h-0 w-full bg-black">
        {/* Live Top-Left NTS HUD: TICKER | LAST | CHG % | O H L C | VOL | % VS VWAP | % TO PMH */}
        <div className="absolute top-1.5 left-2 z-10 pointer-events-none flex flex-wrap items-center gap-x-2 gap-y-0.5 px-2 py-1 bg-black/85 border border-[#262626] font-mono text-[10px] tabular-nums max-w-[calc(100%-74px)]">
          <span className="text-[#FF9900] font-bold">{symbol}</span>
          <span className="text-[#333333]">|</span>
          <span className={`font-bold ${changeColor}`}>{fmtPrice(quote?.price ?? hud.close)}</span>
          <span className={changeColor}>
            {quote?.changePercent != null
              ? `${quote.changePercent > 0 ? "+" : ""}${quote.changePercent.toFixed(2)}%`
              : "—"}
          </span>
          <span className="text-[#333333]">|</span>
          <span className="text-[#8C8C8C]">
            O <span className="text-white">{fmtPrice(hud.open)}</span> H{" "}
            <span className="text-[#00FF66]">{fmtPrice(hud.high)}</span> L{" "}
            <span className="text-[#FF3333]">{fmtPrice(hud.low)}</span> C{" "}
            <span className="text-white">{fmtPrice(hud.close)}</span>
          </span>
          <span className="text-[#333333]">|</span>
          <span className="text-[#8C8C8C]">
            VOL{" "}
            <span className={hud.isVolSurge ? "text-[#00FF66] font-bold" : "text-[#00C8FF]"}>
              {fmtCompact(hud.volume)}
              {hud.isVolSurge ? " (2X+ SURGE)" : ""}
            </span>
          </span>
          <span className="text-[#333333]">|</span>
          <span className="text-[#8C8C8C]">
            VS VWAP{" "}
            <span
              className={
                pctVsVwap == null
                  ? "text-[#7A7A7A]"
                  : pctVsVwap >= 0
                  ? "text-[#00FF66] font-bold"
                  : "text-[#FF3333] font-bold"
              }
            >
              {pctVsVwap != null ? `${pctVsVwap >= 0 ? "+" : ""}${pctVsVwap.toFixed(2)}%` : "—"}
            </span>
          </span>
          <span className="text-[#333333]">|</span>
          <span className="text-[#8C8C8C]">
            VS PMH{" "}
            <span
              className={
                pctToPmh == null
                  ? "text-[#7A7A7A]"
                  : pctToPmh >= 0
                  ? "text-[#00FF66] font-bold"
                  : "text-[#FF9900] font-bold"
              }
            >
              {pctToPmh != null
                ? pctToPmh >= 0
                  ? `+${pctToPmh.toFixed(2)}% (BRK)`
                  : `${pctToPmh.toFixed(2)}%`
                : "N/A"}
            </span>
          </span>
        </div>

        <div ref={mainContainerRef} className="w-full h-full" />

        {loading && (
          <div className="absolute top-10 left-2 px-2 py-0.5 bg-[#121212] border border-[#262626] text-[#FF9900] text-[10px] font-bold pointer-events-none">
            LOADING {symbol} {timeframe}...
          </div>
        )}

        {!loading && waitingForTicks && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="px-3 py-1.5 bg-[#0A0A0A] border border-[#262626] text-[#FF9900] text-[11px] font-bold tracking-wider">
              BUILDING FROM LIVE TICKS — WAITING FOR TRADES
            </div>
          </div>
        )}
      </div>

      {/* Lower Synced Oscillator Chart (RSI / MACD) */}
      {showOsc && (
        <div className="h-[135px] shrink-0 border-t border-[#262626] bg-black relative">
          <div className="absolute top-0.5 left-1.5 z-10 flex items-center gap-2 text-[9px] font-bold pointer-events-none">
            {overlays.RSI && <span className="text-[#B366FF]">RSI(14)</span>}
            {overlays.MACD && <span className="text-[#00C8FF]">MACD(12,26,9)</span>}
          </div>
          <div ref={oscContainerRef} className="w-full h-full" />
        </div>
      )}
    </div>
  );
};

export default ScalpChart;
