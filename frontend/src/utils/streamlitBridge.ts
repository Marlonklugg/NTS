import { useTradingStore } from "../store/tradingStore";
import {
  ClosedPaperTrade,
  CompactUniverseRow,
  DepthData,
  HaltRow,
  NewsItem,
  PaperFill,
  PaperOrder,
  PaperPosition,
  PortfolioState,
  QuoteData,
  ScannerFilter,
  ScannerRow,
  TradePrint,
} from "../types";

export interface StreamlitRenderArgs {
  activeTicker?: string;
  timeframe?: string;
  marketOverview?: {
    feed?: string;
    connected?: boolean;
    session?: any;
    indices?: any[];
    serverTime?: number;
  };
  scannerData?: {
    rows: ScannerRow[];
    universeCount: number;
    coveredCount: number;
    ts: number;
    filter?: ScannerFilter;
  };
  halts?: HaltRow[];
  activeQuote?: QuoteData | null;
  quotesMap?: Record<string, QuoteData>;
  activeDepth?: DepthData | null;
  recentTrades?: TradePrint[];
  chartCandles?: {
    symbol: string;
    interval: string;
    bars: any[];
  } | null;
  indicators?: any | null;
  levels?: any | null;
  tickerInfo?: any | null;
  news?: NewsItem[];
  tickerNews?: NewsItem[];
  optionChain?: any | null;
  sectorMap?: any | null;
  universeList?: CompactUniverseRow[] | null;
  universeStats?: any | null;
  rpcResult?: {
    reqId: string;
    ok: boolean;
    data?: any;
    error?: string;
  } | null;
}

interface Waiter {
  predicate: (args: StreamlitRenderArgs) => any | undefined;
  resolve: (val: any) => void;
  timer: number;
}

const PAPER_STORAGE_KEY = "nts_streamlit_paper_v1";

class LocalPaperBroker {
  private cashStart = 100_000;
  private realizedPnl = 0;
  private positions: Record<string, PaperPosition> = {};
  private orders: PaperOrder[] = [];
  private fills: PaperFill[] = [];
  private closedTrades: ClosedPaperTrade[] = [];
  private equityCurve: { ts: number; equity: number; realizedPnl: number }[] = [];

  constructor() {
    this.load();
  }

  private load() {
    try {
      const raw = localStorage.getItem(PAPER_STORAGE_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        this.realizedPnl = Number(d.realizedPnl || 0);
        this.positions = d.positions || {};
        this.orders = Array.isArray(d.orders) ? d.orders.slice(0, 100) : [];
        this.fills = Array.isArray(d.fills) ? d.fills.slice(0, 100) : [];
        this.closedTrades = Array.isArray(d.closedTrades) ? d.closedTrades.slice(0, 200) : [];
        this.equityCurve = Array.isArray(d.equityCurve) ? d.equityCurve.slice(-300) : [];
      }
    } catch {}
  }

  private save() {
    try {
      localStorage.setItem(
        PAPER_STORAGE_KEY,
        JSON.stringify({
          realizedPnl: this.realizedPnl,
          positions: this.positions,
          orders: this.orders.slice(0, 100),
          fills: this.fills.slice(0, 100),
          closedTrades: this.closedTrades.slice(0, 200),
          equityCurve: this.equityCurve.slice(-300),
        })
      );
    } catch {}
  }

  private refPrice(symbol: string, side: "BUY" | "SELL", slippage = 0): number | null {
    const q = useTradingStore.getState().quotes[symbol] || {};
    const bid = q.bid && q.bid > 0 ? q.bid : null;
    const ask = q.ask && q.ask > 0 ? q.ask : null;
    const last = q.price ?? q.regularPrice ?? null;
    const slip = Math.max(0, Number(slippage) || 0);
    if (side === "BUY") {
      const base = ask ?? last ?? bid;
      return base && base > 0 ? Math.round((base + slip) * 10000) / 10000 : null;
    }
    const base = bid ?? last ?? ask;
    return base && base > 0 ? Math.round(Math.max(0.0001, base - slip) * 10000) / 10000 : null;
  }

  private applyFill(
    symbol: string,
    side: "BUY" | "SELL",
    qty: number,
    fillPrice: number,
    orderId: string,
    orderType: string,
    stopLoss?: number | null,
    takeProfit?: number | null
  ): PaperFill {
    const signedQty = side === "BUY" ? qty : -qty;
    const pos = this.positions[symbol];
    const nowMs = Date.now();
    let tradePnl = 0;

    if (!pos || pos.qty === 0) {
      this.positions[symbol] = {
        symbol,
        qty: signedQty,
        avgEntry: Math.round(fillPrice * 10000) / 10000,
        last: fillPrice,
        unrealizedPnl: 0,
        unrealizedPct: 0,
        stopLoss: stopLoss ?? null,
        takeProfit: takeProfit ?? null,
        openedAt: nowMs,
      };
    } else {
      const curQty = pos.qty;
      const curAvg = pos.avgEntry;
      if ((curQty > 0 && signedQty > 0) || (curQty < 0 && signedQty < 0)) {
        const newQty = curQty + signedQty;
        const newAvg = (Math.abs(curQty) * curAvg + Math.abs(signedQty) * fillPrice) / Math.abs(newQty);
        pos.qty = newQty;
        pos.avgEntry = Math.round(newAvg * 10000) / 10000;
        if (stopLoss != null) pos.stopLoss = stopLoss;
        if (takeProfit != null) pos.takeProfit = takeProfit;
      } else {
        const closeQty = Math.min(Math.abs(curQty), Math.abs(signedQty));
        tradePnl = curQty > 0 ? (fillPrice - curAvg) * closeQty : (curAvg - fillPrice) * closeQty;
        this.realizedPnl += tradePnl;

        let rMult: number | null = null;
        if (pos.stopLoss != null && Math.abs(curAvg - pos.stopLoss) > 1e-6) {
          const pts = curQty > 0 ? fillPrice - curAvg : curAvg - fillPrice;
          rMult = Math.round((pts / Math.abs(curAvg - pos.stopLoss)) * 100) / 100;
        }

        this.closedTrades.unshift({
          id: Math.random().toString(36).slice(2, 10),
          symbol,
          qty: closeQty,
          sideClosed: curQty > 0 ? "LONG" : "SHORT",
          entryPrice: curAvg,
          stopPrice: pos.stopLoss ?? null,
          targetPrice: pos.takeProfit ?? null,
          exitPrice: Math.round(fillPrice * 10000) / 10000,
          pnl: Math.round(tradePnl * 100) / 100,
          rMultiple: rMult,
          ts: nowMs,
        });

        const remQty = curQty + signedQty;
        if (remQty === 0) {
          delete this.positions[symbol];
        } else if ((curQty > 0 && remQty < 0) || (curQty < 0 && remQty > 0)) {
          this.positions[symbol] = {
            symbol,
            qty: remQty,
            avgEntry: Math.round(fillPrice * 10000) / 10000,
            last: fillPrice,
            unrealizedPnl: 0,
            unrealizedPct: 0,
            stopLoss: stopLoss ?? null,
            takeProfit: takeProfit ?? null,
            openedAt: nowMs,
          };
        } else {
          pos.qty = remQty;
        }
      }
    }

    const fill: PaperFill = {
      id: Math.random().toString(36).slice(2, 10),
      orderId,
      symbol,
      side,
      qty,
      price: Math.round(fillPrice * 10000) / 10000,
      type: orderType,
      realizedPnl: Math.round(tradePnl * 100) / 100,
      ts: nowMs,
    };
    this.fills.unshift(fill);
    const snap = this.snapshot();
    this.equityCurve.push({ ts: nowMs, equity: snap.stats.equity, realizedPnl: snap.stats.realizedPnl });
    this.save();
    return fill;
  }

  onQuotesUpdated() {
    let changed = false;
    const quotes = useTradingStore.getState().quotes;
    for (const o of this.orders) {
      if (o.status !== "WORKING") continue;
      const px = quotes[o.symbol]?.price;
      if (!px || px <= 0) continue;
      let trig = false;
      if (o.type === "LMT" && o.limitPrice) {
        if ((o.side === "BUY" && px <= o.limitPrice) || (o.side === "SELL" && px >= o.limitPrice)) trig = true;
      } else if (o.type === "STP" && o.stopPrice) {
        if ((o.side === "BUY" && px >= o.stopPrice) || (o.side === "SELL" && px <= o.stopPrice)) trig = true;
      }
      if (trig) {
        o.status = "FILLED";
        o.fillPrice = px;
        this.applyFill(o.symbol, o.side, o.qty, px, o.id, o.type);
        changed = true;
      }
    }
    if (changed) this.save();
  }

  placeOrder(body: Record<string, any>) {
    const symbol = String(body.symbol || "").trim().toUpperCase();
    const side = (String(body.side || "BUY").toUpperCase() === "SELL" ? "SELL" : "BUY") as "BUY" | "SELL";
    const qty = Math.max(1, Math.floor(Number(body.qty) || 1));
    const otype = String(body.type || "MKT").toUpperCase();
    const slippage = Number(body.slippage || 0);
    const stopLoss = body.stopLoss != null ? Number(body.stopLoss) : null;
    const takeProfit = body.takeProfit != null ? Number(body.takeProfit) : null;
    const orderId = Math.random().toString(36).slice(2, 10);
    const nowMs = Date.now();

    if (otype === "MKT") {
      const px = this.refPrice(symbol, side, slippage);
      if (!px) throw new Error(`Waiting for live quote on ${symbol}`);
      const fill = this.applyFill(symbol, side, qty, px, orderId, "MKT", stopLoss, takeProfit);
      const order: PaperOrder = {
        id: orderId,
        symbol,
        side,
        qty,
        type: "MKT",
        status: "FILLED",
        fillPrice: fill.price,
        ts: nowMs,
      };
      this.orders.unshift(order);
      this.save();
      return { order, fill, portfolio: this.snapshot() };
    }

    const order: PaperOrder = {
      id: orderId,
      symbol,
      side,
      qty,
      type: otype,
      limitPrice: body.limitPrice ? Number(body.limitPrice) : null,
      stopPrice: body.stopPrice ? Number(body.stopPrice) : null,
      status: "WORKING",
      ts: nowMs,
    };
    this.orders.unshift(order);
    this.save();
    return { order, portfolio: this.snapshot() };
  }

  flatten(symbol?: string | null, slippage = 0) {
    const targets = symbol ? [symbol.toUpperCase()] : Object.keys(this.positions);
    const fills: PaperFill[] = [];
    for (const sym of targets) {
      const pos = this.positions[sym];
      if (!pos || pos.qty === 0) continue;
      const qty = Math.abs(pos.qty);
      const side: "BUY" | "SELL" = pos.qty > 0 ? "SELL" : "BUY";
      const px = this.refPrice(sym, side, slippage) ?? pos.avgEntry;
      const oid = Math.random().toString(36).slice(2, 10);
      const fill = this.applyFill(sym, side, qty, px, oid, "FLATTEN");
      this.orders.unshift({
        id: oid,
        symbol: sym,
        side,
        qty,
        type: "FLATTEN",
        status: "FILLED",
        fillPrice: fill.price,
        ts: Date.now(),
      });
      fills.push(fill);
    }
    this.save();
    return { fills, portfolio: this.snapshot() };
  }

  closeHalf(symbol: string, slippage = 0) {
    const sym = symbol.toUpperCase();
    const pos = this.positions[sym];
    if (!pos || pos.qty === 0) return { fills: [], portfolio: this.snapshot() };
    const halfQty = Math.max(1, Math.floor(Math.abs(pos.qty) / 2));
    const side: "BUY" | "SELL" = pos.qty > 0 ? "SELL" : "BUY";
    const px = this.refPrice(sym, side, slippage) ?? pos.avgEntry;
    const oid = Math.random().toString(36).slice(2, 10);
    const fill = this.applyFill(sym, side, halfQty, px, oid, "CLOSE_50");
    this.orders.unshift({
      id: oid,
      symbol: sym,
      side,
      qty: halfQty,
      type: "CLOSE_50",
      status: "FILLED",
      fillPrice: fill.price,
      ts: Date.now(),
    });
    this.save();
    return { fills: [fill], portfolio: this.snapshot() };
  }

  cancelAll() {
    for (const o of this.orders) {
      if (o.status === "WORKING") o.status = "CANCELLED";
    }
    this.save();
    return { portfolio: this.snapshot() };
  }

  snapshot(): PortfolioState {
    const quotes = useTradingStore.getState().quotes;
    const posList: PaperPosition[] = [];
    let unrealizedTotal = 0;

    for (const [sym, pos] of Object.entries(this.positions)) {
      if (!pos || pos.qty === 0) continue;
      const last = quotes[sym]?.price ?? quotes[sym]?.regularPrice ?? pos.avgEntry;
      const unrl = (last - pos.avgEntry) * pos.qty;
      const cost = pos.avgEntry * Math.abs(pos.qty);
      const unrlPct = cost > 0 ? (unrl / cost) * 100 : 0;
      unrealizedTotal += unrl;
      posList.push({
        ...pos,
        last: Math.round(last * 10000) / 10000,
        unrealizedPnl: Math.round(unrl * 100) / 100,
        unrealizedPct: Math.round(unrlPct * 100) / 100,
      });
    }

    const wins = this.closedTrades.filter((t) => t.pnl > 0);
    const losses = this.closedTrades.filter((t) => t.pnl < 0);
    const grossWin = wins.reduce((s, t) => s + t.pnl, 0);
    const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
    const winRate = this.closedTrades.length > 0 ? (wins.length / this.closedTrades.length) * 100 : 0;
    const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? 99.9 : 0;

    return {
      paper: true,
      positions: posList,
      orders: this.orders.slice(0, 100),
      fills: this.fills.slice(0, 100),
      closedTrades: this.closedTrades.slice(0, 200),
      equityCurve: this.equityCurve,
      stats: {
        realizedPnl: Math.round(this.realizedPnl * 100) / 100,
        unrealizedPnl: Math.round(unrealizedTotal * 100) / 100,
        totalPnl: Math.round((this.realizedPnl + unrealizedTotal) * 100) / 100,
        equity: Math.round((this.cashStart + this.realizedPnl + unrealizedTotal) * 100) / 100,
        winRate: Math.round(winRate * 10) / 10,
        profitFactor: Math.round(profitFactor * 100) / 100,
        tradeCount: this.closedTrades.length,
      },
    };
  }
}

class StreamlitBridgeManager {
  private initialized = false;
  private hasReceivedRender = false;
  private latestArgs: StreamlitRenderArgs = {};
  private currentTimeframe = "1m";
  private lastSentSig = "";
  private waiters = new Set<Waiter>();
  private rpcQueue: { reqId: string; method: string; path: string; body?: any }[] = [];
  private rpcInFlight = false;
  public paperBroker = new LocalPaperBroker();

  isEmbedded(): boolean {
    if (this.hasReceivedRender) return true;
    if (typeof window === "undefined") return false;
    if (window.parent === window) return false;
    const search = window.location.search || "";
    const pathname = window.location.pathname || "";
    const host = window.location.hostname || "";
    return (
      search.includes("streamlitUrl=") ||
      pathname.includes("/component/") ||
      host.includes("streamlit")
    );
  }

  init() {
    if (this.initialized || typeof window === "undefined") return;
    this.initialized = true;

    window.addEventListener("message", (event: MessageEvent) => {
      const data = event.data;
      if (!data || data.type !== "streamlit:render") return;
      this.hasReceivedRender = true;
      this.onRender((data.args || {}) as StreamlitRenderArgs);
    });

    const syncFrameHeight = () => {
      if (window.parent && window.parent !== window) {
        const h = Math.max(window.innerHeight || 0, window.screen?.availHeight || 900);
        window.parent.postMessage(
          { isStreamlitMessage: true, type: "streamlit:setFrameHeight", height: h },
          "*"
        );
      }
    };

    window.addEventListener("resize", syncFrameHeight);

    if (window.parent && window.parent !== window) {
      // Streamlit Custom Component v1 handshake
      window.parent.postMessage(
        { isStreamlitMessage: true, type: "streamlit:componentReady", apiVersion: 1 },
        "*"
      );
      syncFrameHeight();
    }

    // Subscribe to user changes in activeSymbol and scannerFilter so Python stays synced
    let prevSymbol = useTradingStore.getState().activeSymbol;
    let prevFilterStr = JSON.stringify(useTradingStore.getState().scannerFilter);

    useTradingStore.subscribe((state) => {
      if (!this.isEmbedded()) return;
      const symChanged = state.activeSymbol !== prevSymbol;
      const fltStr = JSON.stringify(state.scannerFilter);
      const fltChanged = fltStr !== prevFilterStr;

      if (symChanged) {
        prevSymbol = state.activeSymbol;
        this.sendComponentValue("set_ticker", {
          ticker: state.activeSymbol,
          timeframe: this.currentTimeframe,
          filters: state.scannerFilter,
        });
      } else if (fltChanged) {
        prevFilterStr = fltStr;
        this.sendComponentValue("set_scanner", {
          ticker: state.activeSymbol,
          timeframe: this.currentTimeframe,
          filters: state.scannerFilter,
        });
      }
    });
  }

  sendComponentValue(
    action: string,
    payload: {
      ticker?: string;
      timeframe?: string;
      filters?: ScannerFilter;
      rpc?: { reqId: string; method: string; path: string; body?: any };
    } = {}
  ) {
    if (typeof window === "undefined" || !window.parent || window.parent === window) return;
    const store = useTradingStore.getState();
    const ticker = (payload.ticker || store.activeSymbol || "TSLA").toUpperCase();
    const timeframe = payload.timeframe || this.currentTimeframe || "1m";
    const filters = payload.filters || store.scannerFilter;
    const hasUniverse = store.universe.length > 100;

    const sig = JSON.stringify({
      action,
      ticker,
      timeframe,
      filters,
      reqId: payload.rpc?.reqId || null,
    });
    if (action !== "refresh" && action !== "rpc" && sig === this.lastSentSig) {
      return;
    }
    this.lastSentSig = sig;

    window.parent.postMessage(
      {
        isStreamlitMessage: true,
        type: "streamlit:setComponentValue",
        value: {
          action,
          ticker,
          timeframe,
          filters,
          hasUniverse,
          rpc: payload.rpc || null,
          ts: Date.now(),
        },
      },
      "*"
    );
  }

  private onRender(args: StreamlitRenderArgs) {
    this.latestArgs = {
      ...this.latestArgs,
      ...args,
      quotesMap: { ...(this.latestArgs.quotesMap || {}), ...(args.quotesMap || {}) },
    };

    const store = useTradingStore.getState();

    // 1. Hydrate full Nasdaq universe list when provided
    if (Array.isArray(args.universeList) && args.universeList.length > 0 && store.universe.length === 0) {
      store.setUniverse(args.universeList, args.universeStats || undefined);
    } else if (args.universeStats && !store.universeStats) {
      store.setUniverse(store.universe, args.universeStats);
    }

    // 2. Collect live quote ticks
    const ticks: QuoteData[] = [];
    if (args.quotesMap) {
      for (const q of Object.values(args.quotesMap)) {
        if (q && q.symbol) ticks.push(q);
      }
    }
    if (args.activeQuote && args.activeQuote.symbol) {
      ticks.push(args.activeQuote);
      if (this.latestArgs.quotesMap) {
        this.latestArgs.quotesMap[args.activeQuote.symbol] = args.activeQuote;
      }
    }

    // 3. Push live batch into Zustand store (updates Chart, Scanner, L2, T&S, Halts, News, Session, Blotter)
    this.paperBroker.onQuotesUpdated();
    store.setWsOpen(true);
    store.setWsWaking(false);

    store.applyWsBatch({
      ticks: ticks.length > 0 ? ticks : undefined,
      depths: args.activeDepth ? [args.activeDepth] : undefined,
      trades: Array.isArray(args.recentTrades) && args.recentTrades.length > 0 ? args.recentTrades : undefined,
      scanner: args.scannerData || undefined,
      halts: Array.isArray(args.halts) ? args.halts : undefined,
      news: Array.isArray(args.news) && args.news.length > 0 ? args.news : undefined,
      portfolio: this.paperBroker.snapshot(),
      status: {
        feed: args.marketOverview?.feed || "yahoo",
        connected: true,
        wsOpen: true,
        waking: false,
        session: args.marketOverview?.session || store.wsStatus.session,
        lastTickAgeMs: 0,
      },
    });

    // 4. Resolve any pending async API/RPC waiters
    for (const w of Array.from(this.waiters)) {
      const matched = w.predicate(this.latestArgs);
      if (matched !== undefined) {
        window.clearTimeout(w.timer);
        this.waiters.delete(w);
        w.resolve(matched);
      }
    }

    // 5. Pump next queued RPC request if one just completed
    if (args.rpcResult) {
      this.rpcInFlight = false;
      this.pumpRpcQueue();
    }
  }

  private waitFor<T>(predicate: (args: StreamlitRenderArgs) => T | undefined, timeoutMs = 9000, fallback?: T): Promise<T> {
    const immediate = predicate(this.latestArgs);
    if (immediate !== undefined) return Promise.resolve(immediate);

    return new Promise<T>((resolve) => {
      const waiter: Waiter = {
        predicate,
        resolve,
        timer: window.setTimeout(() => {
          this.waiters.delete(waiter);
          resolve((predicate(this.latestArgs) ?? fallback) as T);
        }, timeoutMs),
      };
      this.waiters.add(waiter);
    });
  }

  private pumpRpcQueue() {
    if (this.rpcInFlight || this.rpcQueue.length === 0) return;
    const next = this.rpcQueue.shift()!;
    this.rpcInFlight = true;
    this.sendComponentValue("rpc", { rpc: next });
  }

  private requestRpc<T>(method: string, path: string, body?: any): Promise<T> {
    const reqId = `rpc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const promise = this.waitFor<T>(
      (args) => {
        if (args.rpcResult && args.rpcResult.reqId === reqId) {
          return (args.rpcResult.data ?? {}) as T;
        }
        return undefined;
      },
      12000,
      {} as T
    );
    this.rpcQueue.push({ reqId, method, path, body });
    this.pumpRpcQueue();
    return promise;
  }

  async apiGet<T = any>(path: string): Promise<T> {
    const url = new URL(path, "http://nts.local");
    const p = url.pathname;
    const qs = url.searchParams;
    const store = useTradingStore.getState();

    if (p === "/api/health") {
      return {
        ok: true,
        feed: "yahoo",
        feedConnected: true,
        universeTotal: store.universe.length,
        session: this.latestArgs.marketOverview?.session || null,
      } as T;
    }

    if (p === "/api/session") {
      return this.waitFor<T>(
        (a) => (a.marketOverview?.session ? (a.marketOverview.session as T) : undefined),
        5000,
        (store.wsStatus.session || {}) as T
      );
    }

    if (p === "/api/universe/all") {
      if (store.universe.length > 0) {
        return { symbols: store.universe, total: store.universe.length } as T;
      }
      return this.waitFor<T>(
        (a) =>
          Array.isArray(a.universeList)
            ? ({ symbols: a.universeList, total: a.universeList.length } as T)
            : undefined,
        8000,
        { symbols: [], total: 0 } as T
      );
    }

    if (p === "/api/universe/stats") {
      return (this.latestArgs.universeStats ||
        store.universeStats || { total: store.universe.length, non_etf: 0, etf: 0, tiers: {} }) as T;
    }

    if (p === "/api/universe/search") {
      const q = (qs.get("q") || "").trim().toUpperCase();
      const limit = Number(qs.get("limit") || 20);
      const rows = store.universe
        .filter(([sym, name]) => !q || sym.includes(q) || name.toUpperCase().includes(q))
        .slice(0, limit)
        .map(([symbol, name, tier, etf]) => ({ symbol, name, tier, etf: Boolean(etf) }));
      return { results: rows, took_ms: 0.2 } as T;
    }

    if (p.startsWith("/api/quote/")) {
      const sym = decodeURIComponent(p.slice("/api/quote/".length)).trim().toUpperCase();
      const existing = this.latestArgs.quotesMap?.[sym] || store.quotes[sym];
      if (existing && existing.price != null) return existing as T;
      return this.requestRpc<T>("GET", path);
    }

    if (p === "/api/quotes") {
      const syms = (qs.get("symbols") || "")
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      const out: Record<string, QuoteData> = {};
      const missing: string[] = [];
      for (const s of syms) {
        const q = this.latestArgs.quotesMap?.[s] || store.quotes[s];
        if (q && q.price != null) out[s] = q;
        else missing.push(s);
      }
      if (missing.length === 0) return { quotes: out } as T;
      return this.requestRpc<T>("GET", path);
    }

    if (p.startsWith("/api/history/")) {
      const sym = decodeURIComponent(p.slice("/api/history/".length)).trim().toUpperCase();
      const interval = qs.get("interval") || "1m";
      this.currentTimeframe = interval;

      const cur = this.latestArgs.chartCandles;
      if (cur && cur.symbol === sym && cur.interval === interval) {
        return cur as T;
      }

      this.sendComponentValue("set_chart", { ticker: sym, timeframe: interval });
      return this.waitFor<T>(
        (a) =>
          a.chartCandles && a.chartCandles.symbol === sym && a.chartCandles.interval === interval
            ? (a.chartCandles as T)
            : undefined,
        9000,
        { symbol: sym, interval, bars: [] } as T
      );
    }

    if (p.startsWith("/api/indicators/")) {
      const sym = decodeURIComponent(p.slice("/api/indicators/".length)).trim().toUpperCase();
      const interval = qs.get("interval") || "1m";
      const cur = this.latestArgs.chartCandles;
      if (cur && cur.symbol === sym && cur.interval === interval && this.latestArgs.indicators) {
        return this.latestArgs.indicators as T;
      }
      return this.waitFor<T>(
        (a) =>
          a.chartCandles &&
          a.chartCandles.symbol === sym &&
          a.chartCandles.interval === interval &&
          a.indicators
            ? (a.indicators as T)
            : undefined,
        9000,
        null as T
      );
    }

    if (p.startsWith("/api/levels/")) {
      const sym = decodeURIComponent(p.slice("/api/levels/".length)).trim().toUpperCase();
      if (this.latestArgs.activeTicker === sym && this.latestArgs.levels) {
        return this.latestArgs.levels as T;
      }
      return this.waitFor<T>(
        (a) => (a.activeTicker === sym && a.levels ? (a.levels as T) : undefined),
        9000,
        null as T
      );
    }

    if (p.startsWith("/api/ticks/")) {
      const sym = decodeURIComponent(p.slice("/api/ticks/".length)).trim().toUpperCase();
      return { symbol: sym, trades: store.trades[sym] || [] } as T;
    }

    if (p === "/api/scanner") {
      const reqFilter: ScannerFilter = {
        tier: (qs.get("tier") as ScannerFilter["tier"]) || store.scannerFilter.tier,
        price: (qs.get("price") as ScannerFilter["price"]) || store.scannerFilter.price,
        chg: (qs.get("chg") as ScannerFilter["chg"]) || store.scannerFilter.chg,
        rvol: (qs.get("rvol") as ScannerFilter["rvol"]) || store.scannerFilter.rvol,
        floatMax: (qs.get("floatMax") as ScannerFilter["floatMax"]) || store.scannerFilter.floatMax,
        sort: (qs.get("sort") as ScannerFilter["sort"]) || store.scannerFilter.sort,
      };
      const cur = this.latestArgs.scannerData;
      if (
        cur &&
        cur.filter &&
        cur.filter.tier === reqFilter.tier &&
        cur.filter.price === reqFilter.price &&
        cur.filter.chg === reqFilter.chg &&
        cur.filter.rvol === reqFilter.rvol &&
        cur.filter.floatMax === reqFilter.floatMax &&
        cur.filter.sort === reqFilter.sort
      ) {
        return cur as T;
      }
      this.sendComponentValue("set_scanner", { filters: reqFilter });
      return this.waitFor<T>(
        (a) => (a.scannerData ? (a.scannerData as T) : undefined),
        8000,
        (cur || { rows: [], universeCount: 0, coveredCount: 0, ts: Date.now() }) as T
      );
    }

    if (p === "/api/halts") {
      return { rows: this.latestArgs.halts || store.halts || [] } as T;
    }

    if (p === "/api/news/top") {
      return { items: this.latestArgs.news || store.news || [] } as T;
    }

    if (p === "/api/news") {
      const syms = (qs.get("symbols") || "").trim().toUpperCase();
      if (syms === this.latestArgs.activeTicker && Array.isArray(this.latestArgs.tickerNews)) {
        return { items: this.latestArgs.tickerNews } as T;
      }
      if (syms && syms !== this.latestArgs.activeTicker) {
        return this.requestRpc<T>("GET", path);
      }
      return {
        items:
          this.latestArgs.tickerNews ||
          (this.latestArgs.news || []).filter((n) => !syms || n.symbol === syms),
      } as T;
    }

    if (p.startsWith("/api/fundamentals/")) {
      const sym = decodeURIComponent(p.slice("/api/fundamentals/".length)).trim().toUpperCase();
      if (this.latestArgs.tickerInfo && this.latestArgs.tickerInfo.symbol === sym) {
        return this.latestArgs.tickerInfo as T;
      }
      if (sym === (store.activeSymbol || "").toUpperCase()) {
        this.sendComponentValue("set_ticker", { ticker: sym });
        return this.waitFor<T>(
          (a) => (a.tickerInfo && a.tickerInfo.symbol === sym ? (a.tickerInfo as T) : undefined),
          9000,
          { symbol: sym } as T
        );
      }
      return this.requestRpc<T>("GET", path);
    }

    if (p.startsWith("/api/options/") && !p.endsWith("/surface")) {
      const sym = decodeURIComponent(p.slice("/api/options/".length)).trim().toUpperCase();
      const expiry = qs.get("expiry");
      if (
        !expiry &&
        this.latestArgs.optionChain &&
        this.latestArgs.optionChain.symbol === sym
      ) {
        return this.latestArgs.optionChain as T;
      }
      return this.requestRpc<T>("GET", path);
    }

    if (p === "/api/indices" && this.latestArgs.marketOverview?.indices) {
      return { indices: this.latestArgs.marketOverview.indices } as T;
    }

    if (p === "/api/imap" && this.latestArgs.sectorMap?.themes?.length) {
      return this.latestArgs.sectorMap as T;
    }

    if (p === "/api/portfolio") {
      return this.paperBroker.snapshot() as T;
    }

    // All remaining analytical endpoints (FA, ERN, ANR, HDS, DVD, RV, COMP, IMAP, EQS, SPLC, MACRO, MOVERS, OVME)
    return this.requestRpc<T>("GET", path);
  }

  async apiPost<T = any>(path: string, body: Record<string, any> = {}): Promise<T> {
    const url = new URL(path, "http://nts.local");
    const p = url.pathname;
    const store = useTradingStore.getState();

    if (p === "/api/orders") {
      const res = this.paperBroker.placeOrder(body);
      store.applyWsBatch({ portfolio: res.portfolio });
      return res as T;
    }
    if (p === "/api/flatten") {
      const res = this.paperBroker.flatten(body.symbol, Number(body.slippage || 0));
      store.applyWsBatch({ portfolio: res.portfolio });
      return res as T;
    }
    if (p === "/api/close_half") {
      const res = this.paperBroker.closeHalf(String(body.symbol || ""), Number(body.slippage || 0));
      store.applyWsBatch({ portfolio: res.portfolio });
      return res as T;
    }
    if (p === "/api/cancel_all") {
      const res = this.paperBroker.cancelAll();
      store.applyWsBatch({ portfolio: res.portfolio });
      return res as T;
    }

    return this.requestRpc<T>("POST", path, body);
  }

  async apiDelete<T = any>(path: string): Promise<T> {
    return this.requestRpc<T>("DELETE", path);
  }
}

export const streamlitBridge = new StreamlitBridgeManager();

export function initStreamlitBridge() {
  streamlitBridge.init();
}
