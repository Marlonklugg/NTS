import React, { useEffect, useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { FunctionComponentProps } from "./registry";
import { EChart } from "../EChart";
import { usePoll } from "../../hooks/usePoll";
import { fmtPrice } from "../../lib/format";

interface SmilePoint {
  strike: number;
  callIV: number | null;
  putIV: number | null;
}

interface TermPoint {
  expiry: string;
  atmIV: number | null;
}

interface SurfaceResponse {
  symbol: string;
  spot: number | null;
  expirations: string[];
  selectedExpiry: string | null;
  smile: SmilePoint[];
  termStructure: TermPoint[];
}

export default function VolSkew({ symbol }: FunctionComponentProps) {
  const [expiry, setExpiry] = useState("");

  useEffect(() => {
    setExpiry("");
  }, [symbol]);

  const url = expiry
    ? `/api/options/${encodeURIComponent(symbol)}/surface?expiry=${encodeURIComponent(expiry)}`
    : `/api/options/${encodeURIComponent(symbol)}/surface`;

  const { data, loading, error } = usePoll<SurfaceResponse>(url, 60000);
  const activeExpiry = expiry || data?.selectedExpiry || "";

  const smileOption = useMemo<EChartsOption>(() => {
    const pts = data?.smile || [];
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
      grid: { left: 42, right: 12, top: 24, bottom: 24 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0A0A0A",
        borderColor: "#FF9900",
        borderWidth: 1,
        textStyle: { color: "#FFFFFF", fontSize: 10, fontFamily: "JetBrains Mono, monospace" },
        valueFormatter: (v) => (typeof v === "number" ? `${v.toFixed(2)}%` : "—"),
      },
      xAxis: {
        type: "category",
        data: pts.map((p) => String(p.strike)),
        axisLine: { lineStyle: { color: "#262626" } },
        axisLabel: {
          color: "#7A7A7A",
          fontSize: 9,
          interval: Math.max(1, Math.floor(pts.length / 6)),
        },
      },
      yAxis: {
        type: "value",
        scale: true,
        axisLabel: {
          color: "#7A7A7A",
          fontSize: 9,
          formatter: (v: number) => `${v.toFixed(0)}%`,
        },
        splitLine: { lineStyle: { color: "#191919" } },
      },
      series: [
        {
          name: "CALL IV%",
          type: "line",
          data: pts.map((p) => p.callIV),
          showSymbol: true,
          symbolSize: 4,
          connectNulls: true,
          lineStyle: { color: "#00C8FF", width: 1.5 },
          itemStyle: { color: "#00C8FF" },
        },
        {
          name: "PUT IV%",
          type: "line",
          data: pts.map((p) => p.putIV),
          showSymbol: true,
          symbolSize: 4,
          connectNulls: true,
          lineStyle: { color: "#B366FF", width: 1.5 },
          itemStyle: { color: "#B366FF" },
        },
      ],
    };
  }, [data?.smile]);

  const termOption = useMemo<EChartsOption>(() => {
    const pts = data?.termStructure || [];
    return {
      backgroundColor: "#000000",
      animation: false,
      grid: { left: 42, right: 12, top: 24, bottom: 26 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0A0A0A",
        borderColor: "#FF9900",
        borderWidth: 1,
        textStyle: { color: "#FFFFFF", fontSize: 10, fontFamily: "JetBrains Mono, monospace" },
        valueFormatter: (v) => (typeof v === "number" ? `${v.toFixed(2)}%` : "—"),
      },
      xAxis: {
        type: "category",
        data: pts.map((p) => p.expiry.slice(2)),
        axisLine: { lineStyle: { color: "#262626" } },
        axisLabel: { color: "#7A7A7A", fontSize: 9, rotate: 20 },
      },
      yAxis: {
        type: "value",
        scale: true,
        axisLabel: {
          color: "#7A7A7A",
          fontSize: 9,
          formatter: (v: number) => `${v.toFixed(0)}%`,
        },
        splitLine: { lineStyle: { color: "#191919" } },
      },
      series: [
        {
          name: "ATM IV%",
          type: "line",
          data: pts.map((p) => p.atmIV),
          showSymbol: true,
          symbolSize: 5,
          lineStyle: { color: "#FF9900", width: 2 },
          itemStyle: { color: "#FF9900" },
          areaStyle: { color: "rgba(255,153,0,0.08)" },
        },
      ],
    };
  }, [data?.termStructure]);

  return (
    <div className="w-full h-full bg-black text-white flex flex-col overflow-hidden tabular-nums text-[10px]">
      {/* Header */}
      <div className="bg-[#121212] border-b border-[#262626] px-2 py-1 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-[#7A7A7A]">EXPIRY:</span>
          <select
            value={activeExpiry}
            onChange={(e) => setExpiry(e.target.value)}
            disabled={!data?.expirations?.length}
            className="bg-black border border-[#262626] text-[#FF9900] px-1.5 py-0.5 outline-none font-bold"
          >
            {(data?.expirations || []).length === 0 ? (
              <option value="">N/A</option>
            ) : (
              data!.expirations.map((exp) => (
                <option key={exp} value={exp}>
                  {exp}
                </option>
              ))
            )}
          </select>
        </div>
        <span className="text-[#7A7A7A]">
          SPOT <span className="text-white font-bold">{fmtPrice(data?.spot)}</span>
        </span>
      </div>

      {loading && !data ? (
        <div className="flex-1 flex items-center justify-center text-[#7A7A7A]">
          COMPUTING {symbol} VOL SURFACE...
        </div>
      ) : error && !data ? (
        <div className="flex-1 flex items-center justify-center text-[#FF3333]">ERROR: {error}</div>
      ) : (
        <div className="flex-1 min-h-0 grid grid-cols-2 divide-x divide-[#262626]">
          {/* Left: IV Smile */}
          <div className="flex flex-col min-h-0">
            <div className="px-2 py-0.5 bg-[#0A0A0A] border-b border-[#262626] text-[#00C8FF] font-bold shrink-0">
              IV SMILE ({activeExpiry || "—"})
            </div>
            <div className="flex-1 min-h-0">
              {(data?.smile || []).length > 0 ? (
                <EChart option={smileOption} />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[#7A7A7A]">
                  N/A — NO SMILE DATA
                </div>
              )}
            </div>
          </div>

          {/* Right: ATM IV Term Structure */}
          <div className="flex flex-col min-h-0">
            <div className="px-2 py-0.5 bg-[#0A0A0A] border-b border-[#262626] text-[#FF9900] font-bold shrink-0">
              ATM IV TERM STRUCTURE (FIRST 8 EXPIRIES)
            </div>
            <div className="flex-1 min-h-0">
              {(data?.termStructure || []).length > 0 ? (
                <EChart option={termOption} />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[#7A7A7A]">
                  N/A — NO TERM STRUCTURE
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
