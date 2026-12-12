import React, { lazy } from "react";
import { PanelConfig } from "../../types";

export interface FunctionComponentProps {
  symbol: string;
  panel: PanelConfig;
}

type LazyFnComp = React.LazyExoticComponent<React.FC<FunctionComponentProps>>;

const ScalpChart = lazy(() => import("./ScalpChart"));
const TimeSales = lazy(() => import("./TimeSales"));
const Level2 = lazy(() => import("./Level2"));
const Scanner = lazy(() => import("./Scanner"));
const Halts = lazy(() => import("./Halts"));
const QuoteTiles = lazy(() => import("./QuoteTiles"));
const OrderTicket = lazy(() => import("./OrderTicket"));
const Blotter = lazy(() => import("./Blotter"));
const TradeJournal = lazy(() => import("./TradeJournal"));
const Clocks = lazy(() => import("./Clocks"));
const MarketMap = lazy(() => import("./MarketMap"));
const Composite = lazy(() => import("./Composite"));
const Description = lazy(() => import("./Description"));
const Financials = lazy(() => import("./Financials"));
const Earnings = lazy(() => import("./Earnings"));
const Analysts = lazy(() => import("./Analysts"));
const Holders = lazy(() => import("./Holders"));
const Dividends = lazy(() => import("./Dividends"));
const CompChart = lazy(() => import("./CompChart"));
const RelValue = lazy(() => import("./RelValue"));
const Screener = lazy(() => import("./Screener"));
const SupplyChain = lazy(() => import("./SupplyChain"));
const OptionMonitor = lazy(() => import("./OptionMonitor"));
const VolSkew = lazy(() => import("./VolSkew"));
const Indices = lazy(() => import("./Indices"));
const Movers = lazy(() => import("./Movers"));
const YieldCurve = lazy(() => import("./YieldCurve"));
const NewsWire = lazy(() => import("./NewsWire"));
const Help = lazy(() => import("./Help"));

export const FUNCTION_REGISTRY: Record<string, LazyFnComp> = {
  GP: ScalpChart,
  GPO: ScalpChart,
  TS: TimeSales,
  L2: Level2,
  SCAN: Scanner,
  HALT: Halts,
  ALLQ: QuoteTiles,
  EMSX: OrderTicket,
  BLTR: Blotter,
  JRNL: TradeJournal,
  PORT: Blotter,
  WCLK: Clocks,
  IMAP: MarketMap,
  BQ: Composite,
  DES: Description,
  FA: Financials,
  ERN: Earnings,
  ANR: Analysts,
  HDS: Holders,
  DVD: Dividends,
  COMP: CompChart,
  RV: RelValue,
  EQS: Screener,
  SPLC: SupplyChain,
  OMON: OptionMonitor,
  OVME: VolSkew,
  WEI: Indices,
  MOST: Movers,
  YCRV: YieldCurve,
  TOP: NewsWire,
  HELP: Help,
};
