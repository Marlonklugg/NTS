import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AskbModal } from "./components/AskbModal";
import { BottomKeyboardBar } from "./components/BottomKeyboardBar";
import { LoginScreen } from "./components/LoginScreen";
import { MonitorFrame } from "./components/MonitorFrame";
import { Panel } from "./components/Panel";
import { TopCommandBar } from "./components/TopCommandBar";
import { WorkspaceModal } from "./components/WorkspaceModal";
import { useHotkeys } from "./hooks/useHotkeys";
import { useWsInit } from "./hooks/useWebSocket";
import { findPanelInPreset, useTradingStore } from "./store/tradingStore";
import { MonitorId } from "./types";

// Responsive breakpoint: < 1220px activates single-screen iPad/Tablet mode (covers <1100px & 1180x820 iPad landscape)
const TABLET_BREAKPOINT_PX = 1220;

const AuthenticatedWorkstation: React.FC = () => {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const popoutMonitorParam = params.get("monitor");
  const isPopout = params.get("popout") === "1" && popoutMonitorParam !== null;
  const popoutMonitorId: MonitorId = Number(popoutMonitorParam) === 2 ? 2 : 1;

  useWsInit();
  useHotkeys(isPopout);

  const presets = useTradingStore((s) => s.presets);
  const activePresetId = useTradingStore((s) => s.activePresetId);
  const monitors = useTradingStore((s) => s.monitors);
  const splitRatio = useTradingStore((s) => s.splitRatio);
  const setSplitRatio = useTradingStore((s) => s.setSplitRatio);
  const tabletActiveMonitor = useTradingStore((s) => s.tabletActiveMonitor);
  const setTabletActiveMonitor = useTradingStore((s) => s.setTabletActiveMonitor);
  const layoutModeOverride = useTradingStore((s) => s.layoutModeOverride);
  const zoomedMonitor = useTradingStore((s) => s.zoomedMonitor);
  const maximizedWidgetId = useTradingStore((s) => s.maximizedWidgetId);
  const toasts = useTradingStore((s) => s.toasts);
  const dismissToast = useTradingStore((s) => s.dismissToast);

  const [viewportWidth, setViewportWidth] = useState<number>(() => window.innerWidth);
  const [draggingSplit, setDraggingSplit] = useState<boolean>(false);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const isTabletMode =
    !isPopout &&
    (layoutModeOverride === "tabs" ||
      (layoutModeOverride === "auto" && viewportWidth < TABLET_BREAKPOINT_PX));

  const startSplitDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      setDraggingSplit(true);

      const onMove = (ev: PointerEvent) => {
        const container = splitContainerRef.current;
        if (!container) return;
        const rect = container.getBoundingClientRect();
        if (rect.width <= 0) return;
        const pct = ((ev.clientX - rect.left) / rect.width) * 100;
        setSplitRatio(pct);
      };

      const onUp = () => {
        setDraggingSplit(false);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [setSplitRatio]
  );

  const activePreset = useMemo(
    () => presets.find((p) => p.id === activePresetId) || presets[0],
    [presets, activePresetId]
  );

  const maximizedPanel = useMemo(
    () => (maximizedWidgetId ? findPanelInPreset(activePreset, maximizedWidgetId) : null),
    [activePreset, maximizedWidgetId]
  );

  return (
    <div className="w-screen h-[100dvh] bg-black text-white flex flex-col overflow-hidden min-w-0 min-h-0">
      <TopCommandBar isPopout={isPopout} />

      {/* iPad / Tablet Touch-Friendly Top Monitor Switcher (< 1220px) */}
      {isTabletMode && !maximizedPanel && (
        <div
          role="tablist"
          aria-label="NTS Monitor Switcher"
          className="min-h-[42px] bg-[#0A0A0A] border-b border-[#262626] grid grid-cols-2 gap-[1px] shrink-0 select-none"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tabletActiveMonitor === 1}
            onClick={() => setTabletActiveMonitor(1)}
            style={{ touchAction: "manipulation" }}
            className={`min-h-[42px] px-3 flex items-center justify-center gap-2 font-mono font-bold text-[12px] tracking-wide border-b-2 transition-colors ${
              tabletActiveMonitor === 1
                ? "bg-[#121212] text-[#FF9900] border-b-[#FF9900]"
                : "bg-black text-[#8C8C8C] border-b-transparent hover:text-white"
            }`}
          >
            <span>[MON 1: NTS CHART &amp; LEVELS]</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tabletActiveMonitor === 2}
            onClick={() => setTabletActiveMonitor(2)}
            style={{ touchAction: "manipulation" }}
            className={`min-h-[42px] px-3 flex items-center justify-center gap-2 font-mono font-bold text-[12px] tracking-wide border-b-2 border-l border-l-[#262626] transition-colors ${
              tabletActiveMonitor === 2
                ? "bg-[#121212] text-[#FF9900] border-b-[#FF9900]"
                : "bg-black text-[#8C8C8C] border-b-transparent hover:text-white"
            }`}
          >
            <span>[MON 2: SCANNER / TICKER INFO / EXEC]</span>
          </button>
        </div>
      )}

      <main className="flex-1 min-h-0 min-w-0 bg-black overflow-hidden">
        {maximizedPanel ? (
          <div className="w-full h-full min-w-0 min-h-0 overflow-hidden">
            <Panel panel={maximizedPanel} isMaximized />
          </div>
        ) : isPopout ? (
          <div className="w-full h-full min-w-0 min-h-0 overflow-hidden">
            <MonitorFrame monitor={monitors[popoutMonitorId]} isPopout />
          </div>
        ) : activePreset?.mode === "single" && activePreset.singleGrid ? (
          <div
            className="w-full h-full grid gap-[2px] bg-[#262626] min-w-0 min-h-0 overflow-hidden"
            style={{
              gridTemplateColumns: activePreset.singleGrid.gridTemplateColumns,
              gridTemplateRows: activePreset.singleGrid.gridTemplateRows,
              gridTemplateAreas: activePreset.singleGrid.gridTemplateAreas,
            }}
          >
            {activePreset.singleGrid.panels.map((panel) => (
              <Panel key={panel.id} panel={panel} />
            ))}
          </div>
        ) : isTabletMode ? (
          <div className="w-full h-full min-w-0 min-h-0 overflow-hidden">
            <MonitorFrame monitor={monitors[tabletActiveMonitor]} />
          </div>
        ) : zoomedMonitor ? (
          <div className="w-full h-full min-w-0 min-h-0 overflow-hidden">
            <MonitorFrame monitor={monitors[zoomedMonitor]} />
          </div>
        ) : (
          <div
            ref={splitContainerRef}
            className={`w-full h-full flex min-w-0 min-h-0 overflow-hidden bg-black ${
              draggingSplit ? "cursor-col-resize select-none" : ""
            }`}
          >
            {/* MON 1 (Left Screen): Dedicated NTS Charting & Price Action */}
            <div
              style={{ width: `${splitRatio}%` }}
              className="h-full min-w-0 min-h-0 overflow-hidden shrink-0"
            >
              <MonitorFrame monitor={monitors[1]} />
            </div>

            {/* Draggable Dual-Monitor Vertical Resizer */}
            <div
              role="separator"
              aria-orientation="vertical"
              title="Drag to resize Monitor 1 / Monitor 2 split (double-click for 50/50)"
              onPointerDown={startSplitDrag}
              onDoubleClick={() => setSplitRatio(50)}
              className={`w-[5px] h-full shrink-0 cursor-col-resize flex items-center justify-center transition-colors ${
                draggingSplit ? "bg-[#FF9900]" : "bg-[#1A1A1A] hover:bg-[#FF9900]"
              }`}
            >
              <div className="w-[1px] h-10 bg-[#666666]" />
            </div>

            {/* MON 2 (Right Screen): Complete NTS Ticker Intel, Scanner, Order Flow, Risk & Journal */}
            <div className="flex-1 h-full min-w-0 min-h-0 overflow-hidden">
              <MonitorFrame monitor={monitors[2]} />
            </div>
          </div>
        )}
      </main>

      <BottomKeyboardBar isPopout={isPopout} />
      <AskbModal />
      <WorkspaceModal />

      {/* Toast stack */}
      {toasts.length > 0 && (
        <div className="fixed top-10 right-3 z-50 flex flex-col gap-1 pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              onClick={() => dismissToast(t.id)}
              className={`pointer-events-auto cursor-pointer px-2.5 py-1 bg-[#121212] border font-mono text-[11px] font-bold ${
                t.tone === "green"
                  ? "border-[#00FF66] text-[#00FF66]"
                  : t.tone === "red"
                  ? "border-[#FF3333] text-[#FF3333]"
                  : t.tone === "cyan"
                  ? "border-[#00C8FF] text-[#00C8FF]"
                  : "border-[#FF9900] text-[#FF9900]"
              }`}
            >
              {t.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const App: React.FC = () => {
  const authenticated = useTradingStore((s) => s.authenticated);
  if (!authenticated) {
    return <LoginScreen />;
  }
  return <AuthenticatedWorkstation />;
};

export default App;
