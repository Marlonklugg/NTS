import { useEffect } from "react";
import { apiPost } from "../lib/api";
import { useTradingStore } from "../store/tradingStore";

export function useHotkeys(isPopout = false) {
  useEffect(() => {
    const onKeyDown = async (e: KeyboardEvent) => {
      const store = useTradingStore.getState();
      if (!store.authenticated) return;

      // F1 / F2 monitor zoom (unless popout)
      if (!isPopout && (e.key === "F1" || e.key === "F2")) {
        e.preventDefault();
        const mon = Number(e.key.slice(1)) as 1 | 2;
        store.setZoomedMonitor(store.zoomedMonitor === mon ? null : mon);
        return;
      }

      // Alt+D (or legacy Alt+Q) -> restore 50/50 2-Monitor Dual View
      if (!isPopout && e.altKey && (e.code === "KeyD" || e.code === "KeyQ")) {
        e.preventDefault();
        store.setMaximizedWidget(null);
        store.setZoomedMonitor(null);
        store.setSplitRatio(50);
        return;
      }

      // Escape -> exit maximized panel first, or close modals / clear command
      if (e.key === "Escape") {
        if (store.workspaceModalOpen) {
          store.setWorkspaceModalOpen(false);
          return;
        }
        if (store.askbOpen) {
          store.setAskbOpen(false);
          return;
        }
        if (store.maximizedWidgetId) {
          store.setMaximizedWidget(null);
          return;
        }
        if (store.zoomedMonitor) {
          store.setZoomedMonitor(null);
          return;
        }
        store.setCommandDraft("");
        return;
      }

      // Ignore Shift scalp hotkeys when focused in input/textarea/select
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) {
        return;
      }

      if (!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;

      const sym = store.activeSymbol;
      const qty = store.orderPreset.qty;
      const slippage = store.orderPreset.slippage || 0;
      const slVal = store.orderPreset.stopLoss ? parseFloat(store.orderPreset.stopLoss) : null;
      const tpVal = store.orderPreset.takeProfit ? parseFloat(store.orderPreset.takeProfit) : null;
      const code = e.code;

      if (code === "KeyB") {
        e.preventDefault();
        try {
          const res = await apiPost("/api/orders", {
            symbol: sym,
            side: "BUY",
            qty,
            type: "MKT",
            slippage,
            stopLoss: slVal && !Number.isNaN(slVal) ? slVal : null,
            takeProfit: tpVal && !Number.isNaN(tpVal) ? tpVal : null,
          });
          store.applyWsBatch({ portfolio: res.portfolio });
          store.pushToast(`PAPER BUY ${qty} ${sym} @ $${res.fill?.price ?? "ASK"}`, "green");
        } catch (err: any) {
          store.pushToast(`BUY ERROR: ${err.message}`, "red");
        }
      } else if (code === "KeyS") {
        e.preventDefault();
        try {
          const res = await apiPost("/api/orders", {
            symbol: sym,
            side: "SELL",
            qty,
            type: "MKT",
            slippage,
            stopLoss: slVal && !Number.isNaN(slVal) ? slVal : null,
            takeProfit: tpVal && !Number.isNaN(tpVal) ? tpVal : null,
          });
          store.applyWsBatch({ portfolio: res.portfolio });
          store.pushToast(`PAPER SELL ${qty} ${sym} @ $${res.fill?.price ?? "BID"}`, "red");
        } catch (err: any) {
          store.pushToast(`SELL ERROR: ${err.message}`, "red");
        }
      } else if (code === "KeyF") {
        e.preventDefault();
        try {
          const res = await apiPost("/api/flatten", { symbol: sym, slippage });
          store.applyWsBatch({ portfolio: res.portfolio });
          store.pushToast(`FLATTENED ${sym}`, "amber");
        } catch (err: any) {
          store.pushToast(`FLATTEN ERROR: ${err.message}`, "red");
        }
      } else if (code === "KeyH") {
        e.preventDefault();
        try {
          const res = await apiPost("/api/close_half", { symbol: sym, slippage });
          store.applyWsBatch({ portfolio: res.portfolio });
          store.pushToast(`CLOSED 50% ${sym}`, "cyan");
        } catch (err: any) {
          store.pushToast(`CLOSE 50% ERROR: ${err.message}`, "red");
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isPopout]);
}
