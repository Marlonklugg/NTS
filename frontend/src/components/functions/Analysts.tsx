import React, { useMemo } from "react";
import type { EChartsOption } from "echarts";
import { FunctionComponentProps } from "./registry";
import { Column, DataTable } from "../DataTable";
import { EChart } from "../EChart";
import { usePoll } from "../../hooks/usePoll";
import { fmtPrice } from "../../lib/format";

interface RecSummaryRow {
  period?: string;
  strongBuy?: number;
  buy?: number;
  hold?: number;
  sell?: number;
  strongSell?: number;
}

interface UpgradeRow {
  date: string;
  firm: string | null;
  toGrade: string | null;
  fromGrade: string | null;
  action: string | null;
}

interface AnalystsResponse {
  symbol: string;
  currentPrice: number | null;
  targetMean: number | null;
  targetHigh: number | null;
  targetLow: number | null;
  targetMedian: number | null;
  recommendationKey: string | null;
  numberOfAnalysts: number | null;
  summary: RecSummaryRow[];
  upgradesDowngrades: UpgradeRow[];
}

export default function Analysts({ symbol }: FunctionComponentProps) {
  const { data, loading, error } = usePoll<AnalystsResponse>(
    `/api/analysts/${encodeURIComponent(symbol)}`,
    0
  );

  const recChartOption = useMemo<EChartsOption>(() => {
    const rows = [...(data?.summary || [])].reverse();
    return {
      backgroundColor: "#000000",
      animation: false,
      legend: {
        top: 2,
        right: 6,
        textStyle: { color: "#A3A3A3", fontSize: 9, fontFamily: "JetBrains Mono, monospace" },
        itemWidth: 8,
        itemHeight: 8,
      },
      grid: { left: 32, right: 10, top: 24, bottom: 20 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0A0A0A",
        borderColor: "#FF9900",
        borderWidth: 1,
        textStyle: { color: "#FFFFFF", fontSize: 10, fontFamily: "JetBrains Mono, monospace" },
      },
      xAxis: {
        type: "category",
        data: rows.map((r) => r.period || "—"),
        axisLine: { lineStyle: { color: "#262626" } },
        axisLabel: { color: "#7A7A7A", fontSize: 9 },
      },
      yAxis: {
        type: "value",
        axisLabel: { color: "#7A7A7A", fontSize: 9 },
        splitLine: { lineStyle: { color: "#191919" } },
      },
      series: [
        { name: "STR BUY", type: "bar", stack: "rec", data: rows.map((r) => r.strongBuy ?? 0), itemStyle: { color: "#00FF66" } },
        { name: "BUY", type: "bar", stack: "rec", data: rows.map((r) => r.buy ?? 0), itemStyle: { color: "#00C8FF" } },
        { name: "HOLD", type: "bar", stack: "rec", data: rows.map((r) => r.hold ?? 0), itemStyle: { color: "#FF9900" } },
        { name: "SELL", type: "bar", stack: "rec", data: rows.map((r) => r.sell ?? 0), itemStyle: { color: "#B366FF" } },
        { name: "STR SELL", type: "bar", stack: "rec", data: rows.map((r) => r.strongSell ?? 0), itemStyle: { color: "#FF3333" } },
      ],
    };
  }, [data]);

  const columns: Column<UpgradeRow>[] = useMemo(
    () => [
      {
        key: "date",
        label: "DATE",
        sortValue: (r) => r.date,
        render: (r) => <span className="text-[#7A7A7A]">{r.date || "—"}</span>,
      },
      {
        key: "firm",
        label: "FIRM",
        sortValue: (r) => r.firm,
        render: (r) => <span className="text-white truncate max-w-[130px] inline-block">{r.firm || "—"}</span>,
      },
      {
        key: "action",
        label: "ACT",
        sortValue: (r) => r.action,
        render: (r) => {
          const act = (r.action || "").toLowerCase();
          const cls =
            act === "up"
              ? "text-[#00FF66]"
              : act === "down"
              ? "text-[#FF3333]"
              : "text-[#00C8FF]";
          return <span className={`${cls} uppercase font-bold`}>{r.action || "—"}</span>;
        },
      },
      {
        key: "grade",
        label: "FROM → TO",
        render: (r) => (
          <span>
            <span className="text-[#7A7A7A]">{r.fromGrade || "—"}</span>
            <span className="text-[#FF9900] mx-1">→</span>
            <span className="text-white">{r.toGrade || "—"}</span>
          </span>
        ),
      },
    ],
    []
  );

  // Target Range Bar percentages
  const low = data?.targetLow;
  const high = data?.targetHigh;
  const mean = data?.targetMean;
  const median = data?.targetMedian;
  const cur = data?.currentPrice;
  const allVals = [low, high, mean, median, cur].filter((v): v is number => v != null && Number.isFinite(v));
  const minBound = allVals.length ? Math.min(...allVals) : 0;
  const maxBound = allVals.length ? Math.max(...allVals) : 1;
  const span = maxBound - minBound > 0 ? maxBound - minBound : 1;
  const posPct = (v: number | null | undefined) =>
    v != null && Number.isFinite(v) ? Math.max(0, Math.min(100, ((v - minBound) / span) * 100)) : null;

  const recKey = (data?.recommendationKey || "N/A").replace(/_/g, " ").toUpperCase();
  const recColor =
    recKey.includes("BUY")
      ? "bg-[#003B18] border-[#00FF66] text-[#00FF66]"
      : recKey.includes("SELL")
      ? "bg-[#3B0A0A] border-[#FF3333] text-[#FF3333]"
      : "bg-[#2A1A00] border-[#FF9900] text-[#FF9900]";

  return (
    <div className="w-full h-full bg-black text-white flex flex-col overflow-hidden tabular-nums text-[11px]">
      {loading && !data ? (
        <div className="flex-1 flex items-center justify-center text-[#7A7A7A]">LOADING {symbol} ANALYSTS...</div>
      ) : error && !data ? (
        <div className="flex-1 flex items-center justify-center text-[#FF3333]">ERROR: {error}</div>
      ) : (
        <>
          {/* Consensus & Price Target Range Bar */}
          <div className="bg-[#0A0A0A] border-b border-[#262626] p-2 shrink-0 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
              <div className="flex items-center gap-2">
                <span className={`px-1.5 py-0.5 border font-bold ${recColor}`}>{recKey}</span>
                <span className="text-[#7A7A7A]">
                  ANALYSTS: <span className="text-white font-semibold">{data?.numberOfAnalysts ?? "—"}</span>
                </span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-[#7A7A7A]">
                  CUR <span className="text-[#00C8FF] font-bold">{fmtPrice(cur)}</span>
                </span>
                <span className="text-[#7A7A7A]">
                  LOW <span className="text-white">{fmtPrice(low)}</span>
                </span>
                <span className="text-[#7A7A7A]">
                  MEAN <span className="text-[#FF9900] font-bold">{fmtPrice(mean)}</span>
                </span>
                <span className="text-[#7A7A7A]">
                  MED <span className="text-[#00FF66]">{fmtPrice(median)}</span>
                </span>
                <span className="text-[#7A7A7A]">
                  HIGH <span className="text-white">{fmtPrice(high)}</span>
                </span>
              </div>
            </div>

            {low != null && high != null && (
              <div className="relative h-4 bg-[#121212] border border-[#262626]">
                {/* Range fill */}
                {posPct(low) != null && posPct(high) != null && (
                  <div
                    className="absolute top-1.5 h-1 bg-[#262626]"
                    style={{
                      left: `${posPct(low)}%`,
                      width: `${Math.max(2, (posPct(high) ?? 100) - (posPct(low) ?? 0))}%`,
                    }}
                  />
                )}
                {posPct(mean) != null && (
                  <div
                    title={`Mean Target: ${fmtPrice(mean)}`}
                    className="absolute top-0 bottom-0 w-1 bg-[#FF9900]"
                    style={{ left: `${posPct(mean)}%` }}
                  />
                )}
                {posPct(median) != null && (
                  <div
                    title={`Median Target: ${fmtPrice(median)}`}
                    className="absolute top-0 bottom-0 w-1 bg-[#00FF66]"
                    style={{ left: `${posPct(median)}%` }}
                  />
                )}
                {posPct(cur) != null && (
                  <div
                    title={`Current Price: ${fmtPrice(cur)}`}
                    className="absolute top-0 bottom-0 w-1.5 bg-[#00C8FF]"
                    style={{ left: `${posPct(cur)}%` }}
                  />
                )}
              </div>
            )}
          </div>

          {/* Recommendations Stacked Bar */}
          <div className="h-[36%] min-h-[115px] border-b border-[#262626] flex flex-col shrink-0">
            <div className="px-2 py-0.5 bg-[#121212] border-b border-[#262626] text-[10px] text-[#FF9900] font-bold">
              RECOMMENDATION BREAKDOWN
            </div>
            <div className="flex-1 min-h-0">
              {(data?.summary || []).length > 0 ? (
                <EChart option={recChartOption} />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[#7A7A7A] text-[10px]">
                  N/A — NO RECOMMENDATION SUMMARY
                </div>
              )}
            </div>
          </div>

          {/* Upgrades & Downgrades */}
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="px-2 py-0.5 bg-[#121212] border-b border-[#262626] text-[10px] text-[#FF9900] font-bold shrink-0">
              RECENT UPGRADES / DOWNGRADES
            </div>
            <div className="flex-1 min-h-0">
              <DataTable
                rows={data?.upgradesDowngrades || []}
                columns={columns}
                rowKey={(r, i) => `${r.date}-${r.firm}-${i}`}
                emptyText="N/A — NO UPGRADE/DOWNGRADE HISTORY"
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
