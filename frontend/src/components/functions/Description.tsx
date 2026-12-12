import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, Sparkles } from "lucide-react";
import { FunctionComponentProps } from "./registry";
import CompChart from "./CompChart";
import Financials from "./Financials";
import Halts from "./Halts";
import MarketMap from "./MarketMap";
import NewsWire from "./NewsWire";
import OptionMonitor from "./OptionMonitor";
import RelValue from "./RelValue";
import { usePoll } from "../../hooks/usePoll";
import { fmtCompact, fmtPct, fmtPrice } from "../../lib/format";
import { useTradingStore } from "../../store/tradingStore";

interface FundamentalsResponse {
  symbol: string;
  name?: string | null;
  sector?: string | null;
  industry?: string | null;
  country?: string | null;
  city?: string | null;
  website?: string | null;
  employees?: number | null;
  summary?: string | null;
  marketCap?: number | null;
  enterpriseValue?: number | null;
  floatShares?: number | null;
  sharesOutstanding?: number | null;
  floatPct?: number | null;
  shortPercentOfFloat?: number | null;
  shortRatio?: number | null;
  avgVol10d?: number | null;
  avgVol3m?: number | null;
  atr14?: number | null;
  beta?: number | null;
  trailingPE?: number | null;
  forwardPE?: number | null;
  evToEbitda?: number | null;
  totalCash?: number | null;
  totalDebt?: number | null;
  cashRunwayMonths?: number | null;
  sharesYoyGrowthPct?: number | null;
  dilutionAlert?: boolean;
  dilutionKeywords?: string[];
  dilutionHeadlines?: string[];
  risk_flags?: string[];
}

type IntelSubTab = "DES" | "TOP" | "HALT" | "FA" | "OMON" | "COMP" | "RV" | "IMAP";

const SUB_TABS: { key: IntelSubTab; label: string }[] = [
  { key: "DES", label: "DES" },
  { key: "TOP", label: "TOP" },
  { key: "HALT", label: "HALT" },
  { key: "FA", label: "FA" },
  { key: "OMON", label: "OMON" },
  { key: "COMP", label: "COMP" },
  { key: "RV", label: "RV" },
  { key: "IMAP", label: "IMAP" },
];

export default function Description({ symbol, panel }: FunctionComponentProps) {
  const [tab, setTab] = useState<IntelSubTab>("DES");
  const quote = useTradingStore((s) => s.quotes[symbol]);
  const setAskbOpen = useTradingStore((s) => s.setAskbOpen);

  const { data, loading, error } = usePoll<FundamentalsResponse>(
    tab === "DES" ? `/api/fundamentals/${encodeURIComponent(symbol)}` : null,
    0
  );

  // Live Bid/Ask Spread ($ and %)
  const bid = quote?.bid && quote.bid > 0 ? quote.bid : null;
  const ask = quote?.ask && quote.ask > 0 ? quote.ask : null;
  const spreadDollars = bid !== null && ask !== null && ask >= bid ? ask - bid : null;
  const spreadPct =
    spreadDollars !== null && bid !== null && ask !== null && bid + ask > 0
      ? (spreadDollars / ((bid + ask) / 2)) * 100
      : null;

  const tabBar = (
    <div className="bg-[#121212] border-b border-[#262626] px-1.5 py-1 flex flex-wrap items-center justify-between gap-1 shrink-0 text-[9px] min-w-0">
      <div className="flex flex-wrap items-center gap-0.5 min-w-0">
        {SUB_TABS.map((t) => (
          <button
            type="button"
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-1 py-0.5 border font-mono font-bold whitespace-nowrap shrink-0 ${
              tab === t.key
                ? "bg-[#FF9900] text-black border-[#FF9900]"
                : "bg-black text-[#A3A3A3] border-[#262626] hover:text-white"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => setAskbOpen(true, symbol)}
        title="Open ASKB AI Catalyst & Dilution Assistant"
        className="px-1 py-0.5 bg-[#0D2B45] border border-[#00C8FF] text-[#00C8FF] font-mono font-bold flex items-center gap-0.5 shrink-0 whitespace-nowrap hover:bg-[#164670]"
      >
        <Sparkles className="w-2.5 h-2.5" />
        <span>ASKB</span>
      </button>
    </div>
  );

  if (tab !== "DES") {
    return (
      <div className="w-full h-full min-w-0 min-h-0 bg-black text-white flex flex-col overflow-hidden">
        {tabBar}
        <div className="flex-1 min-h-0 min-w-0 overflow-hidden">
          {tab === "TOP" && <NewsWire symbol={symbol} panel={panel} />}
          {tab === "HALT" && <Halts symbol={symbol} panel={panel} />}
          {tab === "FA" && <Financials symbol={symbol} panel={panel} />}
          {tab === "OMON" && <OptionMonitor symbol={symbol} panel={panel} />}
          {tab === "COMP" && <CompChart symbol={symbol} panel={panel} />}
          {tab === "RV" && <RelValue symbol={symbol} panel={panel} />}
          {tab === "IMAP" && <MarketMap symbol={symbol} panel={panel} />}
        </div>
      </div>
    );
  }

  const floatShares = data?.floatShares ?? quote?.floatShares ?? null;
  const sharesOut = data?.sharesOutstanding ?? quote?.sharesOutstanding ?? null;
  const floatPct =
    data?.floatPct ??
    (floatShares && sharesOut && sharesOut > 0 ? Math.min(100, (floatShares / sharesOut) * 100) : null);

  const hasDilutionAlert = Boolean(
    data?.dilutionAlert || (data?.dilutionKeywords && data.dilutionKeywords.length > 0)
  );

  const metrics: { label: string; value: string; tone?: string }[] = data
    ? [
        {
          label: "FLOAT",
          value: fmtCompact(floatShares),
          tone:
            floatShares != null && floatShares < 20_000_000
              ? "text-[#00FF66] font-bold"
              : "text-[#00C8FF] font-semibold",
        },
        { label: "SHARES OUT", value: fmtCompact(sharesOut) },
        {
          label: "FLOAT %",
          value: floatPct != null ? `${floatPct.toFixed(1)}%` : "—",
        },
        {
          label: "SHORT % FLT",
          value: data.shortPercentOfFloat != null ? `${(data.shortPercentOfFloat * 100).toFixed(2)}%` : "—",
          tone: data.shortPercentOfFloat != null && data.shortPercentOfFloat >= 0.15 ? "text-[#FF9900] font-bold" : undefined,
        },
        { label: "SHORT RATIO", value: data.shortRatio != null ? `${data.shortRatio.toFixed(2)}d` : "—" },
        {
          label: "SPREAD",
          value:
            spreadDollars != null && spreadPct != null
              ? `$${spreadDollars.toFixed(2)} (${spreadPct.toFixed(1)}%)`
              : "—",
          tone:
            spreadPct != null && spreadPct > 0.8
              ? "text-[#FF3333] font-bold"
              : spreadPct != null
              ? "text-[#00FF66]"
              : undefined,
        },
        { label: "MKT CAP", value: fmtCompact(data.marketCap ?? quote?.marketCap) },
        { label: "EV", value: fmtCompact(data.enterpriseValue) },
        {
          label: "CASH / DEBT",
          value: `${fmtCompact(data.totalCash)} / ${fmtCompact(data.totalDebt)}`,
          tone:
            data.totalCash != null && data.totalDebt != null && data.totalCash < data.totalDebt
              ? "text-[#FF9900]"
              : "text-[#00FF66]",
        },
        { label: "ATR (14)", value: fmtPrice(data.atr14) },
        {
          label: "RUNWAY",
          value: data.cashRunwayMonths != null ? `${data.cashRunwayMonths.toFixed(1)} mo` : "—",
          tone:
            data.cashRunwayMonths != null && data.cashRunwayMonths < 12
              ? "text-[#FF3333] font-bold"
              : undefined,
        },
        {
          label: "YOY SHARES",
          value: fmtPct(data.sharesYoyGrowthPct),
          tone: data.sharesYoyGrowthPct != null && data.sharesYoyGrowthPct > 20 ? "text-[#FF3333] font-bold" : undefined,
        },
      ]
    : [];

  return (
    <div className="w-full h-full min-w-0 min-h-0 bg-black text-white flex flex-col overflow-hidden tabular-nums text-[10.5px]">
      {tabBar}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-1.5 space-y-1.5">
        {loading && !data ? (
          <div className="py-6 text-center text-[#7A7A7A]">SCANNING {symbol} FLOAT &amp; DILUTION...</div>
        ) : error && !data ? (
          <div className="py-6 text-center text-[#FF3333]">ERROR: {error}</div>
        ) : !data ? (
          <div className="py-6 text-center text-[#7A7A7A]">N/A</div>
        ) : (
          <>
            {/* Automated NTS Dilution / Offering Risk Detector Banner */}
            {hasDilutionAlert ? (
              <div className="p-2 bg-[#3B0A0A] border border-[#FF3333] flex flex-col gap-1">
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1.5 text-[#FF3333] font-mono font-bold text-[10.5px]">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>DILUTION / OFFERING ALERT</span>
                  </div>
                  <span className="px-1 bg-black border border-[#FF3333] text-[#FF3333] font-mono text-[9px] font-bold">
                    HIGH OVERHEAD RISK
                  </span>
                </div>
                {data.dilutionKeywords && data.dilutionKeywords.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {data.dilutionKeywords.map((kw) => (
                      <span
                        key={kw}
                        className="px-1 py-0 bg-black border border-[#FF9900] text-[#FF9900] font-mono text-[9px] font-bold"
                      >
                        {kw}
                      </span>
                    ))}
                  </div>
                )}
                {data.dilutionHeadlines && data.dilutionHeadlines[0] && (
                  <div className="text-[9.5px] font-sans text-[#FFD0D0] truncate" title={data.dilutionHeadlines[0]}>
                    • {data.dilutionHeadlines[0]}
                  </div>
                )}
              </div>
            ) : (
              <div className="px-2 py-1.5 bg-[#041A0B] border border-[#00FF66] flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[#00FF66] font-mono font-bold text-[10px]">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>NO RECENT DILUTION FLAGS</span>
                </div>
                <span className="font-mono text-[9px] text-[#A3A3A3]">90D SEC/PR SCAN CLEAN</span>
              </div>
            )}

            {/* Company Header */}
            <div className="bg-[#0A0A0A] border border-[#262626] px-2 py-1.5">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="text-[#FF9900] font-bold text-[11px] truncate">
                  {data.name || symbol} <span className="text-[#7A7A7A] font-mono">({symbol})</span>
                </div>
                {data.cashRunwayMonths != null && data.cashRunwayMonths < 12 && (
                  <span className="px-1 bg-[#2A1A00] border border-[#FF9900] text-[#FF9900] font-mono text-[9px] font-bold shrink-0">
                    RUNWAY &lt;12M
                  </span>
                )}
              </div>
              <div className="text-[9.5px] text-[#A3A3A3] truncate mt-0.5">
                {data.sector || "N/A"} · {data.industry || "N/A"} ·{" "}
                {[data.city, data.country].filter(Boolean).join(", ") || "N/A"}
              </div>
            </div>

            {/* Key NTS Float, Short, Spread & Balance Sheet Metrics Grid */}
            <div className="bg-[#0A0A0A] border border-[#262626]">
              <div className="grid grid-cols-2 divide-x divide-[#191919]">
                {metrics.map((m) => (
                  <div
                    key={m.label}
                    className="flex items-center justify-between gap-1 px-2 py-1 border-b border-[#191919] text-[9.5px] min-w-0"
                  >
                    <span className="font-sans text-[#7A7A7A] truncate">{m.label}</span>
                    <span className={`font-mono whitespace-nowrap shrink-0 ${m.tone || "text-white"}`}>{m.value}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Compact Business Summary */}
            {data.summary && (
              <div className="bg-[#0A0A0A] border border-[#262626] p-1.5">
                <div className="text-[9.5px] text-[#FF9900] font-bold mb-0.5">PROFILE SUMMARY</div>
                <p className="text-[9.5px] text-[#BFBFBF] leading-snug line-clamp-4">{data.summary}</p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
