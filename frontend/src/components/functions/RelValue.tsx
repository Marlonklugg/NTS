import React, { useMemo } from "react";
import { FunctionComponentProps } from "./registry";
import { Column, DataTable } from "../DataTable";
import { usePoll } from "../../hooks/usePoll";
import { useTradingStore } from "../../store/tradingStore";
import { fmtCompact, fmtPct, fmtPrice } from "../../lib/format";

interface RvRow {
  symbol: string;
  name: string;
  isTarget: boolean;
  price: number | null;
  changePercent: number | null;
  marketCap: number | null;
  trailingPE: number | null;
  forwardPE: number | null;
  rvol: number | null;
  fiftyTwoWeekChangePercent: number | null;
}

interface StatPair {
  mean: number | null;
  median: number | null;
}

interface RvResponse {
  symbol: string;
  rows: RvRow[];
  summary: {
    changePercent?: StatPair;
    trailingPE?: StatPair;
    forwardPE?: StatPair;
    marketCap?: StatPair;
  };
}

export default function RelValue({ symbol }: FunctionComponentProps) {
  const setActiveSymbol = useTradingStore((s) => s.setActiveSymbol);
  const { data, loading, error } = usePoll<RvResponse>(
    `/api/rv/${encodeURIComponent(symbol)}`,
    30000
  );

  const columns: Column<RvRow>[] = useMemo(
    () => [
      {
        key: "symbol",
        label: "SYMBOL",
        sortValue: (r) => r.symbol,
        render: (r) => (
          <span className={r.isTarget ? "text-[#FF9900] font-bold" : "text-[#00C8FF] font-semibold"}>
            {r.symbol}
          </span>
        ),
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
        key: "mcap",
        label: "MKT CAP",
        align: "right",
        sortValue: (r) => r.marketCap,
        render: (r) => <span>{fmtCompact(r.marketCap)}</span>,
      },
      {
        key: "tpe",
        label: "TRAIL P/E",
        align: "right",
        sortValue: (r) => r.trailingPE,
        render: (r) => <span>{r.trailingPE != null ? r.trailingPE.toFixed(2) : "—"}</span>,
      },
      {
        key: "fpe",
        label: "FWD P/E",
        align: "right",
        sortValue: (r) => r.forwardPE,
        render: (r) => <span>{r.forwardPE != null ? r.forwardPE.toFixed(2) : "—"}</span>,
      },
      {
        key: "rvol",
        label: "RVOL",
        align: "right",
        sortValue: (r) => r.rvol,
        render: (r) => (
          <span className={r.rvol != null && r.rvol >= 2 ? "text-[#FF9900] font-bold" : ""}>
            {r.rvol != null ? `${r.rvol.toFixed(2)}x` : "—"}
          </span>
        ),
      },
      {
        key: "w52",
        label: "52W%",
        align: "right",
        sortValue: (r) => r.fiftyTwoWeekChangePercent,
        render: (r) => (
          <span
            className={
              r.fiftyTwoWeekChangePercent == null
                ? "text-[#7A7A7A]"
                : r.fiftyTwoWeekChangePercent >= 0
                ? "text-[#00FF66]"
                : "text-[#FF3333]"
            }
          >
            {fmtPct(r.fiftyTwoWeekChangePercent)}
          </span>
        ),
      },
    ],
    []
  );

  const summary = data?.summary;

  return (
    <div className="w-full h-full bg-black text-white flex flex-col overflow-hidden tabular-nums text-[11px]">
      {loading && !data ? (
        <div className="flex-1 flex items-center justify-center text-[#7A7A7A]">
          LOADING {symbol} PEER COMP...
        </div>
      ) : error && !data ? (
        <div className="flex-1 flex items-center justify-center text-[#FF3333]">ERROR: {error}</div>
      ) : (
        <>
          <div className="flex-1 min-h-0">
            <DataTable
              rows={data?.rows || []}
              columns={columns}
              rowKey={(r) => r.symbol}
              onRowClick={(r) => setActiveSymbol(r.symbol)}
              rowClassName={(r) => (r.isTarget ? "bg-[#0D2B45] font-bold" : "")}
              emptyText="N/A — NO PEER DATA"
            />
          </div>

          {/* Bottom Summary Row: MEAN & MEDIAN */}
          {summary && (
            <div className="bg-[#0A0A0A] border-t border-[#262626] shrink-0 text-[10px]">
              <table className="w-full border-collapse">
                <tbody>
                  <tr className="border-b border-[#191919]">
                    <td className="px-2 py-0.5 font-bold text-[#FF9900] w-24">PEER MEAN</td>
                    <td className="px-2 py-0.5 text-right text-[#7A7A7A]">
                      CHG%:{" "}
                      <span className="text-white">{fmtPct(summary.changePercent?.mean)}</span>
                    </td>
                    <td className="px-2 py-0.5 text-right text-[#7A7A7A]">
                      CAP: <span className="text-white">{fmtCompact(summary.marketCap?.mean)}</span>
                    </td>
                    <td className="px-2 py-0.5 text-right text-[#7A7A7A]">
                      T-P/E:{" "}
                      <span className="text-white">
                        {summary.trailingPE?.mean != null ? summary.trailingPE.mean.toFixed(2) : "—"}
                      </span>
                    </td>
                    <td className="px-2 py-0.5 text-right text-[#7A7A7A]">
                      F-P/E:{" "}
                      <span className="text-white">
                        {summary.forwardPE?.mean != null ? summary.forwardPE.mean.toFixed(2) : "—"}
                      </span>
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2 py-0.5 font-bold text-[#00C8FF] w-24">PEER MEDIAN</td>
                    <td className="px-2 py-0.5 text-right text-[#7A7A7A]">
                      CHG%:{" "}
                      <span className="text-white">{fmtPct(summary.changePercent?.median)}</span>
                    </td>
                    <td className="px-2 py-0.5 text-right text-[#7A7A7A]">
                      CAP: <span className="text-white">{fmtCompact(summary.marketCap?.median)}</span>
                    </td>
                    <td className="px-2 py-0.5 text-right text-[#7A7A7A]">
                      T-P/E:{" "}
                      <span className="text-white">
                        {summary.trailingPE?.median != null ? summary.trailingPE.median.toFixed(2) : "—"}
                      </span>
                    </td>
                    <td className="px-2 py-0.5 text-right text-[#7A7A7A]">
                      F-P/E:{" "}
                      <span className="text-white">
                        {summary.forwardPE?.median != null ? summary.forwardPE.median.toFixed(2) : "—"}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
