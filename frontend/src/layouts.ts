import { LayoutPreset, MonitorConfig, MonitorId, WidgetId } from "./types";

export const WIDGET_TO_FN: Record<WidgetId, string> = {
  scanner: "SCAN",
  chart: "GPO",
  basicChart: "GP",
  level2: "L2",
  timeAndSales: "TS",
  quotesMatrix: "ALLQ",
  worldClocks: "WCLK",
  news: "TOP",
  scalpTicket: "EMSX",
  orderBlotter: "BLTR",
  tradeJournal: "JRNL",
  portfolio: "PORT",
  marketMap: "IMAP",
  halts: "HALT",
  screener: "EQS",
  compChart: "COMP",
  description: "DES",
  financials: "FA",
  supplyChain: "SPLC",
  earnings: "ERN",
  analysts: "ANR",
  holders: "HDS",
  dividends: "DVD",
  relValue: "RV",
  options: "OMON",
  volSkew: "OVME",
  indices: "WEI",
  movers: "MOST",
  yieldCurve: "YCRV",
  composite: "BQ",
  help: "HELP",
};

export const FN_TO_WIDGET: Record<string, WidgetId> = Object.fromEntries(
  Object.entries(WIDGET_TO_FN).map(([k, v]) => [v, k as WidgetId])
) as Record<string, WidgetId>;

export const WIDGET_CATALOG: { widgetId: WidgetId; fn: string; label: string; group: string }[] = [
  { widgetId: "chart", fn: "GPO", label: "NTS Scalp Chart + Levels (GPO)", group: "NTS CORE" },
  { widgetId: "scanner", fn: "SCAN", label: "NTS Catalyst & Momentum Scanner (SCAN)", group: "NTS CORE" },
  { widgetId: "description", fn: "DES", label: "NTS Ticker Intel, Float & Dilution (DES)", group: "NTS CORE" },
  { widgetId: "scalpTicket", fn: "EMSX", label: "NTS Risk Sizer, Checklist & Exec (EMSX)", group: "NTS CORE" },
  { widgetId: "tradeJournal", fn: "JRNL", label: "NTS 15-Field Journal & Blotter (JRNL)", group: "NTS CORE" },
  { widgetId: "worldClocks", fn: "WCLK", label: "Germany MEZ & NY Clocks + Alerts (WCLK)", group: "NTS CORE" },
  { widgetId: "level2", fn: "L2", label: "Level 2 Depth Book (L2)", group: "SCALP" },
  { widgetId: "timeAndSales", fn: "TS", label: "Time & Sales Tape (TS)", group: "SCALP" },
  { widgetId: "news", fn: "TOP", label: "NTS Catalyst News Wire (TOP)", group: "RESEARCH" },
  { widgetId: "halts", fn: "HALT", label: "LULD Trading Halts (HALT)", group: "SCALP" },
  { widgetId: "orderBlotter", fn: "BLTR", label: "Order Blotter & P&L (BLTR)", group: "SCALP" },
  { widgetId: "portfolio", fn: "PORT", label: "Portfolio Equity Curve (PORT)", group: "SCALP" },
  { widgetId: "quotesMatrix", fn: "ALLQ", label: "All Quotes Matrix (ALLQ)", group: "SCALP" },
  { widgetId: "basicChart", fn: "GP", label: "Basic Price Chart (GP)", group: "SCALP" },
  { widgetId: "financials", fn: "FA", label: "Financial Statements (FA)", group: "RESEARCH" },
  { widgetId: "options", fn: "OMON", label: "Options Chain Monitor (OMON)", group: "OPTIONS" },
  { widgetId: "compChart", fn: "COMP", label: "Normalized Peer Comparison (COMP)", group: "MACRO" },
  { widgetId: "relValue", fn: "RV", label: "Relative Value Peers (RV)", group: "MACRO" },
  { widgetId: "marketMap", fn: "IMAP", label: "Sector Sunburst / Treemap (IMAP)", group: "MACRO" },
  { widgetId: "composite", fn: "BQ", label: "Bloomberg Quote Composite (BQ)", group: "RESEARCH" },
  { widgetId: "earnings", fn: "ERN", label: "Earnings & Surprises (ERN)", group: "RESEARCH" },
  { widgetId: "analysts", fn: "ANR", label: "Analyst Price Targets (ANR)", group: "RESEARCH" },
  { widgetId: "holders", fn: "HDS", label: "Institutional & Insiders (HDS)", group: "RESEARCH" },
  { widgetId: "dividends", fn: "DVD", label: "Dividends & Dilution (DVD)", group: "RESEARCH" },
  { widgetId: "screener", fn: "EQS", label: "Nasdaq Equity Screener (EQS)", group: "MACRO" },
  { widgetId: "supplyChain", fn: "SPLC", label: "Supply Chain Map (SPLC)", group: "MACRO" },
  { widgetId: "volSkew", fn: "OVME", label: "IV Skew & Term Structure (OVME)", group: "OPTIONS" },
  { widgetId: "indices", fn: "WEI", label: "World Equity Indices (WEI)", group: "MACRO" },
  { widgetId: "movers", fn: "MOST", label: "Most Active / Gainers / Losers (MOST)", group: "MACRO" },
  { widgetId: "yieldCurve", fn: "YCRV", label: "US Treasury Curve & Macro (YCRV)", group: "MACRO" },
  { widgetId: "help", fn: "HELP", label: "Commands & Hotkeys Manual (HELP)", group: "SYSTEM" },
];

export const DEFAULT_MONITORS: Record<MonitorId, MonitorConfig> = {
  1: {
    id: 1,
    title: "NTS CHART & CRITICAL LEVELS",
    gridTemplateColumns: "minmax(0, 1fr)",
    gridTemplateRows: "minmax(0, 1fr)",
    gridTemplateAreas: `"gpo"`,
    panels: [
      { id: "m1-gpo", area: "gpo", fn: "GPO", widgetId: "chart", symbol: null },
    ],
  },
  2: {
    id: 2,
    title: "SCANNER · TICKER INTEL · ORDER FLOW · RISK EXEC · JOURNAL",
    gridTemplateColumns: "minmax(0, 29%) minmax(0, 27%) minmax(0, 44%)",
    gridTemplateRows: "minmax(0, 36%) minmax(0, 35%) minmax(0, 29%)",
    gridTemplateAreas: `"scan scan des" "l2 ts emsx" "wclk jrnl jrnl"`,
    panels: [
      { id: "m2-scan", area: "scan", fn: "SCAN", widgetId: "scanner", symbol: null },
      { id: "m2-des", area: "des", fn: "DES", widgetId: "description", symbol: null },
      { id: "m2-l2", area: "l2", fn: "L2", widgetId: "level2", symbol: null },
      { id: "m2-ts", area: "ts", fn: "TS", widgetId: "timeAndSales", symbol: null },
      { id: "m2-emsx", area: "emsx", fn: "EMSX", widgetId: "scalpTicket", symbol: null },
      { id: "m2-wclk", area: "wclk", fn: "WCLK", widgetId: "worldClocks", symbol: null },
      { id: "m2-jrnl", area: "jrnl", fn: "JRNL", widgetId: "tradeJournal", symbol: null },
    ],
  },
};

export function clonePreset<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

export const BUILTIN_PRESETS: LayoutPreset[] = [
  {
    id: "nts-default-dual",
    name: "NTS 2-Monitor Workstation",
    description: "MON 1: Full NTS Chart & Levels · MON 2: Scanner, Float/Dilution, L2/T&S, Risk Calc & 15-Field Journal",
    builtIn: true,
    mode: "dual",
    monitors: clonePreset(DEFAULT_MONITORS),
  },
  {
    id: "nts-catalyst-desk",
    name: "NTS Premarket & Catalyst Desk",
    description: "MON 1: Full NTS Chart · MON 2: Scanner, Float/Dilution, Live Catalyst Wire, Halts & Risk Ticket",
    builtIn: true,
    mode: "dual",
    monitors: {
      1: clonePreset(DEFAULT_MONITORS[1]),
      2: {
        id: 2,
        title: "PREMARKET SCANNER · DILUTION · CATALYST WIRE · HALTS",
        gridTemplateColumns: "minmax(0, 52%) minmax(0, 48%)",
        gridTemplateRows: "minmax(0, 38%) minmax(0, 34%) minmax(0, 28%)",
        gridTemplateAreas: `"scan des" "top emsx" "wclk halt"`,
        panels: [
          { id: "cd-scan", area: "scan", fn: "SCAN", widgetId: "scanner", symbol: null },
          { id: "cd-des", area: "des", fn: "DES", widgetId: "description", symbol: null },
          { id: "cd-top", area: "top", fn: "TOP", widgetId: "news", symbol: null },
          { id: "cd-emsx", area: "emsx", fn: "EMSX", widgetId: "scalpTicket", symbol: null },
          { id: "cd-wclk", area: "wclk", fn: "WCLK", widgetId: "worldClocks", symbol: null },
          { id: "cd-halt", area: "halt", fn: "HALT", widgetId: "halts", symbol: null },
        ],
      },
    },
  },
  {
    id: "nts-orderflow-exec",
    name: "NTS Pure Tape & Journal",
    description: "MON 1: Full NTS Chart · MON 2: Deep L2 Ladder, T&S Tape, Risk Execution & Full 15-Field Journal",
    builtIn: true,
    mode: "dual",
    monitors: {
      1: clonePreset(DEFAULT_MONITORS[1]),
      2: {
        id: 2,
        title: "ORDER FLOW · RISK CALCULATOR · TRADE JOURNAL",
        gridTemplateColumns: "minmax(0, 32%) minmax(0, 28%) minmax(0, 40%)",
        gridTemplateRows: "minmax(0, 56%) minmax(0, 44%)",
        gridTemplateAreas: `"l2 ts emsx" "jrnl jrnl jrnl"`,
        panels: [
          { id: "of-l2", area: "l2", fn: "L2", widgetId: "level2", symbol: null },
          { id: "of-ts", area: "ts", fn: "TS", widgetId: "timeAndSales", symbol: null },
          { id: "of-emsx", area: "emsx", fn: "EMSX", widgetId: "scalpTicket", symbol: null },
          { id: "of-jrnl", area: "jrnl", fn: "JRNL", widgetId: "tradeJournal", symbol: null },
        ],
      },
    },
  },
];
