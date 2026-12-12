import React, { useMemo } from "react";
import type { EChartsOption } from "echarts";
import { FunctionComponentProps } from "./registry";
import { Column, DataTable } from "../DataTable";
import { EChart } from "../EChart";
import { usePoll } from "../../hooks/usePoll";
import { fmtCompact, fmtPct, fmtPrice } from "../../lib/format";

interface DividendRow {
  date: string;
  amount: number;
}

interface SharePoint {
  date: string;
  shares: number;
}

interface DividendsResponse {
  symbol: string;
  dividendRate: number | null;
  dividendYield: number | null;
  payoutRatio: number | null;
  exDividendDate: number | string | null;
  dividends: DividendRow[];
  shareCountHistory: SharePoint[];
}

export default function Dividends({ symbol }: FunctionComponentProps) {
  const { data, loading, error } = usePoll<DividendsResponse>(
    `/api/dividends/${encodeURIComponent(symbol)}`,
    0
  );

  const shareHistory = data?.shareCountHistory || [];
  const shareGrowthPct = useMemo(() => {
    if (shareHistory.length < 2) return null;
    const first = shareHistory[0].shares;
    const last = shareHistory[shareHistory.length - 1].shares;
    if (!first || first <= 0) return null;
    return ((last - first) / first) * 100;
  }, [shareHistory]);

  const isDiluting = shareGrowthPct != null && shareGrowthPct > 10;
  const lineColor = isDiluting ? "#FF3333" : shareGrowthPct != null && shareGrowthPct < 0 ? "#00FF66" : "#00C8FF";

  const chartOption = useMemo<EChartsOption>(() => {
    return {
      backgroundColor: "#000000",
      animation: false,
      grid: { left: 52, right: 12, top: 14, bottom: 22 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0A0A0A",
        borderColor: "#FF9900",
        borderWidth: 1,
        textStyle: { color: "#FFFFFF", fontSize: 10, fontFamily: "JetBrains Mono, monospace" },
        valueFormatter: (v) => (typeof v === "number" ? fmtCompact(v) : "—"),
      },
      xAxis: {
        type: "category",
        data: shareHistory.map((s) => s.date.slice(0, 7)),
        axisLine: { lineStyle: { color: "#262626" } },
        axisLabel: {
          color: "#7A7A7A",
          fontSize: 9,
          interval: Math.max(1, Math.floor(shareHistory.length / 6)),
        },
      },
      yAxis: {
        type: "value",
        scale: true,
        axisLabel: {
          color: "#7A7A7A",
          fontSize: 9,
          formatter: (v: number) => fmtCompact(v),
        },
        splitLine: { lineStyle: { color: "#191919" } },
      },
      series: [
        {
          name: "SHARES OUT",
          type: "line",
          data: shareHistory.map((s) => s.shares),
          showSymbol: false,
          lineStyle: { color: lineColor, width: 1.5 },
          areaStyle: {
            color: isDiluting ? "rgba(255,51,51,0.14)" : "rgba(0,200,255,0.10)",
          },
        },
      ],
    };
  }, [shareHistory, lineColor, isDiluting]);

  const columns: Column<DividendRow>[] = useMemo(
    () => [
      {
        key: "date",
        label: "EX-DATE",
        sortValue: (r) => r.date,
        render: (r) => <span className="text-[#FF9900]">{r.date}</span>,
      },
      {
        key: "amount",
        label: "DIVIDEND ($)",
        align: "right",
        sortValue: (r) => r.amount,
        render: (r) => <span className="text-[#00FF66]">${r.amount.toFixed(4)}</span>,
      },
    ],
    []
  );

  const exDateStr = useMemo(() => {
    const raw = data?.exDividendDate;
    if (raw == null) return "—";
    if (typeof raw === "number") {
      return new Date(raw * 1000).toISOString().slice(0, 10);
    }
    return String(raw).slice(0, 10);
  }, [data?.exDividendDate]);

  return (
    <div className="w-full h-full bg-black text-white flex flex-col overflow-hidden tabular-nums text-[11px]">
      {/* Dividend Header */}
      <div className="bg-[#0A0A0A] border-b border-[#262626] px-2 py-1.5 grid grid-cols-4 gap-2 shrink-0 text-[10px]">
        <div>
          <div className="text-[#7A7A7A]">DIV RATE</div>
          <div className="font-bold text-white">
            {data?.dividendRate != null ? `$${fmtPrice(data.dividendRate)}` : "—"}
          </div>
        </div>
        <div>
          <div className="text-[#7A7A7A]">DIV YIELD</div>
          <div className="font-bold text-[#00FF66]">
            {data?.dividendYield != null ? `${data.dividendYield.toFixed(2)}%` : "—"}
          </div>
        </div>
        <div>
          <div className="text-[#7A7A7A]">PAYOUT RATIO</div>
          <div className="font-bold text-white">
            {data?.payoutRatio != null ? `${(data.payoutRatio * 100).toFixed(1)}%` : "—"}
          </div>
        </div>
        <div>
          <div className="text-[#7A7A7A]">EX-DIV DATE</div>
          <div className="font-bold text-[#FF9900]">{exDateStr}</div>
        </div>
      </div>

      {loading && !data ? (
        <div className="flex-1 flex items-center justify-center text-[#7A7A7A]">LOADING {symbol} DVD...</div>
      ) : error && !data ? (
        <div className="flex-1 flex items-center justify-center text-[#FF3333]">ERROR: {error}</div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col">
          {/* Monthly Share Count Dilution Chart */}
          <div className="h-[52%] min-h-[140px] border-b border-[#262626] flex flex-col">
            <div className="px-2 py-0.5 bg-[#121212] border-b border-[#262626] flex items-center justify-between text-[10px] shrink-0">
              <span className="text-[#FF9900] font-bold">MONTHLY SHARE COUNT (DILUTION CHECK)</span>
              <span className={isDiluting ? "text-[#FF3333] font-bold" : "text-[#00C8FF]"}>
                {shareGrowthPct != null ? `3Y CHG: ${fmtPct(shareGrowthPct)}` : "—"}
              </span>
            </div>
            <div className="flex-1 min-h-0">
              {shareHistory.length > 0 ? (
                <EChart option={chartOption} />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[#7A7A7A] text-[10px]">
                  N/A — NO SHARE COUNT HISTORY
                </div>
              )}
            </div>
          </div>

          {/* Dividend Payment History Table */}
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="px-2 py-0.5 bg-[#121212] border-b border-[#262626] text-[10px] text-[#FF9900] font-bold shrink-0">
              DIVIDEND PAYMENT HISTORY
            </div>
            <div className="flex-1 min-h-0">
              <DataTable
                rows={data?.dividends || []}
                columns={columns}
                rowKey={(r, i) => `${r.date}-${i}`}
                emptyText="N/A — NO DIVIDEND PAYMENTS"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
