export interface MnemonicDef {
  code: string;
  title: string;
  category: "SCALP" | "RESEARCH" | "MACRO/REL" | "SYSTEM";
  description: string;
}

export const MNEMONICS: MnemonicDef[] = [
  { code: "GP", title: "GRAPH PRICE", category: "SCALP", description: "Ultra-fast candlestick/bar/area chart with live ticks" },
  { code: "GPO", title: "GRAPH + OVERLAYS", category: "SCALP", description: "Scalp chart with VWAP ±2σ, PMH/PML, PDH/PDL, ORB, EMA, RSI, MACD" },
  { code: "TS", title: "TIME & SALES", category: "SCALP", description: "Real-time trade tape with Lee-Ready color & block filter" },
  { code: "L2", title: "LEVEL 2 BOOK", category: "SCALP", description: "NBBO-anchored ECN depth ladder & bid/ask imbalance gauge" },
  { code: "SCAN", title: "NASDAQ SCANNER", category: "SCALP", description: "Full-Nasdaq ~4,000 ticker gap, RVOL & microcap momentum scanner" },
  { code: "HALT", title: "LULD HALTS", category: "SCALP", description: "Live Nasdaq Trader LULD & news trading halt monitor" },
  { code: "ALLQ", title: "ALL QUOTES MATRIX", category: "SCALP", description: "8 institutional 2-sided Bid/Ask quote tiles with 1-click trade" },
  { code: "EMSX", title: "NTS RISK & EXEC", category: "SCALP", description: "NTS rule-based position sizer, 5-point checklist & realistic paper execution" },
  { code: "BLTR", title: "ORDER BLOTTER", category: "SCALP", description: "Open positions, working orders, fills & live P&L" },
  { code: "JRNL", title: "NTS TRADE JOURNAL", category: "SCALP", description: "Live blotter + 15-category NTS trade journal, R-multiples, expectancy & CSV/JSON export" },
  { code: "PORT", title: "PORTFOLIO P&L", category: "SCALP", description: "Full blotter with win rate, profit factor & equity curve" },
  { code: "WCLK", title: "NTS SESSION CLOCKS", category: "SYSTEM", description: "Synchronized Germany CET/CEST & NY EST/EDT clocks + NTS routine alerts" },
  { code: "BQ", title: "BLOOMBERG QUOTE", category: "RESEARCH", description: "4-in-1 composite: quote, intraday chart, float/short & news" },
  { code: "DES", title: "DESCRIPTION & FLOAT", category: "RESEARCH", description: "Company profile, float, short interest & dilution risk flags" },
  { code: "FA", title: "FINANCIAL ANALYSIS", category: "RESEARCH", description: "Annual/Quarterly Income, Balance Sheet & Cash Runway" },
  { code: "ERN", title: "EARNINGS SURPRISE", category: "RESEARCH", description: "Historical EPS/Revenue actuals vs estimates & next date" },
  { code: "ANR", title: "ANALYST RATINGS", category: "RESEARCH", description: "Consensus recommendations, price targets & upgrades/downgrades" },
  { code: "HDS", title: "HOLDERS & INSIDERS", category: "RESEARCH", description: "Institutional ownership & Form 4 insider transactions" },
  { code: "DVD", title: "DIVIDENDS & DILUTION", category: "RESEARCH", description: "Historical share count dilution chart & dividend history" },
  { code: "COMP", title: "COMPARATIVE CHART", category: "MACRO/REL", description: "Normalized % return overlay across up to 5 tickers" },
  { code: "RV", title: "RELATIVE VALUE", category: "MACRO/REL", description: "Peer valuation & momentum table with median/mean" },
  { code: "EQS", title: "EQUITY SCREENER", category: "MACRO/REL", description: "Full-Nasdaq filter & interactive scatter plot" },
  { code: "SPLC", title: "SUPPLY CHAIN MAP", category: "MACRO/REL", description: "Global supplier/customer map & geographic revenue split" },
  { code: "OMON", title: "OPTION MONITOR", category: "MACRO/REL", description: "Live Calls/Puts chain, ITM highlights, IV & Put/Call ratio" },
  { code: "OVME", title: "VOLATILITY SKEW", category: "MACRO/REL", description: "IV smile across strikes & ATM term structure" },
  { code: "WEI", title: "WORLD INDICES", category: "MACRO/REL", description: "Live Nasdaq, US & Global index monitor" },
  { code: "IMAP", title: "INTRADAY MARKET MAP", category: "MACRO/REL", description: "Sector & sub-industry Sunburst / Treemap by live % return" },
  { code: "MOST", title: "MOST ACTIVE/GAINERS", category: "MACRO/REL", description: "Top Gainers, Losers & Most Active across Nasdaq / NDX-100" },
  { code: "YCRV", title: "YIELD CURVE & MACRO", category: "MACRO/REL", description: "US Treasury curve, 10Y-3M spread, DXY, Gold, WTI & BTC" },
  { code: "TOP", title: "BREAKING NEWS WIRE", category: "RESEARCH", description: "Real-time chronological catalyst wire with FDA/OFFERING badges" },
  { code: "ASKB", title: "BLOOMBERG AI", category: "SYSTEM", description: "Open ASKB AI research & catalyst assistant modal" },
  { code: "G", title: "MAXIMIZE CHART", category: "SYSTEM", description: "Toggle full-screen maximization on the chart or selected panel" },
  { code: "MAX", title: "MAXIMIZE PANEL", category: "SYSTEM", description: "Toggle full-screen mode on the currently selected panel" },
  { code: "HELP", title: "HOTKEYS & MANUAL", category: "SYSTEM", description: "Searchable command mnemonics & scalp hotkey reference" },
];

export const MNEMONIC_ALIASES: Record<string, string> = {
  "T&S": "TS",
  TNS: "TS",
  BMAP: "SPLC",
  MACRO: "YCRV",
  NEWS: "TOP",
  SCANNER: "SCAN",
  HALTS: "HALT",
  MENU: "HELP",
  JOURNAL: "JRNL",
};

const VALID_MNEMONICS = new Set(MNEMONICS.map((m) => m.code));
const YELLOW_KEYS = new Set(["EQUITY", "INDEX", "CURNCY", "GOVT", "COMDTY"]);

const CURNCY_MAP: Record<string, string> = {
  BTC: "BTC-USD",
  "BTC-USD": "BTC-USD",
  ETH: "ETH-USD",
  "ETH-USD": "ETH-USD",
  EURUSD: "EURUSD=X",
  GBPUSD: "GBPUSD=X",
  USDJPY: "USDJPY=X",
  DXY: "DX-Y.NYB",
};

const COMDTY_MAP: Record<string, string> = {
  GC: "GC=F",
  GOLD: "GC=F",
  CL: "CL=F",
  WTI: "CL=F",
  OIL: "CL=F",
  SI: "SI=F",
};

const GOVT_MAP: Record<string, string> = {
  "3M": "^IRX",
  "5Y": "^FVX",
  "10Y": "^TNX",
  "30Y": "^TYX",
};

export function normalizeTickerWithYellow(rawTicker: string, yellowKey?: string): string {
  let t = rawTicker.trim().toUpperCase();
  if (!t) return t;
  if (yellowKey === "INDEX") {
    return t.startsWith("^") ? t : `^${t}`;
  }
  if (yellowKey === "CURNCY") {
    if (CURNCY_MAP[t]) return CURNCY_MAP[t];
    return t.includes("-") || t.includes("=") ? t : `${t}-USD`;
  }
  if (yellowKey === "COMDTY") {
    return COMDTY_MAP[t] || (t.includes("=") ? t : `${t}=F`);
  }
  if (yellowKey === "GOVT") {
    return GOVT_MAP[t] || (t.startsWith("^") ? t : `^${t}`);
  }
  return t;
}

export interface ParsedCommand {
  kind: "ticker_only" | "fn_only" | "ticker_fn" | "comp" | "askb" | "toggle_maximize" | "empty";
  ticker?: string;
  fn?: string;
  compSymbols?: string[];
  maximizeTarget?: "chart" | "selected" | "restore";
}

export function parseCommand(rawInput: string): ParsedCommand {
  const cleaned = rawInput.trim().toUpperCase();
  if (!cleaned) return { kind: "empty" };

  const tokens = cleaned.split(/\s+/).filter((t) => t !== "US");
  if (tokens.length === 0) return { kind: "empty" };

  // Fullscreen / Maximize command shortcuts
  if (tokens.length === 1) {
    if (tokens[0] === "G" || tokens[0] === "FULL") {
      return { kind: "toggle_maximize", maximizeTarget: "chart" };
    }
    if (tokens[0] === "MAX") {
      return { kind: "toggle_maximize", maximizeTarget: "selected" };
    }
    if (tokens[0] === "RESTORE" || tokens[0] === "EXIT") {
      return { kind: "toggle_maximize", maximizeTarget: "restore" };
    }
  }

  // Check if ASKB appears anywhere
  if (tokens.includes("ASKB")) {
    const nonAskb = tokens.filter((t) => t !== "ASKB" && !YELLOW_KEYS.has(t));
    return {
      kind: "askb",
      ticker: nonAskb[0] ? normalizeTickerWithYellow(nonAskb[0]) : undefined,
      fn: "ASKB",
    };
  }

  // "<FN> MAX" e.g. "GPO MAX" or "GP MAX"
  if (tokens.length === 2 && tokens[1] === "MAX") {
    const fn = MNEMONIC_ALIASES[tokens[0]] || tokens[0];
    if (VALID_MNEMONICS.has(fn)) {
      return { kind: "toggle_maximize", fn, maximizeTarget: fn === "GP" || fn === "GPO" ? "chart" : "selected" };
    }
  }

  // Resolve last token as possible mnemonic
  const lastRaw = tokens[tokens.length - 1];
  const lastFn = MNEMONIC_ALIASES[lastRaw] || lastRaw;

  if (tokens.length === 1) {
    if (VALID_MNEMONICS.has(lastFn)) {
      return { kind: "fn_only", fn: lastFn };
    }
    return { kind: "ticker_only", ticker: normalizeTickerWithYellow(tokens[0]) };
  }

  // Check COMP multi-symbol command e.g. "NVDA AMD ^SOX COMP"
  if (lastFn === "COMP") {
    const syms = tokens
      .slice(0, -1)
      .filter((t) => !YELLOW_KEYS.has(t))
      .slice(0, 5)
      .map((s) => normalizeTickerWithYellow(s));
    return { kind: "comp", fn: "COMP", compSymbols: syms, ticker: syms[0] };
  }

  // Find yellow key if present
  let yellowKey: string | undefined;
  const nonYellow: string[] = [];
  for (const tok of tokens) {
    if (YELLOW_KEYS.has(tok)) {
      yellowKey = tok;
    } else {
      nonYellow.push(tok);
    }
  }

  if (nonYellow.length === 0) return { kind: "empty" };

  const tailRaw = nonYellow[nonYellow.length - 1];
  const tailFn = MNEMONIC_ALIASES[tailRaw] || tailRaw;

  if (nonYellow.length >= 2 && VALID_MNEMONICS.has(tailFn)) {
    const sym = normalizeTickerWithYellow(nonYellow[0], yellowKey);
    return { kind: "ticker_fn", ticker: sym, fn: tailFn };
  }

  if (nonYellow.length === 1) {
    if (VALID_MNEMONICS.has(tailFn) && !yellowKey) {
      return { kind: "fn_only", fn: tailFn };
    }
    return { kind: "ticker_only", ticker: normalizeTickerWithYellow(nonYellow[0], yellowKey) };
  }

  return { kind: "ticker_only", ticker: normalizeTickerWithYellow(nonYellow[0], yellowKey) };
}
