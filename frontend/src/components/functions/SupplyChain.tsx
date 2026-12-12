import React, { useMemo } from "react";
import * as echarts from "echarts";
import type { EChartsOption } from "echarts";
import { feature } from "topojson-client";
import worldAtlas from "world-atlas/countries-110m.json";
import { FunctionComponentProps } from "./registry";
import { EChart } from "../EChart";
import { usePoll } from "../../hooks/usePoll";
import { useTradingStore } from "../../store/tradingStore";

let worldRegistered = false;
if (!worldRegistered) {
  try {
    const worldAny = worldAtlas as any;
    const geoJson = feature(worldAny, worldAny.objects.countries);
    echarts.registerMap("world", geoJson as any);
    worldRegistered = true;
  } catch {
    // ignore if already registered
  }
}

interface ChainNode {
  symbol: string;
  name: string;
  country: string;
  lat: number | null;
  lon: number | null;
  relation?: string;
}

interface GeoRev {
  region: string;
  pct: number;
}

interface SplcResponse {
  symbol: string;
  covered: boolean;
  badge: string;
  hq: { country: string; city: string; lat: number | null; lon: number | null };
  geo_revenue: GeoRev[];
  suppliers: ChainNode[];
  customers: ChainNode[];
  message?: string;
}

export default function SupplyChain({ symbol }: FunctionComponentProps) {
  const setActiveSymbol = useTradingStore((s) => s.setActiveSymbol);
  const { data, loading, error } = usePoll<SplcResponse>(
    `/api/splc/${encodeURIComponent(symbol)}`,
    0
  );

  const mapOption = useMemo<EChartsOption>(() => {
    const hq = data?.hq;
    const hasHqCoords = hq && hq.lat != null && hq.lon != null;
    const suppliers = (data?.suppliers || []).filter((s) => s.lat != null && s.lon != null);
    const customers = (data?.customers || []).filter((c) => c.lat != null && c.lon != null);

    const supplierLines = hasHqCoords
      ? suppliers.map((s) => ({
          fromName: s.name,
          toName: symbol,
          coords: [
            [s.lon as number, s.lat as number],
            [hq.lon as number, hq.lat as number],
          ],
        }))
      : [];

    const customerLines = hasHqCoords
      ? customers.map((c) => ({
          fromName: symbol,
          toName: c.name,
          coords: [
            [hq.lon as number, hq.lat as number],
            [c.lon as number, c.lat as number],
          ],
        }))
      : [];

    return {
      backgroundColor: "#000000",
      animation: false,
      tooltip: {
        trigger: "item",
        backgroundColor: "#0A0A0A",
        borderColor: "#FF9900",
        borderWidth: 1,
        textStyle: { color: "#FFFFFF", fontSize: 10, fontFamily: "JetBrains Mono, monospace" },
        formatter: (params: any) => {
          const d = params?.data;
          if (!d) return "";
          if (d.role) {
            return `<b style="color:#FF9900">${d.symbol || d.name}</b> (${d.role})<br/>${d.name}<br/>${d.country || ""}${
              d.relation ? `<br/>${d.relation}` : ""
            }`;
          }
          return `${d.fromName || ""} → ${d.toName || ""}`;
        },
      },
      geo: {
        map: "world",
        roam: true,
        zoom: 1.15,
        itemStyle: {
          areaColor: "#141414",
          borderColor: "#262626",
          borderWidth: 0.6,
        },
        emphasis: {
          label: { show: false },
          itemStyle: { areaColor: "#1F1F1F" },
        },
      },
      series: [
        {
          name: "SUPPLIER FLOW",
          type: "lines",
          coordinateSystem: "geo",
          zlevel: 1,
          effect: { show: true, period: 5, trailLength: 0.2, symbolSize: 3, color: "#00C8FF" },
          lineStyle: { color: "#00C8FF", width: 1, opacity: 0.55, curveness: 0.2 },
          data: supplierLines,
        },
        {
          name: "CUSTOMER FLOW",
          type: "lines",
          coordinateSystem: "geo",
          zlevel: 1,
          effect: { show: true, period: 5, trailLength: 0.2, symbolSize: 3, color: "#00FF66" },
          lineStyle: { color: "#00FF66", width: 1, opacity: 0.55, curveness: 0.2 },
          data: customerLines,
        },
        {
          name: "SUPPLIERS",
          type: "scatter",
          coordinateSystem: "geo",
          zlevel: 2,
          symbolSize: 8,
          itemStyle: { color: "#00C8FF" },
          data: suppliers.map((s) => ({
            name: s.name,
            symbol: s.symbol,
            country: s.country,
            relation: s.relation,
            role: "SUPPLIER",
            value: [s.lon as number, s.lat as number],
          })),
        },
        {
          name: "CUSTOMERS",
          type: "scatter",
          coordinateSystem: "geo",
          zlevel: 2,
          symbolSize: 8,
          itemStyle: { color: "#00FF66" },
          data: customers.map((c) => ({
            name: c.name,
            symbol: c.symbol,
            country: c.country,
            relation: c.relation,
            role: "CUSTOMER",
            value: [c.lon as number, c.lat as number],
          })),
        },
        {
          name: "HQ",
          type: "effectScatter",
          coordinateSystem: "geo",
          zlevel: 3,
          rippleEffect: { brushType: "stroke", scale: 3 },
          symbolSize: 11,
          itemStyle: { color: "#FF9900" },
          data: hasHqCoords
            ? [
                {
                  name: `${symbol} HQ`,
                  symbol,
                  country: `${hq.city ? hq.city + ", " : ""}${hq.country}`,
                  role: "HEADQUARTERS",
                  value: [hq.lon as number, hq.lat as number],
                },
              ]
            : [],
        },
      ],
    };
  }, [data, symbol]);

  return (
    <div className="w-full h-full bg-black text-white flex flex-col overflow-hidden tabular-nums text-[10px]">
      {/* Top Badge & HQ Info */}
      <div className="bg-[#121212] border-b border-[#262626] px-2 py-1 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <span
            className={`px-1.5 py-0.5 border font-bold text-[9px] ${
              data?.covered
                ? "bg-[#0D2B45] border-[#00C8FF] text-[#00C8FF]"
                : "bg-[#1A1A1A] border-[#262626] text-[#7A7A7A]"
            }`}
          >
            {data?.badge || "SUPPLY CHAIN"}
          </span>
          {data?.hq && (
            <span className="text-[#A3A3A3]">
              HQ:{" "}
              <span className="text-[#FF9900] font-semibold">
                {[data.hq.city, data.hq.country].filter(Boolean).join(", ") || "Unknown"}
              </span>
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 text-[9px]">
          <span className="text-[#FF9900]">● HQ</span>
          <span className="text-[#00C8FF]">● SUPPLIERS</span>
          <span className="text-[#00FF66]">● CUSTOMERS</span>
        </div>
      </div>

      {loading && !data ? (
        <div className="flex-1 flex items-center justify-center text-[#7A7A7A]">LOADING {symbol} SPLC...</div>
      ) : error && !data ? (
        <div className="flex-1 flex items-center justify-center text-[#FF3333]">ERROR: {error}</div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col">
          {/* Geo World Map */}
          <div className="h-[55%] min-h-[150px] border-b border-[#262626] relative">
            <EChart
              option={mapOption}
              onClick={(params) => {
                const sym = params?.data?.symbol;
                if (typeof sym === "string" && sym && sym !== symbol) {
                  setActiveSymbol(sym);
                }
              }}
            />
            {!data?.covered && (
              <div className="absolute bottom-1.5 left-2 px-1.5 py-0.5 bg-black/85 border border-[#262626] text-[#7A7A7A] text-[9px]">
                {data?.message || "No curated supply-chain coverage for this ticker"}
              </div>
            )}
          </div>

          {/* Bottom Grid: Suppliers / Customers / Geographic Revenue */}
          <div className="flex-1 min-h-0 grid grid-cols-3 divide-x divide-[#262626] overflow-hidden">
            {/* Suppliers */}
            <div className="flex flex-col min-h-0">
              <div className="px-2 py-0.5 bg-[#0A0A0A] border-b border-[#262626] text-[#00C8FF] font-bold shrink-0">
                SUPPLIERS ({data?.suppliers?.length || 0})
              </div>
              <div className="flex-1 overflow-auto divide-y divide-[#191919]">
                {(data?.suppliers || []).length === 0 ? (
                  <div className="p-2 text-[#7A7A7A]">N/A</div>
                ) : (
                  data!.suppliers.map((s) => (
                    <div
                      key={`${s.symbol}-${s.name}`}
                      onClick={() => s.symbol && setActiveSymbol(s.symbol)}
                      className="px-2 py-1 hover:bg-[#121212] cursor-pointer"
                    >
                      <div className="flex justify-between">
                        <span className="text-[#00C8FF] font-bold">{s.symbol}</span>
                        <span className="text-[#7A7A7A]">{s.country}</span>
                      </div>
                      <div className="text-white truncate">{s.name}</div>
                      {s.relation && <div className="text-[#7A7A7A] text-[9px] truncate">{s.relation}</div>}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Customers */}
            <div className="flex flex-col min-h-0">
              <div className="px-2 py-0.5 bg-[#0A0A0A] border-b border-[#262626] text-[#00FF66] font-bold shrink-0">
                CUSTOMERS ({data?.customers?.length || 0})
              </div>
              <div className="flex-1 overflow-auto divide-y divide-[#191919]">
                {(data?.customers || []).length === 0 ? (
                  <div className="p-2 text-[#7A7A7A]">N/A</div>
                ) : (
                  data!.customers.map((c) => (
                    <div
                      key={`${c.symbol}-${c.name}`}
                      onClick={() => c.symbol && setActiveSymbol(c.symbol)}
                      className="px-2 py-1 hover:bg-[#121212] cursor-pointer"
                    >
                      <div className="flex justify-between">
                        <span className="text-[#00FF66] font-bold">{c.symbol}</span>
                        <span className="text-[#7A7A7A]">{c.country}</span>
                      </div>
                      <div className="text-white truncate">{c.name}</div>
                      {c.relation && <div className="text-[#7A7A7A] text-[9px] truncate">{c.relation}</div>}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Geographic Revenue Breakdown */}
            <div className="flex flex-col min-h-0">
              <div className="px-2 py-0.5 bg-[#0A0A0A] border-b border-[#262626] text-[#FF9900] font-bold shrink-0">
                GEO REVENUE %
              </div>
              <div className="flex-1 overflow-auto p-2 space-y-1.5">
                {(data?.geo_revenue || []).length === 0 ? (
                  <div className="text-[#7A7A7A]">N/A</div>
                ) : (
                  data!.geo_revenue.map((g) => (
                    <div key={g.region} className="space-y-0.5">
                      <div className="flex justify-between">
                        <span className="text-white truncate">{g.region}</span>
                        <span className="text-[#FF9900] font-bold">{g.pct}%</span>
                      </div>
                      <div className="w-full h-1.5 bg-[#121212] border border-[#262626]">
                        <div
                          className="h-full bg-[#FF9900]"
                          style={{ width: `${Math.max(0, Math.min(100, g.pct))}%` }}
                        />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
