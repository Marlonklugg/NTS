import React from "react";
import { MonitorConfig } from "../types";
import { MonitorBezel } from "./MonitorBezel";
import { Panel } from "./Panel";

interface MonitorFrameProps {
  monitor: MonitorConfig;
  isPopout?: boolean;
}

export const MonitorFrame: React.FC<MonitorFrameProps> = ({ monitor, isPopout = false }) => {
  return (
    <div className="flex flex-col w-full h-full bg-black border border-[#262626] overflow-hidden min-h-0 min-w-0">
      <div
        className="flex-1 grid min-h-0 min-w-0 bg-[#262626] gap-[1px]"
        style={{
          gridTemplateColumns: monitor.gridTemplateColumns,
          gridTemplateRows: monitor.gridTemplateRows,
          gridTemplateAreas: monitor.gridTemplateAreas,
        }}
      >
        {monitor.panels.map((panel) => (
          <Panel key={panel.id} panel={panel} />
        ))}
      </div>
      <MonitorBezel monitor={monitor} isPopout={isPopout} />
    </div>
  );
};
