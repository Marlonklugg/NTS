import React, { useEffect, useMemo, useState } from "react";
import { CheckSquare, Crosshair, Square } from "lucide-react";
import { apiPost } from "../../lib/api";
import { fmtDollar, fmtPct, fmtPrice } from "../../lib/format";
import { useTradingStore } from "../../store/tradingStore";
import { NtsSetupType, OrderPreset } from "../../types";
import { FunctionComponentProps } from "./registry";

const ORDER_TYPES: OrderPreset["orderType"][] = ["MKT", "LMT", "STP"];
const SETUP_TYPES: NtsSetupType[] = ["PMH Breakout", "Pullback", "VWAP Reclaim", "ORB 5m"];
const CATALYST_TYPES = [
  "FDA / CLINICAL",
  "CONTRACT / DEAL",
  "EARNINGS / GUIDANCE",
  "M&A / BUYOUT",
  "MOMENTUM / SQUEEZE",
];

const CHECKLIST_ITEMS = [
  "1. Verified Catalyst (No pure fluff / active offering)",
  "2. RVOL >= 5x & Sufficient Liquidity",
  "3. Above VWAP / Confirmed PMH Breakout or Reclaim",
  "4. Spread Acceptable (Low Slippage Risk)",
  "5. Hard Stop & >= 1:2 R:R Defined",
];

const OrderTicket: React.FC<FunctionComponentProps> = ({ symbol }) => {
  const activeSymbol = useTradingStore((s) => s.activeSymbol);
  const quotes = useTradingStore((s) => s.quotes);
  const portfolio = useTradingStore((s) => s.portfolio);
  const orderPreset = useTradingStore((s) => s.orderPreset);
  const setOrderPreset = useTradingStore((s) => s.setOrderPreset);
  const setTradePlan = useTradingStore((s) => s.setTradePlan);
  const pushToast = useTradingStore((s) => s.pushToast);
  const applyWsBatch = useTradingStore((s) => s.applyWsBatch);

  const [busy, setBusy] = useState<string | null>(null);

  const targetSymbol = (symbol || activeSymbol).toUpperCase();
  const q = quotes[targetSymbol];
  const lastPx = q?.price ?? q?.regularPrice ?? null;
  const bidPx = q?.bid && q.bid > 0 ? q.bid : lastPx;
  const askPx = q?.ask && q.ask > 0 ? q.ask : lastPx;

  const openPos = useMemo(
    () => portfolio.positions.find((p) => p.symbol === targetSymbol) || null,
    [portfolio.positions, targetSymbol]
  );

  // NTS Risk Formula: MaxRisk$ = Capital * (Risk% / 100), Shares = floor(MaxRisk$ / |Entry - Stop|)
  const maxRiskDollars = useMemo(() => {
    const cap = Math.max(0, Number(orderPreset.accountCapital) || 0);
    const pct = Math.max(0, Number(orderPreset.riskPercent) || 0);
    return Math.round(cap * (pct / 100) * 100) / 100;
  }, [orderPreset.accountCapital, orderPreset.riskPercent]);

  const entryNum = useMemo(() => {
    const parsed = parseFloat(orderPreset.plannedEntry);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
    return askPx ?? lastPx ?? null;
  }, [orderPreset.plannedEntry, askPx, lastPx]);

  const stopNum = useMemo(() => {
    const parsed = parseFloat(orderPreset.stopLoss);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }, [orderPreset.stopLoss]);

  const targetNum = useMemo(() => {
    const parsed = parseFloat(orderPreset.takeProfit);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }, [orderPreset.takeProfit]);

  const riskPerShare = useMemo(() => {
    if (entryNum !== null && stopNum !== null && Math.abs(entryNum - stopNum) > 0.00001) {
      return Math.abs(entryNum - stopNum);
    }
    return Math.max(0.01, Number(orderPreset.stopDistance) || 0.2);
  }, [entryNum, stopNum, orderPreset.stopDistance]);

  const rrRatio = useMemo(() => {
    if (entryNum !== null && stopNum !== null && targetNum !== null) {
      const risk = Math.abs(entryNum - stopNum);
      const reward = Math.abs(targetNum - entryNum);
      if (risk > 0.00001) return reward / risk;
    }
    return null;
  }, [entryNum, stopNum, targetNum]);

  const computedQty = useMemo(() => {
    if (orderPreset.riskMode) {
      if (maxRiskDollars <= 0 || riskPerShare <= 0) return 1;
      return Math.max(1, Math.floor(maxRiskDollars / riskPerShare));
    }
    return Math.max(1, Math.floor(Number(orderPreset.qty) || 1));
  }, [orderPreset.riskMode, maxRiskDollars, riskPerShare, orderPreset.qty]);

  // Keep store qty & riskDollars synchronized so Shift+B / Shift+S hotkeys use exact NTS share size
  useEffect(() => {
    if (orderPreset.riskMode && (orderPreset.qty !== computedQty || orderPreset.riskDollars !== maxRiskDollars)) {
      setOrderPreset({ qty: computedQty, riskDollars: maxRiskDollars });
    }
  }, [orderPreset.riskMode, orderPreset.qty, orderPreset.riskDollars, computedQty, maxRiskDollars, setOrderPreset]);

  const checkedCount = orderPreset.checklist.filter(Boolean).length;
  const slip = Math.max(0, Number(orderPreset.slippage) || 0);
  const estBuyFill = askPx != null ? askPx + slip : null;
  const estSellFill = bidPx != null ? Math.max(0.0001, bidPx - slip) : null;

  const toggleCheck = (idx: number) => {
    const next = [...orderPreset.checklist] as [boolean, boolean, boolean, boolean, boolean];
    next[idx] = !next[idx];
    setOrderPreset({ checklist: next });
  };

  const applyRTarget = (mult: 2 | 3) => {
    const baseEntry = entryNum ?? askPx ?? lastPx;
    if (!baseEntry || baseEntry <= 0) return;
    const baseStop = stopNum ?? Math.max(0.01, Number((baseEntry * 0.96).toFixed(2)));
    const dist = Math.max(0.01, Math.abs(baseEntry - baseStop));
    const isShort = baseStop > baseEntry;
    const tp = isShort ? Math.max(0.01, baseEntry - mult * dist) : baseEntry + mult * dist;
    const dec = baseEntry < 1 ? 4 : 2;
    setOrderPreset({
      plannedEntry: baseEntry.toFixed(dec),
      stopLoss: baseStop.toFixed(dec),
      takeProfit: tp.toFixed(dec),
    });
  };

  const handlePlotOnChart = () => {
    const baseEntry = entryNum ?? askPx ?? lastPx;
    if (!baseEntry || baseEntry <= 0) {
      pushToast("NO LIVE PRICE OR ENTRY SET TO PLOT", "red");
      return;
    }
    const dec = baseEntry < 1 ? 4 : 2;
    const effStop = stopNum ?? Number(Math.max(0.0001, baseEntry * 0.96).toFixed(dec));
    const dist = Math.max(0.0001, Math.abs(baseEntry - effStop));
    const isShort = effStop > baseEntry;
    const effTarget = targetNum ?? Number((isShort ? Math.max(0.0001, baseEntry - 2 * dist) : baseEntry + 2 * dist).toFixed(dec));

    setOrderPreset({
      plannedEntry: baseEntry.toFixed(dec),
      stopLoss: effStop.toFixed(dec),
      takeProfit: effTarget.toFixed(dec),
    });

    setTradePlan({
      symbol: targetSymbol,
      entry: baseEntry,
      stop: effStop,
      target: effTarget,
      updatedAt: Date.now(),
    });
    pushToast(
      `PLOTTED ${targetSymbol}: ENTRY $${baseEntry.toFixed(dec)} · STOP $${effStop.toFixed(dec)} · TARGET $${effTarget.toFixed(dec)}`,
      "cyan"
    );
  };

  const submitOrder = async (side: "BUY" | "SELL") => {
    const otype = orderPreset.orderType;
    const limitVal = orderPreset.limitPrice.trim() ? parseFloat(orderPreset.limitPrice) : null;
    const stopVal = orderPreset.stopPrice.trim() ? parseFloat(orderPreset.stopPrice) : null;

    if (otype === "LMT" && (limitVal === null || Number.isNaN(limitVal) || limitVal <= 0)) {
      pushToast("ENTER VALID LIMIT PRICE FOR LMT ORDER", "amber");
      return;
    }
    if (otype === "STP" && (stopVal === null || Number.isNaN(stopVal) || stopVal <= 0)) {
      pushToast("ENTER VALID STOP PRICE FOR STP ORDER", "amber");
      return;
    }

    setBusy(side);
    try {
      const res = await apiPost("/api/orders", {
        symbol: targetSymbol,
        side,
        qty: computedQty,
        type: otype,
        slippage: slip,
        limitPrice: otype === "LMT" ? limitVal : null,
        stopPrice: otype === "STP" ? stopVal : null,
        stopLoss: stopNum,
        takeProfit: targetNum,
      });
      if (res?.portfolio) {
        applyWsBatch({ portfolio: res.portfolio });
      }
      const px = res?.fill?.price ?? res?.order?.fillPrice;
      const status = res?.order?.status || "SUBMITTED";
      pushToast(
        `PAPER ${side} ${computedQty} ${targetSymbol} ${status}${px ? ` @ ${fmtPrice(px)} (SLIP $${slip.toFixed(2)})` : ""}`,
        side === "BUY" ? "green" : "red"
      );
    } catch (err: any) {
      pushToast(`ORDER REJECTED: ${err?.message || "Failed"}`, "red");
    } finally {
      setBusy(null);
    }
  };

  const handleFlatten = async () => {
    setBusy("FLATTEN");
    try {
      const res = await apiPost("/api/flatten", { symbol: targetSymbol, slippage: slip });
      if (res?.portfolio) applyWsBatch({ portfolio: res.portfolio });
      const count = Array.isArray(res?.fills) ? res.fills.length : 0;
      pushToast(count > 0 ? `FLATTENED ${targetSymbol} (100%)` : `NO OPEN POSITION IN ${targetSymbol}`, "amber");
    } catch (err: any) {
      pushToast(`FLATTEN ERROR: ${err?.message || "Failed"}`, "red");
    } finally {
      setBusy(null);
    }
  };

  const handleCloseHalf = async () => {
    setBusy("HALF");
    try {
      const res = await apiPost("/api/close_half", { symbol: targetSymbol, slippage: slip });
      if (res?.portfolio) applyWsBatch({ portfolio: res.portfolio });
      const count = Array.isArray(res?.fills) ? res.fills.length : 0;
      pushToast(count > 0 ? `CLOSED 50% OF ${targetSymbol}` : `NO OPEN POSITION IN ${targetSymbol}`, "amber");
    } catch (err: any) {
      pushToast(`CLOSE 50% ERROR: ${err?.message || "Failed"}`, "red");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="w-full h-full min-w-0 min-h-0 flex flex-col bg-black text-white select-none overflow-hidden">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1 px-1.5 py-0.5 bg-[#0A0A0A] border-b border-[#262626] shrink-0 min-w-0">
        <div className="flex items-center gap-1 min-w-0">
          <span className="px-1 py-0 bg-[#1A1200] border border-[#FF9900] text-[#FF9900] font-mono font-bold text-[9px] whitespace-nowrap shrink-0">
            NTS SIZER · EMSX
          </span>
          <span className="font-mono text-[#FF9900] font-bold text-[10.5px] whitespace-nowrap">{targetSymbol}</span>
          {openPos && (
            <span
              className={`px-1 font-mono text-[9px] font-bold border ${
                openPos.unrealizedPnl >= 0
                  ? "bg-[#003B18] border-[#00FF66] text-[#00FF66]"
                  : "bg-[#3B0A0A] border-[#FF3333] text-[#FF3333]"
              }`}
            >
              {openPos.qty > 0 ? `+${openPos.qty}` : openPos.qty} ({fmtDollar(openPos.unrealizedPnl, true)})
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 font-mono text-[9.5px] tabular-nums whitespace-nowrap shrink-0">
          <span className="text-[#FF3333]">BID {fmtPrice(bidPx)}</span>
          <span className="text-[#00FF66]">ASK {fmtPrice(askPx)}</span>
        </div>
      </div>

      {/* Scrollable Calculator + Checklist + Execution Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-1.5 flex flex-col gap-1.5 text-[9.5px]">
        {/* Section 1: NTS Rule-Based Position Sizing Calculator */}
        <div className="bg-[#0A0A0A] border border-[#262626] p-1.5 flex flex-col gap-1">
          <div className="flex items-center justify-between gap-1">
            <span className="font-mono font-bold text-[#00C8FF]">
              POSITION SIZER: MAX RISK <span className="text-white">${maxRiskDollars.toFixed(2)}</span>
            </span>
            <button
              type="button"
              onClick={() => setOrderPreset({ riskMode: !orderPreset.riskMode })}
              className={`px-1 py-0 border font-mono text-[8.5px] font-bold ${
                orderPreset.riskMode
                  ? "bg-[#00FF66] text-black border-[#00FF66]"
                  : "bg-[#121212] text-[#A3A3A3] border-[#262626]"
              }`}
            >
              {orderPreset.riskMode ? "AUTO RISK ON" : "MANUAL QTY"}
            </button>
          </div>

          {/* Row A: Account Capital ($) & Risk (%) & Slippage ($) */}
          <div className="grid grid-cols-3 gap-1">
            <label className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[8.5px] text-[#8C8C8C] truncate">CAPITAL ($)</span>
              <input
                type="number"
                min={100}
                step={100}
                value={orderPreset.accountCapital}
                onChange={(e) => setOrderPreset({ accountCapital: Math.max(0, parseFloat(e.target.value) || 0) })}
                className="w-full h-5 bg-black border border-[#262626] focus:border-[#FF9900] px-1 text-right font-mono text-white outline-none"
              />
            </label>
            <label className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[8.5px] text-[#8C8C8C] truncate">RISK (%)</span>
              <input
                type="number"
                min={0.1}
                max={10}
                step={0.1}
                value={orderPreset.riskPercent}
                onChange={(e) => setOrderPreset({ riskPercent: Math.max(0.05, parseFloat(e.target.value) || 0.5) })}
                className="w-full h-5 bg-black border border-[#262626] focus:border-[#FF9900] px-1 text-right font-mono text-[#FF9900] font-bold outline-none"
              />
            </label>
            <label className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[8.5px] text-[#8C8C8C] truncate">SLIP ($/SH)</span>
              <input
                type="number"
                min={0}
                max={2}
                step={0.01}
                value={orderPreset.slippage}
                onChange={(e) => setOrderPreset({ slippage: Math.max(0, parseFloat(e.target.value) || 0) })}
                className="w-full h-5 bg-black border border-[#262626] focus:border-[#00C8FF] px-1 text-right font-mono text-[#00C8FF] outline-none"
              />
            </label>
          </div>

          {/* Row B: Planned Entry, Stop-Loss, Target (with 2R/3R) */}
          <div className="grid grid-cols-3 gap-1">
            <label className="flex flex-col gap-0.5 min-w-0">
              <div className="flex items-center justify-between">
                <span className="text-[8.5px] text-white font-bold">ENTRY</span>
                <button
                  type="button"
                  onClick={() => askPx && setOrderPreset({ plannedEntry: askPx.toFixed(askPx < 1 ? 4 : 2) })}
                  className="text-[8px] text-[#00C8FF] hover:underline"
                >
                  [ASK]
                </button>
              </div>
              <input
                type="number"
                step="0.01"
                value={orderPreset.plannedEntry}
                onChange={(e) => setOrderPreset({ plannedEntry: e.target.value })}
                placeholder={askPx ? fmtPrice(askPx) : "0.00"}
                className="w-full h-5 bg-black border border-[#444444] focus:border-white px-1 text-right font-mono text-white outline-none"
              />
            </label>

            <label className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[8.5px] text-[#FF3333] font-bold">STOP-LOSS</span>
              <input
                type="number"
                step="0.01"
                value={orderPreset.stopLoss}
                onChange={(e) => setOrderPreset({ stopLoss: e.target.value })}
                placeholder={entryNum ? fmtPrice(entryNum * 0.96) : "0.00"}
                className="w-full h-5 bg-black border border-[#FF3333]/60 focus:border-[#FF3333] px-1 text-right font-mono text-[#FF3333] outline-none"
              />
            </label>

            <label className="flex flex-col gap-0.5 min-w-0">
              <div className="flex items-center justify-between">
                <span className="text-[8.5px] text-[#00FF66] font-bold">TARGET</span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => applyRTarget(2)}
                    className="px-0.5 bg-[#003B18] text-[#00FF66] text-[8px] font-bold"
                  >
                    2R
                  </button>
                  <button
                    type="button"
                    onClick={() => applyRTarget(3)}
                    className="px-0.5 bg-[#003B18] text-[#00FF66] text-[8px] font-bold"
                  >
                    3R
                  </button>
                </div>
              </div>
              <input
                type="number"
                step="0.01"
                value={orderPreset.takeProfit}
                onChange={(e) => setOrderPreset({ takeProfit: e.target.value })}
                placeholder={entryNum ? fmtPrice(entryNum * 1.08) : "0.00"}
                className="w-full h-5 bg-black border border-[#00FF66]/60 focus:border-[#00FF66] px-1 text-right font-mono text-[#00FF66] outline-none"
              />
            </label>
          </div>

          {/* Computed Formula Readout + [PLOT ON CHART] */}
          <div className="flex flex-wrap items-center justify-between gap-1 pt-0.5 border-t border-[#1E1E1E] font-mono">
            <div className="flex items-center gap-2">
              <span>
                SIZE: <strong className="text-[#00FF66] text-[11px]">{computedQty.toLocaleString()} SH</strong>
              </span>
              <span>
                R:R{" "}
                <strong
                  className={
                    rrRatio == null
                      ? "text-[#7A7A7A]"
                      : rrRatio >= 2
                      ? "text-[#00FF66]"
                      : "text-[#FF9900]"
                  }
                >
                  {rrRatio != null ? `1:${rrRatio.toFixed(1)}` : "—"}
                </strong>
              </span>
            </div>

            <button
              type="button"
              onClick={handlePlotOnChart}
              className="px-1.5 py-0.5 bg-[#0D2B45] hover:bg-[#164670] border border-[#00C8FF] text-[#00C8FF] font-bold text-[9px] flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Crosshair className="w-2.5 h-2.5" />
              <span>[PLOT ON CHART]</span>
            </button>
          </div>

          {!orderPreset.riskMode && (
            <div className="flex items-center justify-between gap-1 pt-0.5">
              <span className="text-[#8C8C8C]">MANUAL SHARES:</span>
              <input
                type="number"
                min={1}
                step={10}
                value={orderPreset.qty}
                onChange={(e) => setOrderPreset({ qty: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                className="w-24 h-5 bg-black border border-[#FF9900] px-1 text-right font-mono text-white font-bold outline-none"
              />
            </div>
          )}
        </div>

        {/* Section 2: Pre-Trade NTS 5-Point Discipline Checklist + Setup Tag */}
        <div className="bg-[#0A0A0A] border border-[#262626] p-1.5 flex flex-col gap-1">
          <div className="flex items-center justify-between gap-1">
            <span className="font-sans font-bold text-[9px] text-[#FF9900] tracking-wider uppercase">
              NTS 5-POINT DISCIPLINE CHECKLIST
            </span>
            <span
              className={`px-1 py-0 border font-mono text-[8.5px] font-bold ${
                checkedCount === 5
                  ? "bg-[#003B18] border-[#00FF66] text-[#00FF66]"
                  : "bg-[#1A1000] border-[#FF9900] text-[#FF9900]"
              }`}
            >
              {checkedCount}/5 {checkedCount === 5 ? "CLEARED" : "PENDING"}
            </span>
          </div>

          <div className="flex flex-col gap-0.5">
            {CHECKLIST_ITEMS.map((label, idx) => {
              const checked = orderPreset.checklist[idx];
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => toggleCheck(idx)}
                  className={`w-full text-left px-1 py-0.5 flex items-center gap-1.5 border ${
                    checked
                      ? "bg-[#041A0B] border-[#00FF66]/40 text-[#00FF66]"
                      : "bg-black border-[#191919] text-[#BFBFBF] hover:text-white"
                  }`}
                >
                  {checked ? (
                    <CheckSquare className="w-3 h-3 text-[#00FF66] shrink-0" />
                  ) : (
                    <Square className="w-3 h-3 text-[#7A7A7A] shrink-0" />
                  )}
                  <span className="truncate text-[9px]">{label}</span>
                </button>
              );
            })}
          </div>

          {/* Setup & Catalyst Metadata for Automated Journal Logging */}
          <div className="grid grid-cols-3 gap-1 pt-0.5">
            <select
              aria-label="NTS Setup Type"
              value={orderPreset.setupType}
              onChange={(e) => setOrderPreset({ setupType: e.target.value as NtsSetupType })}
              className="h-5 bg-black border border-[#262626] px-1 text-[9px] text-[#00C8FF] outline-none"
            >
              {SETUP_TYPES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              aria-label="Catalyst Type"
              value={orderPreset.catalystType}
              onChange={(e) => setOrderPreset({ catalystType: e.target.value })}
              className="h-5 bg-black border border-[#262626] px-1 text-[9px] text-[#FF9900] outline-none"
            >
              {CATALYST_TYPES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              aria-label="Catalyst Quality 1-5"
              value={orderPreset.catalystQuality}
              onChange={(e) =>
                setOrderPreset({ catalystQuality: Number(e.target.value) as 1 | 2 | 3 | 4 | 5 })
              }
              className="h-5 bg-black border border-[#262626] px-1 text-[9px] text-white font-mono outline-none"
            >
              {[5, 4, 3, 2, 1].map((qVal) => (
                <option key={qVal} value={qVal}>
                  CAT Q: {qVal}/5 ★
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Section 3: Order Type & Realistic Ask/Bid Paper Execution */}
        <div className="flex flex-col gap-1">
          <div className="grid grid-cols-3 gap-1">
            {ORDER_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  const patch: Partial<OrderPreset> = { orderType: t };
                  if (t === "LMT" && !orderPreset.limitPrice && askPx) patch.limitPrice = fmtPrice(askPx);
                  if (t === "STP" && !orderPreset.stopPrice && askPx) patch.stopPrice = fmtPrice(askPx);
                  setOrderPreset(patch);
                }}
                className={`py-0.5 border font-mono font-bold text-[9px] ${
                  orderPreset.orderType === t
                    ? "bg-[#FF9900] text-black border-[#FF9900]"
                    : "bg-[#121212] text-[#A3A3A3] border-[#262626]"
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {orderPreset.orderType === "LMT" && (
            <div className="flex items-center justify-between gap-2 bg-[#0A0A0A] border border-[#262626] px-1.5 py-0.5">
              <span className="text-[#00C8FF] font-bold">LIMIT PX</span>
              <input
                type="number"
                step="0.01"
                value={orderPreset.limitPrice}
                onChange={(e) => setOrderPreset({ limitPrice: e.target.value })}
                className="w-24 h-5 bg-black border border-[#262626] px-1 text-right font-mono text-white outline-none"
              />
            </div>
          )}

          {orderPreset.orderType === "STP" && (
            <div className="flex items-center justify-between gap-2 bg-[#0A0A0A] border border-[#262626] px-1.5 py-0.5">
              <span className="text-[#FF9900] font-bold">STOP PX</span>
              <input
                type="number"
                step="0.01"
                value={orderPreset.stopPrice}
                onChange={(e) => setOrderPreset({ stopPrice: e.target.value })}
                className="w-24 h-5 bg-black border border-[#262626] px-1 text-right font-mono text-white outline-none"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => submitOrder("BUY")}
              className="py-1 bg-[#00FF66] hover:bg-[#33FF85] text-black font-mono font-bold text-[10px] border border-[#00FF66] cursor-pointer disabled:opacity-50 whitespace-nowrap truncate px-1"
            >
              BUY ASK {estBuyFill ? fmtPrice(estBuyFill) : ""}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => submitOrder("SELL")}
              className="py-1 bg-[#FF3333] hover:bg-[#FF5555] text-black font-mono font-bold text-[10px] border border-[#FF3333] cursor-pointer disabled:opacity-50 whitespace-nowrap truncate px-1"
            >
              SELL BID {estSellFill ? fmtPrice(estSellFill) : ""}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleFlatten}
              className="py-0.5 bg-[#3B0A0A] hover:bg-[#FF3333] text-[#FF3333] hover:text-black border border-[#FF3333] font-mono font-bold text-[9px] cursor-pointer"
            >
              [FLATTEN 100%]
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleCloseHalf}
              className="py-0.5 bg-[#1A1200] hover:bg-[#FF9900] text-[#FF9900] hover:text-black border border-[#FF9900] font-mono font-bold text-[9px] cursor-pointer"
            >
              [CLOSE 50%]
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default OrderTicket;
