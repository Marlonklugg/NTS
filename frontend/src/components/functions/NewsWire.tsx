import React, { useMemo, useState } from "react";
import { FunctionComponentProps } from "./registry";
import { usePoll } from "../../hooks/usePoll";
import { useTradingStore } from "../../store/tradingStore";
import { fmtTimeHM } from "../../lib/format";
import { NewsItem } from "../../types";

const BADGE_CLASSES: Record<string, string> = {
  "FDA / CLINICAL": "bg-[#0D2B45] border-[#00C8FF] text-[#00C8FF]",
  "CONTRACT / DEAL": "bg-[#003B18] border-[#00FF66] text-[#00FF66]",
  "EARNINGS / GUIDANCE": "bg-[#2A1A00] border-[#FF9900] text-[#FF9900]",
  "M&A / BUYOUT": "bg-[#26103D] border-[#B366FF] text-[#B366FF]",
  "OFFERING / DILUTION": "bg-[#3B0A0A] border-[#FF3333] text-[#FF3333]",
  "LOI / FLUFF PR": "bg-[#262000] border-[#FFCC00] text-[#FFCC00]",
  // Legacy fallback keys
  FDA: "bg-[#0D2B45] border-[#00C8FF] text-[#00C8FF]",
  OFFERING: "bg-[#3B0A0A] border-[#FF3333] text-[#FF3333]",
  EARNINGS: "bg-[#2A1A00] border-[#FF9900] text-[#FF9900]",
  "M&A": "bg-[#26103D] border-[#B366FF] text-[#B366FF]",
  CONTRACT: "bg-[#003B18] border-[#00FF66] text-[#00FF66]",
};

export default function NewsWire({ symbol }: FunctionComponentProps) {
  const [filterMode, setFilterMode] = useState<"ACTIVE" | "ALL">("ACTIVE");
  const storeNews = useTradingStore((s) => s.news);
  const setActiveSymbol = useTradingStore((s) => s.setActiveSymbol);

  const { data: symNews, loading: symLoading } = usePoll<{ items: NewsItem[] }>(
    filterMode === "ACTIVE" ? `/api/news?symbols=${encodeURIComponent(symbol)}` : null,
    30000
  );

  const { data: topNews, loading: topLoading } = usePoll<{ items: NewsItem[] }>(
    filterMode === "ALL" && storeNews.length === 0 ? "/api/news/top" : null,
    30000
  );

  const items = useMemo(() => {
    const raw =
      filterMode === "ACTIVE"
        ? symNews?.items || storeNews.filter((n) => n.symbol === symbol)
        : storeNews.length > 0
        ? storeNews
        : topNews?.items || [];
    return [...raw].sort((a, b) => (b.ts || 0) - (a.ts || 0));
  }, [filterMode, symNews, storeNews, topNews, symbol]);

  const isLoading =
    (filterMode === "ACTIVE" && symLoading && items.length === 0) ||
    (filterMode === "ALL" && topLoading && items.length === 0);

  return (
    <div className="w-full h-full min-w-0 min-h-0 bg-black text-white flex flex-col overflow-hidden text-[10px]">
      {/* Filter Header */}
      <div className="bg-[#121212] border-b border-[#262626] px-2 py-1 flex items-center justify-between gap-1 shrink-0 min-w-0">
        <div className="flex items-center gap-1 min-w-0 overflow-x-auto">
          <button
            type="button"
            onClick={() => setFilterMode("ACTIVE")}
            className={`px-2 py-0.5 border font-sans font-bold whitespace-nowrap shrink-0 ${
              filterMode === "ACTIVE"
                ? "bg-[#FF9900] text-black border-[#FF9900]"
                : "bg-black text-[#7A7A7A] border-[#262626] hover:text-white"
            }`}
          >
            {symbol} CATALYSTS
          </button>
          <button
            type="button"
            onClick={() => setFilterMode("ALL")}
            className={`px-2 py-0.5 border font-sans font-bold whitespace-nowrap shrink-0 ${
              filterMode === "ALL"
                ? "bg-[#FF9900] text-black border-[#FF9900]"
                : "bg-black text-[#7A7A7A] border-[#262626] hover:text-white"
            }`}
          >
            NASDAQ WIRE
          </button>
        </div>
        <span className="font-mono text-[#7A7A7A] tabular-nums whitespace-nowrap shrink-0">
          {items.length} PR/NEWS
        </span>
      </div>

      {/* News Feed */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden divide-y divide-[#191919]">
        {isLoading ? (
          <div className="py-6 text-center text-[#7A7A7A]">LOADING CATALYST NEWS WIRE...</div>
        ) : items.length === 0 ? (
          <div className="py-6 text-center text-[#7A7A7A]">NO RECENT HEADLINES FOR {symbol}</div>
        ) : (
          items.map((item) => (
            <div
              key={item.id}
              onClick={() => {
                if (item.symbol) setActiveSymbol(item.symbol);
                if (item.url) window.open(item.url, "_blank", "noopener,noreferrer");
              }}
              className="px-2 py-1.5 hover:bg-[#121212] cursor-pointer flex flex-col gap-1"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[#7A7A7A] shrink-0 tabular-nums">{fmtTimeHM(item.ts)}</span>
                <span className="font-mono text-[#00C8FF] font-bold shrink-0">{item.symbol}</span>
                <span className="font-sans text-[#8C8C8C] truncate max-w-[130px]">{item.source}</span>
                {item.tags &&
                  item.tags.map((tag) => (
                    <span
                      key={tag}
                      className={`px-1 py-0 font-mono text-[9px] font-bold border whitespace-nowrap ${
                        BADGE_CLASSES[tag] || "bg-[#121212] border-[#262626] text-white"
                      }`}
                    >
                      [{tag}]
                    </span>
                  ))}
              </div>
              <div className="font-sans text-[#FF9900] text-[10.5px] leading-snug">{item.title}</div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
