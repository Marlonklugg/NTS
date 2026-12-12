import React, { useState } from "react";
import { FunctionComponentProps } from "./registry";
import { usePoll } from "../../hooks/usePoll";
import { useTradingStore } from "../../store/tradingStore";
import { fmtCompact, fmtPct, fmtPrice } from "../../lib/format";

interface MoverRow {
  symbol: string;
  name: string;
  price: number;
  changePercent: number | null;
  volume: number;
  dollarVol: number;
  marketCap: number;
  rvol: number | null;
  tier: string;
}

interface MoversResponse {
  scope: string;
  gainers: MoverRow[];
  losers: MoverRow[];
  active: MoverRow[];
}

export default function Movers(_props: FunctionComponentProps) {
  const [scope, setScope] = useState<"all" | "ndx100">("all");
  const setActiveSymbol = useTradingStore((s) => s.setActiveSymbol);

  const { data, loading, error } = usePoll<MoversResponse>(
    `/api/movers?scope=${scope}`,
    15000
  );

  const renderList = (title: string, accent: string, rows: MoverRow[], mode: "chg" | "vol") => (
    <div className="flex flex-col min-h-0 bg-black">
      <div className={`px-2 py-0.5 bg-[#0A0A0A] border-b border-[#262626] font-bold text-[10px] shrink-0 ${accent}`}>
        {title}
      </div>
      <div className="flex-1 overflow-auto">
        {rows.length === 0 ? (
          <div className="p-3 text-center text-[#7A7A7A] text-[10px]">N/A</div>
        ) : (
          <table className="w-full border-collapse text-[10px]">
            <thead className="sticky top-0 bg-[#121212] border-b border-[#262626] text-[#7A7A7A]">
              <tr>
                <th className="px-1.5 py-0.5 text-left">#</th>
                <th className="px-1.5 py-0.5 text-left">SYM</th>
                <th className="px-1.5 py-0.5 text-right">PX</th>
                <th className="px-1.5 py-0.5 text-right">{mode === "vol" ? "VOL" : "CHG%"}</th>
                <th className="px-1.5 py-0.5 text-right">{mode === "vol" ? "CHG%" : "RVOL"}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => (
                <tr
                  key={r.symbol}
                  onClick={() => setActiveSymbol(r.symbol)}
                  className="border-b border-[#191919] hover:bg-[#121212] cursor-pointer"
                >
                  <td className="px-1.5 py-0.5 text-[#7A7A7A]">{idx + 1}</td>
                  <td className="px-1.5 py-0.5 font-bold text-[#FF9900]">{r.symbol}</td>
                  <td className="px-1.5 py-0.5 text-right">{fmtPrice(r.price)}</td>
                  {mode === "vol" ? (
                    <>
                      <td className="px-1.5 py-0.5 text-right text-[#00C8FF]">{fmtCompact(r.volume)}</td>
                      <td
                        className={`px-1.5 py-0.5 text-right ${
                          r.changePercent == null
                            ? "text-[#7A7A7A]"
                            : r.changePercent >= 0
                            ? "text-[#00FF66]"
                            : "text-[#FF3333]"
                        }`}
                      >
                        {fmtPct(r.changePercent)}
                      </td>
                    </>
                  ) : (
                    <>
                      <td
                        className={`px-1.5 py-0.5 text-right font-bold ${
                          r.changePercent == null
                            ? "text-[#7A7A7A]"
                            : r.changePercent >= 0
                            ? "text-[#00FF66]"
                            : "text-[#FF3333]"
                        }`}
                      >
                        {fmtPct(r.changePercent)}
                      </td>
                      <td className="px-1.5 py-0.5 text-right text-[#A3A3A3]">
                        {r.rvol != null ? `${r.rvol.toFixed(1)}x` : "—"}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );

  return (
    <div className="w-full h-full bg-black text-white flex flex-col overflow-hidden tabular-nums text-[10px]">
      {/* Scope Toggle Header */}
      <div className="bg-[#121212] border-b border-[#262626] px-2 py-1 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1">
          <button
            onClick={() => setScope("all")}
            className={`px-2 py-0.5 border font-bold ${
              scope === "all"
                ? "bg-[#FF9900] text-black border-[#FF9900]"
                : "bg-black text-[#7A7A7A] border-[#262626] hover:text-white"
            }`}
          >
            FULL NASDAQ
          </button>
          <button
            onClick={() => setScope("ndx100")}
            className={`px-2 py-0.5 border font-bold ${
              scope === "ndx100"
                ? "bg-[#FF9900] text-black border-[#FF9900]"
                : "bg-black text-[#7A7A7A] border-[#262626] hover:text-white"
            }`}
          >
            NDX-100 (APPROX)
          </button>
        </div>
        <span className="text-[#7A7A7A]">CLICK ROW TO LOAD TICKER</span>
      </div>

      {loading && !data ? (
        <div className="flex-1 flex items-center justify-center text-[#7A7A7A]">LOADING MOVERS...</div>
      ) : error && !data ? (
        <div className="flex-1 flex items-center justify-center text-[#FF3333]">ERROR: {error}</div>
      ) : (
        <div className="flex-1 min-h-0 grid grid-cols-3 divide-x divide-[#262626]">
          {renderList("TOP GAINERS", "text-[#00FF66]", data?.gainers || [], "chg")}
          {renderList("TOP LOSERS", "text-[#FF3333]", data?.losers || [], "chg")}
          {renderList("MOST ACTIVE", "text-[#00C8FF]", data?.active || [], "vol")}
        </div>
      )}
    </div>
  );
}
