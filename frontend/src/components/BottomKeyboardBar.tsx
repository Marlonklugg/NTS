import React from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { apiPost } from "../lib/api";
import { parseCommand } from "../lib/commands";
import { findChartPanelId, findTargetMon2PanelId, useTradingStore } from "../store/tradingStore";

const YELLOW_KEYS = ["EQUITY", "INDEX", "CURNCY", "GOVT", "COMDTY"];

export const BottomKeyboardBar: React.FC<{ isPopout?: boolean }> = ({ isPopout = false }) => {
  const keyboardOpen = useTradingStore((s) => s.keyboardOpen);
  const setKeyboardOpen = useTradingStore((s) => s.setKeyboardOpen);
  const commandDraft = useTradingStore((s) => s.commandDraft);
  const setCommandDraft = useTradingStore((s) => s.setCommandDraft);
  const selectedPanelId = useTradingStore((s) => s.selectedPanelId);
  const activeSymbol = useTradingStore((s) => s.activeSymbol);
  const presets = useTradingStore((s) => s.presets);
  const activePresetId = useTradingStore((s) => s.activePresetId);
  const slippage = useTradingStore((s) => s.orderPreset.slippage);
  const setActiveSymbol = useTradingStore((s) => s.setActiveSymbol);
  const setPanelFunction = useTradingStore((s) => s.setPanelFunction);
  const setZoomedMonitor = useTradingStore((s) => s.setZoomedMonitor);
  const setSplitRatio = useTradingStore((s) => s.setSplitRatio);
  const setTabletActiveMonitor = useTradingStore((s) => s.setTabletActiveMonitor);
  const setMaximizedWidget = useTradingStore((s) => s.setMaximizedWidget);
  const toggleMaximizedWidget = useTradingStore((s) => s.toggleMaximizedWidget);
  const setAskbOpen = useTradingStore((s) => s.setAskbOpen);
  const pushToast = useTradingStore((s) => s.pushToast);

  const activePreset = presets.find((p) => p.id === activePresetId);

  const appendToken = (tok: string) => {
    const cur = commandDraft.trim();
    setCommandDraft(cur ? `${cur} ${tok} ` : `${tok} `);
  };

  const openMon2Fn = (fn: string) => {
    setTabletActiveMonitor(2);
    const mon2Panels = activePreset?.monitors?.[2]?.panels || [];
    const existing = mon2Panels.find((p) => p.fn === fn);
    const target = existing ? existing.id : findTargetMon2PanelId(activePreset, selectedPanelId);
    setPanelFunction(target, fn, null);
  };

  const handleGo = () => {
    const parsed = parseCommand(commandDraft);
    if (parsed.kind === "empty") return;
    if (parsed.kind === "toggle_maximize") {
      if (parsed.maximizeTarget === "restore") {
        setMaximizedWidget(null);
      } else {
        const targetId =
          parsed.maximizeTarget === "chart"
            ? findChartPanelId(activePreset) || selectedPanelId
            : selectedPanelId;
        toggleMaximizedWidget(targetId);
      }
    } else if (parsed.kind === "askb") {
      setAskbOpen(true, parsed.ticker || activeSymbol);
    } else if (parsed.kind === "ticker_only" && parsed.ticker) {
      setActiveSymbol(parsed.ticker);
    } else if (parsed.kind === "fn_only" && parsed.fn) {
      if (parsed.fn === "GP" || parsed.fn === "GPO") {
        setTabletActiveMonitor(1);
        setPanelFunction(findChartPanelId(activePreset) || selectedPanelId, parsed.fn, null);
      } else {
        openMon2Fn(parsed.fn);
      }
    } else if (parsed.kind === "ticker_fn" && parsed.ticker && parsed.fn) {
      setActiveSymbol(parsed.ticker);
      if (parsed.fn === "GP" || parsed.fn === "GPO") {
        setTabletActiveMonitor(1);
        setPanelFunction(findChartPanelId(activePreset) || selectedPanelId, parsed.fn, null);
      } else {
        openMon2Fn(parsed.fn);
      }
    } else if (parsed.kind === "comp" && parsed.compSymbols?.length) {
      setTabletActiveMonitor(2);
      const target = findTargetMon2PanelId(activePreset, selectedPanelId);
      setPanelFunction(target, "COMP", parsed.compSymbols[0], parsed.compSymbols);
    }
    setCommandDraft("");
  };

  const handleFlattenAll = async () => {
    try {
      const res = await apiPost("/api/flatten", { slippage: slippage || 0 });
      useTradingStore.getState().applyWsBatch({ portfolio: res.portfolio });
      pushToast("FLATTENED ALL OPEN PAPER POSITIONS", "red");
    } catch (err: any) {
      pushToast(`FLATTEN ALL ERROR: ${err.message}`, "red");
    }
  };

  return (
    <div className="bg-[#0A0A0A] border-t border-[#262626] font-sans text-[10px] shrink-0">
      <div className="flex items-center justify-between px-2 h-7 gap-2">
        <div className="flex items-center gap-1 overflow-x-auto min-w-0">
          <button
            type="button"
            onClick={() => setKeyboardOpen(!keyboardOpen)}
            className="flex items-center gap-1 px-1.5 py-0.5 bg-[#121212] border border-[#262626] text-[#7A7A7A] hover:text-white mr-1 whitespace-nowrap shrink-0"
          >
            {keyboardOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
            <span>KBD</span>
          </button>

          {keyboardOpen && (
            <>
              {YELLOW_KEYS.map((k) => (
                <button
                  type="button"
                  key={k}
                  onClick={() => appendToken(k)}
                  className="px-1.5 py-0.5 bg-[#FF9900] text-black font-bold hover:brightness-110 whitespace-nowrap shrink-0"
                >
                  {k}
                </button>
              ))}

              <span className="text-[#262626] mx-0.5 shrink-0">|</span>

              <button
                type="button"
                onClick={handleGo}
                className="px-2 py-0.5 bg-[#003B18] border border-[#00FF66] text-[#00FF66] font-bold hover:bg-[#005222] whitespace-nowrap shrink-0"
              >
                GO
              </button>
              <button
                type="button"
                onClick={() => openMon2Fn("SCAN")}
                className="px-1.5 py-0.5 bg-[#003B18] border border-[#00FF66] text-[#00FF66] font-bold hover:bg-[#005222] whitespace-nowrap shrink-0"
              >
                SCANNER
              </button>
              <button
                type="button"
                onClick={() => openMon2Fn("HALT")}
                className="px-1.5 py-0.5 bg-[#003B18] border border-[#00FF66] text-[#00FF66] font-bold hover:bg-[#005222] whitespace-nowrap shrink-0"
              >
                HALTS
              </button>
              <button
                type="button"
                onClick={() => openMon2Fn("TOP")}
                className="px-1.5 py-0.5 bg-[#003B18] border border-[#00FF66] text-[#00FF66] font-bold hover:bg-[#005222] whitespace-nowrap shrink-0"
              >
                NEWS
              </button>
              <button
                type="button"
                onClick={() => openMon2Fn("JRNL")}
                className="px-1.5 py-0.5 bg-[#003B18] border border-[#00FF66] text-[#00FF66] font-bold hover:bg-[#005222] whitespace-nowrap shrink-0"
              >
                JOURNAL
              </button>
              <button
                type="button"
                onClick={() => openMon2Fn("HELP")}
                className="px-1.5 py-0.5 bg-[#003B18] border border-[#00FF66] text-[#00FF66] font-bold hover:bg-[#005222] whitespace-nowrap shrink-0"
              >
                MENU
              </button>

              <span className="text-[#262626] mx-0.5 shrink-0">|</span>

              <button
                type="button"
                onClick={() => {
                  setCommandDraft("");
                  setAskbOpen(false);
                  setMaximizedWidget(null);
                }}
                className="px-1.5 py-0.5 bg-[#3B0A0A] border border-[#FF3333] text-[#FF3333] font-bold hover:bg-[#551111] whitespace-nowrap shrink-0"
              >
                CANCEL
              </button>
              {!isPopout && (
                <button
                  type="button"
                  onClick={() => {
                    setMaximizedWidget(null);
                    setZoomedMonitor(null);
                    setSplitRatio(50);
                  }}
                  className="px-1.5 py-0.5 bg-[#3B0A0A] border border-[#FF3333] text-[#FF3333] font-bold hover:bg-[#551111] whitespace-nowrap shrink-0"
                >
                  DUAL VIEW
                </button>
              )}
              <button
                type="button"
                onClick={handleFlattenAll}
                className="px-2 py-0.5 bg-[#FF3333] text-black font-bold hover:brightness-110 whitespace-nowrap shrink-0"
              >
                FLATTEN ALL
              </button>
            </>
          )}
        </div>

        <div className="hidden 2xl:flex items-center gap-1.5 text-[#7A7A7A] shrink-0 whitespace-nowrap font-mono text-[9.5px]">
          <span>KEYS:</span>
          <span className="text-white">F1/F2 ZOOM</span>
          <span className="text-white">ALT+D DUAL</span>
          <span className="text-[#FF9900]">ESC MAX</span>
          <span className="text-[#00FF66]">SH+B BUY</span>
          <span className="text-[#FF3333]">SH+S SELL</span>
          <span className="text-[#FF9900]">SH+F FLAT</span>
        </div>
      </div>
    </div>
  );
};
