import React, { useEffect, useMemo, useState } from "react";
import { Column, DataTable } from "../../components/DataTable";
import { apiGet } from "../../lib/api";
import { useTradingStore } from "../../store/tradingStore";
import { HaltRow } from "../../types";
import { FunctionComponentProps } from "./registry";

const HALT_CODE_DESCRIPTIONS: Record<string, string> = {
  LUDP: "LULD Volatility Pause",
  LUDS: "LULD Volatility Pause (Straddle)",
  T1: "News Pending",
  T2: "News Dissemination",
  T5: "Single Stock Trading Pause",
  T6: "Extraordinary Market Activity",
  T12: "Information Requested by Nasdaq",
  M: "Volatility Trading Pause",
  H4: "Non-Compliance",
  H9: "Not Current in Filings",
  H10: "SEC Trading Suspension",
  H11: "Regulatory Concern",
  O1: "Operations Halt",
  MWC1: "Market-Wide Circuit Breaker Level 1",
  MWC2: "Market-Wide Circuit Breaker Level 2",
  MWC3: "Market-Wide Circuit Breaker Level 3",
};

function isNasdaqMarket(market: string | undefined | null): boolean {
  const m = (market || "").trim().toUpperCase();
  return m.includes("NASDAQ") || m === "Q" || m === "G" || m === "S" || m === "NSDQ";
}

const Halts: React.FC<FunctionComponentProps> = () => {
  const halts = useTradingStore((s) => s.halts);
  const setActiveSymbol = useTradingStore((s) => s.setActiveSymbol);
  const applyWsBatch = useTradingStore((s) => s.applyWsBatch);
  const [nasdaqOnly, setNasdaqOnly] = useState<boolean>(true);

  useEffect(() => {
    if (halts.length === 0) {
      apiGet<{ rows: HaltRow[] }>("/api/halts")
        .then((res) => {
          if (res?.rows && res.rows.length > 0) {
            applyWsBatch({ halts: res.rows });
          }
        })
        .catch(() => {});
    }
  }, [halts.length, applyWsBatch]);

  const filtered = useMemo(() => {
    if (!nasdaqOnly) return halts;
    return halts.filter((h) => isNasdaqMarket(h.market));
  }, [halts, nasdaqOnly]);

  const columns: Column<HaltRow>[] = [
    {
      key: "haltTime",
      label: "TIME",
      align: "left",
      sortValue: (r) => `${r.haltDate} ${r.haltTime}`,
      render: (r) => <span className="text-[#D4D4D4]">{r.haltTime || "—"}</span>,
    },
    {
      key: "symbol",
      label: "SYM",
      align: "left",
      sortValue: (r) => r.symbol,
      render: (r) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (r.symbol) setActiveSymbol(r.symbol);
          }}
          className="font-bold text-[#FF9900] hover:underline text-left"
        >
          {r.symbol}
        </button>
      ),
    },
    {
      key: "reasonCode",
      label: "CODE",
      align: "center",
      sortValue: (r) => r.reasonCode,
      render: (r) => {
        const code = (r.reasonCode || "").trim().toUpperCase();
        const desc = HALT_CODE_DESCRIPTIONS[code] || `Halt Reason Code: ${code || "Unknown"}`;
        const isSevere = code === "H10" || code === "H11" || code.startsWith("MWC");
        return (
          <span
            title={desc}
            className={`px-1 py-0 border font-semibold cursor-help ${
              isSevere
                ? "border-[#FF3333] text-[#FF3333] bg-[#1A0505]"
                : "border-[#FF9900] text-[#FF9900] bg-[#140D00]"
            }`}
          >
            {code || "—"}
          </span>
        );
      },
    },
    {
      key: "market",
      label: "MKT",
      align: "left",
      sortValue: (r) => r.market,
      render: (r) => <span className="text-[#00C8FF]">{r.market || "—"}</span>,
    },
    {
      key: "pauseThresholdPrice",
      label: "PAUSE PX",
      align: "right",
      sortValue: (r) => (r.pauseThresholdPrice ? parseFloat(r.pauseThresholdPrice) || 0 : -1),
      render: (r) => <span className="text-white">{r.pauseThresholdPrice || "—"}</span>,
    },
    {
      key: "resume",
      label: "RESUME",
      align: "right",
      sortValue: (r) => r.resumptionTradeTime || r.resumptionQuoteTime || "",
      render: (r) => {
        const resume = r.resumptionTradeTime || r.resumptionQuoteTime;
        return resume ? (
          <span className="text-[#00FF66]">{resume}</span>
        ) : (
          <span className="text-[#FF3333] font-semibold">PENDING</span>
        );
      },
    },
  ];

  return (
    <div className="w-full h-full min-w-0 min-h-0 flex flex-col bg-black text-white select-none overflow-hidden">
      {/* Top Toolbar */}
      <div className="flex items-center justify-between gap-1 px-2 py-1 bg-[#0A0A0A] border-b border-[#262626] font-sans text-[10px] shrink-0 min-w-0">
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            onClick={() => setNasdaqOnly(true)}
            className={`px-2 py-0.5 border font-semibold whitespace-nowrap ${
              nasdaqOnly
                ? "bg-[#FF9900] text-black border-[#FF9900]"
                : "bg-[#121212] text-[#A3A3A3] border-[#262626] hover:text-white"
            }`}
          >
            NASDAQ ONLY
          </button>
          <button
            type="button"
            onClick={() => setNasdaqOnly(false)}
            className={`px-2 py-0.5 border font-semibold whitespace-nowrap ${
              !nasdaqOnly
                ? "bg-[#00C8FF] text-black border-[#00C8FF]"
                : "bg-[#121212] text-[#A3A3A3] border-[#262626] hover:text-white"
            }`}
          >
            ALL MARKETS
          </button>
        </div>

        <div className="font-mono text-[#7A7A7A] tabular-nums whitespace-nowrap shrink-0">
          HALTS: <span className="text-white font-semibold">{filtered.length}</span> / {halts.length}
        </div>
      </div>

      {/* Halts Table */}
      <div className="flex-1 min-h-0 min-w-0 overflow-hidden">
        <DataTable
          rows={filtered}
          columns={columns}
          rowKey={(r, i) => `${r.symbol}-${r.haltTime}-${i}`}
          onRowClick={(r) => {
            if (r.symbol) setActiveSymbol(r.symbol);
          }}
          emptyText="NO ACTIVE OR RECENT HALTS"
        />
      </div>
    </div>
  );
};

export default Halts;
