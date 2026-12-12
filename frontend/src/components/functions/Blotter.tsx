import React, { useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { Column, DataTable } from "../../components/DataTable";
import { EChart } from "../../components/EChart";
import { apiPost } from "../../lib/api";
import { fmtDollar, fmtPct, fmtPrice, fmtTimeMs } from "../../lib/format";
import { useTradingStore } from "../../store/tradingStore";
import { PaperFill, PaperOrder, PaperPosition } from "../../types";
import { FunctionComponentProps } from "./registry";

type BlotterTab = "POSITIONS" | "ORDERS" | "FILLS" | "EQUITY" | "ANALYTICS";

function pnlColor(val: number): string {
  if (val > 0) return "text-[#00FF66]";
  if (val < 0) return "text-[#FF3333]";
  return "text-[#A3A3A3]";
}

const Blotter: React.FC<FunctionComponentProps> = ({ panel }) => {
  const portfolio = useTradingStore((s) => s.portfolio);
  const setActiveSymbol = useTradingStore((s) => s.setActiveSymbol);
  const pushToast = useTradingStore((s) => s.pushToast);
  const applyWsBatch = useTradingStore((s) => s.applyWsBatch);

  const isPortPanel = panel.fn === "PORT";
  const [tab, setTab] = useState<BlotterTab>(isPortPanel ? "EQUITY" : "POSITIONS");
  const [flatteningSym, setFlatteningSym] = useState<string | null>(null);

  const showAnalyticsBar = isPortPanel || tab === "ANALYTICS" || tab === "EQUITY";

  const flattenSymbol = async (sym: string) => {
    setFlatteningSym(sym);
    try {
      const res = await apiPost("/api/flatten", { symbol: sym });
      if (res?.portfolio) {
        applyWsBatch({ portfolio: res.portfolio });
      }
      pushToast(`FLATTENED ${sym}`, "amber");
    } catch (err: any) {
      pushToast(`FLATTEN FAILED (${sym}): ${err?.message || "Error"}`, "red");
    } finally {
      setFlatteningSym(null);
    }
  };

  const posColumns: Column<PaperPosition>[] = [
    {
      key: "symbol",
      label: "SYM",
      align: "left",
      sortValue: (r) => r.symbol,
      render: (r) => (
        <span
          className="font-bold text-[#FF9900]"
          title={
            r.stopLoss || r.takeProfit
              ? `SL: ${r.stopLoss ? fmtPrice(r.stopLoss) : "—"} | TP: ${r.takeProfit ? fmtPrice(r.takeProfit) : "—"}`
              : undefined
          }
        >
          {r.symbol}
        </span>
      ),
    },
    {
      key: "qty",
      label: "QTY",
      align: "right",
      sortValue: (r) => r.qty,
      render: (r) => (
        <span className={r.qty > 0 ? "text-[#00FF66] font-semibold" : "text-[#FF3333] font-semibold"}>
          {r.qty > 0 ? `+${r.qty}` : r.qty}
        </span>
      ),
    },
    {
      key: "avgEntry",
      label: "ENTRY",
      align: "right",
      sortValue: (r) => r.avgEntry,
      render: (r) => <span className="text-white">{fmtPrice(r.avgEntry)}</span>,
    },
    {
      key: "last",
      label: "LAST",
      align: "right",
      sortValue: (r) => r.last,
      render: (r) => <span className="text-[#00C8FF]">{fmtPrice(r.last)}</span>,
    },
    {
      key: "unrealizedPnl",
      label: "UNRL P&L",
      align: "right",
      sortValue: (r) => r.unrealizedPnl,
      render: (r) => (
        <span className={`font-semibold ${pnlColor(r.unrealizedPnl)}`}>
          {fmtDollar(r.unrealizedPnl, true)} <span className="text-[9px]">({fmtPct(r.unrealizedPct, 1)})</span>
        </span>
      ),
    },
    {
      key: "action",
      label: "ACT",
      align: "center",
      render: (r) => (
        <button
          type="button"
          disabled={flatteningSym === r.symbol}
          onClick={(e) => {
            e.stopPropagation();
            flattenSymbol(r.symbol);
          }}
          title={`Flatten ${r.symbol}`}
          className="px-1 py-0 bg-[#1A0505] hover:bg-[#FF3333] text-[#FF3333] hover:text-black border border-[#FF3333] font-bold text-[9px] cursor-pointer"
        >
          [X]
        </button>
      ),
    },
  ];

  const orderColumns: Column<PaperOrder>[] = [
    {
      key: "ts",
      label: "TIME",
      align: "left",
      sortValue: (r) => r.ts,
      render: (r) => <span className="text-[#A3A3A3]">{fmtTimeMs(r.ts)}</span>,
    },
    {
      key: "symbol",
      label: "SYM",
      align: "left",
      sortValue: (r) => r.symbol,
      render: (r) => <span className="font-bold text-[#FF9900]">{r.symbol}</span>,
    },
    {
      key: "side",
      label: "SIDE",
      align: "center",
      sortValue: (r) => r.side,
      render: (r) => (
        <span className={r.side === "BUY" ? "text-[#00FF66] font-bold" : "text-[#FF3333] font-bold"}>{r.side}</span>
      ),
    },
    {
      key: "qty",
      label: "QTY",
      align: "right",
      sortValue: (r) => r.qty,
      render: (r) => <span className="text-white">{r.qty}</span>,
    },
    {
      key: "type",
      label: "TYPE",
      align: "center",
      sortValue: (r) => r.type,
      render: (r) => <span className="text-[#00C8FF]">{r.type}</span>,
    },
    {
      key: "px",
      label: "PX",
      align: "right",
      render: (r) => <span className="text-white">{fmtPrice(r.fillPrice ?? r.limitPrice ?? r.stopPrice)}</span>,
    },
    {
      key: "status",
      label: "STATUS",
      align: "right",
      sortValue: (r) => r.status,
      render: (r) => {
        const cls =
          r.status === "FILLED"
            ? "text-[#00FF66]"
            : r.status === "WORKING"
              ? "text-[#FF9900]"
              : "text-[#7A7A7A]";
        return <span className={`font-semibold ${cls}`}>{r.status}</span>;
      },
    },
  ];

  const fillColumns: Column<PaperFill>[] = [
    {
      key: "ts",
      label: "TIME",
      align: "left",
      sortValue: (r) => r.ts,
      render: (r) => <span className="text-[#A3A3A3]">{fmtTimeMs(r.ts)}</span>,
    },
    {
      key: "symbol",
      label: "SYM",
      align: "left",
      sortValue: (r) => r.symbol,
      render: (r) => <span className="font-bold text-[#FF9900]">{r.symbol}</span>,
    },
    {
      key: "side",
      label: "SIDE",
      align: "center",
      sortValue: (r) => r.side,
      render: (r) => (
        <span className={r.side === "BUY" ? "text-[#00FF66] font-bold" : "text-[#FF3333] font-bold"}>{r.side}</span>
      ),
    },
    {
      key: "qty",
      label: "QTY",
      align: "right",
      sortValue: (r) => r.qty,
      render: (r) => <span className="text-white">{r.qty}</span>,
    },
    {
      key: "price",
      label: "FILL PX",
      align: "right",
      sortValue: (r) => r.price,
      render: (r) => <span className="text-[#00C8FF]">{fmtPrice(r.price)}</span>,
    },
    {
      key: "type",
      label: "TYPE",
      align: "center",
      render: (r) => <span className="text-[#A3A3A3]">{r.type}</span>,
    },
    {
      key: "realizedPnl",
      label: "REALIZED",
      align: "right",
      sortValue: (r) => r.realizedPnl,
      render: (r) => (
        <span className={`font-semibold ${pnlColor(r.realizedPnl)}`}>
          {r.realizedPnl !== 0 ? fmtDollar(r.realizedPnl, true) : "—"}
        </span>
      ),
    },
  ];

  const equityOption = useMemo<EChartsOption>(() => {
    const curve = portfolio.equityCurve || [];
    const points =
      curve.length > 0
        ? curve
        : [{ ts: Date.now(), equity: portfolio.stats.equity, realizedPnl: portfolio.stats.realizedPnl }];
    const xData = points.map((pt) => fmtTimeMs(pt.ts));
    const yData = points.map((pt) => pt.equity);
    const latestEq = yData[yData.length - 1] ?? 100000;
    const lineColor = latestEq >= 100000 ? "#00FF66" : "#FF3333";

    return {
      backgroundColor: "#000000",
      grid: { left: 56, right: 14, top: 14, bottom: 24 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0A0A0A",
        borderColor: "#262626",
        borderWidth: 1,
        textStyle: { color: "#FFFFFF", fontFamily: "JetBrains Mono, monospace", fontSize: 10 },
        formatter: (params: any) => {
          const item = Array.isArray(params) ? params[0] : params;
          if (!item) return "";
          return `<div>${item.axisValue}</div><div style="color:${lineColor};font-weight:700;">EQUITY: ${fmtDollar(
            Number(item.value)
          )}</div>`;
        },
      },
      xAxis: {
        type: "category",
        data: xData,
        axisLine: { lineStyle: { color: "#262626" } },
        axisLabel: { color: "#7A7A7A", fontSize: 9, fontFamily: "JetBrains Mono, monospace" },
      },
      yAxis: {
        type: "value",
        scale: true,
        splitLine: { lineStyle: { color: "#191919" } },
        axisLabel: {
          color: "#A3A3A3",
          fontSize: 9,
          fontFamily: "JetBrains Mono, monospace",
          formatter: (v: number) => `$${Math.round(v).toLocaleString()}`,
        },
      },
      series: [
        {
          type: "line",
          data: yData,
          smooth: false,
          showSymbol: yData.length <= 2,
          symbolSize: 4,
          lineStyle: { color: lineColor, width: 1.5 },
          itemStyle: { color: lineColor },
          areaStyle: {
            color: latestEq >= 100000 ? "rgba(0, 255, 102, 0.12)" : "rgba(255, 51, 51, 0.12)",
          },
        },
      ],
    };
  }, [portfolio.equityCurve, portfolio.stats.equity, portfolio.stats.realizedPnl]);

  const { stats } = portfolio;

  return (
    <div className="w-full h-full flex flex-col bg-black text-white select-none overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-1 bg-[#0A0A0A] border-b border-[#262626] text-[10px]">
        <div className="flex items-center gap-2">
          <span className="px-1.5 py-0.5 bg-[#1A1200] border border-[#FF9900] text-[#FF9900] font-bold">
            PAPER
          </span>
          <span className="text-[#7A7A7A]">
            REALIZED:{" "}
            <span className={`font-bold tabular-nums ${pnlColor(stats.realizedPnl)}`}>
              {fmtDollar(stats.realizedPnl, true)}
            </span>
          </span>
          <span className="text-[#7A7A7A]">
            UNREALIZED:{" "}
            <span className={`font-bold tabular-nums ${pnlColor(stats.unrealizedPnl)}`}>
              {fmtDollar(stats.unrealizedPnl, true)}
            </span>
          </span>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap items-center gap-1 min-w-0">
          {(
            [
              { key: "POSITIONS", label: `POS (${portfolio.positions.length})` },
              { key: "ORDERS", label: `ORD (${portfolio.orders.length})` },
              { key: "FILLS", label: `FILL (${portfolio.fills.length})` },
              { key: "EQUITY", label: "EQ" },
              { key: "ANALYTICS", label: "STATS" },
            ] as { key: BlotterTab; label: string }[]
          ).map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`px-1 py-0.5 border font-semibold whitespace-nowrap ${
                  active
                    ? "bg-[#FF9900] text-black border-[#FF9900]"
                    : "bg-[#121212] text-[#A3A3A3] border-[#262626] hover:text-white"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* PORT / Analytics Stats Bar */}
      {showAnalyticsBar && (
        <div className="grid grid-cols-6 gap-[1px] bg-[#262626] border-b border-[#262626] text-[10px] tabular-nums">
          <div className="bg-[#080808] px-2 py-1">
            <div className="text-[9px] text-[#7A7A7A]">EQUITY</div>
            <div className="text-white font-bold">{fmtDollar(stats.equity)}</div>
          </div>
          <div className="bg-[#080808] px-2 py-1">
            <div className="text-[9px] text-[#7A7A7A]">REALIZED P&amp;L</div>
            <div className={`font-bold ${pnlColor(stats.realizedPnl)}`}>{fmtDollar(stats.realizedPnl, true)}</div>
          </div>
          <div className="bg-[#080808] px-2 py-1">
            <div className="text-[9px] text-[#7A7A7A]">UNREALIZED</div>
            <div className={`font-bold ${pnlColor(stats.unrealizedPnl)}`}>{fmtDollar(stats.unrealizedPnl, true)}</div>
          </div>
          <div className="bg-[#080808] px-2 py-1">
            <div className="text-[9px] text-[#7A7A7A]">WIN RATE</div>
            <div className="text-[#00C8FF] font-bold">{stats.winRate.toFixed(1)}%</div>
          </div>
          <div className="bg-[#080808] px-2 py-1">
            <div className="text-[9px] text-[#7A7A7A]">PROFIT FACTOR</div>
            <div className="text-[#B366FF] font-bold">
              {Number.isFinite(stats.profitFactor) ? stats.profitFactor.toFixed(2) : "—"}
            </div>
          </div>
          <div className="bg-[#080808] px-2 py-1">
            <div className="text-[9px] text-[#7A7A7A]">TRADES</div>
            <div className="text-white font-bold">{stats.tradeCount}</div>
          </div>
        </div>
      )}

      {/* Body */}
      <div className="flex-1 min-h-0 min-w-0 overflow-hidden">
        {tab === "POSITIONS" && (
          <DataTable
            compact
            rows={portfolio.positions}
            columns={posColumns}
            rowKey={(r) => r.symbol}
            onRowClick={(r) => setActiveSymbol(r.symbol)}
            emptyText="NO OPEN POSITIONS"
          />
        )}
        {tab === "ORDERS" && (
          <DataTable
            compact
            rows={portfolio.orders}
            columns={orderColumns}
            rowKey={(r) => r.id}
            onRowClick={(r) => setActiveSymbol(r.symbol)}
            emptyText="NO ORDERS"
          />
        )}
        {tab === "FILLS" && (
          <DataTable
            compact
            rows={portfolio.fills}
            columns={fillColumns}
            rowKey={(r) => r.id}
            onRowClick={(r) => setActiveSymbol(r.symbol)}
            emptyText="NO FILLS"
          />
        )}
        {(tab === "EQUITY" || tab === "ANALYTICS") && <EChart option={equityOption} />}
      </div>
    </div>
  );
};

export default Blotter;
