import React, { useMemo } from "react";
import type { EChartsOption } from "echarts";
import { FunctionComponentProps } from "./registry";
import { EChart } from "../EChart";
import { usePoll } from "../../hooks/usePoll";
import { useTradingStore } from "../../store/tradingStore";
import { fmtCompact, fmtPct, fmtPrice, fmtTimeHM } from "../../lib/format";
import { NewsItem, QuoteData } from "../../types";

interface HistoryBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface FundamentalsData {
  name?: string | null;
  sector?: string | null;
  industry?: string | null;
  marketCap?: number | null;
  floatShares?: number | null;
  sharesOutstanding?: number | null;
  shortPercentOfFloat?: number | null;
  shortRatio?: number | null;
  avgVol10d?: number | null;
  atr14?: number | null;
  cashRunwayMonths?: number | null;
  sharesYoyGrowthPct?: number | null;
  risk_flags?: string[];
}

export default function Composite({ symbol }: FunctionComponentProps) {
  const storeQuote = useTradingStore((s) => s.quotes[symbol]);
  const { data: polledQuote } = usePoll<QuoteData>(
    `/api/quote/${encodeURIComponent(symbol)}`,
    15000
  );
  const { data: histData, loading: histLoading } = usePoll<{ bars: HistoryBar[] }>(
    `/api/history/${encodeURIComponent(symbol)}?interval=5m&range=1d&prepost=true`,
    30000
  );
  const { data: fund } = usePoll<FundamentalsData>(
    `/api/fundamentals/${encodeURIComponent(symbol)}`,
    60000
  );
  const { data: newsData } = usePoll<{ items: NewsItem[] }>(
    `/api/news?symbols=${encodeURIComponent(symbol)}`,
    30000
  );

  const q: Partial<QuoteData> = useMemo(
    () => ({ ...(polledQuote || {}), ...(storeQuote || {}) }),
    [polledQuote, storeQuote]
  );

  const bars = histData?.bars || [];
  const chg = q.changePercent;
  const lineColor = chg == null ? "#00C8FF" : chg >= 0 ? "#00FF66" : "#FF3333";

  const chartOption = useMemo<EChartsOption>(() => {
    const times = bars.map((b) => fmtTimeHM(b.time * 1000));
    const closes = bars.map((b) => b.close);
    return {
      backgroundColor: "#000000",
      animation: false,
      grid: { left: 44, right: 10, top: 10, bottom: 20 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0A0A0A",
        borderColor: "#FF9900",
        borderWidth: 1,
        textStyle: { color: "#FFFFFF", fontSize: 10, fontFamily: "JetBrains Mono, monospace" },
        valueFormatter: (val) => (typeof val === "number" ? fmtPrice(val) : "—"),
      },
      xAxis: {
        type: "category",
        data: times,
        axisLine: { lineStyle: { color: "#262626" } },
        axisLabel: { color: "#7A7A7A", fontSize: 9, interval: Math.max(1, Math.floor(times.length / 5)) },
        splitLine: { show: false },
      },
      yAxis: {
        type: "value",
        scale: true,
        axisLine: { show: false },
        axisLabel: {
          color: "#7A7A7A",
          fontSize: 9,
          formatter: (v: number) => fmtPrice(v),
        },
        splitLine: { lineStyle: { color: "#191919" } },
      },
      series: [
        {
          name: symbol,
          type: "line",
          data: closes,
          showSymbol: false,
          lineStyle: { color: lineColor, width: 1.5 },
          areaStyle: {
            color: chg == null || chg >= 0 ? "rgba(0,255,102,0.08)" : "rgba(255,51,51,0.08)",
          },
        },
      ],
    };
  }, [bars, symbol, lineColor, chg]);

  const headlines = (newsData?.items || []).slice(0, 5);
  const flags = fund?.risk_flags || [];

  return (
    <div className="w-full h-full bg-black text-white flex flex-col overflow-auto tabular-nums text-[11px]">
      {/* 1. Top Level-1 Quote Bar */}
      <div className="bg-[#0A0A0A] border-b border-[#262626] px-2 py-1.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[#FF9900] font-bold text-[12px]">{symbol}</span>
          <span className="text-[#A3A3A3] truncate max-w-[200px]">
            {fund?.name || q.shortName || q.longName || "—"}
          </span>
          {flags.map((f) => (
            <span
              key={f}
              className={`px-1 py-0.5 text-[9px] font-bold border ${
                f === "HIGH DILUTION" || f === "OFFERING NEWS"
                  ? "bg-[#3B0A0A] border-[#FF3333] text-[#FF3333]"
                  : "bg-[#2A1A00] border-[#FF9900] text-[#FF9900]"
              }`}
            >
              {f}
            </span>
          ))}
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className="font-bold text-[13px]">{fmtPrice(q.price)}</span>
          <span className={chg == null ? "text-[#7A7A7A]" : chg >= 0 ? "text-[#00FF66]" : "text-[#FF3333]"}>
            {q.change != null ? `${q.change >= 0 ? "+" : ""}${fmtPrice(q.change)}` : "—"} ({fmtPct(chg)})
          </span>
          <span className="text-[#7A7A7A]">
            BID/ASK{" "}
            <span className="text-[#00C8FF]">
              {fmtPrice(q.bid)}×{fmtPrice(q.ask)}
            </span>
          </span>
          <span className="text-[#7A7A7A]">
            VOL <span className="text-white">{fmtCompact(q.volume)}</span>
          </span>
          <span className="text-[#7A7A7A]">
            RVOL{" "}
            <span className={q.rvol != null && q.rvol >= 2 ? "text-[#FF9900] font-bold" : "text-white"}>
              {q.rvol != null ? `${q.rvol.toFixed(2)}x` : "—"}
            </span>
          </span>
        </div>
      </div>

      {/* 2. Mini Intraday Chart + 3. Float / Short / Cap Metrics */}
      <div className="grid grid-cols-12 border-b border-[#262626] min-h-[175px] shrink-0">
        <div className="col-span-7 border-r border-[#262626] flex flex-col min-h-[175px]">
          <div className="px-2 py-0.5 bg-[#121212] border-b border-[#262626] flex items-center justify-between text-[10px]">
            <span className="text-[#FF9900] font-bold">INTRADAY 5M (1D)</span>
            <span className="text-[#7A7A7A]">
              L {fmtPrice(q.dayLow)} · H {fmtPrice(q.dayHigh)} · PC {fmtPrice(q.prevClose)}
            </span>
          </div>
          <div className="flex-1 min-h-[150px] relative">
            {bars.length > 0 ? (
              <EChart option={chartOption} />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-[#7A7A7A] text-[10px]">
                {histLoading ? "LOADING CHART..." : "N/A — NO INTRADAY BARS"}
              </div>
            )}
          </div>
        </div>

        <div className="col-span-5 bg-[#0A0A0A] flex flex-col">
          <div className="px-2 py-0.5 bg-[#121212] border-b border-[#262626] text-[10px] text-[#FF9900] font-bold">
            KEY FLOAT / SHORT / CAP
          </div>
          <div className="grid grid-cols-2 gap-x-2 gap-y-1 p-2 text-[10px]">
            <div className="flex justify-between border-b border-[#191919] pb-0.5">
              <span className="text-[#7A7A7A]">MKT CAP</span>
              <span>{fmtCompact(fund?.marketCap ?? q.marketCap)}</span>
            </div>
            <div className="flex justify-between border-b border-[#191919] pb-0.5">
              <span className="text-[#7A7A7A]">FLOAT</span>
              <span className="text-[#00C8FF]">{fmtCompact(fund?.floatShares ?? q.floatShares)}</span>
            </div>
            <div className="flex justify-between border-b border-[#191919] pb-0.5">
              <span className="text-[#7A7A7A]">SHARES OUT</span>
              <span>{fmtCompact(fund?.sharesOutstanding ?? q.sharesOutstanding)}</span>
            </div>
            <div className="flex justify-between border-b border-[#191919] pb-0.5">
              <span className="text-[#7A7A7A]">SHORT % FLT</span>
              <span
                className={
                  fund?.shortPercentOfFloat != null && fund.shortPercentOfFloat >= 0.15
                    ? "text-[#FF9900] font-bold"
                    : "text-white"
                }
              >
                {fund?.shortPercentOfFloat != null
                  ? `${(fund.shortPercentOfFloat * 100).toFixed(2)}%`
                  : "—"}
              </span>
            </div>
            <div className="flex justify-between border-b border-[#191919] pb-0.5">
              <span className="text-[#7A7A7A]">SHORT RATIO</span>
              <span>{fund?.shortRatio != null ? fund.shortRatio.toFixed(2) : "—"}</span>
            </div>
            <div className="flex justify-between border-b border-[#191919] pb-0.5">
              <span className="text-[#7A7A7A]">AVG VOL 10D</span>
              <span>{fmtCompact(fund?.avgVol10d ?? q.avgVol10d)}</span>
            </div>
            <div className="flex justify-between border-b border-[#191919] pb-0.5">
              <span className="text-[#7A7A7A]">ATR(14)</span>
              <span>{fmtPrice(fund?.atr14)}</span>
            </div>
            <div className="flex justify-between border-b border-[#191919] pb-0.5">
              <span className="text-[#7A7A7A]">RUNWAY</span>
              <span
                className={
                  fund?.cashRunwayMonths != null && fund.cashRunwayMonths < 12
                    ? "text-[#FF3333] font-bold"
                    : "text-white"
                }
              >
                {fund?.cashRunwayMonths != null ? `${fund.cashRunwayMonths.toFixed(1)}m` : "—"}
              </span>
            </div>
            <div className="col-span-2 flex justify-between pt-0.5">
              <span className="text-[#7A7A7A]">YOY SHARE GR</span>
              <span
                className={
                  fund?.sharesYoyGrowthPct != null && fund.sharesYoyGrowthPct > 20
                    ? "text-[#FF3333] font-bold"
                    : "text-white"
                }
              >
                {fmtPct(fund?.sharesYoyGrowthPct)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 4. Latest 5 News Headlines */}
      <div className="flex-1 flex flex-col min-h-0">
        <div className="px-2 py-0.5 bg-[#121212] border-b border-[#262626] text-[10px] text-[#FF9900] font-bold shrink-0">
          LATEST CATALYSTS & NEWS ({symbol})
        </div>
        <div className="flex-1 overflow-auto divide-y divide-[#191919]">
          {headlines.length === 0 ? (
            <div className="px-2 py-3 text-center text-[#7A7A7A] text-[10px]">N/A — NO RECENT HEADLINES</div>
          ) : (
            headlines.map((item) => (
              <div
                key={item.id}
                onClick={() => item.url && window.open(item.url, "_blank", "noopener,noreferrer")}
                className={`px-2 py-1 flex items-start gap-2 text-[10px] hover:bg-[#121212] ${
                  item.url ? "cursor-pointer" : ""
                }`}
              >
                <span className="text-[#7A7A7A] shrink-0">{fmtTimeHM(item.ts)}</span>
                <span className="text-[#00C8FF] shrink-0 max-w-[90px] truncate">{item.source}</span>
                <span className="text-[#FF9900] flex-1 leading-snug">{item.title}</span>
                {item.tags?.slice(0, 2).map((tag) => (
                  <span
                    key={tag}
                    className={`px-1 text-[9px] font-bold border shrink-0 ${
                      tag === "OFFERING"
                        ? "bg-[#3B0A0A] border-[#FF3333] text-[#FF3333]"
                        : tag === "FDA"
                        ? "bg-[#0D2B45] border-[#00C8FF] text-[#00C8FF]"
                        : "bg-[#121212] border-[#262626] text-[#00FF66]"
                    }`}
                  >
                    {tag}
                  </span>
                ))}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
