import React, { useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { EChart } from "../../components/EChart";
import { usePoll } from "../../hooks/usePoll";
import { fmtCompact, fmtPct } from "../../lib/format";
import { useTradingStore } from "../../store/tradingStore";
import { FunctionComponentProps } from "./registry";

interface ImapNode {
  name: string;
  fullName?: string;
  value: number;
  changePercent: number;
  children?: ImapNode[];
}

function mapChangeColor(chg: number | null | undefined): string {
  if (chg === null || chg === undefined || Number.isNaN(chg)) return "#262626";
  if (Math.abs(chg) < 0.05) return "#262626";
  if (chg >= 2.0) return "#00FF66";
  if (chg > 0) return "#006629";
  if (chg <= -2.0) return "#FF3333";
  return "#660D0D";
}

function mapTextColor(chg: number | null | undefined): string {
  if (chg !== null && chg !== undefined && chg >= 2.0) return "#000000";
  return "#FFFFFF";
}

function decorateNodes(nodes: ImapNode[]): any[] {
  return nodes.map((node) => {
    const bg = mapChangeColor(node.changePercent);
    const fg = mapTextColor(node.changePercent);
    const hasChildren = Array.isArray(node.children) && node.children.length > 0;
    return {
      name: node.name,
      fullName: node.fullName || node.name,
      value: node.value,
      changePercent: node.changePercent,
      itemStyle: {
        color: bg,
        borderColor: "#000000",
        borderWidth: 1,
      },
      label: {
        color: fg,
      },
      children: hasChildren ? decorateNodes(node.children!) : undefined,
    };
  });
}

const MarketMap: React.FC<FunctionComponentProps> = () => {
  const { data, loading, error } = usePoll<{ themes: ImapNode[]; updated_at?: number }>("/api/imap", 30000);
  const setActiveSymbol = useTradingStore((s) => s.setActiveSymbol);
  const [mode, setMode] = useState<"SUNBURST" | "TREEMAP">("SUNBURST");

  const decoratedThemes = useMemo(() => {
    if (!data?.themes) return [];
    return decorateNodes(data.themes);
  }, [data]);

  const option = useMemo<EChartsOption>(() => {
    const tooltipFormatter = (params: any) => {
      const d = params?.data || {};
      const title = d.fullName || d.name || params?.name || "";
      const sym = d.name && !String(d.name).includes(" ") ? ` (${d.name})` : "";
      const chg = typeof d.changePercent === "number" ? fmtPct(d.changePercent) : "—";
      const chgHex =
        typeof d.changePercent === "number"
          ? d.changePercent > 0
            ? "#00FF66"
            : d.changePercent < 0
              ? "#FF3333"
              : "#A3A3A3"
          : "#A3A3A3";
      return [
        `<div style="font-family:JetBrains Mono,monospace;font-size:11px;line-height:1.4;color:#FFFFFF;">`,
        `<div style="color:#FF9900;font-weight:700;">${title}${d.fullName && d.fullName !== d.name ? sym : ""}</div>`,
        `<div>Mkt Cap: <span style="color:#00C8FF;">${fmtCompact(d.value ?? params?.value)}</span></div>`,
        `<div>Chg: <span style="color:${chgHex};font-weight:700;">${chg}</span></div>`,
        `</div>`,
      ].join("");
    };

    if (mode === "SUNBURST") {
      return {
        backgroundColor: "#000000",
        tooltip: {
          trigger: "item",
          backgroundColor: "#0A0A0A",
          borderColor: "#262626",
          borderWidth: 1,
          formatter: tooltipFormatter,
        },
        series: [
          {
            type: "sunburst",
            data: decoratedThemes,
            radius: ["10%", "96%"],
            sort: undefined,
            emphasis: {
              focus: "ancestor",
            },
            levels: [
              {},
              {
                r0: "14%",
                r: "35%",
                itemStyle: { borderWidth: 1, borderColor: "#000000" },
                label: {
                  show: false,
                },
              },
              {
                r0: "35%",
                r: "65%",
                itemStyle: { borderWidth: 1, borderColor: "#000000" },
                label: {
                  show: false,
                },
              },
              {
                r0: "65%",
                r: "96%",
                itemStyle: { borderWidth: 1, borderColor: "#000000" },
                label: {
                  position: "inside",
                  minAngle: 12,
                  fontSize: 8,
                  fontFamily: "IBM Plex Mono, monospace",
                  fontWeight: "bold",
                },
              },
            ],
          },
        ],
      };
    }

    return {
      backgroundColor: "#000000",
      tooltip: {
        trigger: "item",
        backgroundColor: "#0A0A0A",
        borderColor: "#262626",
        borderWidth: 1,
        formatter: tooltipFormatter,
      },
      series: [
        {
          type: "treemap",
          data: decoratedThemes,
          roam: false,
          nodeClick: false,
          breadcrumb: { show: false },
          left: 2,
          right: 2,
          top: 2,
          bottom: 2,
          upperLabel: {
            show: true,
            height: 16,
            color: "#FF9900",
            backgroundColor: "#0A0A0A",
            fontSize: 9,
            fontFamily: "JetBrains Mono, monospace",
            fontWeight: "bold",
          },
          itemStyle: {
            borderColor: "#000000",
            borderWidth: 1,
            gapWidth: 1,
          },
          label: {
            show: true,
            fontSize: 10,
            fontFamily: "JetBrains Mono, monospace",
            fontWeight: "bold",
            formatter: (params: any) => {
              const d = params?.data || {};
              const chg = typeof d.changePercent === "number" ? fmtPct(d.changePercent, 1) : "";
              return `${d.name}\n${chg}`;
            },
          },
          levels: [
            {
              itemStyle: { borderColor: "#262626", borderWidth: 2, gapWidth: 2 },
              upperLabel: { show: true },
            },
            {
              itemStyle: { borderColor: "#121212", borderWidth: 1, gapWidth: 1 },
              upperLabel: { show: true },
            },
            {
              itemStyle: { borderColor: "#000000", borderWidth: 1, gapWidth: 0 },
            },
          ],
        },
      ],
    };
  }, [decoratedThemes, mode]);

  const handleChartClick = (params: any) => {
    const name: unknown = params?.data?.name;
    const hasChildren = Array.isArray(params?.data?.children) && params.data.children.length > 0;
    if (typeof name === "string" && name && !name.includes(" ") && !hasChildren) {
      setActiveSymbol(name);
    }
  };

  return (
    <div className="w-full h-full flex flex-col bg-black text-white select-none overflow-hidden">
      {/* Top Bar */}
      <div className="flex items-center justify-between px-2 py-1 bg-[#0A0A0A] border-b border-[#262626] text-[10px]">
        <div className="flex items-center gap-1">
          <span className="text-[#FF9900] font-bold mr-1">IMAP · NASDAQ THEMES</span>
          <button
            type="button"
            onClick={() => setMode("SUNBURST")}
            className={`px-2 py-0.5 border font-semibold ${
              mode === "SUNBURST"
                ? "bg-[#FF9900] text-black border-[#FF9900]"
                : "bg-[#121212] text-[#A3A3A3] border-[#262626] hover:text-white"
            }`}
          >
            SUNBURST
          </button>
          <button
            type="button"
            onClick={() => setMode("TREEMAP")}
            className={`px-2 py-0.5 border font-semibold ${
              mode === "TREEMAP"
                ? "bg-[#00C8FF] text-black border-[#00C8FF]"
                : "bg-[#121212] text-[#A3A3A3] border-[#262626] hover:text-white"
            }`}
          >
            TREEMAP
          </button>
        </div>

        <div className="flex items-center gap-2 text-[9px] text-[#A3A3A3]">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 bg-[#FF3333] inline-block" /> &le;-2%
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 bg-[#660D0D] inline-block" /> &lt;0%
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 bg-[#262626] inline-block" /> 0%
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 bg-[#006629] inline-block" /> &gt;0%
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 bg-[#00FF66] inline-block" /> &ge;+2%
          </span>
        </div>
      </div>

      {/* Chart Area */}
      <div className="flex-1 min-h-0 relative">
        {loading && decoratedThemes.length === 0 ? (
          <div className="w-full h-full flex items-center justify-center text-[#7A7A7A]">
            LOADING NASDAQ INDUSTRY MAP...
          </div>
        ) : error && decoratedThemes.length === 0 ? (
          <div className="w-full h-full flex items-center justify-center text-[#FF3333]">
            IMAP ERROR: {error}
          </div>
        ) : (
          <EChart option={option} onClick={handleChartClick} />
        )}
      </div>
    </div>
  );
};

export default MarketMap;
