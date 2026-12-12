import React, { useEffect, useMemo, useState } from "react";
import { FunctionComponentProps } from "./registry";
import { usePoll } from "../../hooks/usePoll";
import { fmtCompact, fmtPrice } from "../../lib/format";

interface OptionContract {
  strike: number;
  bid?: number | null;
  ask?: number | null;
  lastPrice?: number | null;
  impliedVolatility?: number | null;
  volume?: number | null;
  openInterest?: number | null;
  inTheMoney?: boolean;
}

interface OptionsChainResponse {
  symbol: string;
  expirations: string[];
  selectedExpiry: string | null;
  spot: number | null;
  calls: OptionContract[];
  puts: OptionContract[];
  pcrVolume: number | null;
  pcrOI: number | null;
}

export default function OptionMonitor({ symbol }: FunctionComponentProps) {
  const [expiry, setExpiry] = useState<string>("");

  useEffect(() => {
    setExpiry("");
  }, [symbol]);

  const url = expiry
    ? `/api/options/${encodeURIComponent(symbol)}?expiry=${encodeURIComponent(expiry)}`
    : `/api/options/${encodeURIComponent(symbol)}`;

  const { data, loading, error } = usePoll<OptionsChainResponse>(url, 30000);

  const rows = useMemo(() => {
    const callMap = new Map<number, OptionContract>();
    const putMap = new Map<number, OptionContract>();
    const strikeSet = new Set<number>();

    for (const c of data?.calls || []) {
      callMap.set(c.strike, c);
      strikeSet.add(c.strike);
    }
    for (const p of data?.puts || []) {
      putMap.set(p.strike, p);
      strikeSet.add(p.strike);
    }

    return Array.from(strikeSet)
      .sort((a, b) => a - b)
      .map((strike) => ({
        strike,
        call: callMap.get(strike),
        put: putMap.get(strike),
      }));
  }, [data?.calls, data?.puts]);

  const spot = data?.spot;
  const activeExpiry = expiry || data?.selectedExpiry || "";

  const fmtIv = (iv: number | null | undefined) =>
    iv != null && Number.isFinite(iv) ? `${(iv * 100).toFixed(1)}%` : "—";

  return (
    <div className="w-full h-full bg-black text-white flex flex-col overflow-hidden tabular-nums text-[10px]">
      {/* Header Bar */}
      <div className="bg-[#121212] border-b border-[#262626] px-2 py-1 flex flex-wrap items-center justify-between gap-2 shrink-0">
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

        <div className="flex items-center gap-3">
          <span className="text-[#7A7A7A]">
            SPOT <span className="text-white font-bold">{fmtPrice(spot)}</span>
          </span>
          <span className="text-[#7A7A7A]">
            PCR VOL{" "}
            <span className="text-[#00C8FF] font-bold">
              {data?.pcrVolume != null ? data.pcrVolume.toFixed(3) : "—"}
            </span>
          </span>
          <span className="text-[#7A7A7A]">
            PCR OI{" "}
            <span className="text-[#B366FF] font-bold">
              {data?.pcrOI != null ? data.pcrOI.toFixed(3) : "—"}
            </span>
          </span>
        </div>
      </div>

      {/* Split Chain Table */}
      <div className="flex-1 overflow-auto">
        {loading && !data ? (
          <div className="py-6 text-center text-[#7A7A7A]">LOADING {symbol} OPTIONS CHAIN...</div>
        ) : error && !data ? (
          <div className="py-6 text-center text-[#FF3333]">ERROR: {error}</div>
        ) : rows.length === 0 ? (
          <div className="py-6 text-center text-[#7A7A7A]">N/A — NO OPTIONS AVAILABLE</div>
        ) : (
          <table className="w-full border-collapse text-[10px]">
            <thead className="sticky top-0 z-10 bg-[#0A0A0A] border-b border-[#262626]">
              <tr>
                <th colSpan={6} className="text-center py-0.5 text-[#00FF66] border-r border-[#262626] bg-[#0A0A0A]">
                  CALLS
                </th>
                <th className="text-center py-0.5 text-[#FF9900] border-r border-[#262626] bg-[#121212]">
                  STRIKE
                </th>
                <th colSpan={6} className="text-center py-0.5 text-[#FF3333] bg-[#0A0A0A]">
                  PUTS
                </th>
              </tr>
              <tr className="border-t border-[#262626] text-[#7A7A7A]">
                <th className="px-1 py-0.5 text-right border-r border-[#191919]">OI</th>
                <th className="px-1 py-0.5 text-right border-r border-[#191919]">VOL</th>
                <th className="px-1 py-0.5 text-right border-r border-[#191919]">IV%</th>
                <th className="px-1 py-0.5 text-right border-r border-[#191919]">LAST</th>
                <th className="px-1 py-0.5 text-right border-r border-[#191919]">BID</th>
                <th className="px-1 py-0.5 text-right border-r border-[#262626]">ASK</th>
                <th className="px-2 py-0.5 text-center border-r border-[#262626] bg-[#121212] text-[#FF9900]">
                  K
                </th>
                <th className="px-1 py-0.5 text-right border-r border-[#191919]">BID</th>
                <th className="px-1 py-0.5 text-right border-r border-[#191919]">ASK</th>
                <th className="px-1 py-0.5 text-right border-r border-[#191919]">LAST</th>
                <th className="px-1 py-0.5 text-right border-r border-[#191919]">IV%</th>
                <th className="px-1 py-0.5 text-right border-r border-[#191919]">VOL</th>
                <th className="px-1 py-0.5 text-right">OI</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ strike, call, put }) => {
                const callItm = call?.inTheMoney ?? (spot != null && strike < spot);
                const putItm = put?.inTheMoney ?? (spot != null && strike > spot);
                const callBg = callItm ? "bg-[#0D2B45]" : "bg-black";
                const putBg = putItm ? "bg-[#0D2B45]" : "bg-black";

                return (
                  <tr key={strike} className="border-b border-[#191919] hover:brightness-125">
                    <td className={`px-1 py-0.5 text-right border-r border-[#191919] text-[#A3A3A3] ${callBg}`}>
                      {fmtCompact(call?.openInterest)}
                    </td>
                    <td className={`px-1 py-0.5 text-right border-r border-[#191919] ${callBg}`}>
                      {fmtCompact(call?.volume)}
                    </td>
                    <td className={`px-1 py-0.5 text-right border-r border-[#191919] text-[#00C8FF] ${callBg}`}>
                      {fmtIv(call?.impliedVolatility)}
                    </td>
                    <td className={`px-1 py-0.5 text-right border-r border-[#191919] ${callBg}`}>
                      {fmtPrice(call?.lastPrice)}
                    </td>
                    <td className={`px-1 py-0.5 text-right border-r border-[#191919] text-[#00FF66] ${callBg}`}>
                      {fmtPrice(call?.bid)}
                    </td>
                    <td className={`px-1 py-0.5 text-right border-r border-[#262626] text-[#FF3333] ${callBg}`}>
                      {fmtPrice(call?.ask)}
                    </td>

                    <td className="px-2 py-0.5 text-center font-bold text-[#FF9900] bg-[#121212] border-r border-[#262626]">
                      {fmtPrice(strike)}
                    </td>

                    <td className={`px-1 py-0.5 text-right border-r border-[#191919] text-[#00FF66] ${putBg}`}>
                      {fmtPrice(put?.bid)}
                    </td>
                    <td className={`px-1 py-0.5 text-right border-r border-[#191919] text-[#FF3333] ${putBg}`}>
                      {fmtPrice(put?.ask)}
                    </td>
                    <td className={`px-1 py-0.5 text-right border-r border-[#191919] ${putBg}`}>
                      {fmtPrice(put?.lastPrice)}
                    </td>
                    <td className={`px-1 py-0.5 text-right border-r border-[#191919] text-[#B366FF] ${putBg}`}>
                      {fmtIv(put?.impliedVolatility)}
                    </td>
                    <td className={`px-1 py-0.5 text-right border-r border-[#191919] ${putBg}`}>
                      {fmtCompact(put?.volume)}
                    </td>
                    <td className={`px-1 py-0.5 text-right text-[#A3A3A3] ${putBg}`}>
                      {fmtCompact(put?.openInterest)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
