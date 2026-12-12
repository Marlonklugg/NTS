import React, { useMemo, useState } from "react";
import { FunctionComponentProps } from "./registry";
import { Column, DataTable } from "../DataTable";
import { usePoll } from "../../hooks/usePoll";
import { fmtCompact } from "../../lib/format";

interface HoldersResponse {
  symbol: string;
  major: Record<string, number | string | null>;
  institutional: Record<string, any>[];
  insiders: Record<string, any>[];
}

const MAJOR_LABELS: Record<string, string> = {
  insidersPercentHeld: "INSIDERS HELD %",
  institutionsPercentHeld: "INST HELD %",
  institutionsFloatPercentHeld: "INST % OF FLOAT",
  institutionsCount: "INST COUNT",
};

function fmtMajorVal(key: string, val: number | string | null | undefined): string {
  if (val === null || val === undefined) return "—";
  if (typeof val === "number") {
    if (key.toLowerCase().includes("count")) return val.toLocaleString();
    if (key.toLowerCase().includes("percent") || Math.abs(val) <= 1.5) {
      return `${(val * 100).toFixed(2)}%`;
    }
    return fmtCompact(val);
  }
  return String(val);
}

export default function Holders({ symbol }: FunctionComponentProps) {
  const [view, setView] = useState<"INST" | "INSIDERS">("INST");
  const { data, loading, error } = usePoll<HoldersResponse>(
    `/api/holders/${encodeURIComponent(symbol)}`,
    0
  );

  const instCols: Column<Record<string, any>>[] = useMemo(
    () => [
      {
        key: "holder",
        label: "INSTITUTION",
        sortValue: (r) => r.Holder || r.holder || "",
        render: (r) => (
          <span className="text-white truncate max-w-[160px] inline-block">
            {r.Holder || r.holder || "—"}
          </span>
        ),
      },
      {
        key: "shares",
        label: "SHARES",
        align: "right",
        sortValue: (r) => Number(r.Shares ?? r.shares ?? 0),
        render: (r) => <span className="text-[#00C8FF]">{fmtCompact(r.Shares ?? r.shares)}</span>,
      },
      {
        key: "pct",
        label: "% OUT",
        align: "right",
        sortValue: (r) => Number(r.pctHeld ?? r["% Out"] ?? 0),
        render: (r) => {
          const v = r.pctHeld ?? r["% Out"];
          return <span>{typeof v === "number" ? `${(v * 100).toFixed(2)}%` : "—"}</span>;
        },
      },
      {
        key: "val",
        label: "VALUE",
        align: "right",
        sortValue: (r) => Number(r.Value ?? r.value ?? 0),
        render: (r) => <span>{r.Value != null ? `$${fmtCompact(r.Value)}` : "—"}</span>,
      },
      {
        key: "date",
        label: "REPORTED",
        align: "right",
        sortValue: (r) => String(r["Date Reported"] || r.dateReported || ""),
        render: (r) => {
          const d = r["Date Reported"] || r.dateReported;
          return <span className="text-[#7A7A7A]">{d ? String(d).slice(0, 10) : "—"}</span>;
        },
      },
    ],
    []
  );

  const insiderCols: Column<Record<string, any>>[] = useMemo(
    () => [
      {
        key: "date",
        label: "DATE",
        sortValue: (r) => String(r["Start Date"] || r.startDate || ""),
        render: (r) => {
          const d = r["Start Date"] || r.startDate;
          return <span className="text-[#7A7A7A]">{d ? String(d).slice(0, 10) : "—"}</span>;
        },
      },
      {
        key: "insider",
        label: "INSIDER / ROLE",
        sortValue: (r) => r.Insider || r.filerName || "",
        render: (r) => (
          <div className="max-w-[140px] truncate">
            <span className="text-white">{r.Insider || r.filerName || "—"}</span>
            {r.Position && <span className="text-[#7A7A7A] ml-1">({r.Position})</span>}
          </div>
        ),
      },
      {
        key: "tx",
        label: "FORM 4 ACTION",
        sortValue: (r) => r.Transaction || r.Text || "",
        render: (r) => {
          const txt = String(r.Transaction || r.Text || "—");
          const upper = txt.toUpperCase();
          const cls = upper.includes("SALE") || upper.includes("SELL")
            ? "text-[#FF3333]"
            : upper.includes("PURCHASE") || upper.includes("BUY")
            ? "text-[#00FF66]"
            : "text-[#FF9900]";
          return <span className={`${cls} truncate max-w-[140px] inline-block`}>{txt}</span>;
        },
      },
      {
        key: "shares",
        label: "SHARES",
        align: "right",
        sortValue: (r) => Number(r.Shares ?? r.shares ?? 0),
        render: (r) => <span>{fmtCompact(r.Shares ?? r.shares)}</span>,
      },
      {
        key: "val",
        label: "VALUE",
        align: "right",
        sortValue: (r) => Number(r.Value ?? r.value ?? 0),
        render: (r) => <span>{r.Value != null ? `$${fmtCompact(r.Value)}` : "—"}</span>,
      },
    ],
    []
  );

  const majorEntries = Object.entries(data?.major || {});

  return (
    <div className="w-full h-full bg-black text-white flex flex-col overflow-hidden tabular-nums text-[11px]">
      {loading && !data ? (
        <div className="flex-1 flex items-center justify-center text-[#7A7A7A]">LOADING {symbol} HOLDERS...</div>
      ) : error && !data ? (
        <div className="flex-1 flex items-center justify-center text-[#FF3333]">ERROR: {error}</div>
      ) : (
        <>
          {/* Major Holders Summary Grid */}
          <div className="bg-[#0A0A0A] border-b border-[#262626] p-2 shrink-0">
            <div className="text-[10px] text-[#FF9900] font-bold mb-1">MAJOR HOLDERS BREAKDOWN</div>
            {majorEntries.length === 0 ? (
              <div className="text-[10px] text-[#7A7A7A]">N/A</div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {majorEntries.map(([k, v]) => (
                  <div key={k} className="bg-[#121212] border border-[#262626] px-2 py-1">
                    <div className="text-[9px] text-[#7A7A7A] truncate">{MAJOR_LABELS[k] || k}</div>
                    <div className="text-[11px] font-bold text-[#00C8FF]">{fmtMajorVal(k, v)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Toggle Sub-tabs */}
          <div className="bg-[#121212] border-b border-[#262626] px-2 py-1 flex items-center gap-1 shrink-0 text-[10px]">
            <button
              onClick={() => setView("INST")}
              className={`px-2 py-0.5 border font-bold ${
                view === "INST"
                  ? "bg-[#FF9900] text-black border-[#FF9900]"
                  : "bg-black text-[#7A7A7A] border-[#262626] hover:text-white"
              }`}
            >
              TOP INSTITUTIONAL ({data?.institutional?.length ?? 0})
            </button>
            <button
              onClick={() => setView("INSIDERS")}
              className={`px-2 py-0.5 border font-bold ${
                view === "INSIDERS"
                  ? "bg-[#FF9900] text-black border-[#FF9900]"
                  : "bg-black text-[#7A7A7A] border-[#262626] hover:text-white"
              }`}
            >
              FORM 4 INSIDERS ({data?.insiders?.length ?? 0})
            </button>
          </div>

          {/* Active Table */}
          <div className="flex-1 min-h-0">
            {view === "INST" ? (
              <DataTable
                rows={data?.institutional || []}
                columns={instCols}
                rowKey={(r, i) => `${r.Holder || i}-${i}`}
                emptyText="N/A — NO INSTITUTIONAL HOLDER DATA"
              />
            ) : (
              <DataTable
                rows={data?.insiders || []}
                columns={insiderCols}
                rowKey={(r, i) => `${r.Insider || i}-${i}`}
                emptyText="N/A — NO FORM 4 INSIDER TRANSACTIONS"
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}
