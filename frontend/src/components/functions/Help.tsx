import React, { useMemo, useState } from "react";
import { FunctionComponentProps } from "./registry";
import { MNEMONICS } from "../../lib/commands";
import { useTradingStore } from "../../store/tradingStore";

const SHORTCUTS = [
  { key: "F1 – F4", action: "Zoom Monitor 1–4 full-screen (press again to unzoom)" },
  { key: "Alt + Q", action: "Return to 4-monitor Quad View" },
  { key: "Dbl-Click", action: "Double-click any panel title bar to Maximize / Restore" },
  { key: "G / MAX", action: "Type G or MAX in CMD > to toggle full-screen chart / panel" },
  { key: "Shift + B", action: "Paper BUY active symbol (uses EMSX preset qty)" },
  { key: "Shift + S", action: "Paper SELL active symbol (uses EMSX preset qty)" },
  { key: "Shift + F", action: "Flatten active symbol position" },
  { key: "Shift + H", action: "Close 50% of active symbol position" },
  { key: "Esc", action: "Restore maximized panel, close modals, or clear command" },
];

const YELLOW_EXAMPLES = [
  { cmd: "NVDA US EQUITY GPO", desc: "Load NVDA Scalp Chart + VWAP/ORB overlays" },
  { cmd: "MULN DES", desc: "Inspect float, short interest & dilution risk flags" },
  { cmd: "NVDA AMD ^SOX COMP", desc: "Compare normalized % return across up to 5 tickers" },
  { cmd: "NDX INDEX GP", desc: "Chart Nasdaq-100 Index (^NDX)" },
  { cmd: "BTC CURNCY GP", desc: "Chart Bitcoin Spot (BTC-USD)" },
  { cmd: "GOLD COMDTY GP", desc: "Chart Gold Futures (GC=F)" },
  { cmd: "10Y GOVT GP", desc: "Chart US 10Y Treasury Yield (^TNX)" },
  { cmd: "NVDA ASKB", desc: "Open ASKB AI research briefing for NVDA" },
];

export default function Help(_props: FunctionComponentProps) {
  const [query, setQuery] = useState("");
  const selectedPanelId = useTradingStore((s) => s.selectedPanelId);
  const activeSymbol = useTradingStore((s) => s.activeSymbol);
  const setPanelFunction = useTradingStore((s) => s.setPanelFunction);
  const setAskbOpen = useTradingStore((s) => s.setAskbOpen);
  const pushToast = useTradingStore((s) => s.pushToast);

  const filtered = useMemo(() => {
    const q = query.trim().toUpperCase();
    if (!q) return MNEMONICS;
    return MNEMONICS.filter(
      (m) =>
        m.code.includes(q) ||
        m.title.toUpperCase().includes(q) ||
        m.category.toUpperCase().includes(q) ||
        m.description.toUpperCase().includes(q)
    );
  }, [query]);

  const runMnemonic = (code: string) => {
    if (code === "ASKB") {
      setAskbOpen(true, activeSymbol);
      return;
    }
    setPanelFunction(selectedPanelId, code, null);
    pushToast(`PANEL ${selectedPanelId} → ${code}`, "cyan");
  };

  return (
    <div className="w-full h-full bg-black text-white flex flex-col overflow-hidden tabular-nums text-[10px]">
      {/* Search Bar */}
      <div className="bg-[#121212] border-b border-[#262626] px-2 py-1 flex items-center gap-2 shrink-0">
        <span className="text-[#FF9900] font-bold">SEARCH HELP &gt;</span>
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter mnemonics (e.g. GPO, SCAN, FLOAT, OPTIONS)..."
          className="flex-1 bg-black border border-[#262626] px-1.5 py-0.5 text-white outline-none focus:border-[#FF9900]"
        />
        <span className="text-[#7A7A7A] shrink-0">{filtered.length}/{MNEMONICS.length} CMDS</span>
      </div>

      <div className="flex-1 overflow-auto p-2 space-y-3">
        {/* All 31 Command Mnemonics */}
        <div className="border border-[#262626] bg-[#0A0A0A]">
          <div className="px-2 py-1 bg-[#121212] border-b border-[#262626] flex items-center justify-between">
            <span className="text-[#FF9900] font-bold">COMMAND MNEMONICS (CLICK TO RUN IN SELECTED PANEL)</span>
            <span className="text-[#7A7A7A]">TARGET: {selectedPanelId}</span>
          </div>
          <div className="divide-y divide-[#191919]">
            {filtered.map((m) => (
              <div
                key={m.code}
                onClick={() => runMnemonic(m.code)}
                className="px-2 py-1 hover:bg-[#0D2B45] cursor-pointer flex items-center gap-2"
              >
                <span className="text-[#FF9900] font-bold w-12 shrink-0">{m.code}</span>
                <span className="px-1 bg-[#121212] border border-[#262626] text-[#00C8FF] text-[9px] w-16 text-center shrink-0">
                  {m.category}
                </span>
                <span className="text-white font-semibold w-40 shrink-0 truncate">{m.title}</span>
                <span className="text-[#A3A3A3] flex-1 truncate">{m.description}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Hotkeys & Yellow Key Examples */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <div className="border border-[#262626] bg-[#0A0A0A]">
            <div className="px-2 py-1 bg-[#121212] border-b border-[#262626] text-[#00FF66] font-bold">
              KEYBOARD SHORTCUTS
            </div>
            <div className="divide-y divide-[#191919]">
              {SHORTCUTS.map((s) => (
                <div key={s.key} className="px-2 py-1 flex items-center gap-2">
                  <span className="text-[#FF9900] font-bold w-20 shrink-0">{s.key}</span>
                  <span className="text-[#D4D4D4]">{s.action}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="border border-[#262626] bg-[#0A0A0A]">
            <div className="px-2 py-1 bg-[#121212] border-b border-[#262626] text-[#00C8FF] font-bold">
              YELLOW KEY & COMMAND EXAMPLES
            </div>
            <div className="divide-y divide-[#191919]">
              {YELLOW_EXAMPLES.map((ex) => (
                <div key={ex.cmd} className="px-2 py-1 flex items-center gap-2">
                  <span className="text-[#FF9900] font-bold w-36 shrink-0">{ex.cmd}</span>
                  <span className="text-[#D4D4D4] truncate">{ex.desc}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
