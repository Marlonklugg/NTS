import React, { useMemo, useRef, useState } from "react";
import { LayoutGrid, Lock, Sliders } from "lucide-react";
import { wsHub } from "../hooks/useWebSocket";
import { apiDelete, apiPost } from "../lib/api";
import { MNEMONICS, parseCommand } from "../lib/commands";
import { fmtPct, fmtPrice } from "../lib/format";
import { findChartPanelId, findTargetMon2PanelId, useTradingStore } from "../store/tradingStore";

interface SuggestionItem {
  kind: "ticker" | "mnemonic";
  primary: string;
  secondary: string;
  badge?: string;
}

export const TopCommandBar: React.FC<{ isPopout?: boolean }> = ({ isPopout = false }) => {
  const activeSymbol = useTradingStore((s) => s.activeSymbol);
  const universe = useTradingStore((s) => s.universe);
  const universeMap = useTradingStore((s) => s.universeMap);
  const quotes = useTradingStore((s) => s.quotes);
  const selectedPanelId = useTradingStore((s) => s.selectedPanelId);
  const presets = useTradingStore((s) => s.presets);
  const activePresetId = useTradingStore((s) => s.activePresetId);
  const customizeMode = useTradingStore((s) => s.customizeMode);
  const maximizedWidgetId = useTradingStore((s) => s.maximizedWidgetId);
  const wsStatus = useTradingStore((s) => s.wsStatus);
  const commandDraft = useTradingStore((s) => s.commandDraft);

  const setAuthenticated = useTradingStore((s) => s.setAuthenticated);
  const setCommandDraft = useTradingStore((s) => s.setCommandDraft);
  const setActiveSymbol = useTradingStore((s) => s.setActiveSymbol);
  const setPanelFunction = useTradingStore((s) => s.setPanelFunction);
  const setSelectedPanel = useTradingStore((s) => s.setSelectedPanel);
  const setTabletActiveMonitor = useTradingStore((s) => s.setTabletActiveMonitor);
  const selectPreset = useTradingStore((s) => s.selectPreset);
  const setCustomizeMode = useTradingStore((s) => s.setCustomizeMode);
  const setWorkspaceModalOpen = useTradingStore((s) => s.setWorkspaceModalOpen);
  const setMaximizedWidget = useTradingStore((s) => s.setMaximizedWidget);
  const toggleMaximizedWidget = useTradingStore((s) => s.toggleMaximizedWidget);
  const setAskbOpen = useTradingStore((s) => s.setAskbOpen);
  const pushToast = useTradingStore((s) => s.pushToast);

  const [focused, setFocused] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const activeQuote = quotes[activeSymbol];
  const isNasdaq = Boolean(universeMap[activeSymbol]);
  const activePreset = presets.find((p) => p.id === activePresetId) || presets[0];

  const suggestions = useMemo<SuggestionItem[]>(() => {
    const raw = commandDraft.trim().toUpperCase();
    if (!raw || !focused) return [];
    const parts = raw.split(/\s+/);
    const tail = parts[parts.length - 1];

    if (parts.length >= 2) {
      return MNEMONICS.filter(
        (m) => m.code.startsWith(tail) || m.title.includes(tail) || tail === ""
      )
        .slice(0, 12)
        .map((m) => ({
          kind: "mnemonic",
          primary: m.code,
          secondary: `${m.title} — ${m.description}`,
          badge: m.category,
        }));
    }

    const out: SuggestionItem[] = [];
    const exactTickers: SuggestionItem[] = [];
    const prefixTickers: SuggestionItem[] = [];
    const nameTickers: SuggestionItem[] = [];

    for (let i = 0; i < universe.length; i++) {
      const [sym, name, tier, etf] = universe[i];
      if (sym === tail) {
        exactTickers.push({
          kind: "ticker",
          primary: sym,
          secondary: name,
          badge: `${tier}${etf ? " ETF" : ""}`,
        });
      } else if (sym.startsWith(tail)) {
        if (prefixTickers.length < 14) {
          prefixTickers.push({
            kind: "ticker",
            primary: sym,
            secondary: name,
            badge: `${tier}${etf ? " ETF" : ""}`,
          });
        }
      } else if (name.toUpperCase().includes(tail) && nameTickers.length < 6) {
        nameTickers.push({
          kind: "ticker",
          primary: sym,
          secondary: name,
          badge: `${tier}${etf ? " ETF" : ""}`,
        });
      }
      if (exactTickers.length + prefixTickers.length >= 16) break;
    }

    const fnMatches = MNEMONICS.filter((m) => m.code.startsWith(tail)).map<SuggestionItem>((m) => ({
      kind: "mnemonic",
      primary: m.code,
      secondary: `${m.title} — ${m.description}`,
      badge: m.category,
    }));

    out.push(...exactTickers, ...fnMatches.slice(0, 4), ...prefixTickers, ...nameTickers);
    return out.slice(0, 14);
  }, [commandDraft, focused, universe]);

  const resolvePanelForFn = (fn: string): string => {
    if (fn === "GP" || fn === "GPO") {
      setTabletActiveMonitor(1);
      return findChartPanelId(activePreset) || selectedPanelId;
    }
    setTabletActiveMonitor(2);
    // Check if Monitor 2 already has a panel dedicated to this exact mnemonic
    const mon2Panels = activePreset?.monitors?.[2]?.panels || [];
    const existing = mon2Panels.find((p) => p.fn === fn);
    if (existing) return existing.id;
    return findTargetMon2PanelId(activePreset, selectedPanelId);
  };

  const executeCommand = (text: string) => {
    const parsed = parseCommand(text);
    if (parsed.kind === "empty") return;

    if (parsed.kind === "toggle_maximize") {
      if (parsed.maximizeTarget === "restore") {
        setMaximizedWidget(null);
        pushToast("RESTORED WORKSPACE", "cyan");
      } else {
        const targetId =
          parsed.maximizeTarget === "chart"
            ? findChartPanelId(activePreset) || selectedPanelId
            : selectedPanelId;
        if (parsed.fn) {
          setPanelFunction(targetId, parsed.fn, null);
        }
        toggleMaximizedWidget(targetId);
      }
      setCommandDraft("");
      setFocused(false);
      inputRef.current?.blur();
      return;
    }

    if (parsed.kind === "askb") {
      if (parsed.ticker) setActiveSymbol(parsed.ticker);
      setAskbOpen(true, parsed.ticker || activeSymbol);
      setCommandDraft("");
      setFocused(false);
      return;
    }

    if (parsed.kind === "ticker_only" && parsed.ticker) {
      setActiveSymbol(parsed.ticker);
      pushToast(`ACTIVE SYMBOL → ${parsed.ticker}`, "amber");
    } else if (parsed.kind === "fn_only" && parsed.fn) {
      const curState = useTradingStore.getState();
      const chartId = findChartPanelId(activePreset);
      if ((parsed.fn === "GP" || parsed.fn === "GPO") && chartId) {
        const curFn =
          activePreset.mode === "single"
            ? activePreset.singleGrid?.panels.find((p) => p.id === chartId)?.fn
            : ([1, 2] as const)
                .flatMap((k) => activePreset.monitors?.[k]?.panels || [])
                .find((p) => p.id === chartId)?.fn;
        if (curFn === parsed.fn && curState.maximizedWidgetId !== chartId) {
          toggleMaximizedWidget(chartId);
          setCommandDraft("");
          setFocused(false);
          inputRef.current?.blur();
          return;
        }
      }
      const targetPanel = resolvePanelForFn(parsed.fn);
      setSelectedPanel(targetPanel);
      setPanelFunction(targetPanel, parsed.fn, null);
      pushToast(`PANEL ${targetPanel} → ${parsed.fn}`, "cyan");
    } else if (parsed.kind === "ticker_fn" && parsed.ticker && parsed.fn) {
      setActiveSymbol(parsed.ticker);
      const targetPanel = resolvePanelForFn(parsed.fn);
      setSelectedPanel(targetPanel);
      setPanelFunction(targetPanel, parsed.fn, null);
      pushToast(`${parsed.ticker} ${parsed.fn} → ${targetPanel}`, "amber");
    } else if (parsed.kind === "comp" && parsed.compSymbols?.length) {
      const targetPanel = resolvePanelForFn("COMP");
      setSelectedPanel(targetPanel);
      setPanelFunction(targetPanel, "COMP", parsed.compSymbols[0], parsed.compSymbols);
      pushToast(`COMP ${parsed.compSymbols.join(" vs ")}`, "cyan");
    }
    setCommandDraft("");
    setFocused(false);
    inputRef.current?.blur();
  };

  const acceptSuggestion = (item: SuggestionItem) => {
    const parts = commandDraft.trim().toUpperCase().split(/\s+/).filter(Boolean);
    if (item.kind === "ticker") {
      if (parts.length <= 1) {
        setCommandDraft(`${item.primary} `);
      } else {
        parts[0] = item.primary;
        setCommandDraft(parts.join(" ") + " ");
      }
    } else {
      if (parts.length <= 1) {
        executeCommand(item.primary);
        return;
      }
      parts[parts.length - 1] = item.primary;
      executeCommand(parts.join(" "));
      return;
    }
    inputRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && suggestions.length > 0) {
      e.preventDefault();
      setHighlightIdx((i) => Math.min(suggestions.length - 1, i + 1));
    } else if (e.key === "ArrowUp" && suggestions.length > 0) {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(0, i - 1));
    } else if (e.key === "Tab" && suggestions.length > 0) {
      e.preventDefault();
      acceptSuggestion(suggestions[highlightIdx] || suggestions[0]);
    } else if (e.key === "Enter") {
      e.preventDefault();
      executeCommand(commandDraft);
    } else if (e.key === "Escape") {
      setFocused(false);
      setCommandDraft("");
      inputRef.current?.blur();
    }
  };

  const toggleReplay = async () => {
    try {
      if (wsStatus.replay?.active) {
        await apiDelete("/api/replay");
        pushToast("REPLAY STOPPED", "amber");
      } else {
        await apiPost("/api/replay", { symbol: activeSymbol, speed: 4 });
        pushToast(`REPLAY STARTED: ${activeSymbol} (4x)`, "cyan");
      }
    } catch (err: any) {
      pushToast(`REPLAY ERROR: ${err.message}`, "red");
    }
  };

  const handleLock = () => {
    wsHub.disconnect();
    setAuthenticated(false);
  };

  const phase = wsStatus.session?.phase || "CLOSED";
  const chg = activeQuote?.changePercent;
  const isWaking = wsStatus.waking || !wsStatus.wsOpen;

  return (
    <div className="relative z-40 h-8 bg-[#121212] border-b border-[#262626] flex items-center px-2 gap-1.5 text-[11px] shrink-0 min-w-0 overflow-visible">
      <div className="flex items-center gap-1.5 font-sans font-bold text-[#FF9900] tracking-wider shrink-0 whitespace-nowrap">
        <span className="px-1.5 py-0.5 bg-[#FF9900] text-black font-mono text-[10px] font-bold">NTS</span>
        <span className="hidden sm:inline">NASDAQ TRADING SYSTEM</span>
        <span className="text-[#7A7A7A] font-normal">|</span>
        <span className="font-mono text-[#FF9900]">CMD &gt;</span>
      </div>

      {/* Command Input */}
      <div className="relative flex-1 max-w-[320px] min-w-[130px]">
        <input
          ref={inputRef}
          type="text"
          value={commandDraft}
          onFocus={() => {
            setFocused(true);
            setHighlightIdx(0);
          }}
          onBlur={() => setTimeout(() => setFocused(false), 150)}
          onChange={(e) => {
            setCommandDraft(e.target.value.toUpperCase());
            setHighlightIdx(0);
          }}
          onKeyDown={onKeyDown}
          placeholder="TICKER OR CMD (BLIV GPO | SCAN | JRNL)"
          className="w-full h-6 bg-black border border-[#FF9900] px-1.5 text-[#FF9900] placeholder-[#555555] outline-none text-[16px] xl:text-[11px] font-mono uppercase"
        />

        {focused && suggestions.length > 0 && (
          <div className="absolute left-0 top-6 w-[540px] max-w-[90vw] max-h-[320px] overflow-auto bg-[#0A0A0A] border border-[#FF9900] z-50">
            {suggestions.map((item, idx) => (
              <div
                key={`${item.kind}-${item.primary}-${idx}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  acceptSuggestion(item);
                }}
                className={`flex items-center justify-between px-2 py-1.5 cursor-pointer border-b border-[#191919] ${
                  idx === highlightIdx ? "bg-[#0D2B45]" : "hover:bg-[#121212]"
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`font-mono font-bold w-16 shrink-0 ${
                      item.kind === "ticker" ? "text-[#FF9900]" : "text-[#00C8FF]"
                    }`}
                  >
                    {item.primary}
                  </span>
                  <span className="font-sans text-white truncate">{item.secondary}</span>
                </div>
                {item.badge && (
                  <span className="ml-2 px-1 py-0.2 bg-[#121212] border border-[#262626] font-sans text-[9px] text-[#8C8C8C] shrink-0 whitespace-nowrap">
                    {item.badge}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Active Symbol Pill */}
      <div className="flex items-center gap-1.5 px-2 h-6 bg-black border border-[#262626] shrink-0 whitespace-nowrap font-mono tabular-nums">
        <span className="text-[#FF9900] font-bold">{activeSymbol}</span>
        {!isNasdaq && !activeSymbol.includes("-") && !activeSymbol.startsWith("^") && (
          <span className="px-1 bg-[#1A1A1A] text-[#7A7A7A] font-sans text-[9px] border border-[#262626]">
            NON-NSDQ
          </span>
        )}
        <span className="text-white font-semibold">{fmtPrice(activeQuote?.price)}</span>
        <span className={chg == null ? "text-[#7A7A7A]" : chg >= 0 ? "text-[#00FF66]" : "text-[#FF3333]"}>
          {fmtPct(chg)}
        </span>
      </div>

      {/* Workspace Preset Switcher & Customizer */}
      {!isPopout && (
        <div className="hidden xl:flex items-center gap-1 shrink-0">
          <div className="flex items-center bg-black border border-[#262626] h-6 px-1.5 gap-1">
            <LayoutGrid className="w-3 h-3 text-[#FF9900] shrink-0" />
            <select
              aria-label="Workspace Preset"
              value={activePresetId}
              onChange={(e) => {
                selectPreset(e.target.value);
                const chosen = presets.find((p) => p.id === e.target.value);
                if (chosen) pushToast(`LAYOUT → ${chosen.name.toUpperCase()}`, "cyan");
              }}
              className="bg-black text-white font-sans font-semibold text-[10px] outline-none cursor-pointer pr-1"
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setCustomizeMode(!customizeMode)}
            title="Toggle inline panel widget swap dropdowns"
            className={`h-6 px-1.5 border font-sans font-bold text-[10px] whitespace-nowrap ${
              customizeMode
                ? "bg-[#00FF66] text-black border-[#00FF66]"
                : "bg-black text-[#A3A3A3] border-[#262626] hover:text-white"
            }`}
          >
            EDIT
          </button>

          <button
            type="button"
            onClick={() => setWorkspaceModalOpen(true)}
            title="Create, rename, customize or reset workspace layouts"
            className="h-6 px-1.5 bg-black border border-[#262626] hover:border-[#FF9900] text-[#FF9900] font-sans font-bold text-[10px] flex items-center gap-1 whitespace-nowrap"
          >
            <Sliders className="w-2.5 h-2.5" />
            <span>LAYOUTS</span>
          </button>
        </div>
      )}

      {/* Right Status Controls */}
      <div className="flex items-center gap-1.5 ml-auto shrink-0">
        {maximizedWidgetId && (
          <button
            type="button"
            onClick={() => setMaximizedWidget(null)}
            className="h-6 px-2 bg-[#FF9900] text-black font-sans font-bold text-[10px] whitespace-nowrap"
          >
            RESTORE VIEW
          </button>
        )}

        {!isPopout && (
          <button
            type="button"
            onClick={toggleReplay}
            title="Toggle historical 1m bar tick replay (opt-in)"
            className={`hidden lg:inline-flex items-center h-6 px-1.5 border font-sans text-[10px] font-bold whitespace-nowrap ${
              wsStatus.replay?.active
                ? "bg-[#B366FF] text-black border-[#B366FF]"
                : "bg-black text-[#B366FF] border-[#262626] hover:border-[#B366FF]"
            }`}
          >
            {wsStatus.replay?.active ? `REPLAY: ${wsStatus.replay.symbol}` : "REPLAY 4X"}
          </button>
        )}

        <button
          type="button"
          onClick={() => setAskbOpen(true, activeSymbol)}
          className="h-6 px-1.5 bg-[#0D2B45] border border-[#00C8FF] text-[#00C8FF] font-sans font-bold text-[10px] hover:bg-[#164670] whitespace-nowrap"
        >
          ASKB AI
        </button>

        {/* Cold-start / Live Feed Status Pill */}
        {isWaking ? (
          <div className="h-6 flex items-center gap-1.5 px-2 bg-[#1A1000] border border-[#FF9900] text-[#FF9900] font-mono font-bold text-[10px] whitespace-nowrap">
            <span className="inline-block w-1.5 h-1.5 bg-[#FF9900] animate-pulse" />
            <span>FEED: WAKING SERVER...</span>
          </div>
        ) : (
          <div className="h-6 flex items-center gap-1.5 px-1.5 bg-black border border-[#262626] text-[10px] whitespace-nowrap">
            <span
              className={`inline-block w-1.5 h-1.5 ${
                wsStatus.connected ? "bg-[#00FF66]" : "bg-[#FF9900]"
              }`}
            />
            <span className="font-sans text-[#7A7A7A] hidden sm:inline">FEED:</span>
            <span className="font-mono text-white uppercase">{wsStatus.feed}</span>
            <span className="text-[#262626]">|</span>
            <span
              className={`font-sans font-bold ${
                phase === "REGULAR" || phase === "OPENING BELL"
                  ? "text-[#00FF66]"
                  : phase === "CLOSED"
                  ? "text-[#FF3333]"
                  : "text-[#B366FF]"
              }`}
            >
              {phase}
            </span>
          </div>
        )}

        {/* Lock Session Button */}
        <button
          type="button"
          onClick={handleLock}
          title="Immediately lock NTS Workstation and return to login gate"
          className="h-6 px-2 bg-[#3B0A0A] hover:bg-[#FF3333] text-[#FF3333] hover:text-black border border-[#FF3333] font-mono font-bold text-[10px] flex items-center gap-1 whitespace-nowrap cursor-pointer"
        >
          <Lock className="w-2.5 h-2.5" />
          <span>[LOCK]</span>
        </button>
      </div>
    </div>
  );
};
