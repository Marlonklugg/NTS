import React, { useEffect, useMemo, useState } from "react";
import { useSymbolSubscription } from "../../hooks/useWebSocket";
import { apiGet } from "../../lib/api";
import { fmtCompact, fmtPrice, fmtTimeShort } from "../../lib/format";
import { useTradingStore } from "../../store/tradingStore";
import { TradePrint } from "../../types";
import { FunctionComponentProps } from "./registry";

type SizeFilter = "ALL" | ">=100" | ">=1K" | "BLOCKS";

const FILTERS: { key: SizeFilter; label: string }[] = [
  { key: "ALL", label: "ALL" },
  { key: ">=100", label: "≥100" },
  { key: ">=1K", label: "≥1K" },
  { key: "BLOCKS", label: "BLK" },
];
const MAX_VISIBLE_ROWS = 300;

const TimeSales: React.FC<FunctionComponentProps> = ({ symbol }) => {
  useSymbolSubscription([symbol]);

  const liveTrades = useTradingStore((s) => s.trades[symbol]);
  const [seededTrades, setSeededTrades] = useState<TradePrint[]>([]);
  const [filter, setFilter] = useState<SizeFilter>("ALL");

  useEffect(() => {
    let cancelled = false;
    setSeededTrades([]);

    apiGet<{ trades: TradePrint[] }>(`/api/ticks/${encodeURIComponent(symbol)}?limit=200`)
      .then((res) => {
        if (!cancelled && Array.isArray(res.trades)) {
          setSeededTrades(res.trades);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [symbol]);

  const allTrades = useMemo(() => {
    const live = liveTrades || [];
    if (live.length === 0) return seededTrades;
    if (seededTrades.length === 0) return live;

    const oldestLiveTs = live[live.length - 1]?.ts ?? Infinity;
    const seen = new Set<string>();
    const out: TradePrint[] = [];

    for (const t of live) {
      const k = `${t.ts}-${t.price}-${t.size}-${t.exchange}`;
      if (!seen.has(k)) {
        seen.add(k);
        out.push(t);
      }
    }
    for (const t of seededTrades) {
      if (t.ts <= oldestLiveTs) {
        const k = `${t.ts}-${t.price}-${t.size}-${t.exchange}`;
        if (!seen.has(k)) {
          seen.add(k);
          out.push(t);
        }
      }
    }
    return out;
  }, [liveTrades, seededTrades]);

  const filteredTrades = useMemo(() => {
    let list = allTrades;
    if (filter === ">=100") {
      list = allTrades.filter((t) => t.size >= 100);
    } else if (filter === ">=1K") {
      list = allTrades.filter((t) => t.size >= 1000);
    } else if (filter === "BLOCKS") {
      list = allTrades.filter((t) => t.block === true);
    }
    return list.slice(0, MAX_VISIBLE_ROWS);
  }, [allTrades, filter]);

  return (
    <div className="w-full h-full min-w-0 min-h-0 flex flex-col bg-black text-white select-none overflow-hidden panel-cq">
      {/* Filter Pills Header */}
      <div className="px-1.5 py-1 bg-[#0A0A0A] border-b border-[#262626] flex items-center justify-between gap-1 shrink-0 min-w-0">
        <div className="flex items-center gap-0.5 overflow-x-auto min-w-0">
          {FILTERS.map((flt) => {
            const active = filter === flt.key;
            return (
              <button
                type="button"
                key={flt.key}
                onClick={() => setFilter(flt.key)}
                className={`px-1 py-0.5 font-sans text-[8.5px] font-bold border whitespace-nowrap shrink-0 ${
                  active
                    ? "bg-[#FF9900] text-black border-[#FF9900]"
                    : "bg-[#121212] text-[#A3A3A3] border-[#262626] hover:text-white"
                }`}
              >
                {flt.label}
              </button>
            );
          })}
        </div>
        <span className="font-mono text-[8.5px] text-[#7A7A7A] tabular-nums whitespace-nowrap shrink-0">
          {filter === "ALL" ? allTrades.length : `${filteredTrades.length}/${allTrades.length}`}
        </span>
      </div>

      {/* Column Headers */}
      <div className="grid grid-cols-[50px_minmax(44px,1fr)_34px_34px] gap-1 px-1.5 py-0.5 bg-[#121212] border-b border-[#262626] font-sans text-[9.5px] font-semibold tracking-wider uppercase text-[#8C8C8C] shrink-0">
        <span>TIME</span>
        <span className="text-right">PRICE</span>
        <span className="text-right">SZ</span>
        <span className="text-right">ECN</span>
      </div>

      {/* Scrolling Trade Tape */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden bg-black font-mono tabular-nums">
        {filteredTrades.length === 0 ? (
          <div className="w-full h-full flex items-center justify-center p-3 text-center">
            <span className="font-sans text-[10px] font-bold text-[#7A7A7A] tracking-wide">
              NO LIVE PRINTS (MARKET CLOSED OR WAITING FOR TICKS)
            </span>
          </div>
        ) : (
          filteredTrades.map((t, idx) => {
            const sideColor =
              t.side === "buy"
                ? "text-[#00FF66]"
                : t.side === "sell"
                ? "text-[#FF3333]"
                : "text-[#7A7A7A]";
            const blockStyle = t.block
              ? "bg-[#332200] border-l-2 border-l-[#FF9900]"
              : "";
            const msSuffix = String(new Date(t.ts).getMilliseconds()).padStart(3, "0");

            return (
              <div
                key={`${t.ts}-${t.price}-${t.size}-${idx}`}
                className={`grid grid-cols-[50px_minmax(44px,1fr)_34px_34px] gap-1 items-center px-1.5 py-[2px] border-b border-[#141414] text-[10px] leading-tight min-w-0 ${blockStyle}`}
              >
                <span className="text-[#9A9A9A] whitespace-nowrap overflow-hidden">
                  {fmtTimeShort(t.ts)}
                  <span className="cq-wide-only text-[#666666]">.{msSuffix}</span>
                </span>
                <span className={`text-right font-bold whitespace-nowrap ${sideColor}`}>
                  {fmtPrice(t.price)}
                </span>
                <span
                  className={`text-right whitespace-nowrap ${
                    t.block ? "text-[#00C8FF] font-bold" : sideColor
                  }`}
                >
                  {t.size >= 1000 ? fmtCompact(t.size) : t.size.toLocaleString("en-US")}
                </span>
                <span className="text-right text-[8.5px] text-[#7A7A7A] truncate">
                  {t.exchange || "—"}
                </span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export default TimeSales;
