import React, { useEffect, useMemo, useState } from "react";
import { useSymbolSubscription } from "../../hooks/useWebSocket";
import { apiGet, apiPost } from "../../lib/api";
import { fmtCompact, fmtPct, fmtPrice } from "../../lib/format";
import { useTradingStore } from "../../store/tradingStore";
import { DepthLevel, QuoteData } from "../../types";
import { FunctionComponentProps } from "./registry";

const CORE_ANCHORS = ["QQQ", "TQQQ", "SQQQ", "NVDA"];
const FALLBACK_EXTRAS = ["TSLA", "AAPL", "MSFT", "AMD", "META", "AMZN"];
const PREFERRED_ECNS = ["NSDQ", "ARCA", "EDGX", "BATS"];

function splitPriceParts(px: number | null | undefined): { prefix: string; big: string } {
  if (px === null || px === undefined || Number.isNaN(px)) {
    return { prefix: "—", big: "--" };
  }
  const s = fmtPrice(px);
  if (s.length <= 2) return { prefix: "", big: s };
  return {
    prefix: s.slice(0, -2),
    big: s.slice(-2),
  };
}

function pickFourEcns(levels: DepthLevel[] | undefined): DepthLevel[] {
  if (!levels || levels.length === 0) return [];
  const chosen: DepthLevel[] = [];
  const usedIdx = new Set<number>();

  for (const venue of PREFERRED_ECNS) {
    const idx = levels.findIndex((l, i) => !usedIdx.has(i) && (l.venue || "").toUpperCase() === venue);
    if (idx >= 0) {
      chosen.push(levels[idx]);
      usedIdx.add(idx);
    }
  }
  for (let i = 0; i < levels.length && chosen.length < 4; i++) {
    if (!usedIdx.has(i)) {
      chosen.push(levels[i]);
      usedIdx.add(i);
    }
  }
  return chosen.slice(0, 4);
}

const QuoteTiles: React.FC<FunctionComponentProps> = () => {
  const activeSymbol = useTradingStore((s) => s.activeSymbol);
  const scannerRows = useTradingStore((s) => s.scannerRows);
  const quotes = useTradingStore((s) => s.quotes);
  const depths = useTradingStore((s) => s.depths);
  const orderPreset = useTradingStore((s) => s.orderPreset);
  const setActiveSymbol = useTradingStore((s) => s.setActiveSymbol);
  const applyWsBatch = useTradingStore((s) => s.applyWsBatch);
  const pushToast = useTradingStore((s) => s.pushToast);
  const [submitting, setSubmitting] = useState<string | null>(null);

  const tileSymbols = useMemo(() => {
    const list: string[] = [];
    const seen = new Set<string>();
    const add = (s: string) => {
      const clean = s.trim().toUpperCase();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        list.push(clean);
      }
    };

    add(activeSymbol);
    for (const core of CORE_ANCHORS) add(core);

    const gappers = [...scannerRows]
      .sort((a, b) => (b.changePercent ?? -999) - (a.changePercent ?? -999))
      .map((r) => r.symbol);

    let gapperCount = 0;
    for (const sym of gappers) {
      if (gapperCount >= 3 || list.length >= 8) break;
      if (!seen.has(sym)) {
        add(sym);
        gapperCount += 1;
      }
    }

    for (const fb of FALLBACK_EXTRAS) {
      if (list.length >= 8) break;
      add(fb);
    }

    return list.slice(0, 8);
  }, [activeSymbol, scannerRows]);

  useSymbolSubscription(tileSymbols);

  const tileKey = tileSymbols.join(",");
  useEffect(() => {
    if (!tileKey) return;
    let cancelled = false;
    apiGet<{ quotes: Record<string, QuoteData> }>(`/api/quotes?symbols=${encodeURIComponent(tileKey)}`)
      .then((res) => {
        if (!cancelled && res?.quotes) {
          const ticks = Object.values(res.quotes);
          if (ticks.length > 0) {
            applyWsBatch({ ticks });
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [tileKey, applyWsBatch]);

  const submitTileOrder = async (sym: string, side: "BUY" | "SELL") => {
    const qty = Math.max(1, Math.floor(orderPreset.qty || 100));
    const key = `${sym}:${side}`;
    setSubmitting(key);
    try {
      const res = await apiPost("/api/orders", {
        symbol: sym,
        side,
        qty,
        type: "MKT",
      });
      if (res?.portfolio) {
        applyWsBatch({ portfolio: res.portfolio });
      }
      const px = res?.fill?.price ?? res?.order?.fillPrice;
      pushToast(
        `${side} ${qty} ${sym} MKT${px ? ` @ ${fmtPrice(px)}` : ""}`,
        side === "BUY" ? "green" : "red"
      );
    } catch (err: any) {
      pushToast(`ORDER FAILED (${sym}): ${err?.message || "Unknown error"}`, "red");
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div className="w-full h-full min-w-0 min-h-0 overflow-y-auto overflow-x-hidden bg-[#262626] select-none">
      <div className="w-full h-full min-w-0 grid grid-cols-4 grid-rows-2 gap-[1px] bg-[#262626]">
        {tileSymbols.map((sym) => {
          const q = quotes[sym];
          const depth = depths[sym];
          const last = q?.price ?? q?.regularPrice ?? null;
          const bid = q?.bid && q.bid > 0 ? q.bid : depth?.bids?.[0]?.price ?? last;
          const ask = q?.ask && q.ask > 0 ? q.ask : depth?.asks?.[0]?.price ?? last;
          const chgPct = q?.changePercent ?? null;

          const spreadRaw = bid != null && ask != null && ask >= bid ? ask - bid : null;
          const spreadCents = spreadRaw !== null ? Math.round(spreadRaw * 1000) / 10 : null;
          const mid = bid != null && ask != null && ask > 0 ? (bid + ask) / 2 : last;
          const spreadBps = spreadRaw !== null && mid && mid > 0 ? Math.round((spreadRaw / mid) * 10000) : null;

          const bidParts = splitPriceParts(bid);
          const askParts = splitPriceParts(ask);

          const bidLevels = pickFourEcns(depth?.bids);
          const askLevels = pickFourEcns(depth?.asks);
          const ecnRowCount = Math.max(bidLevels.length, askLevels.length);
          const isActive = sym === activeSymbol;

          return (
            <div
              key={sym}
              className={`flex flex-col bg-black min-w-0 min-h-0 overflow-hidden ${
                isActive ? "outline outline-1 outline-[#FF9900] -outline-offset-1" : ""
              }`}
            >
              {/* Institutional Slate Blue Header */}
              <button
                type="button"
                onClick={() => setActiveSymbol(sym)}
                className="flex items-center justify-between gap-1 px-1.5 py-0.5 bg-[#0D2B45] hover:bg-[#164670] border-b border-[#262626] text-left cursor-pointer min-w-0 shrink-0"
              >
                <div className="flex items-center gap-1 min-w-0 overflow-hidden">
                  <span className="font-mono font-bold text-[#FF9900] text-[10.5px] whitespace-nowrap shrink-0">
                    {sym}
                  </span>
                  <span
                    className={`font-mono text-[9.5px] font-semibold tabular-nums whitespace-nowrap truncate ${
                      chgPct == null ? "text-[#A3A3A3]" : chgPct >= 0 ? "text-[#00FF66]" : "text-[#FF3333]"
                    }`}
                  >
                    {fmtPct(chgPct)}
                  </span>
                </div>
                <span className="font-mono text-[9px] text-[#00C8FF] tabular-nums whitespace-nowrap shrink-0">
                  {spreadCents !== null ? `${spreadCents.toFixed(spreadCents < 1 ? 1 : 0)}¢` : "—"}
                  {spreadBps !== null ? `·${spreadBps}b` : ""}
                </span>
              </button>

              {/* Split BID / ASK Big Figure Buttons */}
              <div className="grid grid-cols-2 gap-[1px] bg-[#262626] border-b border-[#262626] shrink-0">
                <button
                  type="button"
                  disabled={submitting === `${sym}:SELL`}
                  onClick={() => submitTileOrder(sym, "SELL")}
                  title={`SELL ${orderPreset.qty} ${sym} MKT`}
                  className="flex flex-col items-start justify-between px-1 py-1 bg-[#140A10] hover:bg-[#2A1018] active:bg-[#3B1420] cursor-pointer text-left min-w-0 overflow-hidden"
                >
                  <div className="w-full flex items-center justify-between gap-0.5 text-[8.5px] min-w-0">
                    <span className="font-sans text-[#FF3333] font-bold whitespace-nowrap">BID</span>
                    <span className="font-mono text-[#00C8FF] tabular-nums truncate">
                      {fmtCompact(q?.bidSize ?? bidLevels[0]?.size)}
                    </span>
                  </div>
                  <div className="w-full flex items-baseline justify-end gap-0.5 font-mono tabular-nums leading-none mt-0.5 min-w-0 overflow-hidden">
                    <span className="text-[9.5px] text-[#00C8FF] truncate">{bidParts.prefix}</span>
                    <span className="text-[15px] font-bold text-[#FF3333] tracking-tight shrink-0">{bidParts.big}</span>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={submitting === `${sym}:BUY`}
                  onClick={() => submitTileOrder(sym, "BUY")}
                  title={`BUY ${orderPreset.qty} ${sym} MKT`}
                  className="flex flex-col items-start justify-between px-1 py-1 bg-[#08161E] hover:bg-[#0E2836] active:bg-[#13384A] cursor-pointer text-left min-w-0 overflow-hidden"
                >
                  <div className="w-full flex items-center justify-between gap-0.5 text-[8.5px] min-w-0">
                    <span className="font-sans text-[#00FF66] font-bold whitespace-nowrap">ASK</span>
                    <span className="font-mono text-[#00C8FF] tabular-nums truncate">
                      {fmtCompact(q?.askSize ?? askLevels[0]?.size)}
                    </span>
                  </div>
                  <div className="w-full flex items-baseline justify-end gap-0.5 font-mono tabular-nums leading-none mt-0.5 min-w-0 overflow-hidden">
                    <span className="text-[9.5px] text-[#00C8FF] truncate">{askParts.prefix}</span>
                    <span className="text-[15px] font-bold text-[#00FF66] tracking-tight shrink-0">{askParts.big}</span>
                  </div>
                </button>
              </div>

              {/* Up to 4 ECN Depth Rows */}
              <div className="flex-1 min-h-0 flex flex-col justify-start bg-black px-1 py-0.5 overflow-hidden font-mono text-[8.5px] tabular-nums">
                {ecnRowCount === 0 ? (
                  <div className="flex-1 flex items-center justify-center font-sans text-[#525252] text-[9px]">
                    AWAITING DEPTH
                  </div>
                ) : (
                  Array.from({ length: Math.min(4, ecnRowCount) }).map((_, idx) => {
                    const bl = bidLevels[idx];
                    const al = askLevels[idx];
                    return (
                      <div
                        key={idx}
                        className="grid grid-cols-2 gap-1 py-[1px] border-b border-[#121212] last:border-b-0 min-w-0"
                      >
                        <div className="flex items-center justify-between gap-0.5 min-w-0 overflow-hidden">
                          <span className="text-[#7A7A7A] shrink-0">{bl?.venue || "—"}</span>
                          <span className="text-[#FF3333] truncate">
                            {bl ? `${fmtPrice(bl.price)}×${fmtCompact(bl.size)}` : "—"}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-0.5 min-w-0 overflow-hidden">
                          <span className="text-[#00FF66] truncate">
                            {al ? `${fmtPrice(al.price)}×${fmtCompact(al.size)}` : "—"}
                          </span>
                          <span className="text-[#7A7A7A] shrink-0">{al?.venue || "—"}</span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default QuoteTiles;
