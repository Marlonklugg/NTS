import React, { useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { FunctionComponentProps } from "./registry";
import { EChart } from "../EChart";
import { usePoll } from "../../hooks/usePoll";
import { fmtPct } from "../../lib/format";

const RANGES = ["1d", "5d", "1mo", "6mo", "1y"] as const;
const SERIES_COLORS = ["#FF9900", "#00C8FF", "#00FF66", "#B366FF", "#FF3333"];

interface CompPoint {
  time: number;
  pct: number;
  close: number;
}

interface CompResponse {
  symbols: string[];
  range: string;
  series: Record<string, CompPoint[]>;
}

export default function CompChart({ symbol, panel }: FunctionComponentProps) {
  const [range, setRange] = useState<(typeof RANGES)[number]>("1mo");

  const symbolsList = useMemo(() => {
    const base =
      panel.symbols && panel.symbols.length > 0
        ? panel.symbols
        : [symbol, "^NDX", "^IXIC", "^SOX"];
    return Array.from(new Set(base.map((s) => s.trim().toUpperCase()).filter(Boolean))).slice(0, 5);
  }, [panel.symbols, symbol]);

  const { data, loading, error } = usePoll<CompResponse>(
    `/api/comp?symbols=${encodeURIComponent(symbolsList.join(","))}&range=${range}`,
    30000
  );

  const legendStats = useMemo(() => {
    return symbolsList.map((sym, idx) => {
      const pts = data?.series?.[sym] || [];
      const last = pts.length > 0 ? pts[pts.length - 1].pct : null;
      return { sym, color: SERIES_COLORS[idx % SERIES_COLORS.length], last };
    });
  }, [symbolsList, data]);

  const chartOption = useMemo<EChartsOption>(() => {
    const seriesList: EChartsOption["series"] = symbolsList.map((sym, idx) => {
      const pts = data?.series?.[sym] || [];
      const color = SERIES_COLORS[idx % SERIES_COLORS.length];
      return {
        name: sym,
        type: "line",
        showSymbol: false,
        smooth: false,
        lineStyle: { color, width: idx === 0 ? 2 : 1.3 },
        itemStyle: { color },
        data: pts.map((p) => [p.time * 1000, p.pct]),
        markLine:
          idx === 0
            ? {
                silent: true,
                symbol: "none",
                lineStyle: { color: "#444444", type: "dashed", width: 1 },
                label: { show: false },
                data: [{ yAxis: 0 }],
              }
            : undefined,
      };
    });

    return {
      backgroundColor: "#000000",
      animation: false,
      grid: { left: 48, right: 14, top: 14, bottom: 22 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0A0A0A",
        borderColor: "#FF9900",
        borderWidth: 1,
        textStyle: { color: "#FFFFFF", fontSize: 10, fontFamily: "JetBrains Mono, monospace" },
        valueFormatter: (v) => (typeof v === "number" ? fmtPct(v) : "—"),
      },
      xAxis: {
        type: "time",
        axisLine: { lineStyle: { color: "#262626" } },
        axisLabel: { color: "#7A7A7A", fontSize: 9 },
        splitLine: { show: false },
      },
      yAxis: {
        type: "value",
        scale: true,
        axisLine: { show: false },
        axisLabel: {
          color: "#7A7A7A",
          fontSize: 9,
          formatter: (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`,
        },
        splitLine: { lineStyle: { color: "#191919" } },
      },
      series: seriesList,
    };
  }, [symbolsList, data]);

  const hasAnyPoints = symbolsList.some((s) => (data?.series?.[s]?.length ?? 0) > 0);

  return (
    <div className="w-full h-full bg-black text-white flex flex-col overflow-hidden tabular-nums text-[11px]">
      {/* Header: Range Pills + Ticker Legend */}
      <div className="bg-[#121212] border-b border-[#262626] px-2 py-1 flex flex-wrap items-center justify-between gap-2 shrink-0 text-[10px]">
        <div className="flex flex-wrap items-center gap-2">
          {legendStats.map((item) => (
            <div key={item.sym} className="flex items-center gap-1 bg-black border border-[#262626] px-1.5 py-0.5">
              <span className="inline-block w-2 h-2" style={{ backgroundColor: item.color }} />
              <span className="font-bold text-white">{item.sym}</span>
              <span
                className={
                  item.last == null
                    ? "text-[#7A7A7A]"
                    : item.last >= 0
                    ? "text-[#00FF66]"
                    : "text-[#FF3333]"
                }
              >
                {fmtPct(item.last)}
              </span>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-0.5">
          {RANGES.map((r) => (
            <button
              key={r}
              onClick={() => setRange(r)}
              className={`px-1.5 py-0.5 border font-bold uppercase ${
                range === r
                  ? "bg-[#FF9900] text-black border-[#FF9900]"
                  : "bg-black text-[#7A7A7A] border-[#262626] hover:text-white"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* Chart Area */}
      <div className="flex-1 min-h-0 relative">
        {loading && !data ? (
          <div className="w-full h-full flex items-center justify-center text-[#7A7A7A]">
            LOADING COMPARATIVE CHART...
          </div>
        ) : error && !data ? (
          <div className="w-full h-full flex items-center justify-center text-[#FF3333]">ERROR: {error}</div>
        ) : hasAnyPoints ? (
          <EChart option={chartOption} />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[#7A7A7A]">
            N/A — NO SERIES DATA
          </div>
        )}
      </div>
    </div>
  );
}
