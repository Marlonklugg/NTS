import React from "react";
import { useSymbolSubscription } from "../../hooks/useWebSocket";
import { fmtCompact, fmtPrice } from "../../lib/format";
import { useTradingStore } from "../../store/tradingStore";
import { FunctionComponentProps } from "./registry";

const LEVELS_COUNT = 10;

const Level2: React.FC<FunctionComponentProps> = ({ symbol }) => {
  useSymbolSubscription([symbol]);

  const depth = useTradingStore((s) => s.depths[symbol]);
  const quote = useTradingStore((s) => s.quotes[symbol]);
  const activeSymbol = useTradingStore((s) => s.activeSymbol);
  const setOrderPreset = useTradingStore((s) => s.setOrderPreset);

  const bids = depth?.bids ?? [];
  const asks = depth?.asks ?? [];

  const totalBidSize = bids.reduce((acc, lvl) => acc + (lvl.size || 0), 0);
  const totalAskSize = asks.reduce((acc, lvl) => acc + (lvl.size || 0), 0);
  const totalBookSize = totalBidSize + totalAskSize;

  const imbalance = depth?.imbalance ?? 0;
  const bidPct =
    totalBookSize > 0
      ? (totalBidSize / totalBookSize) * 100
      : Math.max(0, Math.min(100, 50 + imbalance / 2));
  const askPct = 100 - bidPct;

  const maxLevelSize = Math.max(
    1,
    ...bids.map((b) => b.size || 0),
    ...asks.map((a) => a.size || 0)
  );

  const bestBid = bids[0]?.price ?? quote?.bid ?? null;
  const bestAsk = asks[0]?.price ?? quote?.ask ?? null;
  const spread =
    bestBid !== null && bestAsk !== null && bestAsk >= bestBid
      ? bestAsk - bestBid
      : null;

  const handleSelectPrice = (price: number | undefined) => {
    if (price && Number.isFinite(price)) {
      setOrderPreset({ limitPrice: String(price), orderType: "LMT" });
    }
  };

  return (
    <div className="w-full h-full min-w-0 min-h-0 flex flex-col bg-black text-white select-none overflow-hidden panel-cq">
      {/* Header Badge & NBBO Strip — wraps cleanly on narrow panels */}
      <div className="px-1.5 py-1 bg-[#0A0A0A] border-b border-[#262626] flex flex-wrap items-center justify-between gap-1 shrink-0 min-w-0">
        <span className="px-1.5 py-0.5 font-sans text-[9px] font-bold tracking-wide bg-[#121212] border border-[#FF9900] text-[#00C8FF] whitespace-nowrap shrink-0">
          MODELED L2 · NBBO
        </span>
        <div className="flex items-center gap-1 font-mono text-[10px] tabular-nums whitespace-nowrap shrink-0">
          <span className="font-sans text-[9px] text-[#7A7A7A]">
            {symbol === activeSymbol ? "ACTV" : "PIN"}
          </span>
          <span className="text-[#00FF66] font-bold">{fmtPrice(bestBid)}</span>
          <span className="text-[#7A7A7A]">/</span>
          <span className="text-[#FF3333] font-bold">{fmtPrice(bestAsk)}</span>
          <span className="text-[#FF9900] text-[9px]">
            Δ{spread !== null ? spread.toFixed(bestBid && bestBid < 1 ? 4 : 2) : "—"}
          </span>
        </div>
      </div>

      {/* Live Bid/Ask Imbalance Gauge */}
      <div className="px-1.5 py-1 bg-[#0A0A0A] border-b border-[#262626] shrink-0 min-w-0">
        <div className="flex items-center justify-between gap-1 font-mono text-[9px] font-bold tabular-nums mb-0.5 min-w-0">
          <span className="text-[#00FF66] truncate">
            B {bidPct.toFixed(0)}% ({fmtCompact(totalBidSize)})
          </span>
          <span className={`whitespace-nowrap shrink-0 ${imbalance >= 0 ? "text-[#00FF66]" : "text-[#FF3333]"}`}>
            {imbalance > 0 ? `+${imbalance.toFixed(1)}` : imbalance.toFixed(1)}%
          </span>
          <span className="text-[#FF3333] truncate text-right">
            ({fmtCompact(totalAskSize)}) A {askPct.toFixed(0)}%
          </span>
        </div>
        <div className="w-full h-1.5 bg-[#121212] border border-[#262626] flex overflow-hidden">
          <div
            className="h-full bg-[#00FF66] transition-all duration-150"
            style={{ width: `${bidPct}%` }}
          />
          <div
            className="h-full bg-[#FF3333] transition-all duration-150"
            style={{ width: `${askPct}%` }}
          />
        </div>
      </div>

      {/* Column Headers */}
      <div className="grid grid-cols-2 bg-[#121212] border-b border-[#262626] font-sans text-[9.5px] font-semibold tracking-wider uppercase text-[#8C8C8C] shrink-0">
        <div className="grid grid-cols-[24px_minmax(28px,1fr)_52px] px-1 py-0.5 border-r border-[#262626] gap-0.5">
          <span className="cq-ecn-col">ECN</span>
          <span className="text-right">SZ</span>
          <span className="text-right text-[#00FF66]">BID</span>
        </div>
        <div className="grid grid-cols-[52px_minmax(28px,1fr)_24px] px-1 py-0.5 gap-0.5">
          <span className="text-[#FF3333]">ASK</span>
          <span className="text-right">SZ</span>
          <span className="text-right cq-ecn-col">ECN</span>
        </div>
      </div>

      {/* 10-Level Depth Ladder */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden bg-black font-mono tabular-nums">
        {Array.from({ length: LEVELS_COUNT }).map((_, i) => {
          const b = bids[i];
          const a = asks[i];
          const bidBarPct = b ? Math.min(100, (b.size / maxLevelSize) * 100) : 0;
          const askBarPct = a ? Math.min(100, (a.size / maxLevelSize) * 100) : 0;

          return (
            <div
              key={i}
              className="grid grid-cols-2 border-b border-[#1A1A1A] text-[10px] leading-tight h-[21px]"
            >
              {/* Bid Side */}
              <div
                onClick={() => handleSelectPrice(b?.price)}
                className="relative grid grid-cols-[24px_minmax(28px,1fr)_52px] items-center px-1 gap-0.5 border-r border-[#262626] cursor-pointer hover:bg-[#121212] min-w-0 overflow-hidden"
              >
                <div
                  className="absolute top-0 bottom-0 right-0 bg-[#003B18] pointer-events-none"
                  style={{ width: `${bidBarPct}%` }}
                />
                <span className="relative z-10 text-[8.5px] text-[#00C8FF] truncate cq-ecn-col">
                  {b?.venue || "—"}
                </span>
                <span className="relative z-10 text-right text-white whitespace-nowrap">
                  {b ? fmtCompact(b.size) : "—"}
                </span>
                <span className="relative z-10 text-right font-bold text-[#00FF66] whitespace-nowrap">
                  {b ? fmtPrice(b.price) : "—"}
                </span>
              </div>

              {/* Ask Side */}
              <div
                onClick={() => handleSelectPrice(a?.price)}
                className="relative grid grid-cols-[52px_minmax(28px,1fr)_24px] items-center px-1 gap-0.5 cursor-pointer hover:bg-[#121212] min-w-0 overflow-hidden"
              >
                <div
                  className="absolute top-0 bottom-0 left-0 bg-[#3B0A0A] pointer-events-none"
                  style={{ width: `${askBarPct}%` }}
                />
                <span className="relative z-10 font-bold text-[#FF3333] whitespace-nowrap">
                  {a ? fmtPrice(a.price) : "—"}
                </span>
                <span className="relative z-10 text-right text-white whitespace-nowrap">
                  {a ? fmtCompact(a.size) : "—"}
                </span>
                <span className="relative z-10 text-right text-[8.5px] text-[#FF9900] truncate cq-ecn-col">
                  {a?.venue || "—"}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer Note */}
      <div className="px-1.5 py-0.5 bg-[#0A0A0A] border-t border-[#262626] font-sans text-[9px] text-[#7A7A7A] flex items-center justify-between shrink-0 whitespace-nowrap">
        <span>CLICK LEVEL → LMT PX</span>
        <span className="font-mono">DEPTH: 10 LVL</span>
      </div>
    </div>
  );
};

export default Level2;
