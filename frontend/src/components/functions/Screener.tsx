import React, { useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { FunctionComponentProps } from "./registry";
import { Column, DataTable } from "../DataTable";
import { EChart } from "../EChart";
import { usePoll } from "../../hooks/usePoll";
import { useTradingStore } from "../../store/tradingStore";
import { fmtCompact, fmtPct, fmtPrice } from "../../lib/format";

interface EqsRow {
  symbol: string;
  name: string;
  tier: string;
  price: number;
  changePercent: number | null;
  chg5m: number | null;
  volume: number;
  dollarVol: number;
  rvol: number | null;
  floatShares: number | null;
  marketCap: number | null;
  forwardPE: number | null;
  trailingPE: number | null;
  fiftyTwoWeekChangePercent: number | null;
  revGrowth: number | null;
}

interface EqsResponse {
  rows: EqsRow[];
  coveredCount: number;
  universeCount: number;
}

type AxisMetric =
  | "rvol"
  | "changePercent"
  | "chg5m"
  | "floatShares"
  | "marketCap"
  | "forwardPE"
  | "trailingPE"
  | "fiftyTwoWeekChangePercent"
  | "dollarVol"
  | "revGrowth";

const AXIS_OPTIONS: { key: AxisMetric; label: string; log10?: boolean }[] = [
  { key: "rvol", label: "RVOL (x)" },
  { key: "changePercent", label: "Day Chg %" },
  { key: "chg5m", label: "5m Chg %" },
  { key: "floatShares", label: "log10(Float)", log10: true },
  { key: "marketCap", label: "log10(Mkt Cap)", log10: true },
  { key: "dollarVol", label: "log10($ Vol)", log10: true },
  { key: "forwardPE", label: "Fwd P/E" },
  { key: "trailingPE", label: "Trail P/E" },
  { key: "fiftyTwoWeekChangePercent", label: "52W Chg %" },
  { key: "revGrowth", label: "Rev Growth" },
];

const LOG_AXES = new Set<AxisMetric>(["floatShares", "marketCap", "dollarVol"]);

function transformAxisVal(row: EqsRow, metric: AxisMetric): number | null {
  const raw = row[metric];
  if (raw === null || raw === undefined || Number.isNaN(raw)) return null;
  if (LOG_AXES.has(metric)) {
    return raw > 0 ? Number(Math.log10(raw).toFixed(3)) : null;
  }
  return Number(raw);
}

export default function Screener(_props: FunctionComponentProps) {
  const setActiveSymbol = useTradingStore((s) => s.setActiveSymbol);

  const [mcapMinM, setMcapMinM] = useState("");
  const [mcapMaxM, setMcapMaxM] = useState("");
  const [priceMax, setPriceMax] = useState("");
  const [volMin, setVolMin] = useState("");
  const [floatMaxM, setFloatMaxM] = useState("");

  const [appliedQuery, setAppliedQuery] = useState("");
  const [view, setView] = useState<"SCATTER" | "TABLE">("SCATTER");
  const [xMetric, setXMetric] = useState<AxisMetric>("floatShares");
  const [yMetric, setYMetric] = useState<AxisMetric>("changePercent");

  const applyFilters = () => {
    const params = new URLSearchParams();
    if (mcapMinM.trim()) params.set("mcap_min", String(Number(mcapMinM) * 1e6));
    if (mcapMaxM.trim()) params.set("mcap_max", String(Number(mcapMaxM) * 1e6));
    if (priceMax.trim()) params.set("price_max", priceMax.trim());
    if (volMin.trim()) params.set("vol_min", volMin.trim());
    if (floatMaxM.trim()) params.set("float_max", String(Number(floatMaxM) * 1e6));
    const qs = params.toString();
    setAppliedQuery(qs ? `?${qs}` : "");
  };

  const resetFilters = () => {
    setMcapMinM("");
    setMcapMaxM("");
    setPriceMax("");
    setVolMin("");
    setFloatMaxM("");
    setAppliedQuery("");
  };

  const { data, loading, error } = usePoll<EqsResponse>(`/api/eqs${appliedQuery}`, 15000);
  const rows = data?.rows || [];

  const scatterOption = useMemo<EChartsOption>(() => {
    const xLabel = AXIS_OPTIONS.find((a) => a.key === xMetric)?.label || xMetric;
    const yLabel = AXIS_OPTIONS.find((a) => a.key === yMetric)?.label || yMetric;

    const points = rows
      .map((r) => {
        const x = transformAxisVal(r, xMetric);
        const y = transformAxisVal(r, yMetric);
        if (x === null || y === null) return null;
        return {
          value: [x, y],
          symbolName: r.symbol,
          row: r,
          itemStyle: {
            color: (r.changePercent ?? 0) >= 0 ? "#00FF66" : "#FF3333",
            opacity: 0.85,
          },
        };
      })
      .filter((p): p is NonNullable<typeof p> => p !== null);

    return {
      backgroundColor: "#000000",
      animation: false,
      grid: { left: 48, right: 16, top: 18, bottom: 30 },
      tooltip: {
        trigger: "item",
        backgroundColor: "#0A0A0A",
        borderColor: "#FF9900",
        borderWidth: 1,
        textStyle: { color: "#FFFFFF", fontSize: 10, fontFamily: "JetBrains Mono, monospace" },
        formatter: (params: any) => {
          const r: EqsRow | undefined = params?.data?.row;
          if (!r) return "";
          return [
            `<b style="color:#FF9900">${r.symbol}</b> · ${r.name || ""}`,
            `Price: ${fmtPrice(r.price)} (${fmtPct(r.changePercent)})`,
            `RVOL: ${r.rvol != null ? r.rvol.toFixed(2) + "x" : "—"} | Float: ${fmtCompact(r.floatShares)}`,
            `${xLabel}: ${params.data.value[0]} | ${yLabel}: ${params.data.value[1]}`,
          ].join("<br/>");
        },
      },
      xAxis: {
        type: "value",
        name: xLabel,
        nameLocation: "middle",
        nameGap: 18,
        nameTextStyle: { color: "#FF9900", fontSize: 9 },
        scale: true,
        axisLine: { lineStyle: { color: "#262626" } },
        axisLabel: { color: "#7A7A7A", fontSize: 9 },
        splitLine: { lineStyle: { color: "#141414" } },
      },
      yAxis: {
        type: "value",
        name: yLabel,
        nameTextStyle: { color: "#FF9900", fontSize: 9 },
        scale: true,
        axisLine: { lineStyle: { color: "#262626" } },
        axisLabel: { color: "#7A7A7A", fontSize: 9 },
        splitLine: { lineStyle: { color: "#141414" } },
      },
      series: [
        {
          type: "scatter",
          symbolSize: 7,
          data: points,
        },
      ],
    };
  }, [rows, xMetric, yMetric]);

  const columns: Column<EqsRow>[] = useMemo(
    () => [
      {
        key: "symbol",
        label: "SYM",
        sortValue: (r) => r.symbol,
        render: (r) => <span className="text-[#FF9900] font-bold">{r.symbol}</span>,
      },
      {
        key: "price",
        label: "PRICE",
        align: "right",
        sortValue: (r) => r.price,
        render: (r) => <span>{fmtPrice(r.price)}</span>,
      },
      {
        key: "chg",
        label: "CHG%",
        align: "right",
        sortValue: (r) => r.changePercent,
        render: (r) => (
          <span
            className={
              r.changePercent == null
                ? "text-[#7A7A7A]"
                : r.changePercent >= 0
                ? "text-[#00FF66]"
                : "text-[#FF3333]"
            }
          >
            {fmtPct(r.changePercent)}
          </span>
        ),
      },
      {
        key: "rvol",
        label: "RVOL",
        align: "right",
        sortValue: (r) => r.rvol,
        render: (r) => (
          <span className={r.rvol != null && r.rvol >= 2 ? "text-[#FF9900] font-bold" : ""}>
            {r.rvol != null ? `${r.rvol.toFixed(1)}x` : "—"}
          </span>
        ),
      },
      {
        key: "float",
        label: "FLOAT",
        align: "right",
        sortValue: (r) => r.floatShares,
        render: (r) => <span className="text-[#00C8FF]">{fmtCompact(r.floatShares)}</span>,
      },
      {
        key: "mcap",
        label: "MKT CAP",
        align: "right",
        sortValue: (r) => r.marketCap,
        render: (r) => <span>{fmtCompact(r.marketCap)}</span>,
      },
      {
        key: "dvol",
        label: "$VOL",
        align: "right",
        sortValue: (r) => r.dollarVol,
        render: (r) => <span>{fmtCompact(r.dollarVol)}</span>,
      },
      {
        key: "fpe",
        label: "FWD P/E",
        align: "right",
        sortValue: (r) => r.forwardPE,
        render: (r) => <span>{r.forwardPE != null ? r.forwardPE.toFixed(1) : "—"}</span>,
      },
    ],
    []
  );

  return (
    <div className="w-full h-full bg-black text-white flex flex-col overflow-hidden tabular-nums text-[10px]">
      {/* Filter Bar */}
      <div className="bg-[#121212] border-b border-[#262626] px-2 py-1 flex flex-wrap items-center gap-1.5 shrink-0">
        <label className="flex items-center gap-1 text-[#7A7A7A]">
          CAP≥$M
          <input
            type="number"
            value={mcapMinM}
            onChange={(e) => setMcapMinM(e.target.value)}
            placeholder="0"
            className="w-12 bg-black border border-[#262626] px-1 py-0.5 text-white outline-none focus:border-[#FF9900]"
          />
        </label>
        <label className="flex items-center gap-1 text-[#7A7A7A]">
          CAP≤$M
          <input
            type="number"
            value={mcapMaxM}
            onChange={(e) => setMcapMaxM(e.target.value)}
            placeholder="∞"
            className="w-12 bg-black border border-[#262626] px-1 py-0.5 text-white outline-none focus:border-[#FF9900]"
          />
        </label>
        <label className="flex items-center gap-1 text-[#7A7A7A]">
          PX≤$
          <input
            type="number"
            value={priceMax}
            onChange={(e) => setPriceMax(e.target.value)}
            placeholder="∞"
            className="w-11 bg-black border border-[#262626] px-1 py-0.5 text-white outline-none focus:border-[#FF9900]"
          />
        </label>
        <label className="flex items-center gap-1 text-[#7A7A7A]">
          VOL≥
          <input
            type="number"
            value={volMin}
            onChange={(e) => setVolMin(e.target.value)}
            placeholder="0"
            className="w-14 bg-black border border-[#262626] px-1 py-0.5 text-white outline-none focus:border-[#FF9900]"
          />
        </label>
        <label className="flex items-center gap-1 text-[#7A7A7A]">
          FLT≤M
          <input
            type="number"
            value={floatMaxM}
            onChange={(e) => setFloatMaxM(e.target.value)}
            placeholder="∞"
            className="w-12 bg-black border border-[#262626] px-1 py-0.5 text-white outline-none focus:border-[#FF9900]"
          />
        </label>
        <button
          onClick={applyFilters}
          className="px-1.5 py-0.5 bg-[#FF9900] text-black font-bold hover:brightness-110"
        >
          RUN
        </button>
        <button
          onClick={resetFilters}
          className="px-1.5 py-0.5 bg-black border border-[#262626] text-[#7A7A7A] hover:text-white"
        >
          CLR
        </button>

        <div className="flex items-center gap-1 ml-auto">
          <span className="text-[#7A7A7A]">{rows.length} HITS</span>
          <button
            onClick={() => setView("SCATTER")}
            className={`px-1.5 py-0.5 border font-bold ${
              view === "SCATTER"
                ? "bg-[#0D2B45] border-[#00C8FF] text-[#00C8FF]"
                : "bg-black border-[#262626] text-[#7A7A7A]"
            }`}
          >
            SCATTER
          </button>
          <button
            onClick={() => setView("TABLE")}
            className={`px-1.5 py-0.5 border font-bold ${
              view === "TABLE"
                ? "bg-[#0D2B45] border-[#00C8FF] text-[#00C8FF]"
                : "bg-black border-[#262626] text-[#7A7A7A]"
            }`}
          >
            TABLE
          </button>
        </div>
      </div>

      {/* Axis Selectors for Scatter */}
      {view === "SCATTER" && (
        <div className="bg-[#0A0A0A] border-b border-[#262626] px-2 py-0.5 flex items-center gap-3 shrink-0">
          <label className="flex items-center gap-1 text-[#7A7A7A]">
            X-AXIS:
            <select
              value={xMetric}
              onChange={(e) => setXMetric(e.target.value as AxisMetric)}
              className="bg-black border border-[#262626] text-[#FF9900] px-1 py-0.5 outline-none"
            >
              {AXIS_OPTIONS.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1 text-[#7A7A7A]">
            Y-AXIS:
            <select
              value={yMetric}
              onChange={(e) => setYMetric(e.target.value as AxisMetric)}
              className="bg-black border border-[#262626] text-[#00C8FF] px-1 py-0.5 outline-none"
            >
              {AXIS_OPTIONS.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <span className="text-[#7A7A7A] ml-auto">CLICK DOT TO LOAD TICKER</span>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-h-0">
        {loading && !data ? (
          <div className="w-full h-full flex items-center justify-center text-[#7A7A7A]">
            SCREENING NASDAQ UNIVERSE...
          </div>
        ) : error && !data ? (
          <div className="w-full h-full flex items-center justify-center text-[#FF3333]">ERROR: {error}</div>
        ) : view === "SCATTER" ? (
          rows.length > 0 ? (
            <EChart
              option={scatterOption}
              onClick={(params) => {
                const sym = params?.data?.symbolName;
                if (typeof sym === "string") setActiveSymbol(sym);
              }}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[#7A7A7A]">
              NO MATCHES FOR CURRENT FILTERS
            </div>
          )
        ) : (
          <DataTable
            rows={rows}
            columns={columns}
            rowKey={(r) => r.symbol}
            onRowClick={(r) => setActiveSymbol(r.symbol)}
            defaultSortKey="dvol"
            emptyText="NO SCREEN MATCHES"
          />
        )}
      </div>
    </div>
  );
}
