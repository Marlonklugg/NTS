export interface QuoteData {
  symbol: string;
  shortName?: string | null;
  longName?: string | null;
  price?: number | null;
  change?: number | null;
  changePercent?: number | null;
  regularPrice?: number | null;
  preMarketPrice?: number | null;
  preMarketChangePercent?: number | null;
  postMarketPrice?: number | null;
  postMarketChangePercent?: number | null;
  volume?: number | null;
  dayHigh?: number | null;
  dayLow?: number | null;
  open?: number | null;
  prevClose?: number | null;
  avgVol10d?: number | null;
  avgVol3m?: number | null;
  marketCap?: number | null;
  sharesOutstanding?: number | null;
  floatShares?: number | null;
  bid?: number | null;
  ask?: number | null;
  bidSize?: number | null;
  askSize?: number | null;
  fiftyTwoWeekHigh?: number | null;
  fiftyTwoWeekLow?: number | null;
  fiftyTwoWeekChangePercent?: number | null;
  trailingPE?: number | null;
  forwardPE?: number | null;
  rvol?: number | null;
  chg5m?: number | null;
  marketState?: string | null;
  tier?: string | null;
  etf?: boolean;
  ts?: number;
  source?: string;
}

export interface TradePrint {
  symbol: string;
  price: number;
  size: number;
  ts: number;
  side: "buy" | "sell" | "mid";
  exchange: string;
  block: boolean;
  derived?: boolean;
  source?: string;
}

export interface DepthLevel {
  price: number;
  size: number;
  venue: string;
}

export interface DepthData {
  symbol: string;
  bids: DepthLevel[];
  asks: DepthLevel[];
  imbalance: number;
  modeled: boolean;
  ts: number;
}

export interface ScannerFilter {
  tier: "all" | "nts" | "micro" | "small" | "large";
  price: "all" | "1-15" | "0.5-5" | "5-20" | "20+";
  chg: "all" | "20" | "10" | "5";
  rvol: "all" | "5" | "2";
  floatMax: "all" | "10m" | "20m" | "50m";
  sort: "chg" | "chg5m" | "rvol" | "dollarvol" | "lowfloat";
}

export interface ScannerRow {
  symbol: string;
  name: string;
  price: number;
  changePercent: number | null;
  preMarketChangePercent?: number | null;
  chg5m: number | null;
  volume: number;
  rvol: number | null;
  floatShares: number | null;
  floatFallback?: boolean;
  floatBadge?: string | null;
  marketCap: number | null;
  tier: string;
  etf: boolean;
  dollarVol: number;
}

export interface HaltRow {
  haltDate: string;
  haltTime: string;
  symbol: string;
  name: string;
  market: string;
  reasonCode: string;
  pauseThresholdPrice: string;
  resumptionDate: string;
  resumptionQuoteTime: string;
  resumptionTradeTime: string;
}

export interface NewsItem {
  id: string;
  symbol: string;
  title: string;
  source: string;
  url?: string | null;
  pubDate: string;
  ts: number;
  tags: string[];
}

export interface PaperPosition {
  symbol: string;
  qty: number;
  avgEntry: number;
  last: number;
  unrealizedPnl: number;
  unrealizedPct: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  openedAt?: number;
}

export interface PaperOrder {
  id: string;
  symbol: string;
  side: "BUY" | "SELL";
  qty: number;
  type: string;
  limitPrice?: number | null;
  stopPrice?: number | null;
  status: string;
  fillPrice?: number | null;
  closedMarket?: boolean;
  ts: number;
}

export interface PaperFill {
  id: string;
  orderId: string;
  symbol: string;
  side: "BUY" | "SELL";
  qty: number;
  price: number;
  type: string;
  realizedPnl: number;
  closedMarket?: boolean;
  ts: number;
}

export interface ClosedPaperTrade {
  id: string;
  symbol: string;
  qty: number;
  sideClosed: "LONG" | "SHORT";
  entryPrice: number;
  stopPrice?: number | null;
  targetPrice?: number | null;
  exitPrice: number;
  pnl: number;
  rMultiple?: number | null;
  ts: number;
}

export interface PortfolioState {
  paper: boolean;
  positions: PaperPosition[];
  orders: PaperOrder[];
  fills: PaperFill[];
  closedTrades?: ClosedPaperTrade[];
  equityCurve: { ts: number; equity: number; realizedPnl: number }[];
  stats: {
    realizedPnl: number;
    unrealizedPnl: number;
    totalPnl: number;
    equity: number;
    winRate: number;
    profitFactor: number;
    tradeCount: number;
  };
}

export interface MarketSessionInfo {
  phase: string;
  is_market_open: boolean;
  is_extended: boolean;
  is_trading_day: boolean;
  holiday_name?: string | null;
  et_time: string;
  next_transition: string;
  next_label: string;
  seconds_to_next: number;
}

export interface WsStatus {
  feed: string;
  connected: boolean;
  wsOpen: boolean;
  waking: boolean;
  session: MarketSessionInfo | null;
  lastTickAgeMs: number | null;
  replay: { active: boolean; symbol: string | null };
}

export type CompactUniverseRow = [string, string, string, number]; // [sym, name, tier, etf]

export type WidgetId =
  | "scanner"
  | "chart"
  | "basicChart"
  | "level2"
  | "timeAndSales"
  | "quotesMatrix"
  | "worldClocks"
  | "news"
  | "scalpTicket"
  | "orderBlotter"
  | "tradeJournal"
  | "portfolio"
  | "marketMap"
  | "halts"
  | "screener"
  | "compChart"
  | "description"
  | "financials"
  | "supplyChain"
  | "earnings"
  | "analysts"
  | "holders"
  | "dividends"
  | "relValue"
  | "options"
  | "volSkew"
  | "indices"
  | "movers"
  | "yieldCurve"
  | "composite"
  | "help";

export type MonitorId = 1 | 2;

export interface PanelConfig {
  id: string;
  area: string;
  fn: string;
  widgetId?: WidgetId;
  symbol: string | null; // null = follow activeSymbol
  symbols?: string[]; // optional multi-symbol e.g. COMP
}

export interface MonitorConfig {
  id: MonitorId;
  title: string;
  gridTemplateColumns: string;
  gridTemplateRows: string;
  gridTemplateAreas: string;
  panels: PanelConfig[];
}

export interface LayoutGridDef {
  gridTemplateColumns: string;
  gridTemplateRows: string;
  gridTemplateAreas: string;
  panels: PanelConfig[];
}

export interface LayoutPreset {
  id: string;
  name: string;
  description: string;
  builtIn?: boolean;
  mode: "dual" | "single";
  monitors?: Record<MonitorId, MonitorConfig>;
  singleGrid?: LayoutGridDef;
}

export type NtsSetupType = "PMH Breakout" | "Pullback" | "VWAP Reclaim" | "ORB 5m";

export interface NtsTradePlan {
  symbol: string;
  entry: number | null;
  stop: number | null;
  target: number | null;
  updatedAt: number;
}

export interface OrderPreset {
  qty: number;
  riskMode: boolean;
  accountCapital: number;
  riskPercent: number;
  riskDollars: number;
  stopDistance: number;
  plannedEntry: string;
  stopLoss: string;
  takeProfit: string;
  slippage: number;
  orderType: "MKT" | "LMT" | "STP";
  limitPrice: string;
  stopPrice: string;
  checklist: [boolean, boolean, boolean, boolean, boolean];
  setupType: NtsSetupType;
  catalystType: string;
  catalystQuality: 1 | 2 | 3 | 4 | 5;
}

export interface NtsJournalEntry {
  id: string;
  sourceTradeId?: string;
  ticker: string;
  date: string;
  catalystType: string;
  catalystQuality: 1 | 2 | 3 | 4 | 5;
  marketCap: string;
  floatShares: string;
  premarketChangePct: number | null;
  rvol: number | null;
  entryPrice: number;
  stopPrice: number | null;
  exitPrice: number;
  positionSize: number;
  netPnl: number;
  rMultiple: number | null;
  setupType: NtsSetupType;
  ruleViolations: string;
  tradeNotes: string;
}

export interface ToastMessage {
  id: string;
  text: string;
  tone: "amber" | "green" | "red" | "cyan";
  ts: number;
}
