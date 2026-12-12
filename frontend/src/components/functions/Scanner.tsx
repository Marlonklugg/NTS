import React, { useCallback, useEffect } from "react";
import { Star } from "lucide-react";
import { Column, DataTable } from "../../components/DataTable";
import { apiGet } from "../../lib/api";
import { fmtCompact, fmtPct, fmtPrice } from "../../lib/format";
import { useTradingStore } from "../../store/tradingStore";
import { ScannerFilter, ScannerRow } from "../../types";
import { FunctionComponentProps } from "./registry";

const TIER_PILLS: { key: ScannerFilter["tier"]; label: string }[] = [
  { key: "nts", label: "NTS ($20M-$500M)" },
  { key: "micro", label: "MICRO (<$300M)" },
  { key: "all", label: "ALL NASDAQ" },
];

const PRICE_PILLS: { key: ScannerFilter["price"]; label: string }[] = [
  { key: "1-15", label: "$1-$15" },
  { key: "0.5-5", label: "$0.50-$5" },
  { key: "all", label: "ALL PX" },
];

const CHG_PILLS: { key: ScannerFilter["chg"]; label: string }[] = [
  { key: "20", label: ">=+20%" },
  { key: "10", label: ">=+10%" },
  { key: "all", label: "ALL %" },
];

const RVOL_PILLS: { key: ScannerFilter["rvol"]; label: string }[] = [
  { key: "5", label: ">=5.0x" },
  { key: "2", label: ">=2.0x" },
  { key: "all", label: "ALL RVOL" },
];

const FLOAT_PILLS: { key: ScannerFilter["floatMax"]; label: string }[] = [
  { key: "10m", label: "<10M" },
  { key: "20m", label: "<20M" },
  { key: "50m", label: "<50M" },
  { key: "all", label: "ALL FLT" },
];

const SORT_PILLS: { key: ScannerFilter["sort"]; label: string }[] = [
  { key: "chg", label: "% CHG" },
  { key: "rvol", label: "RVOL" },
  { key: "lowfloat", label: "LOW FLT" },
  { key: "dollarvol", label: "$ VOL" },
];

function pctColor(val: number | null | undefined): string {
  if (val === null || val === undefined || val === 0) return "text-[#A3A3A3]";
  return val > 0 ? "text-[#00FF66]" : "text-[#FF3333]";
}

const Scanner: React.FC<FunctionComponentProps> = () => {
  const scannerRows = useTradingStore((s) => s.scannerRows);
  const scannerMeta = useTradingStore((s) => s.scannerMeta);
  const scannerFilter = useTradingStore((s) => s.scannerFilter);
  const setScannerFilter = useTradingStore((s) => s.setScannerFilter);
  const setActiveSymbol = useTradingStore((s) => s.setActiveSymbol);
  const activeSymbol = useTradingStore((s) => s.activeSymbol);
  const applyWsBatch = useTradingStore((s) => s.applyWsBatch);

  const isNtsCoreActive =
    scannerFilter.tier === "nts" &&
    scannerFilter.price === "1-15" &&
    scannerFilter.chg === "20" &&
    scannerFilter.rvol === "5";

  const fetchScanner = useCallback(
    (flt: ScannerFilter) => {
      const qs = new URLSearchParams({
        tier: flt.tier,
        price: flt.price,
        chg: flt.chg,
        rvol: flt.rvol,
        floatMax: flt.floatMax,
        sort: flt.sort,
        limit: "100",
      }).toString();
      apiGet<{
        rows: ScannerRow[];
        universeCount: number;
        coveredCount: number;
        ts: number;
      }>(`/api/scanner?${qs}`)
        .then((res) => {
          if (res && Array.isArray(res.rows)) {
            applyWsBatch({ scanner: res });
          }
        })
        .catch(() => {});
    },
    [applyWsBatch]
  );

  useEffect(() => {
    if (scannerRows.length === 0) {
      fetchScanner(scannerFilter);
    }
  }, [fetchScanner, scannerFilter, scannerRows.length]);

  const handleFilterChange = (patch: Partial<ScannerFilter>) => {
    const next: ScannerFilter = { ...scannerFilter, ...patch };
    setScannerFilter(patch);
    fetchScanner(next);
  };

  const applyNtsCorePreset = () => {
    const preset: ScannerFilter = {
      tier: "nts",
      price: "1-15",
      chg: "20",
      rvol: "5",
      floatMax: "all",
      sort: "rvol",
    };
    setScannerFilter(preset);
    fetchScanner(preset);
  };

  const applyNtsRelaxedPreset = () => {
    const preset: ScannerFilter = {
      tier: "nts",
      price: "1-15",
      chg: "10",
      rvol: "all",
      floatMax: "all",
      sort: "chg",
    };
    setScannerFilter(preset);
    fetchScanner(preset);
  };

  const resetAllNasdaq = () => {
    const preset: ScannerFilter = {
      tier: "all",
      price: "all",
      chg: "all",
      rvol: "all",
      floatMax: "all",
      sort: "chg",
    };
    setScannerFilter(preset);
    fetchScanner(preset);
  };

  const columns: Column<ScannerRow>[] = [
    {
      key: "symbol",
      label: "TICKER",
      align: "left",
      sortValue: (r) => r.symbol,
      render: (r) => (
        <span className="inline-flex items-center gap-1">
          <span className="font-bold text-[#FF9900]">{r.symbol}</span>
          {r.etf && (
            <span className="px-1 py-0 text-[8.5px] leading-tight border border-[#00C8FF] text-[#00C8FF] bg-[#0A0A0A]">
              ETF
            </span>
          )}
        </span>
      ),
    },
    {
      key: "price",
      label: "LAST",
      align: "right",
      sortValue: (r) => r.price,
      render: (r) => <span className="text-white">{fmtPrice(r.price)}</span>,
    },
    {
      key: "changePercent",
      label: "CHG %",
      align: "right",
      sortValue: (r) => r.changePercent ?? -999999,
      render: (r) => {
        const val =
          r.preMarketChangePercent != null &&
          (r.changePercent == null || Math.abs(r.preMarketChangePercent) > Math.abs(r.changePercent))
            ? r.preMarketChangePercent
            : r.changePercent;
        const isTwentyPlus = (val ?? 0) >= 20;
        return (
          <span className={`font-bold ${pctColor(val)} ${isTwentyPlus ? "underline decoration-[#00FF66]/60" : ""}`}>
            {fmtPct(val)}
          </span>
        );
      },
    },
    {
      key: "rvol",
      label: "RVOL",
      align: "right",
      sortValue: (r) => r.rvol ?? -1,
      render: (r) => {
        if (r.rvol === null || r.rvol === undefined) return <span className="text-[#7A7A7A]">—</span>;
        const sweetSpot = r.rvol >= 5.0;
        const warm = r.rvol >= 2.0;
        const txt = r.rvol >= 10 ? `${Math.round(r.rvol)}x` : `${r.rvol.toFixed(1)}x`;
        if (sweetSpot) {
          return (
            <span className="px-1 bg-[#003B18] border border-[#00FF66] text-[#00FF66] font-bold">
              {txt}
            </span>
          );
        }
        return <span className={warm ? "text-[#00C8FF] font-semibold" : "text-[#D4D4D4]"}>{txt}</span>;
      },
    },
    {
      key: "floatShares",
      label: "FLOAT",
      align: "right",
      sortValue: (r) => r.floatShares ?? Number.MAX_SAFE_INTEGER,
      render: (r) => (
        <span className="inline-flex items-center justify-end gap-1">
          <span className="text-[#D4D4D4]">
            {fmtCompact(r.floatShares)}
            {r.floatFallback ? <span className="text-[#FF9900]">*</span> : null}
          </span>
          {r.floatBadge && (
            <span
              className={`px-1 text-[8.5px] font-bold border ${
                r.floatBadge === "<10M"
                  ? "bg-[#2A1A00] border-[#FF9900] text-[#FF9900]"
                  : r.floatBadge === "<20M"
                  ? "bg-[#0D2B45] border-[#00C8FF] text-[#00C8FF]"
                  : "bg-[#121212] border-[#555555] text-[#A3A3A3]"
              }`}
            >
              {r.floatBadge}
            </span>
          )}
        </span>
      ),
    },
    {
      key: "volume",
      label: "VOL",
      align: "right",
      sortValue: (r) => r.volume,
      render: (r) => <span className="text-[#D4D4D4]">{fmtCompact(r.volume)}</span>,
    },
    {
      key: "marketCap",
      label: "MCAP",
      align: "right",
      sortValue: (r) => r.marketCap ?? -1,
      render: (r) => <span className="text-[#A3A3A3]">{fmtCompact(r.marketCap)}</span>,
    },
    {
      key: "tier",
      label: "TIER",
      align: "center",
      sortValue: (r) => r.tier,
      render: (r) => <span className="text-[#B366FF] font-semibold">{r.tier || "—"}</span>,
    },
  ];

  return (
    <div className="w-full h-full min-w-0 min-h-0 flex flex-col bg-black text-white select-none overflow-hidden">
      {/* Row 1: 1-Click NTS CORE Preset & Coverage Counter */}
      <div className="flex flex-wrap items-center justify-between gap-1 px-2 py-1 bg-[#0A0A0A] border-b border-[#1E1E1E] font-sans text-[10px] shrink-0 min-w-0">
        <div className="flex flex-wrap items-center gap-1 min-w-0">
          <button
            type="button"
            onClick={applyNtsCorePreset}
            title="1-Click NTS Strategy: NASDAQ | $20M–$500M MCap | $1–$15 | >=+20% | RVOL >=5.0x"
            className={`px-2 py-0.5 border font-mono font-bold text-[10px] flex items-center gap-1 whitespace-nowrap ${
              isNtsCoreActive
                ? "bg-[#00FF66] text-black border-[#00FF66]"
                : "bg-[#003B18] text-[#00FF66] border-[#00FF66] hover:bg-[#005222]"
            }`}
          >
            <Star className="w-2.5 h-2.5 fill-current" />
            <span>NTS CORE</span>
          </button>

          <button
            type="button"
            onClick={applyNtsRelaxedPreset}
            title="NTS Small/Micro-Cap Watchlist ($20M–$500M | $1–$15 | >=+10%)"
            className="px-1.5 py-0.5 bg-[#121212] hover:bg-[#1E1E1E] text-[#FF9900] border border-[#FF9900]/60 font-mono font-bold text-[9.5px] whitespace-nowrap"
          >
            NTS WATCH (&gt;=10%)
          </button>

          <button
            type="button"
            onClick={resetAllNasdaq}
            className={`px-1.5 py-0.5 border font-mono text-[9.5px] whitespace-nowrap ${
              scannerFilter.tier === "all" &&
              scannerFilter.price === "all" &&
              scannerFilter.chg === "all" &&
              scannerFilter.rvol === "all" &&
              scannerFilter.floatMax === "all"
                ? "bg-[#FF9900] text-black border-[#FF9900] font-bold"
                : "bg-[#121212] text-[#A3A3A3] border-[#262626] hover:text-white"
            }`}
          >
            ALL NASDAQ
          </button>
        </div>

        <div className="font-mono text-[9.5px] text-[#00C8FF] tabular-nums whitespace-nowrap shrink-0">
          HITS: <span className="text-white font-bold">{scannerRows.length}</span> · NSDQ{" "}
          {scannerMeta.coveredCount}/{scannerMeta.universeCount}
        </div>
      </div>

      {/* Row 2: Compact Multi-Parameter Pill Toggles */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1 bg-[#080808] border-b border-[#262626] font-sans text-[9.5px] shrink-0 min-w-0">
        {/* Cap Tier */}
        <div className="flex items-center gap-0.5">
          <span className="text-[#7A7A7A] font-bold mr-0.5">CAP:</span>
          {TIER_PILLS.map((p) => (
            <button
              type="button"
              key={p.key}
              onClick={() => handleFilterChange({ tier: p.key })}
              className={`px-1 py-0 border whitespace-nowrap ${
                scannerFilter.tier === p.key
                  ? "bg-[#FF9900] text-black border-[#FF9900] font-bold"
                  : "bg-[#121212] text-[#A3A3A3] border-[#262626] hover:text-white"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Price */}
        <div className="flex items-center gap-0.5">
          <span className="text-[#7A7A7A] font-bold mr-0.5">PX:</span>
          {PRICE_PILLS.map((p) => (
            <button
              type="button"
              key={p.key}
              onClick={() => handleFilterChange({ price: p.key })}
              className={`px-1 py-0 border whitespace-nowrap ${
                scannerFilter.price === p.key
                  ? "bg-[#00C8FF] text-black border-[#00C8FF] font-bold"
                  : "bg-[#121212] text-[#A3A3A3] border-[#262626] hover:text-white"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Change % */}
        <div className="flex items-center gap-0.5">
          <span className="text-[#7A7A7A] font-bold mr-0.5">CHG:</span>
          {CHG_PILLS.map((p) => (
            <button
              type="button"
              key={p.key}
              onClick={() => handleFilterChange({ chg: p.key })}
              className={`px-1 py-0 border whitespace-nowrap ${
                scannerFilter.chg === p.key
                  ? "bg-[#00FF66] text-black border-[#00FF66] font-bold"
                  : "bg-[#121212] text-[#A3A3A3] border-[#262626] hover:text-white"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* RVOL */}
        <div className="flex items-center gap-0.5">
          <span className="text-[#7A7A7A] font-bold mr-0.5">RVOL:</span>
          {RVOL_PILLS.map((p) => (
            <button
              type="button"
              key={p.key}
              onClick={() => handleFilterChange({ rvol: p.key })}
              className={`px-1 py-0 border whitespace-nowrap ${
                scannerFilter.rvol === p.key
                  ? "bg-[#00FF66] text-black border-[#00FF66] font-bold"
                  : "bg-[#121212] text-[#A3A3A3] border-[#262626] hover:text-white"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Float */}
        <div className="flex items-center gap-0.5">
          <span className="text-[#7A7A7A] font-bold mr-0.5">FLT:</span>
          {FLOAT_PILLS.map((p) => (
            <button
              type="button"
              key={p.key}
              onClick={() => handleFilterChange({ floatMax: p.key })}
              className={`px-1 py-0 border whitespace-nowrap ${
                scannerFilter.floatMax === p.key
                  ? "bg-[#B366FF] text-black border-[#B366FF] font-bold"
                  : "bg-[#121212] text-[#A3A3A3] border-[#262626] hover:text-white"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Sort */}
        <div className="flex items-center gap-0.5">
          <span className="text-[#7A7A7A] font-bold mr-0.5">SORT:</span>
          {SORT_PILLS.map((p) => (
            <button
              type="button"
              key={p.key}
              onClick={() => handleFilterChange({ sort: p.key })}
              className={`px-1 py-0 border whitespace-nowrap ${
                scannerFilter.sort === p.key
                  ? "bg-[#1A1A1A] text-[#FF9900] border-[#FF9900] font-bold"
                  : "bg-[#121212] text-[#A3A3A3] border-[#262626] hover:text-white"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scanner Table */}
      <div className="flex-1 min-h-0 min-w-0 overflow-hidden">
        {scannerRows.length === 0 && scannerMeta.coveredCount > 0 ? (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-4 text-center font-mono text-[11px]">
            <div className="text-[#FF9900] font-bold">
              0 NASDAQ EQUITIES CURRENTLY MATCH ALL ACTIVE STRICT FILTERS
            </div>
            <div className="text-[#7A7A7A] text-[10px]">
              SCANNED {scannerMeta.coveredCount} LIVE NASDAQ QUOTES — NO A+ SETUP FORCING (NTS RULE #1)
            </div>
            <div className="flex items-center gap-2 mt-1">
              <button
                type="button"
                onClick={applyNtsRelaxedPreset}
                className="px-2.5 py-1 bg-[#1A1000] border border-[#FF9900] text-[#FF9900] font-bold text-[10px] hover:bg-[#FF9900] hover:text-black"
              >
                [RELAX TO NTS WATCH &gt;=+10%]
              </button>
              <button
                type="button"
                onClick={resetAllNasdaq}
                className="px-2.5 py-1 bg-[#121212] border border-[#262626] text-white font-bold text-[10px] hover:border-white"
              >
                [SHOW ALL NASDAQ MOVERS]
              </button>
            </div>
          </div>
        ) : (
          <DataTable
            compact
            rows={scannerRows}
            columns={columns}
            rowKey={(r, i) => `${r.symbol}-${i}`}
            onRowClick={(r) => setActiveSymbol(r.symbol)}
            rowClassName={(r) => (r.symbol === activeSymbol ? "bg-[#0D2B45]" : "")}
            emptyText="SCANNING FULL NASDAQ UNIVERSE (~4,000+ EQUITIES)..."
          />
        )}
      </div>
    </div>
  );
};

export default Scanner;
