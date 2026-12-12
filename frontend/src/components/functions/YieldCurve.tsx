import React, { useMemo } from "react";
import type { EChartsOption } from "echarts";
import { FunctionComponentProps } from "./registry";
import { Column, DataTable } from "../DataTable";
import { EChart } from "../EChart";
import { usePoll } from "../../hooks/usePoll";
import { useTradingStore } from "../../store/tradingStore";
import { fmtPct, fmtPrice } from "../../lib/format";

interface CurvePoint {
  tenor: string;
  symbol: string;
  yield: number | null;
  change: number | null;
}

interface MacroAsset {
  symbol: string;
  label: string;
  price: number | null;
  change: number | null;
  changePercent: number | null;
}

interface MacroResponse {
  curve: CurvePoint[];
  spread10Y3M: number | null;
  assets: MacroAsset[];
}

export default function YieldCurve(_props: FunctionComponentProps) {
  const setActiveSymbol = useTradingStore((s) => s.setActiveSymbol);
  const { data, loading, error } = usePoll<MacroResponse>("/api/macro", 30000);

  const spread = data?.spread10Y3M;
  const inverted = spread != null && spread < 0;

  const curveOption = useMemo<EChartsOption>(() => {
    const pts = data?.curve || [];
    return {
      backgroundColor: "#000000",
      animation: false,
      grid: { left: 42, right: 16, top: 20, bottom: 24 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0A0A0A",
        borderColor: "#FF9900",
        borderWidth: 1,
        textStyle: { color: "#FFFFFF", fontSize: 10, fontFamily: "JetBrains Mono, monospace" },
        valueFormatter: (v) => (typeof v === "number" ? `${v.toFixed(3)}%` : "—"),
      },
      xAxis: {
        type: "category",
        data: pts.map((p) => p.tenor),
        axisLine: { lineStyle: { color: "#262626" } },
        axisLabel: { color: "#FF9900", fontSize: 10, fontWeight: "bold" },
      },
      yAxis: {
        type: "value",
        scale: true,
        axisLabel: {
          color: "#7A7A7A",
          fontSize: 9,
          formatter: (v: number) => `${v.toFixed(2)}%`,
        },
        splitLine: { lineStyle: { color: "#191919" } },
      },
      series: [
        {
          name: "US TREASURY YIELD",
          type: "line",
          data: pts.map((p) => p.yield),
          symbol: "circle",
          symbolSize: 7,
          lineStyle: { color: inverted ? "#FF3333" : "#00C8FF", width: 2 },
          itemStyle: { color: inverted ? "#FF3333" : "#FF9900" },
          label: {
            show: true,
            position: "top",
            color: "#FFFFFF",
            fontSize: 9,
            formatter: (p: any) => (typeof p.value === "number" ? `${p.value.toFixed(2)}%` : ""),
          },
          areaStyle: {
            color: inverted ? "rgba(255,51,51,0.10)" : "rgba(0,200,255,0.08)",
          },
        },
      ],
    };
  }, [data?.curve, inverted]);

  const assetColumns: Column<MacroAsset>[] = useMemo(
    () => [
      {
        key: "symbol",
        label: "SYM",
        sortValue: (r) => r.symbol,
        render: (r) => <span className="text-[#FF9900] font-bold">{r.symbol}</span>,
      },
      {
        key: "label",
        label: "CROSS-ASSET",
        sortValue: (r) => r.label,
        render: (r) => <span className="text-white">{r.label}</span>,
      },
      {
        key: "price",
        label: "LAST",
        align: "right",
        sortValue: (r) => r.price,
        render: (r) => <span className="font-semibold">{fmtPrice(r.price)}</span>,
      },
      {
        key: "chg",
        label: "CHG",
        align: "right",
        sortValue: (r) => r.change,
        render: (r) => (
          <span
            className={
              r.change == null ? "text-[#7A7A7A]" : r.change >= 0 ? "text-[#00FF66]" : "text-[#FF3333]"
            }
          >
            {r.change != null ? `${r.change >= 0 ? "+" : ""}${fmtPrice(r.change)}` : "—"}
          </span>
        ),
      },
      {
        key: "chgp",
        label: "CHG%",
        align: "right",
        sortValue: (r) => r.changePercent,
        render: (r) => (
          <span
            className={
              r.changePercent == null
                ? "text-[#7A7A7A]"
                : r.changePercent >= 0
                ? "text-[#00FF66] font-bold"
                : "text-[#FF3333] font-bold"
            }
          >
            {fmtPct(r.changePercent)}
          </span>
        ),
      },
    ],
    []
  );

  return (
    <div className="w-full h-full bg-black text-white flex flex-col overflow-hidden tabular-nums text-[10px]">
      {/* Header Spread Badge */}
      <div className="bg-[#121212] border-b border-[#262626] px-2 py-1 flex items-center justify-between shrink-0">
        <span className="text-[#FF9900] font-bold">US TREASURY YIELD CURVE</span>
        <div className="flex items-center gap-2">
          <span className="text-[#7A7A7A]">10Y - 3M SPREAD:</span>
          <span
            className={`px-1.5 py-0.5 border font-bold ${
              spread == null
                ? "bg-black border-[#262626] text-[#7A7A7A]"
                : inverted
                ? "bg-[#3B0A0A] border-[#FF3333] text-[#FF3333]"
                : "bg-[#2A1A00] border-[#FF9900] text-[#FF9900]"
            }`}
          >
            {spread != null
              ? `${spread >= 0 ? "+" : ""}${spread.toFixed(3)}% (${Math.round(spread * 100)} bps)${
                  inverted ? " INVERTED" : ""
                }`
              : "N/A"}
          </span>
        </div>
      </div>

      {loading && !data ? (
        <div className="flex-1 flex items-center justify-center text-[#7A7A7A]">LOADING MACRO DATA...</div>
      ) : error && !data ? (
        <div className="flex-1 flex items-center justify-center text-[#FF3333]">ERROR: {error}</div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col">
          {/* Curve Chart */}
          <div className="h-[56%] min-h-[140px] border-b border-[#262626]">
            {(data?.curve || []).some((c) => c.yield != null) ? (
              <EChart option={curveOption} />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-[#7A7A7A]">
                N/A — NO YIELD DATA
              </div>
            )}
          </div>

          {/* Macro Cross-Assets Table */}
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="px-2 py-0.5 bg-[#0A0A0A] border-b border-[#262626] text-[#00C8FF] font-bold shrink-0">
              MACRO CROSS-ASSETS (DXY / GOLD / WTI / BTC)
            </div>
            <div className="flex-1 min-h-0">
              <DataTable
                rows={data?.assets || []}
                columns={assetColumns}
                rowKey={(r) => r.symbol}
                onRowClick={(r) => setActiveSymbol(r.symbol)}
                emptyText="N/A — NO MACRO ASSETS"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
