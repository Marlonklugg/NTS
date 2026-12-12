import React from "react";
import { ExternalLink, Maximize2, Minimize2 } from "lucide-react";
import { useTradingStore } from "../store/tradingStore";
import { MonitorConfig } from "../types";

interface MonitorBezelProps {
  monitor: MonitorConfig;
  isPopout?: boolean;
}

export const MonitorBezel: React.FC<MonitorBezelProps> = ({ monitor, isPopout = false }) => {
  const zoomedMonitor = useTradingStore((s) => s.zoomedMonitor);
  const setZoomedMonitor = useTradingStore((s) => s.setZoomedMonitor);
  const setSplitRatio = useTradingStore((s) => s.setSplitRatio);
  const wsStatus = useTradingStore((s) => s.wsStatus);

  const fnList = monitor.panels.map((p) => p.fn).join(" · ");
  const isZoomed = zoomedMonitor === monitor.id;

  const openPopout = () => {
    const base = window.location.pathname || "./";
    window.open(
      `${base}?monitor=${monitor.id}&popout=1`,
      `nts-mon-${monitor.id}`,
      "width=1440,height=900,menubar=no,toolbar=no"
    );
  };

  const restoreDual = () => {
    setZoomedMonitor(null);
    setSplitRatio(50);
  };

  return (
    <div className="h-6 bg-[#0A0A0A] border-t border-[#262626] px-2 flex items-center justify-between gap-2 font-sans text-[10px] shrink-0 min-w-0 overflow-hidden">
      <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
        <span className="font-mono font-bold text-[#FF9900] tracking-wider whitespace-nowrap shrink-0">
          NTS | MON {monitor.id}
        </span>
        <span className="font-mono text-[#7A7A7A] truncate">· {fnList}</span>
        {wsStatus.replay?.active ? (
          <span className="px-1 bg-[#B366FF] text-black font-bold whitespace-nowrap shrink-0">REPLAY</span>
        ) : wsStatus.session?.is_market_open ? (
          <span className="px-1 bg-[#003B18] text-[#00FF66] font-bold whitespace-nowrap shrink-0">LIVE</span>
        ) : (
          <span className="px-1 bg-[#3B0A0A] text-[#FF3333] font-bold whitespace-nowrap shrink-0">
            {wsStatus.session?.phase || "CLOSED"}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1 shrink-0 whitespace-nowrap font-mono">
        {!isPopout && (
          <>
            <button
              type="button"
              onClick={restoreDual}
              title="Restore 50/50 2-Monitor Split (Alt+D)"
              className={`px-1.5 py-0.5 border text-[9.5px] ${
                zoomedMonitor === null
                  ? "bg-[#FF9900] text-black border-[#FF9900] font-bold"
                  : "bg-black text-[#A3A3A3] border-[#262626] hover:text-white"
              }`}
            >
              DUAL VIEW
            </button>

            <button
              type="button"
              onClick={() => setZoomedMonitor(isZoomed ? null : monitor.id)}
              title={
                isZoomed
                  ? "Restore 2-Monitor Dual View (Alt+D)"
                  : `Expand Monitor ${monitor.id} to 100% (F${monitor.id})`
              }
              className={`flex items-center gap-1 px-1.5 py-0.5 border text-[9.5px] ${
                isZoomed
                  ? "bg-[#00C8FF] text-black border-[#00C8FF] font-bold"
                  : "bg-black text-[#A3A3A3] border-[#262626] hover:text-[#FF9900] hover:border-[#FF9900]"
              }`}
            >
              {isZoomed ? <Minimize2 className="w-2.5 h-2.5" /> : <Maximize2 className="w-2.5 h-2.5" />}
              <span>{isZoomed ? "RESTORE" : `MAX MON ${monitor.id} (F${monitor.id})`}</span>
            </button>

            <button
              type="button"
              onClick={openPopout}
              title={`Pop out Monitor ${monitor.id} to dedicated physical monitor window`}
              className="flex items-center gap-0.5 px-1.5 py-0.5 bg-black border border-[#262626] text-[#A3A3A3] hover:text-[#FF9900] hover:border-[#FF9900] text-[9.5px]"
            >
              <ExternalLink className="w-2.5 h-2.5" />
              <span>POPOUT</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
};
