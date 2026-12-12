import React, { useMemo } from "react";
import type { EChartsOption } from "echarts";
import { FunctionComponentProps } from "./registry";
import { Column, DataTable } from "../DataTable";
import { EChart } from "../EChart";
import { usePoll } from "../../hooks/usePoll";
import { fmtCompact, fmtPct, fmtPrice } from "../../lib/format";

interface EpsRow {
  date: string;
  epsEstimate: number | null;
  epsActual: number | null;
  epsDifference: number | null;
  surprisePercent: number | null;
}

interface QuarterlyPerf {
  period: string;
  revenue: number | null;
  netIncome: number | null;
}

interface EarningsResponse {
  symbol: string;
  upcomingDate: string | null;
  daysUntil: number | null;
  epsHistory: EpsRow[];
  quarterlyPerformance: QuarterlyPerf[];
}

export default function Earnings({ symbol }: FunctionComponentProps) {
  const { data, loading, error } = usePoll<EarningsResponse>(
    `/api/earnings/${encodeURIComponent(symbol)}`,
    0
  );

  const columns: Column<EpsRow>[] = useMemo(
    () => [
      {
        key: "date",
        label: "QUARTER",
        sortValue: (r) => r.date,
        render: (r) => <span className="text-[#FF9900]">{r.date || "—"}</span>,
      },
      {
        key: "est",
        label: "EST EPS",
        align: "right",
        sortValue: (r) => r.epsEstimate,
        render: (r) => <span>{fmtPrice(r.epsEstimate)}</span>,
      },
      {
        key: "act",
        label: "ACT EPS",
        align: "right",
        sortValue: (r) => r.epsActual,
        render: (r) => <span className="font-semibold">{fmtPrice(r.epsActual)}</span>,
      },
      {
        key: "diff",
        label: "DIFF",
        align: "right",
        sortValue: (r) => r.epsDifference,
        render: (r) => (
          <span
            className={
              r.epsDifference == null
                ? "text-[#7A7A7A]"
                : r.epsDifference >= 0
                ? "text-[#00FF66]"
                : "text-[#FF3333]"
            }
          >
            {r.epsDifference != null ? `${r.epsDifference >= 0 ? "+" : ""}${fmtPrice(r.epsDifference)}` : "—"}
          </span>
        ),
      },
      {
        key: "surp",
        label: "SURP%",
        align: "right",
        sortValue: (r) => r.surprisePercent,
        render: (r) => {
          const pct = r.surprisePercent != null ? r.surprisePercent * 100 : null;
          return (
            <span
              className={
                pct == null ? "text-[#7A7A7A]" : pct >= 0 ? "text-[#00FF66] font-bold" : "text-[#FF3333] font-bold"
              }
            >
              {fmtPct(pct)}
            </span>
          );
        },
      },
    ],
    []
  );

  const chartOption = useMemo<EChartsOption>(() => {
    const perf = [...(data?.quarterlyPerformance || [])].reverse();
    return {
      backgroundColor: "#000000",
      animation: false,
      legend: {
        top: 2,
        right: 8,
        textStyle: { color: "#A3A3A3", fontSize: 9, fontFamily: "JetBrains Mono, monospace" },
        itemWidth: 10,
        itemHeight: 8,
      },
      grid: { left: 54, right: 12, top: 24, bottom: 22 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0A0A0A",
        borderColor: "#FF9900",
        borderWidth: 1,
        textStyle: { color: "#FFFFFF", fontSize: 10, fontFamily: "JetBrains Mono, monospace" },
        valueFormatter: (v) => (typeof v === "number" ? `$${fmtCompact(v)}` : "—"),
      },
      xAxis: {
        type: "category",
        data: perf.map((p) => p.period),
        axisLine: { lineStyle: { color: "#262626" } },
        axisLabel: { color: "#7A7A7A", fontSize: 9 },
      },
      yAxis: {
        type: "value",
        axisLine: { show: false },
        axisLabel: {
          color: "#7A7A7A",
          fontSize: 9,
          formatter: (v: number) => fmtCompact(v),
        },
        splitLine: { lineStyle: { color: "#191919" } },
      },
      series: [
        {
          name: "REVENUE",
          type: "bar",
          data: perf.map((p) => p.revenue),
          itemStyle: { color: "#00C8FF" },
          barMaxWidth: 22,
        },
        {
          name: "NET INCOME",
          type: "bar",
          data: perf.map((p) => ({
            value: p.netIncome,
            itemStyle: { color: (p.netIncome ?? 0) >= 0 ? "#00FF66" : "#FF3333" },
          })),
          barMaxWidth: 22,
        },
      ],
    };
  }, [data]);

  return (
    <div className="w-full h-full bg-black text-white flex flex-col overflow-hidden tabular-nums text-[11px]">
      {/* Top Upcoming Earnings Bar */}
      <div className="bg-[#121212] border-b border-[#262626] px-2 py-1 flex items-center justify-between shrink-0 text-[10px]">
        <div className="flex items-center gap-2">
          <span className="text-[#FF9900] font-bold">NEXT EARNINGS:</span>
          <span className="text-white font-semibold">{data?.upcomingDate || "N/A"}</span>
          {data?.daysUntil != null && (
            <span
              className={`px-1.5 py-0.5 font-bold border ${
                data.daysUntil >= 0 && data.daysUntil <= 14
                  ? "bg-[#2A1A00] border-[#FF9900] text-[#FF9900]"
                  : "bg-black border-[#262626] text-[#00C8FF]"
              }`}
            >
              {data.daysUntil >= 0 ? `IN ${data.daysUntil}D` : `${Math.abs(data.daysUntil)}D AGO`}
            </span>
          )}
        </div>
        <span className="text-[#7A7A7A]">{symbol}</span>
      </div>

      {loading && !data ? (
        <div className="flex-1 flex items-center justify-center text-[#7A7A7A]">LOADING {symbol} EARNINGS...</div>
      ) : error && !data ? (
        <div className="flex-1 flex items-center justify-center text-[#FF3333]">ERROR: {error}</div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="h-[46%] min-h-[120px] border-b border-[#262626]">
            <DataTable
              rows={[...(data?.epsHistory || [])].reverse()}
              columns={columns}
              rowKey={(r, i) => `${r.date}-${i}`}
              emptyText="N/A — NO EPS HISTORY"
            />
          </div>
          <div className="flex-1 min-h-[140px] flex flex-col">
            <div className="px-2 py-0.5 bg-[#0A0A0A] border-b border-[#262626] text-[10px] text-[#FF9900] font-bold shrink-0">
              QUARTERLY REVENUE vs NET INCOME
            </div>
            <div className="flex-1 min-h-0">
              {(data?.quarterlyPerformance || []).length > 0 ? (
                <EChart option={chartOption} />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[#7A7A7A] text-[10px]">
                  N/A — NO QUARTERLY REVENUE DATA
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
