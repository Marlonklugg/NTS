import React, { useState } from "react";
import { FunctionComponentProps } from "./registry";
import { usePoll } from "../../hooks/usePoll";
import { fmtCompact } from "../../lib/format";

interface StatementTable {
  periods: string[];
  rows: { metric: string; values: (number | null)[] }[];
}

interface FinancialsResponse {
  symbol: string;
  freq: "annual" | "quarterly";
  income: StatementTable;
  balance: StatementTable;
  cashflow: StatementTable;
  cashRunwayMonths?: number | null;
}

function fmtStatementValue(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  if (Math.abs(val) < 1000 && !Number.isInteger(val)) {
    return val.toFixed(2);
  }
  const abs = Math.abs(val);
  if (abs >= 1000) {
    return `${val < 0 ? "-" : ""}$${fmtCompact(abs)}`;
  }
  return `$${val.toLocaleString()}`;
}

export default function Financials({ symbol }: FunctionComponentProps) {
  const [freq, setFreq] = useState<"annual" | "quarterly">("annual");
  const [stmt, setStmt] = useState<"income" | "balance" | "cashflow">("income");

  const { data, loading, error } = usePoll<FinancialsResponse>(
    `/api/financials/${encodeURIComponent(symbol)}?freq=${freq}`,
    0
  );

  const table: StatementTable | undefined = data?.[stmt];
  const runway = data?.cashRunwayMonths;

  return (
    <div className="w-full h-full bg-black text-white flex flex-col overflow-hidden tabular-nums text-[11px]">
      {/* Controls Header */}
      <div className="bg-[#121212] border-b border-[#262626] px-2 py-1 flex flex-wrap items-center justify-between gap-2 shrink-0 text-[10px]">
        <div className="flex items-center gap-1">
          {(["income", "balance", "cashflow"] as const).map((k) => (
            <button
              key={k}
              onClick={() => setStmt(k)}
              className={`px-2 py-0.5 border font-bold uppercase ${
                stmt === k
                  ? "bg-[#0D2B45] border-[#00C8FF] text-[#00C8FF]"
                  : "bg-black border-[#262626] text-[#7A7A7A] hover:text-white"
              }`}
            >
              {k === "income" ? "INCOME" : k === "balance" ? "BALANCE" : "CASH FLOW"}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {runway != null && (
            <span
              className={`px-1.5 py-0.5 border font-bold ${
                runway < 12
                  ? "bg-[#3B0A0A] border-[#FF3333] text-[#FF3333]"
                  : "bg-[#2A1A00] border-[#FF9900] text-[#FF9900]"
              }`}
            >
              RUNWAY: {runway.toFixed(1)} MO
            </span>
          )}
          <div className="flex items-center">
            {(["annual", "quarterly"] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFreq(f)}
                className={`px-2 py-0.5 border font-bold uppercase ${
                  freq === f
                    ? "bg-[#FF9900] text-black border-[#FF9900]"
                    : "bg-black text-[#7A7A7A] border-[#262626] hover:text-white"
                }`}
              >
                {f === "annual" ? "ANN" : "QTR"}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Statement Table */}
      <div className="flex-1 overflow-auto">
        {loading && !data ? (
          <div className="py-6 text-center text-[#7A7A7A]">LOADING {symbol} FINANCIALS...</div>
        ) : error && !data ? (
          <div className="py-6 text-center text-[#FF3333]">ERROR: {error}</div>
        ) : !table || table.rows.length === 0 ? (
          <div className="py-6 text-center text-[#7A7A7A]">N/A — NO STATEMENT DATA</div>
        ) : (
          <table className="w-full border-collapse text-[10px]">
            <thead className="sticky top-0 bg-[#0A0A0A] border-b border-[#262626] z-10">
              <tr>
                <th className="text-left px-2 py-1 text-[#FF9900] font-semibold border-r border-[#262626]">
                  LINE ITEM
                </th>
                {table.periods.map((p) => (
                  <th
                    key={p}
                    className="text-right px-2 py-1 text-[#FF9900] font-semibold border-r border-[#262626] last:border-r-0 whitespace-nowrap"
                  >
                    {p}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row) => (
                <tr key={row.metric} className="border-b border-[#191919] hover:bg-[#121212]">
                  <td className="px-2 py-0.5 text-[#D4D4D4] border-r border-[#191919] max-w-[220px] truncate">
                    {row.metric}
                  </td>
                  {table.periods.map((_, idx) => {
                    const v = row.values[idx];
                    return (
                      <td
                        key={idx}
                        className={`px-2 py-0.5 text-right border-r border-[#191919] last:border-r-0 whitespace-nowrap ${
                          v == null ? "text-[#7A7A7A]" : v < 0 ? "text-[#FF3333]" : "text-white"
                        }`}
                      >
                        {fmtStatementValue(v)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
