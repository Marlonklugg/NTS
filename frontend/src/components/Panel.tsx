import React, { Suspense } from "react";
import { Link2, Maximize2, Minimize2, Pin, Sparkles } from "lucide-react";
import { WIDGET_CATALOG } from "../layouts";
import { MNEMONICS } from "../lib/commands";
import { useTradingStore } from "../store/tradingStore";
import { PanelConfig, WidgetId } from "../types";
import { FUNCTION_REGISTRY } from "./functions/registry";

export const Panel: React.FC<{ panel: PanelConfig; isMaximized?: boolean }> = ({
  panel,
  isMaximized = false,
}) => {
  const activeSymbol = useTradingStore((s) => s.activeSymbol);
  const selectedPanelId = useTradingStore((s) => s.selectedPanelId);
  const maximizedWidgetId = useTradingStore((s) => s.maximizedWidgetId);
  const customizeMode = useTradingStore((s) => s.customizeMode);
  const setSelectedPanel = useTradingStore((s) => s.setSelectedPanel);
  const togglePanelPin = useTradingStore((s) => s.togglePanelPin);
  const toggleMaximizedWidget = useTradingStore((s) => s.toggleMaximizedWidget);
  const swapPanelWidget = useTradingStore((s) => s.swapPanelWidget);
  const setAskbOpen = useTradingStore((s) => s.setAskbOpen);
  const wsStatus = useTradingStore((s) => s.wsStatus);

  const effectiveSymbol = panel.symbol || activeSymbol;
  const isSelected = selectedPanelId === panel.id;
  const maxActive = isMaximized || maximizedWidgetId === panel.id;
  const meta = MNEMONICS.find((m) => m.code === panel.fn);
  const Comp = FUNCTION_REGISTRY[panel.fn];

  return (
    <div
      style={isMaximized ? undefined : { gridArea: panel.area }}
      onClick={() => setSelectedPanel(panel.id)}
      className={`flex flex-col bg-[#0A0A0A] min-h-0 min-w-0 overflow-hidden panel-cq ${
        isSelected && !maxActive ? "outline outline-1 outline-[#FF9900] -outline-offset-1 z-10" : ""
      } ${maxActive ? "w-full h-full border border-[#FF9900]" : ""}`}
    >
      {/* Standardized Panel Header — double-click toggles full-screen */}
      <div
        onDoubleClick={() => toggleMaximizedWidget(panel.id)}
        title="Double-click header to Maximize / Restore panel"
        className="h-6 bg-[#121212] border-b border-[#262626] px-1.5 flex items-center justify-between gap-1.5 shrink-0 cursor-default select-none min-w-0 overflow-hidden"
      >
        <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
          <span className="font-mono font-bold text-[11px] text-[#FF9900] whitespace-nowrap shrink-0">
            {panel.fn}
          </span>
          <span className="font-mono font-semibold text-[11px] text-white whitespace-nowrap shrink-0">
            {effectiveSymbol}
          </span>
          <span className="font-sans font-bold text-[10px] tracking-wider uppercase text-[#8C8C8C] truncate">
            {meta?.title || panel.fn}
          </span>
          {wsStatus.replay?.active && wsStatus.replay.symbol === effectiveSymbol && (
            <span className="px-1 bg-[#B366FF] text-black font-sans font-bold text-[9px] whitespace-nowrap shrink-0">
              REPLAY
            </span>
          )}
          {maxActive && (
            <span className="px-1.5 py-0.2 bg-[#FF9900] text-black font-sans font-bold text-[9px] tracking-wider whitespace-nowrap shrink-0">
              MAXIMIZED · ESC TO RESTORE
            </span>
          )}
        </div>

        <div
          className="flex items-center gap-1 shrink-0"
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {customizeMode && (
            <select
              value={panel.widgetId || "chart"}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => swapPanelWidget(panel.id, e.target.value as WidgetId)}
              className="h-4 max-w-[118px] bg-black border border-[#FF9900] px-1 text-[9px] font-sans text-white outline-none"
            >
              {WIDGET_CATALOG.map((w) => (
                <option key={w.widgetId} value={w.widgetId}>
                  {w.fn} · {w.widgetId}
                </option>
              ))}
            </select>
          )}

          {panel.fn === "HALT" && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setAskbOpen(true, effectiveSymbol);
              }}
              className="flex items-center gap-0.5 px-1.5 py-0.2 bg-[#0D2B45] border border-[#00C8FF] text-[#00C8FF] font-sans text-[9px] font-bold hover:bg-[#164670] whitespace-nowrap"
            >
              <Sparkles className="w-2.5 h-2.5" />
              <span>ASKB</span>
            </button>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              togglePanelPin(panel.id);
            }}
            title={
              panel.symbol
                ? `Pinned to ${panel.symbol} (click to follow active)`
                : "Synced to active symbol (click to pin)"
            }
            className={`p-0.5 ${panel.symbol ? "text-[#FF9900]" : "text-[#7A7A7A] hover:text-white"}`}
          >
            {panel.symbol ? <Pin className="w-3 h-3" /> : <Link2 className="w-3 h-3" />}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleMaximizedWidget(panel.id);
            }}
            title={maxActive ? "Restore panel to workspace (Esc)" : "Maximize panel to fullscreen (G / Double-click)"}
            className={`flex items-center gap-0.5 px-1 py-0.2 border text-[9px] font-sans font-bold whitespace-nowrap ${
              maxActive
                ? "bg-[#FF9900] text-black border-[#FF9900]"
                : "bg-black text-[#A3A3A3] border-[#262626] hover:text-[#FF9900] hover:border-[#FF9900]"
            }`}
          >
            {maxActive ? <Minimize2 className="w-2.5 h-2.5" /> : <Maximize2 className="w-2.5 h-2.5" />}
            <span className="cq-wide-only">{maxActive ? "RESTORE" : "MAX"}</span>
          </button>
        </div>
      </div>

      {/* Panel Body */}
      <div className="flex-1 min-h-0 min-w-0 overflow-hidden bg-black">
        {Comp ? (
          <Suspense
            fallback={
              <div className="w-full h-full flex items-center justify-center font-sans text-[11px] uppercase tracking-wider text-[#7A7A7A]">
                LOADING {panel.fn}...
              </div>
            }
          >
            <Comp symbol={effectiveSymbol} panel={panel} />
          </Suspense>
        ) : (
          <div className="w-full h-full flex items-center justify-center font-sans text-[#FF3333]">
            UNKNOWN FUNCTION: {panel.fn}
          </div>
        )}
      </div>
    </div>
  );
};
