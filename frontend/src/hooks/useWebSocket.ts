import { useEffect, useRef } from "react";
import { apiGet, WS_BASE_URL } from "../lib/api";
import { useTradingStore } from "../store/tradingStore";
import { DepthData, QuoteData, ScannerFilter, TradePrint } from "../types";
import { streamlitBridge } from "../utils/streamlitBridge";

// Singleton WS manager per browser window
class WsHubClient {
  private ws: WebSocket | null = null;
  private refCounts = new Map<string, number>();
  private reconnectDelay = 1200;
  private reconnectTimer: number | null = null;
  private flushTimer: number | null = null;
  private closed = false;

  // Buffers flushed every 100ms
  private bufTicks = new Map<string, QuoteData>();
  private bufTrades: TradePrint[] = [];
  private bufDepths = new Map<string, DepthData>();
  private bufScanner: any = null;
  private bufHalts: any = null;
  private bufNews: any[] = [];
  private bufPortfolio: any = null;
  private bufStatus: any = null;

  connect() {
    if (streamlitBridge.isEmbedded()) {
      const store = useTradingStore.getState();
      store.setWsOpen(true);
      store.setWsWaking(false);
      return;
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.closed = false;
    useTradingStore.getState().setWsWaking(true);

    let ws: WebSocket;
    try {
      ws = new WebSocket(WS_BASE_URL);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectDelay = 1200;
      const store = useTradingStore.getState();
      store.setWsOpen(true);
      store.setWsWaking(false);
      const syms = Array.from(this.refCounts.keys());
      if (syms.length > 0) {
        ws.send(JSON.stringify({ action: "subscribe", symbols: syms }));
      }
      const flt = store.scannerFilter;
      ws.send(JSON.stringify({ action: "scanner_filter", ...flt }));
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        const mt = msg.type;
        if (mt === "tick") {
          this.bufTicks.set(msg.symbol, msg);
        } else if (mt === "trades" && Array.isArray(msg.items)) {
          this.bufTrades.push(...msg.items);
        } else if (mt === "depth") {
          this.bufDepths.set(msg.symbol, msg);
        } else if (mt === "scanner_update") {
          this.bufScanner = msg;
        } else if (mt === "halts") {
          this.bufHalts = msg.rows || [];
        } else if (mt === "news" && Array.isArray(msg.items)) {
          this.bufNews.push(...msg.items);
        } else if (mt === "portfolio") {
          this.bufPortfolio = msg;
        } else if (mt === "hello" || mt === "status") {
          this.bufStatus = {
            feed: msg.feed,
            connected: msg.connected,
            waking: false,
            session: msg.session,
            lastTickAgeMs: msg.lastTickAgeMs ?? null,
            replay: msg.replay ?? { active: false, symbol: null },
          };
        }
      } catch {}
    };

    ws.onclose = () => {
      const store = useTradingStore.getState();
      store.setWsOpen(false);
      if (!this.closed) {
        store.setWsWaking(true);
        this.scheduleReconnect();
      }
    };

    ws.onerror = () => {
      // onclose handles reconnect
    };

    if (this.flushTimer === null) {
      this.flushTimer = window.setInterval(() => this.flush(), 100);
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
    }
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.reconnectDelay = Math.min(12000, Math.round(this.reconnectDelay * 1.5));
      if (!this.closed) {
        this.connect();
      }
    }, this.reconnectDelay);
  }

  disconnect() {
    this.closed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.flushTimer !== null) {
      window.clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
    const store = useTradingStore.getState();
    store.setWsOpen(false);
    store.setWsWaking(false);
  }

  private flush() {
    if (
      this.bufTicks.size === 0 &&
      this.bufTrades.length === 0 &&
      this.bufDepths.size === 0 &&
      !this.bufScanner &&
      !this.bufHalts &&
      this.bufNews.length === 0 &&
      !this.bufPortfolio &&
      !this.bufStatus
    ) {
      return;
    }

    const batch = {
      ticks: this.bufTicks.size > 0 ? Array.from(this.bufTicks.values()) : undefined,
      trades: this.bufTrades.length > 0 ? this.bufTrades.splice(0) : undefined,
      depths: this.bufDepths.size > 0 ? Array.from(this.bufDepths.values()) : undefined,
      scanner: this.bufScanner || undefined,
      halts: this.bufHalts || undefined,
      news: this.bufNews.length > 0 ? this.bufNews.splice(0) : undefined,
      portfolio: this.bufPortfolio || undefined,
      status: this.bufStatus || undefined,
    };

    this.bufTicks.clear();
    this.bufDepths.clear();
    this.bufScanner = null;
    this.bufHalts = null;
    this.bufPortfolio = null;
    this.bufStatus = null;

    useTradingStore.getState().applyWsBatch(batch);
  }

  subscribe(symbols: string[]) {
    const added: string[] = [];
    for (const raw of symbols) {
      const sym = raw.trim().toUpperCase();
      if (!sym) continue;
      const prev = this.refCounts.get(sym) || 0;
      this.refCounts.set(sym, prev + 1);
      if (prev === 0) added.push(sym);
    }
    if (added.length > 0 && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ action: "subscribe", symbols: added }));
    }
  }

  unsubscribe(symbols: string[]) {
    const removed: string[] = [];
    for (const raw of symbols) {
      const sym = raw.trim().toUpperCase();
      const prev = this.refCounts.get(sym) || 0;
      if (prev <= 1) {
        this.refCounts.delete(sym);
        if (prev === 1) removed.push(sym);
      } else {
        this.refCounts.set(sym, prev - 1);
      }
    }
    if (removed.length > 0 && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ action: "unsubscribe", symbols: removed }));
    }
  }

  sendScannerFilter(flt: ScannerFilter) {
    if (streamlitBridge.isEmbedded()) {
      streamlitBridge.sendComponentValue("set_scanner", { filters: flt });
      return;
    }
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ action: "scanner_filter", ...flt }));
    }
  }
}

export const wsHub = new WsHubClient();

export function useWsInit() {
  const activeSymbol = useTradingStore((s) => s.activeSymbol);
  const scannerFilter = useTradingStore((s) => s.scannerFilter);
  const prevSym = useRef<string | null>(null);

  useEffect(() => {
    wsHub.connect();
    // Bootstrap universe + initial REST snapshots
    apiGet("/api/universe/all")
      .then((res) => {
        apiGet("/api/universe/stats")
          .then((stats) => useTradingStore.getState().setUniverse(res.symbols || [], stats))
          .catch(() => useTradingStore.getState().setUniverse(res.symbols || []));
      })
      .catch(() => {});

    apiGet("/api/halts")
      .then((res) => useTradingStore.getState().applyWsBatch({ halts: res.rows || [] }))
      .catch(() => {});
    apiGet("/api/news/top")
      .then((res) => useTradingStore.getState().applyWsBatch({ news: res.items || [] }))
      .catch(() => {});
    apiGet("/api/portfolio")
      .then((res) => useTradingStore.getState().applyWsBatch({ portfolio: res }))
      .catch(() => {});

    return () => {
      wsHub.disconnect();
    };
  }, []);

  useEffect(() => {
    if (prevSym.current && prevSym.current !== activeSymbol) {
      wsHub.unsubscribe([prevSym.current]);
    }
    wsHub.subscribe([activeSymbol, "QQQ", "TQQQ", "SQQQ", "NVDA", "TSLA"]);
    prevSym.current = activeSymbol;
    apiGet(`/api/quote/${encodeURIComponent(activeSymbol)}`)
      .then((q) => useTradingStore.getState().applyWsBatch({ ticks: [q] }))
      .catch(() => {});
  }, [activeSymbol]);

  useEffect(() => {
    wsHub.sendScannerFilter(scannerFilter);
  }, [scannerFilter]);
}

export function useSymbolSubscription(symbols: string[]) {
  const key = symbols.join(",");
  useEffect(() => {
    if (!key) return;
    const list = key.split(",").filter(Boolean);
    wsHub.subscribe(list);
    return () => wsHub.unsubscribe(list);
  }, [key]);
}
