import React, { useMemo } from "react";
import { FunctionComponentProps } from "./registry";
import { Column, DataTable } from "../DataTable";
import { usePoll } from "../../hooks/usePoll";
import { useTradingStore } from "../../store/tradingStore";
import { fmtPct, fmtPrice } from "../../lib/format";

interface IndexRow {
  symbol: string;
  label: string;
  price: number | null;
  change: number | null;
  changePercent: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  prevClose: number | null;
  marketState: string | null;
}

export default function Indices(_props: FunctionComponentProps) {
  const setActiveSymbol = useTradingStore((s) => s.setActiveSymbol);
  const { data, loading, error } = usePoll<{ indices: IndexRow[] }>("/api/indices", 30000);

  const columns: Column<IndexRow>[] = useMemo(
    () => [
      {
        key: "symbol",
        label: "TICKER",
        sortValue: (r) => r.symbol,
        render: (r) => <span className="text-[#FF9900] font-bold">{r.symbol}</span>,
      },
      {
        key: "label",
        label: "INDEX",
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
      {
        key: "low",
        label: "LOW",
        align: "right",
        sortValue: (r) => r.dayLow,
        render: (r) => <span className="text-[#A3A3A3]">{fmtPrice(r.dayLow)}</span>,
      },
      {
        key: "high",
        label: "HIGH",
        align: "right",
        sortValue: (r) => r.dayHigh,
        render: (r) => <span className="text-[#A3A3A3]">{fmtPrice(r.dayHigh)}</span>,
      },
      {
        key: "prev",
        label: "PREV",
        align: "right",
        sortValue: (r) => r.prevClose,
        render: (r) => <span className="text-[#7A7A7A]">{fmtPrice(r.prevClose)}</span>,
      },
      {
        key: "state",
        label: "STATE",
        align: "center",
        sortValue: (r) => r.marketState || "",
        render: (r) => (
          <span className="text-[9px] text-[#00C8FF]">{r.marketState || "—"}</span>
        ),
      },
    ],
    []
  );

  return (
    <div className="w-full h-full bg-black text-white flex flex-col overflow-hidden tabular-nums">
      {loading && !data ? (
        <div className="flex-1 flex items-center justify-center text-[#7A7A7A]">LOADING WORLD INDICES...</div>
      ) : error && !data ? (
        <div className="flex-1 flex items-center justify-center text-[#FF3333]">ERROR: {error}</div>
      ) : (
        <DataTable
          rows={data?.indices || []}
          columns={columns}
          rowKey={(r) => r.symbol}
          onRowClick={(r) => setActiveSymbol(r.symbol)}
          emptyText="N/A — NO INDEX DATA"
        />
      )}
    </div>
  );
}
