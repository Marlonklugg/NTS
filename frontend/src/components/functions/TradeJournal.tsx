import React, { useMemo, useState } from "react";
import { Download, Edit3, Plus, Trash2, X } from "lucide-react";
import { apiPost } from "../../lib/api";
import { fmtCompact, fmtDollar, fmtPct, fmtPrice } from "../../lib/format";
import { useTradingStore } from "../../store/tradingStore";
import { NtsJournalEntry, NtsSetupType } from "../../types";
import { FunctionComponentProps } from "./registry";

const SETUP_OPTIONS: NtsSetupType[] = ["PMH Breakout", "Pullback", "VWAP Reclaim", "ORB 5m"];

function pnlColor(v: number): string {
  if (v > 0) return "text-[#00FF66]";
  if (v < 0) return "text-[#FF3333]";
  return "text-[#A3A3A3]";
}

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const TradeJournal: React.FC<FunctionComponentProps> = () => {
  const activeSymbol = useTradingStore((s) => s.activeSymbol);
  const quotes = useTradingStore((s) => s.quotes);
  const portfolio = useTradingStore((s) => s.portfolio);
  const orderPreset = useTradingStore((s) => s.orderPreset);
  const journalEntries = useTradingStore((s) => s.journalEntries);
  const addJournalEntry = useTradingStore((s) => s.addJournalEntry);
  const updateJournalEntry = useTradingStore((s) => s.updateJournalEntry);
  const deleteJournalEntry = useTradingStore((s) => s.deleteJournalEntry);
  const setActiveSymbol = useTradingStore((s) => s.setActiveSymbol);
  const applyWsBatch = useTradingStore((s) => s.applyWsBatch);
  const pushToast = useTradingStore((s) => s.pushToast);

  const [view, setView] = useState<"JOURNAL" | "POSITIONS">("JOURNAL");
  const [editingEntry, setEditingEntry] = useState<NtsJournalEntry | null>(null);
  const [isNewModal, setIsNewModal] = useState<boolean>(false);
  const [busySym, setBusySym] = useState<string | null>(null);

  // Compute NTS Statistical Edge Metrics
  const edge = useMemo(() => {
    const total = journalEntries.length;
    if (total === 0) {
      return {
        total: 0,
        winRatePct: 0,
        avgWinR: 0,
        avgLossR: 0,
        profitFactor: 0,
        expectancyR: 0,
        netPnl: 0,
      };
    }

    const wins = journalEntries.filter((e) => e.netPnl > 0);
    const losses = journalEntries.filter((e) => e.netPnl < 0);
    const winRate = wins.length / total;
    const lossRate = losses.length / total;

    const getR = (e: NtsJournalEntry): number => {
      if (e.rMultiple != null && Number.isFinite(e.rMultiple)) return e.rMultiple;
      if (e.stopPrice != null && Math.abs(e.entryPrice - e.stopPrice) > 1e-6) {
        return e.netPnl / (Math.abs(e.entryPrice - e.stopPrice) * Math.max(1, e.positionSize));
      }
      const fallbackRisk = Math.max(1, orderPreset.riskDollars || 10);
      return e.netPnl / fallbackRisk;
    };

    const avgWinR = wins.length > 0 ? wins.reduce((s, e) => s + Math.abs(getR(e)), 0) / wins.length : 0;
    const avgLossR = losses.length > 0 ? losses.reduce((s, e) => s + Math.abs(getR(e)), 0) / losses.length : 0;

    const grossWin = wins.reduce((s, e) => s + e.netPnl, 0);
    const grossLoss = Math.abs(losses.reduce((s, e) => s + e.netPnl, 0));
    const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? 99.9 : 0;

    // E = Win% * AvgWin(R) - Loss% * AvgLoss(R)
    const expectancyR = winRate * avgWinR - lossRate * avgLossR;
    const netPnl = journalEntries.reduce((s, e) => s + e.netPnl, 0);

    return {
      total,
      winRatePct: winRate * 100,
      avgWinR,
      avgLossR,
      profitFactor,
      expectancyR,
      netPnl,
    };
  }, [journalEntries, orderPreset.riskDollars]);

  const handleFlatten = async (sym: string) => {
    setBusySym(sym);
    try {
      const res = await apiPost("/api/flatten", { symbol: sym, slippage: orderPreset.slippage || 0 });
      if (res?.portfolio) applyWsBatch({ portfolio: res.portfolio });
      pushToast(`FLATTENED 100% ${sym} → LOGGED TO JOURNAL`, "amber");
    } catch (err: any) {
      pushToast(`FLATTEN ERROR: ${err.message}`, "red");
    } finally {
      setBusySym(null);
    }
  };

  const handleCloseHalf = async (sym: string) => {
    setBusySym(sym);
    try {
      const res = await apiPost("/api/close_half", { symbol: sym, slippage: orderPreset.slippage || 0 });
      if (res?.portfolio) applyWsBatch({ portfolio: res.portfolio });
      pushToast(`CLOSED 50% ${sym}`, "cyan");
    } catch (err: any) {
      pushToast(`CLOSE 50% ERROR: ${err.message}`, "red");
    } finally {
      setBusySym(null);
    }
  };

  const openNewEntryModal = () => {
    const q = quotes[activeSymbol] || {};
    const px = q.price ?? 5.0;
    const stop = Number((px * 0.96).toFixed(2));
    const exit = Number((px * 1.08).toFixed(2));
    const qty = orderPreset.qty || 50;
    const pnl = Number(((exit - px) * qty).toFixed(2));
    const rMult = Number(((exit - px) / Math.max(0.01, Math.abs(px - stop))).toFixed(2));

    setIsNewModal(true);
    setEditingEntry({
      id: "draft",
      ticker: activeSymbol,
      date: new Date().toISOString().slice(0, 16).replace("T", " "),
      catalystType: orderPreset.catalystType || "FDA / CLINICAL",
      catalystQuality: orderPreset.catalystQuality || 4,
      marketCap: fmtCompact(q.marketCap),
      floatShares: fmtCompact(q.floatShares || q.sharesOutstanding),
      premarketChangePct: q.preMarketChangePercent ?? q.changePercent ?? null,
      rvol: q.rvol ?? null,
      entryPrice: px,
      stopPrice: stop,
      exitPrice: exit,
      positionSize: qty,
      netPnl: pnl,
      rMultiple: rMult,
      setupType: orderPreset.setupType || "PMH Breakout",
      ruleViolations: "None",
      tradeNotes: "",
    });
  };

  const handleSaveEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEntry) return;
    // Recompute Net P&L and R-Multiple if entry/exit/stop/size changed
    const calcPnl =
      Number.isFinite(editingEntry.netPnl)
        ? editingEntry.netPnl
        : Number(((editingEntry.exitPrice - editingEntry.entryPrice) * editingEntry.positionSize).toFixed(2));
    let calcR = editingEntry.rMultiple;
    if (
      editingEntry.stopPrice != null &&
      Math.abs(editingEntry.entryPrice - editingEntry.stopPrice) > 1e-6
    ) {
      const riskDollar = Math.abs(editingEntry.entryPrice - editingEntry.stopPrice) * Math.max(1, editingEntry.positionSize);
      calcR = Math.round((calcPnl / riskDollar) * 100) / 100;
    }

    const clean: NtsJournalEntry = {
      ...editingEntry,
      ticker: editingEntry.ticker.trim().toUpperCase() || activeSymbol,
      netPnl: calcPnl,
      rMultiple: calcR,
    };

    if (isNewModal) {
      const { id: _unused, ...rest } = clean;
      addJournalEntry(rest);
      pushToast(`LOGGED ${clean.ticker} TO 15-FIELD NTS JOURNAL`, "green");
    } else {
      updateJournalEntry(clean.id, clean);
      pushToast(`UPDATED JOURNAL ENTRY (${clean.ticker})`, "cyan");
    }
    setEditingEntry(null);
    setIsNewModal(false);
  };

  const exportJson = () => {
    downloadFile(
      `nts_trade_journal_${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(journalEntries, null, 2),
      "application/json"
    );
    pushToast("EXPORTED NTS JOURNAL JSON", "cyan");
  };

  const exportCsv = () => {
    const headers = [
      "Ticker",
      "Date",
      "Catalyst Type & Quality (1-5)",
      "Market Cap",
      "Float",
      "Premarket Change %",
      "RVOL",
      "Entry Price",
      "Stop Price",
      "Exit Price",
      "Position Size",
      "Net P&L ($)",
      "R-Multiple",
      "Setup Type",
      "Rule Violations / Mistakes",
      "Trade Notes",
    ];
    const esc = (v: any) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [
      headers.map(esc).join(","),
      ...journalEntries.map((j) =>
        [
          j.ticker,
          j.date,
          `${j.catalystType} (${j.catalystQuality}/5)`,
          j.marketCap,
          j.floatShares,
          j.premarketChangePct ?? "",
          j.rvol ?? "",
          j.entryPrice,
          j.stopPrice ?? "",
          j.exitPrice,
          j.positionSize,
          j.netPnl,
          j.rMultiple ?? "",
          j.setupType,
          j.ruleViolations,
          j.tradeNotes,
        ]
          .map(esc)
          .join(",")
      ),
    ];
    downloadFile(
      `nts_trade_journal_${new Date().toISOString().slice(0, 10)}.csv`,
      lines.join("\n"),
      "text/csv;charset=utf-8"
    );
    pushToast("EXPORTED NTS JOURNAL CSV", "green");
  };

  return (
    <div className="w-full h-full min-w-0 min-h-0 flex flex-col bg-black text-white select-none overflow-hidden text-[10px]">
      {/* Live NTS Statistical Edge Header */}
      <div className="grid grid-cols-5 gap-[1px] bg-[#262626] border-b border-[#262626] font-mono tabular-nums shrink-0">
        <div className="bg-[#080808] px-1.5 py-1 min-w-0">
          <div className="text-[8.5px] font-sans text-[#7A7A7A] truncate">WIN RATE</div>
          <div className="text-[#00C8FF] font-bold text-[10.5px]">{edge.winRatePct.toFixed(1)}%</div>
        </div>
        <div className="bg-[#080808] px-1.5 py-1 min-w-0">
          <div className="text-[8.5px] font-sans text-[#7A7A7A] truncate">AVG WIN (R)</div>
          <div className="text-[#00FF66] font-bold text-[10.5px]">+{edge.avgWinR.toFixed(2)}R</div>
        </div>
        <div className="bg-[#080808] px-1.5 py-1 min-w-0">
          <div className="text-[8.5px] font-sans text-[#7A7A7A] truncate">AVG LOSS (R)</div>
          <div className="text-[#FF3333] font-bold text-[10.5px]">-{edge.avgLossR.toFixed(2)}R</div>
        </div>
        <div className="bg-[#080808] px-1.5 py-1 min-w-0">
          <div className="text-[8.5px] font-sans text-[#7A7A7A] truncate">PROFIT FACTOR</div>
          <div className="text-[#B366FF] font-bold text-[10.5px]">{edge.profitFactor.toFixed(2)}</div>
        </div>
        <div className="bg-[#080808] px-1.5 py-1 min-w-0" title="System Expectancy E = Win% * AvgWin - Loss% * AvgLoss">
          <div className="text-[8.5px] font-sans text-[#7A7A7A] truncate">EXPECTANCY (E)</div>
          <div className={`font-bold text-[10.5px] ${pnlColor(edge.expectancyR)}`}>
            {edge.expectancyR >= 0 ? "+" : ""}
            {edge.expectancyR.toFixed(2)}R
          </div>
        </div>
      </div>

      {/* Live Open Positions Bar (Always Visible When Positions Are Open) */}
      {portfolio.positions.length > 0 && (
        <div className="bg-[#0A0F14] border-b border-[#00C8FF]/40 px-2 py-1 flex flex-col gap-1 shrink-0">
          {portfolio.positions.map((pos) => (
            <div
              key={pos.symbol}
              onClick={() => setActiveSymbol(pos.symbol)}
              className="flex flex-wrap items-center justify-between gap-1.5 font-mono text-[9.5px] cursor-pointer"
            >
              <div className="flex items-center gap-1.5">
                <span className="px-1 bg-[#00C8FF] text-black font-bold text-[8.5px]">OPEN</span>
                <span className="text-[#FF9900] font-bold">{pos.symbol}</span>
                <span className={pos.qty > 0 ? "text-[#00FF66] font-bold" : "text-[#FF3333] font-bold"}>
                  {pos.qty > 0 ? `+${pos.qty}` : pos.qty}
                </span>
                <span className="text-[#A3A3A3]">@ {fmtPrice(pos.avgEntry)}</span>
                <span className="text-white">→ {fmtPrice(pos.last)}</span>
                <span className={`font-bold ${pnlColor(pos.unrealizedPnl)}`}>
                  {fmtDollar(pos.unrealizedPnl, true)} ({fmtPct(pos.unrealizedPct, 1)})
                </span>
              </div>
              <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  disabled={busySym === pos.symbol}
                  onClick={() => handleCloseHalf(pos.symbol)}
                  className="px-1.5 py-0 bg-[#1A1200] hover:bg-[#FF9900] text-[#FF9900] hover:text-black border border-[#FF9900] font-bold text-[8.5px]"
                >
                  [CLOSE 50%]
                </button>
                <button
                  type="button"
                  disabled={busySym === pos.symbol}
                  onClick={() => handleFlatten(pos.symbol)}
                  className="px-1.5 py-0 bg-[#3B0A0A] hover:bg-[#FF3333] text-[#FF3333] hover:text-black border border-[#FF3333] font-bold text-[8.5px]"
                >
                  [FLATTEN 100%]
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Sub-Toolbar: Mode Switch + [+ LOG TRADE] + [CSV] + [JSON] */}
      <div className="flex flex-wrap items-center justify-between gap-1 px-1.5 py-1 bg-[#0A0A0A] border-b border-[#262626] shrink-0">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setView("JOURNAL")}
            className={`px-1.5 py-0.5 border font-mono font-bold text-[9.5px] ${
              view === "JOURNAL"
                ? "bg-[#FF9900] text-black border-[#FF9900]"
                : "bg-[#121212] text-[#A3A3A3] border-[#262626]"
            }`}
          >
            15-FIELD JOURNAL ({journalEntries.length})
          </button>
          <button
            type="button"
            onClick={() => setView("POSITIONS")}
            className={`px-1.5 py-0.5 border font-mono font-bold text-[9.5px] ${
              view === "POSITIONS"
                ? "bg-[#00C8FF] text-black border-[#00C8FF]"
                : "bg-[#121212] text-[#A3A3A3] border-[#262626]"
            }`}
          >
            POS &amp; FILLS ({portfolio.positions.length}/{portfolio.fills.length})
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={openNewEntryModal}
            className="px-1.5 py-0.5 bg-[#003B18] hover:bg-[#005222] border border-[#00FF66] text-[#00FF66] font-mono font-bold text-[9px] flex items-center gap-0.5"
          >
            <Plus className="w-2.5 h-2.5" />
            <span>LOG TRADE</span>
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="px-1.5 py-0.5 bg-[#121212] hover:border-[#FF9900] border border-[#262626] text-[#D4D4D4] font-mono text-[9px] flex items-center gap-0.5"
          >
            <Download className="w-2.5 h-2.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={exportJson}
            className="px-1.5 py-0.5 bg-[#121212] hover:border-[#00C8FF] border border-[#262626] text-[#D4D4D4] font-mono text-[9px] flex items-center gap-0.5"
          >
            <Download className="w-2.5 h-2.5" />
            <span>JSON</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 min-h-0 min-w-0 overflow-auto">
        {view === "JOURNAL" ? (
          journalEntries.length === 0 ? (
            <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center font-mono text-[10px] text-[#7A7A7A]">
              <div>NO CLOSED TRADES IN NTS 15-CATEGORY JOURNAL YET</div>
              <div className="text-[9px] text-[#555555] mt-0.5">
                CLOSED PAPER TRADES AUTO-LOG HERE WITH R-MULTIPLES, OR CLICK [+ LOG TRADE]
              </div>
            </div>
          ) : (
            <table className="w-full border-collapse text-[9.5px] font-mono tabular-nums whitespace-nowrap">
              <thead className="sticky top-0 bg-[#121212] text-[#8C8C8C] border-b border-[#262626] z-10">
                <tr>
                  <th className="px-1.5 py-1 text-left">1.TICKER</th>
                  <th className="px-1.5 py-1 text-left">2.DATE</th>
                  <th className="px-1.5 py-1 text-left">3.CATALYST (Q)</th>
                  <th className="px-1.5 py-1 text-right">4.MCAP</th>
                  <th className="px-1.5 py-1 text-right">5.FLOAT</th>
                  <th className="px-1.5 py-1 text-right">6.PM%</th>
                  <th className="px-1.5 py-1 text-right">7.RVOL</th>
                  <th className="px-1.5 py-1 text-right">8.ENTRY</th>
                  <th className="px-1.5 py-1 text-right">9.STOP</th>
                  <th className="px-1.5 py-1 text-right">10.EXIT</th>
                  <th className="px-1.5 py-1 text-right">11.SIZE</th>
                  <th className="px-1.5 py-1 text-right">12.NET P&amp;L (R)</th>
                  <th className="px-1.5 py-1 text-left">13.SETUP</th>
                  <th className="px-1.5 py-1 text-left">14.VIOLATIONS</th>
                  <th className="px-1.5 py-1 text-left">15.NOTES</th>
                  <th className="px-1.5 py-1 text-center">ACT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#191919]">
                {journalEntries.map((j) => (
                  <tr
                    key={j.id}
                    onClick={() => {
                      setActiveSymbol(j.ticker);
                      setIsNewModal(false);
                      setEditingEntry({ ...j });
                    }}
                    className="hover:bg-[#121212] cursor-pointer"
                  >
                    <td className="px-1.5 py-1 font-bold text-[#FF9900]">{j.ticker}</td>
                    <td className="px-1.5 py-1 text-[#A3A3A3]">{j.date}</td>
                    <td className="px-1.5 py-1 text-[#00C8FF]">
                      {j.catalystType} ({j.catalystQuality}/5★)
                    </td>
                    <td className="px-1.5 py-1 text-right text-[#A3A3A3]">{j.marketCap}</td>
                    <td className="px-1.5 py-1 text-right text-[#D4D4D4]">{j.floatShares}</td>
                    <td className="px-1.5 py-1 text-right text-[#00FF66]">
                      {j.premarketChangePct != null ? fmtPct(j.premarketChangePct) : "—"}
                    </td>
                    <td className="px-1.5 py-1 text-right text-[#00C8FF]">
                      {j.rvol != null ? `${j.rvol.toFixed(1)}x` : "—"}
                    </td>
                    <td className="px-1.5 py-1 text-right text-white">{fmtPrice(j.entryPrice)}</td>
                    <td className="px-1.5 py-1 text-right text-[#FF3333]">{fmtPrice(j.stopPrice)}</td>
                    <td className="px-1.5 py-1 text-right text-white">{fmtPrice(j.exitPrice)}</td>
                    <td className="px-1.5 py-1 text-right text-white">{j.positionSize}</td>
                    <td className={`px-1.5 py-1 text-right font-bold ${pnlColor(j.netPnl)}`}>
                      {fmtDollar(j.netPnl, true)}{" "}
                      {j.rMultiple != null ? `(${j.rMultiple >= 0 ? "+" : ""}${j.rMultiple.toFixed(2)}R)` : ""}
                    </td>
                    <td className="px-1.5 py-1 text-[#B366FF]">{j.setupType}</td>
                    <td
                      className={`px-1.5 py-1 max-w-[120px] truncate ${
                        j.ruleViolations && j.ruleViolations !== "None" ? "text-[#FF9900]" : "text-[#7A7A7A]"
                      }`}
                    >
                      {j.ruleViolations || "None"}
                    </td>
                    <td className="px-1.5 py-1 text-[#BFBFBF] max-w-[140px] truncate">{j.tradeNotes || "—"}</td>
                    <td className="px-1.5 py-1 text-center" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setIsNewModal(false);
                            setEditingEntry({ ...j });
                          }}
                          className="text-[#7A7A7A] hover:text-[#FF9900]"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteJournalEntry(j.id)}
                          className="text-[#7A7A7A] hover:text-[#FF3333]"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        ) : (
          <div className="p-1.5 space-y-2">
            {/* Recent Paper Fills */}
            {portfolio.fills.length === 0 ? (
              <div className="py-4 text-center font-mono text-[#7A7A7A]">NO PAPER FILLS YET</div>
            ) : (
              <table className="w-full border-collapse text-[9.5px] font-mono tabular-nums">
                <thead className="bg-[#121212] text-[#8C8C8C] border-b border-[#262626]">
                  <tr>
                    <th className="px-1.5 py-1 text-left">SYM</th>
                    <th className="px-1.5 py-1 text-center">SIDE</th>
                    <th className="px-1.5 py-1 text-right">QTY</th>
                    <th className="px-1.5 py-1 text-right">FILL PX</th>
                    <th className="px-1.5 py-1 text-center">TYPE</th>
                    <th className="px-1.5 py-1 text-right">REALIZED</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#191919]">
                  {portfolio.fills.slice(0, 25).map((f) => (
                    <tr key={f.id} className="hover:bg-[#121212]">
                      <td className="px-1.5 py-0.5 font-bold text-[#FF9900]">{f.symbol}</td>
                      <td
                        className={`px-1.5 py-0.5 text-center font-bold ${
                          f.side === "BUY" ? "text-[#00FF66]" : "text-[#FF3333]"
                        }`}
                      >
                        {f.side}
                      </td>
                      <td className="px-1.5 py-0.5 text-right">{f.qty}</td>
                      <td className="px-1.5 py-0.5 text-right text-[#00C8FF]">{fmtPrice(f.price)}</td>
                      <td className="px-1.5 py-0.5 text-center text-[#8C8C8C]">{f.type}</td>
                      <td className={`px-1.5 py-0.5 text-right font-bold ${pnlColor(f.realizedPnl)}`}>
                        {f.realizedPnl !== 0 ? fmtDollar(f.realizedPnl, true) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

      {/* 15-Field NTS Trade Journal Entry Modal */}
      {editingEntry && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-3">
          <div className="askb-modal w-[640px] max-w-[96vw] max-h-[88vh] bg-[#0A0A0A] border border-[#FF9900] flex flex-col overflow-hidden">
            <div className="h-8 bg-[#121212] border-b border-[#262626] px-3 flex items-center justify-between shrink-0">
              <span className="font-mono font-bold text-[11px] text-[#FF9900]">
                {isNewModal ? "LOG NEW 15-CATEGORY NTS TRADE" : `EDIT NTS JOURNAL · ${editingEntry.ticker}`}
              </span>
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                className="text-[#7A7A7A] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEntry} className="flex-1 min-h-0 overflow-y-auto p-3 grid grid-cols-3 gap-2 text-[10px]">
              <label className="flex flex-col gap-0.5">
                <span className="text-[#8C8C8C]">1. TICKER</span>
                <input
                  type="text"
                  required
                  value={editingEntry.ticker}
                  onChange={(e) => setEditingEntry({ ...editingEntry, ticker: e.target.value.toUpperCase() })}
                  className="h-6 bg-black border border-[#262626] px-1.5 font-mono text-[#FF9900] font-bold outline-none"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[#8C8C8C]">2. DATE / TIME</span>
                <input
                  type="text"
                  value={editingEntry.date}
                  onChange={(e) => setEditingEntry({ ...editingEntry, date: e.target.value })}
                  className="h-6 bg-black border border-[#262626] px-1.5 font-mono text-white outline-none"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[#8C8C8C]">3A. CATALYST TYPE</span>
                <input
                  type="text"
                  value={editingEntry.catalystType}
                  onChange={(e) => setEditingEntry({ ...editingEntry, catalystType: e.target.value })}
                  className="h-6 bg-black border border-[#262626] px-1.5 font-mono text-[#00C8FF] outline-none"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[#8C8C8C]">3B. CATALYST QUALITY (1-5)</span>
                <select
                  value={editingEntry.catalystQuality}
                  onChange={(e) =>
                    setEditingEntry({
                      ...editingEntry,
                      catalystQuality: Number(e.target.value) as 1 | 2 | 3 | 4 | 5,
                    })
                  }
                  className="h-6 bg-black border border-[#262626] px-1.5 font-mono text-white outline-none"
                >
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n} / 5 ★
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[#8C8C8C]">4. MARKET CAP</span>
                <input
                  type="text"
                  value={editingEntry.marketCap}
                  onChange={(e) => setEditingEntry({ ...editingEntry, marketCap: e.target.value })}
                  className="h-6 bg-black border border-[#262626] px-1.5 font-mono text-white outline-none"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[#8C8C8C]">5. FLOAT</span>
                <input
                  type="text"
                  value={editingEntry.floatShares}
                  onChange={(e) => setEditingEntry({ ...editingEntry, floatShares: e.target.value })}
                  className="h-6 bg-black border border-[#262626] px-1.5 font-mono text-white outline-none"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[#8C8C8C]">6. PREMARKET CHG %</span>
                <input
                  type="number"
                  step="0.1"
                  value={editingEntry.premarketChangePct ?? ""}
                  onChange={(e) =>
                    setEditingEntry({
                      ...editingEntry,
                      premarketChangePct: e.target.value ? parseFloat(e.target.value) : null,
                    })
                  }
                  className="h-6 bg-black border border-[#262626] px-1.5 font-mono text-white outline-none"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[#8C8C8C]">7. RVOL (x)</span>
                <input
                  type="number"
                  step="0.1"
                  value={editingEntry.rvol ?? ""}
                  onChange={(e) =>
                    setEditingEntry({
                      ...editingEntry,
                      rvol: e.target.value ? parseFloat(e.target.value) : null,
                    })
                  }
                  className="h-6 bg-black border border-[#262626] px-1.5 font-mono text-white outline-none"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[#8C8C8C]">8. ENTRY PRICE ($)</span>
                <input
                  type="number"
                  step="0.0001"
                  value={editingEntry.entryPrice}
                  onChange={(e) => {
                    const entryPrice = parseFloat(e.target.value) || 0;
                    const netPnl = Number(((editingEntry.exitPrice - entryPrice) * editingEntry.positionSize).toFixed(2));
                    setEditingEntry({ ...editingEntry, entryPrice, netPnl });
                  }}
                  className="h-6 bg-black border border-[#262626] px-1.5 font-mono text-white outline-none"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[#FF3333]">9. STOP PRICE ($)</span>
                <input
                  type="number"
                  step="0.0001"
                  value={editingEntry.stopPrice ?? ""}
                  onChange={(e) =>
                    setEditingEntry({
                      ...editingEntry,
                      stopPrice: e.target.value ? parseFloat(e.target.value) : null,
                    })
                  }
                  className="h-6 bg-black border border-[#262626] px-1.5 font-mono text-[#FF3333] outline-none"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[#00FF66]">10. EXIT PRICE ($)</span>
                <input
                  type="number"
                  step="0.0001"
                  value={editingEntry.exitPrice}
                  onChange={(e) => {
                    const exitPrice = parseFloat(e.target.value) || 0;
                    const netPnl = Number(((exitPrice - editingEntry.entryPrice) * editingEntry.positionSize).toFixed(2));
                    setEditingEntry({ ...editingEntry, exitPrice, netPnl });
                  }}
                  className="h-6 bg-black border border-[#262626] px-1.5 font-mono text-[#00FF66] outline-none"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[#8C8C8C]">11. POSITION SIZE (SH)</span>
                <input
                  type="number"
                  step="1"
                  value={editingEntry.positionSize}
                  onChange={(e) => {
                    const positionSize = Math.max(1, parseInt(e.target.value, 10) || 1);
                    const netPnl = Number(((editingEntry.exitPrice - editingEntry.entryPrice) * positionSize).toFixed(2));
                    setEditingEntry({ ...editingEntry, positionSize, netPnl });
                  }}
                  className="h-6 bg-black border border-[#262626] px-1.5 font-mono text-white outline-none"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[#8C8C8C]">12. NET P&amp;L ($)</span>
                <input
                  type="number"
                  step="0.01"
                  value={editingEntry.netPnl}
                  onChange={(e) => setEditingEntry({ ...editingEntry, netPnl: parseFloat(e.target.value) || 0 })}
                  className="h-6 bg-black border border-[#262626] px-1.5 font-mono text-white outline-none"
                />
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[#8C8C8C]">13. SETUP TYPE</span>
                <select
                  value={editingEntry.setupType}
                  onChange={(e) => setEditingEntry({ ...editingEntry, setupType: e.target.value as NtsSetupType })}
                  className="h-6 bg-black border border-[#262626] px-1.5 font-mono text-[#B366FF] outline-none"
                >
                  {SETUP_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[#FF9900]">14. RULE VIOLATIONS / MISTAKES</span>
                <input
                  type="text"
                  value={editingEntry.ruleViolations}
                  onChange={(e) => setEditingEntry({ ...editingEntry, ruleViolations: e.target.value })}
                  className="h-6 bg-black border border-[#262626] px-1.5 font-sans text-white outline-none"
                />
              </label>

              <label className="col-span-3 flex flex-col gap-0.5">
                <span className="text-[#8C8C8C]">15. TRADE NOTES</span>
                <input
                  type="text"
                  value={editingEntry.tradeNotes}
                  onChange={(e) => setEditingEntry({ ...editingEntry, tradeNotes: e.target.value })}
                  placeholder="Execution review, catalyst reaction, PMH volume confirmation..."
                  className="h-7 bg-black border border-[#262626] px-2 font-sans text-white outline-none"
                />
              </label>

              <div className="col-span-3 flex justify-end gap-2 pt-2 border-t border-[#262626]">
                <button
                  type="button"
                  onClick={() => setEditingEntry(null)}
                  className="px-3 py-1 bg-[#121212] border border-[#262626] text-[#A3A3A3] font-mono font-bold"
                >
                  CANCEL
                </button>
                <button
                  type="submit"
                  className="px-4 py-1 bg-[#003B18] border border-[#00FF66] text-[#00FF66] font-mono font-bold"
                >
                  [SAVE JOURNAL ENTRY]
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default TradeJournal;
