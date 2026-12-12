import { create } from "zustand";
import { BUILTIN_PRESETS, clonePreset, DEFAULT_MONITORS, FN_TO_WIDGET, WIDGET_TO_FN } from "../layouts";
import { broadcastUiPatch, getTerminalChannel, WINDOW_ID } from "../lib/broadcast";
import { fmtCompact } from "../lib/format";
import {
  CompactUniverseRow,
  DepthData,
  HaltRow,
  LayoutPreset,
  MonitorConfig,
  MonitorId,
  NewsItem,
  NtsJournalEntry,
  NtsTradePlan,
  OrderPreset,
  PanelConfig,
  PortfolioState,
  QuoteData,
  ScannerFilter,
  ScannerRow,
  ToastMessage,
  TradePrint,
  WidgetId,
  WsStatus,
} from "../types";

const MAX_TRADES_PER_SYMBOL = 1000;
const PRESETS_STORAGE_KEY = "nts_workspace_presets_v2";
const ACTIVE_PRESET_STORAGE_KEY = "nts_active_preset_v2";
const SPLIT_RATIO_STORAGE_KEY = "nts_split_ratio_v1";
const JOURNAL_STORAGE_KEY = "nts_trade_journal_v1";
const AUTH_SESSION_KEY = "nts_authenticated";

function loadAuthenticated(): boolean {
  try {
    return sessionStorage.getItem(AUTH_SESSION_KEY) === "true";
  } catch {
    return false;
  }
}

function loadInitialSymbol(): string {
  try {
    return localStorage.getItem("nts_active_symbol") || localStorage.getItem("bbg_active_symbol") || "TSLA";
  } catch {
    return "TSLA";
  }
}

function loadSplitRatio(): number {
  try {
    const v = parseFloat(localStorage.getItem(SPLIT_RATIO_STORAGE_KEY) || "50");
    if (Number.isFinite(v) && v >= 25 && v <= 75) return v;
  } catch {}
  return 50;
}

function loadJournalEntries(): NtsJournalEntry[] {
  try {
    const raw = localStorage.getItem(JOURNAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

function persistJournalEntries(entries: NtsJournalEntry[]): void {
  try {
    localStorage.setItem(JOURNAL_STORAGE_KEY, JSON.stringify(entries));
  } catch {}
}

function loadSavedPresets(): LayoutPreset[] {
  try {
    const raw = localStorage.getItem(PRESETS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const byId = new Map<string, LayoutPreset>();
        for (const p of parsed) {
          if (p && p.id && p.name && (p.mode === "dual" || p.mode === "single")) {
            byId.set(p.id, p);
          }
        }
        for (const b of BUILTIN_PRESETS) {
          if (!byId.has(b.id)) byId.set(b.id, clonePreset(b));
        }
        return Array.from(byId.values());
      }
    }
  } catch {}
  return clonePreset(BUILTIN_PRESETS);
}

function loadActivePresetId(presets: LayoutPreset[]): string {
  try {
    const id = localStorage.getItem(ACTIVE_PRESET_STORAGE_KEY);
    if (id && presets.some((p) => p.id === id)) return id;
  } catch {}
  return presets[0]?.id || "nts-default-dual";
}

function persistWorkspaces(presets: LayoutPreset[], activePresetId: string): void {
  try {
    localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets));
    localStorage.setItem(ACTIVE_PRESET_STORAGE_KEY, activePresetId);
  } catch {}
}

function deriveMonitors(presets: LayoutPreset[], activePresetId: string): Record<MonitorId, MonitorConfig> {
  const active = presets.find((p) => p.id === activePresetId);
  if (active?.mode === "dual" && active.monitors) {
    return active.monitors;
  }
  const dualPreset = presets.find((p) => p.mode === "dual" && p.monitors);
  return dualPreset?.monitors || clonePreset(DEFAULT_MONITORS);
}

export function findPanelInPreset(preset: LayoutPreset | undefined, panelId: string): PanelConfig | null {
  if (!preset) return null;
  if (preset.mode === "single" && preset.singleGrid) {
    return preset.singleGrid.panels.find((p) => p.id === panelId) || null;
  }
  if (preset.monitors) {
    for (const key of [1, 2] as const) {
      const found = preset.monitors[key]?.panels.find((p) => p.id === panelId);
      if (found) return found;
    }
  }
  return null;
}

export function findChartPanelId(preset: LayoutPreset | undefined): string | null {
  if (!preset) return null;
  const list =
    preset.mode === "single" && preset.singleGrid
      ? preset.singleGrid.panels
      : preset.monitors
      ? ([1, 2] as const).flatMap((k) => preset.monitors![k]?.panels || [])
      : [];
  const chart = list.find((p) => p.fn === "GPO" || p.fn === "GP" || p.widgetId === "chart" || p.widgetId === "basicChart");
  return chart?.id || list[0]?.id || null;
}

export function findTargetMon2PanelId(preset: LayoutPreset | undefined, currentSelectedId: string): string {
  if (!preset) return currentSelectedId;
  if (preset.mode === "dual" && preset.monitors) {
    const mon2Panels = preset.monitors[2]?.panels || [];
    if (mon2Panels.some((p) => p.id === currentSelectedId)) return currentSelectedId;
    // Prefer the DES/research panel in MON 2 when executing non-chart mnemonics while MON 1 chart is selected
    const intel = mon2Panels.find((p) => p.fn === "DES" || p.area === "des");
    return intel?.id || mon2Panels[0]?.id || currentSelectedId;
  }
  return currentSelectedId;
}

export interface TradingState {
  // Auth
  authenticated: boolean;

  // Market data
  universe: CompactUniverseRow[];
  universeMap: Record<string, CompactUniverseRow>;
  universeStats: { total: number; non_etf: number; etf: number; tiers: Record<string, number> } | null;
  quotes: Record<string, QuoteData>;
  trades: Record<string, TradePrint[]>;
  depths: Record<string, DepthData>;
  scannerRows: ScannerRow[];
  scannerMeta: { universeCount: number; coveredCount: number; ts: number };
  scannerFilter: ScannerFilter;
  halts: HaltRow[];
  news: NewsItem[];
  portfolio: PortfolioState;
  wsStatus: WsStatus;

  // NTS UI, 2-Monitor & Trade Plan / Journal State
  activeSymbol: string;
  presets: LayoutPreset[];
  activePresetId: string;
  monitors: Record<MonitorId, MonitorConfig>;
  splitRatio: number;
  tabletActiveMonitor: MonitorId;
  layoutModeOverride: "auto" | "dual" | "tabs";
  selectedPanelId: string;
  zoomedMonitor: MonitorId | null;
  maximizedWidgetId: string | null;
  customizeMode: boolean;
  workspaceModalOpen: boolean;
  orderPreset: OrderPreset;
  tradePlan: NtsTradePlan | null;
  journalEntries: NtsJournalEntry[];
  askbOpen: boolean;
  askbSymbol: string | null;
  keyboardOpen: boolean;
  commandDraft: string;
  toasts: ToastMessage[];

  // Actions
  setAuthenticated: (auth: boolean, broadcast?: boolean) => void;
  setUniverse: (rows: CompactUniverseRow[], stats?: any) => void;
  setActiveSymbol: (sym: string, broadcast?: boolean) => void;
  setSelectedPanel: (panelId: string) => void;
  setSplitRatio: (ratio: number) => void;
  setTabletActiveMonitor: (mon: MonitorId) => void;
  setLayoutModeOverride: (mode: "auto" | "dual" | "tabs") => void;
  setZoomedMonitor: (mon: MonitorId | null, broadcast?: boolean) => void;
  setMaximizedWidget: (panelId: string | null, broadcast?: boolean) => void;
  toggleMaximizedWidget: (panelId: string, broadcast?: boolean) => void;
  setCustomizeMode: (on: boolean) => void;
  setWorkspaceModalOpen: (open: boolean) => void;

  selectPreset: (presetId: string, broadcast?: boolean) => void;
  createPreset: (name: string, basePresetId?: string) => void;
  renamePreset: (presetId: string, name: string) => void;
  deletePreset: (presetId: string) => void;
  resetPresets: () => void;
  swapPanelWidget: (panelId: string, widgetId: WidgetId, broadcast?: boolean) => void;
  updateActivePresetGrid: (cols: string, rows: string) => void;

  setPanelFunction: (
    panelId: string,
    fn: string,
    pinnedSymbol?: string | null,
    compSymbols?: string[],
    broadcast?: boolean
  ) => void;
  togglePanelPin: (panelId: string) => void;
  setScannerFilter: (flt: Partial<ScannerFilter>) => void;
  setOrderPreset: (patch: Partial<OrderPreset>) => void;
  setTradePlan: (plan: NtsTradePlan | null, broadcast?: boolean) => void;
  addJournalEntry: (entry: Omit<NtsJournalEntry, "id">) => void;
  updateJournalEntry: (id: string, patch: Partial<NtsJournalEntry>) => void;
  deleteJournalEntry: (id: string) => void;
  replaceJournalEntries: (entries: NtsJournalEntry[]) => void;

  setAskbOpen: (open: boolean, sym?: string) => void;
  setKeyboardOpen: (open: boolean) => void;
  setCommandDraft: (val: string) => void;
  pushToast: (text: string, tone?: ToastMessage["tone"]) => void;
  dismissToast: (id: string) => void;

  // Batch WS ingestion
  applyWsBatch: (batch: {
    ticks?: QuoteData[];
    trades?: TradePrint[];
    depths?: DepthData[];
    scanner?: { rows: ScannerRow[]; universeCount: number; coveredCount: number; ts: number };
    halts?: HaltRow[];
    news?: NewsItem[];
    portfolio?: PortfolioState;
    status?: Partial<WsStatus>;
  }) => void;
  setWsOpen: (open: boolean) => void;
  setWsWaking: (waking: boolean) => void;
  applyBroadcastPatch: (patch: Record<string, any>) => void;
}

const initialPresets = loadSavedPresets();
const initialActivePresetId = loadActivePresetId(initialPresets);

export const useTradingStore = create<TradingState>((set, get) => ({
  authenticated: loadAuthenticated(),

  universe: [],
  universeMap: {},
  universeStats: null,
  quotes: {},
  trades: {},
  depths: {},
  scannerRows: [],
  scannerMeta: { universeCount: 0, coveredCount: 0, ts: 0 },
  scannerFilter: { tier: "all", price: "all", chg: "all", rvol: "all", floatMax: "all", sort: "chg" },
  halts: [],
  news: [],
  portfolio: {
    paper: true,
    positions: [],
    orders: [],
    fills: [],
    closedTrades: [],
    equityCurve: [],
    stats: {
      realizedPnl: 0,
      unrealizedPnl: 0,
      totalPnl: 0,
      equity: 100000,
      winRate: 0,
      profitFactor: 0,
      tradeCount: 0,
    },
  },
  wsStatus: {
    feed: "yahoo",
    connected: false,
    wsOpen: false,
    waking: true,
    session: null,
    lastTickAgeMs: null,
    replay: { active: false, symbol: null },
  },

  activeSymbol: loadInitialSymbol(),
  presets: initialPresets,
  activePresetId: initialActivePresetId,
  monitors: deriveMonitors(initialPresets, initialActivePresetId),
  splitRatio: loadSplitRatio(),
  tabletActiveMonitor: 1,
  layoutModeOverride: "auto",
  selectedPanelId: "m2-des",
  zoomedMonitor: null,
  maximizedWidgetId: null,
  customizeMode: false,
  workspaceModalOpen: false,
  orderPreset: {
    qty: 50,
    riskMode: true,
    accountCapital: 2000,
    riskPercent: 0.5,
    riskDollars: 10,
    stopDistance: 0.2,
    plannedEntry: "",
    stopLoss: "",
    takeProfit: "",
    slippage: 0.02,
    orderType: "MKT",
    limitPrice: "",
    stopPrice: "",
    checklist: [false, false, false, false, false],
    setupType: "PMH Breakout",
    catalystType: "FDA / CLINICAL",
    catalystQuality: 4,
  },
  tradePlan: null,
  journalEntries: loadJournalEntries(),
  askbOpen: false,
  askbSymbol: null,
  keyboardOpen: true,
  commandDraft: "",
  toasts: [],

  setAuthenticated: (auth, broadcast = true) => {
    try {
      if (auth) {
        sessionStorage.setItem(AUTH_SESSION_KEY, "true");
      } else {
        sessionStorage.removeItem(AUTH_SESSION_KEY);
      }
    } catch {}
    set({ authenticated: auth });
    if (broadcast) {
      broadcastUiPatch({ authenticated: auth });
    }
  },

  setUniverse: (rows, stats) => {
    const map: Record<string, CompactUniverseRow> = {};
    for (const r of rows) {
      map[r[0]] = r;
    }
    set({ universe: rows, universeMap: map, universeStats: stats || get().universeStats });
  },

  setActiveSymbol: (sym, broadcast = true) => {
    const clean = sym.trim().toUpperCase();
    if (!clean) return;
    try {
      localStorage.setItem("nts_active_symbol", clean);
    } catch {}
    set({ activeSymbol: clean });
    if (broadcast) {
      broadcastUiPatch({ activeSymbol: clean });
    }
  },

  setSelectedPanel: (panelId) => set({ selectedPanelId: panelId }),

  setSplitRatio: (ratio) => {
    const clamped = Math.max(25, Math.min(75, Math.round(ratio * 10) / 10));
    try {
      localStorage.setItem(SPLIT_RATIO_STORAGE_KEY, String(clamped));
    } catch {}
    set({ splitRatio: clamped });
  },

  setTabletActiveMonitor: (mon) => set({ tabletActiveMonitor: mon }),

  setLayoutModeOverride: (mode) => set({ layoutModeOverride: mode }),

  setZoomedMonitor: (mon, broadcast = true) => {
    set({ zoomedMonitor: mon, maximizedWidgetId: null });
    if (broadcast) {
      broadcastUiPatch({ zoomedMonitor: mon, maximizedWidgetId: null });
    }
  },

  setMaximizedWidget: (panelId, broadcast = true) => {
    set({ maximizedWidgetId: panelId });
    if (broadcast) {
      broadcastUiPatch({ maximizedWidgetId: panelId });
    }
  },

  toggleMaximizedWidget: (panelId, broadcast = true) => {
    const next = get().maximizedWidgetId === panelId ? null : panelId;
    set({ maximizedWidgetId: next, selectedPanelId: panelId });
    if (broadcast) {
      broadcastUiPatch({ maximizedWidgetId: next });
    }
  },

  setCustomizeMode: (on) => set({ customizeMode: on }),
  setWorkspaceModalOpen: (open) => set({ workspaceModalOpen: open }),

  selectPreset: (presetId, broadcast = true) => {
    const presets = get().presets;
    const target = presets.find((p) => p.id === presetId);
    if (!target) return;
    const monitors = deriveMonitors(presets, presetId);
    const nextSelected = findTargetMon2PanelId(target, "m2-des");
    persistWorkspaces(presets, presetId);
    set({
      activePresetId: presetId,
      monitors,
      selectedPanelId: nextSelected,
      zoomedMonitor: null,
      maximizedWidgetId: null,
    });
    if (broadcast) {
      broadcastUiPatch({ activePresetId: presetId, presets, monitors, zoomedMonitor: null, maximizedWidgetId: null });
    }
  },

  createPreset: (name, basePresetId) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const presets = get().presets;
    const base = presets.find((p) => p.id === (basePresetId || get().activePresetId)) || BUILTIN_PRESETS[0];
    const cloned = clonePreset(base);
    const id = `custom-${Date.now().toString(36)}`;
    cloned.id = id;
    cloned.name = trimmed;
    cloned.builtIn = false;
    cloned.description = `Custom NTS workspace based on ${base.name}`;
    const nextPresets = [...presets, cloned];
    const monitors = deriveMonitors(nextPresets, id);
    persistWorkspaces(nextPresets, id);
    set({
      presets: nextPresets,
      activePresetId: id,
      monitors,
      zoomedMonitor: null,
      maximizedWidgetId: null,
    });
    broadcastUiPatch({ presets: nextPresets, activePresetId: id, monitors });
  },

  renamePreset: (presetId, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const nextPresets = get().presets.map((p) => (p.id === presetId ? { ...p, name: trimmed } : p));
    persistWorkspaces(nextPresets, get().activePresetId);
    set({ presets: nextPresets });
    broadcastUiPatch({ presets: nextPresets });
  },

  deletePreset: (presetId) => {
    const presets = get().presets;
    const target = presets.find((p) => p.id === presetId);
    if (!target || target.builtIn) return;
    const nextPresets = presets.filter((p) => p.id !== presetId);
    const nextActiveId =
      get().activePresetId === presetId ? nextPresets[0]?.id || "nts-default-dual" : get().activePresetId;
    const monitors = deriveMonitors(nextPresets, nextActiveId);
    persistWorkspaces(nextPresets, nextActiveId);
    set({
      presets: nextPresets,
      activePresetId: nextActiveId,
      monitors,
      zoomedMonitor: null,
      maximizedWidgetId: null,
    });
    broadcastUiPatch({ presets: nextPresets, activePresetId: nextActiveId, monitors });
  },

  resetPresets: () => {
    const fresh = clonePreset(BUILTIN_PRESETS);
    const activeId = "nts-default-dual";
    const monitors = deriveMonitors(fresh, activeId);
    persistWorkspaces(fresh, activeId);
    set({
      presets: fresh,
      activePresetId: activeId,
      monitors,
      splitRatio: 50,
      selectedPanelId: "m2-des",
      zoomedMonitor: null,
      maximizedWidgetId: null,
      customizeMode: false,
    });
    broadcastUiPatch({ presets: fresh, activePresetId: activeId, monitors, zoomedMonitor: null, maximizedWidgetId: null });
  },

  swapPanelWidget: (panelId, widgetId, broadcast = true) => {
    const fn = WIDGET_TO_FN[widgetId] || "GPO";
    get().setPanelFunction(panelId, fn, undefined, undefined, broadcast);
  },

  updateActivePresetGrid: (cols, rows) => {
    const activeId = get().activePresetId;
    const nextPresets = get().presets.map((p) => {
      if (p.id !== activeId) return p;
      if (p.mode === "dual" && p.monitors) {
        return {
          ...p,
          monitors: {
            ...p.monitors,
            2: {
              ...p.monitors[2],
              gridTemplateColumns: cols,
              gridTemplateRows: rows,
            },
          },
        };
      }
      if (p.mode === "single" && p.singleGrid) {
        return {
          ...p,
          singleGrid: {
            ...p.singleGrid,
            gridTemplateColumns: cols,
            gridTemplateRows: rows,
          },
        };
      }
      return p;
    });
    const monitors = deriveMonitors(nextPresets, activeId);
    persistWorkspaces(nextPresets, activeId);
    set({ presets: nextPresets, monitors });
    broadcastUiPatch({ presets: nextPresets, monitors });
  },

  setPanelFunction: (panelId, fn, pinnedSymbol, compSymbols, broadcast = true) => {
    const activeId = get().activePresetId;
    const widgetId = FN_TO_WIDGET[fn];
    let updated = false;

    const patchPanel = (p: PanelConfig): PanelConfig => ({
      ...p,
      fn,
      widgetId: widgetId || p.widgetId,
      symbol: pinnedSymbol !== undefined ? pinnedSymbol : p.symbol,
      symbols: compSymbols || p.symbols,
    });

    const nextPresets = get().presets.map((preset) => {
      if (preset.id !== activeId) return preset;
      if (preset.mode === "single" && preset.singleGrid) {
        const idx = preset.singleGrid.panels.findIndex((p) => p.id === panelId);
        if (idx >= 0) {
          updated = true;
          const nextPanels = [...preset.singleGrid.panels];
          nextPanels[idx] = patchPanel(nextPanels[idx]);
          return { ...preset, singleGrid: { ...preset.singleGrid, panels: nextPanels } };
        }
      }
      if (preset.monitors) {
        const nextMonitors = { ...preset.monitors };
        for (const key of [1, 2] as const) {
          const m = nextMonitors[key];
          const idx = m.panels.findIndex((p) => p.id === panelId);
          if (idx >= 0) {
            updated = true;
            const nextPanels = [...m.panels];
            nextPanels[idx] = patchPanel(nextPanels[idx]);
            nextMonitors[key] = { ...m, panels: nextPanels };
            break;
          }
        }
        if (updated) return { ...preset, monitors: nextMonitors };
      }
      return preset;
    });

    if (updated) {
      const monitors = deriveMonitors(nextPresets, activeId);
      persistWorkspaces(nextPresets, activeId);
      set({ presets: nextPresets, monitors });
      if (broadcast) broadcastUiPatch({ presets: nextPresets, monitors });
    }
  },

  togglePanelPin: (panelId) => {
    const active = get().activeSymbol;
    const activeId = get().activePresetId;
    let updated = false;

    const nextPresets = get().presets.map((preset) => {
      if (preset.id !== activeId) return preset;
      if (preset.mode === "single" && preset.singleGrid) {
        const idx = preset.singleGrid.panels.findIndex((p) => p.id === panelId);
        if (idx >= 0) {
          updated = true;
          const nextPanels = [...preset.singleGrid.panels];
          nextPanels[idx] = { ...nextPanels[idx], symbol: nextPanels[idx].symbol ? null : active };
          return { ...preset, singleGrid: { ...preset.singleGrid, panels: nextPanels } };
        }
      }
      if (preset.monitors) {
        const nextMonitors = { ...preset.monitors };
        for (const key of [1, 2] as const) {
          const m = nextMonitors[key];
          const idx = m.panels.findIndex((p) => p.id === panelId);
          if (idx >= 0) {
            updated = true;
            const nextPanels = [...m.panels];
            nextPanels[idx] = { ...nextPanels[idx], symbol: nextPanels[idx].symbol ? null : active };
            nextMonitors[key] = { ...m, panels: nextPanels };
            break;
          }
        }
        if (updated) return { ...preset, monitors: nextMonitors };
      }
      return preset;
    });

    if (updated) {
      const monitors = deriveMonitors(nextPresets, activeId);
      persistWorkspaces(nextPresets, activeId);
      set({ presets: nextPresets, monitors });
      broadcastUiPatch({ presets: nextPresets, monitors });
    }
  },

  setScannerFilter: (flt) => {
    const next = { ...get().scannerFilter, ...flt };
    set({ scannerFilter: next });
  },

  setOrderPreset: (patch) => set({ orderPreset: { ...get().orderPreset, ...patch } }),

  setTradePlan: (plan, broadcast = true) => {
    set({ tradePlan: plan });
    if (broadcast) {
      broadcastUiPatch({ tradePlan: plan });
    }
  },

  addJournalEntry: (entry) => {
    const next: NtsJournalEntry[] = [
      { ...entry, id: `jrnl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}` },
      ...get().journalEntries,
    ];
    persistJournalEntries(next);
    set({ journalEntries: next });
  },

  updateJournalEntry: (id, patch) => {
    const next = get().journalEntries.map((e) => (e.id === id ? { ...e, ...patch } : e));
    persistJournalEntries(next);
    set({ journalEntries: next });
  },

  deleteJournalEntry: (id) => {
    const next = get().journalEntries.filter((e) => e.id !== id);
    persistJournalEntries(next);
    set({ journalEntries: next });
  },

  replaceJournalEntries: (entries) => {
    persistJournalEntries(entries);
    set({ journalEntries: entries });
  },

  setAskbOpen: (open, sym) =>
    set({ askbOpen: open, askbSymbol: sym || get().askbSymbol || get().activeSymbol }),

  setKeyboardOpen: (open) => set({ keyboardOpen: open }),

  setCommandDraft: (val) => set({ commandDraft: val }),

  pushToast: (text, tone = "amber") => {
    const id = Math.random().toString(36).slice(2, 9);
    const next = [...get().toasts.slice(-4), { id, text, tone, ts: Date.now() }];
    set({ toasts: next });
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 3500);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  setWsOpen: (open) => set((s) => ({ wsStatus: { ...s.wsStatus, wsOpen: open } })),

  setWsWaking: (waking) => set((s) => ({ wsStatus: { ...s.wsStatus, waking } })),

  applyWsBatch: (batch) =>
    set((state) => {
      let nextQuotes = state.quotes;
      if (batch.ticks && batch.ticks.length > 0) {
        nextQuotes = { ...state.quotes };
        for (const t of batch.ticks) {
          const prev = nextQuotes[t.symbol] || {};
          nextQuotes[t.symbol] = { ...prev, ...t };
        }
      }

      let nextTrades = state.trades;
      if (batch.trades && batch.trades.length > 0) {
        nextTrades = { ...state.trades };
        const grouped: Record<string, TradePrint[]> = {};
        for (const tr of batch.trades) {
          (grouped[tr.symbol] ||= []).push(tr);
        }
        for (const [sym, items] of Object.entries(grouped)) {
          const existing = nextTrades[sym] || [];
          const combined = [...items.slice().reverse(), ...existing];
          nextTrades[sym] = combined.slice(0, MAX_TRADES_PER_SYMBOL);
        }
      }

      let nextDepths = state.depths;
      if (batch.depths && batch.depths.length > 0) {
        nextDepths = { ...state.depths };
        for (const d of batch.depths) {
          nextDepths[d.symbol] = d;
        }
      }

      let nextNews = state.news;
      if (batch.news && batch.news.length > 0) {
        const seen = new Set(state.news.map((n) => n.title));
        const fresh = batch.news.filter((n) => !seen.has(n.title));
        nextNews = [...fresh, ...state.news].slice(0, 120);
      }

      // Auto-capture newly closed paper trades into the 15-Category NTS Trade Journal
      let nextJournal = state.journalEntries;
      if (batch.portfolio?.closedTrades && batch.portfolio.closedTrades.length > 0) {
        const existingSourceIds = new Set(
          state.journalEntries.map((j) => j.sourceTradeId).filter(Boolean) as string[]
        );
        const newEntries: NtsJournalEntry[] = [];
        for (const ct of batch.portfolio.closedTrades) {
          if (!ct.id || existingSourceIds.has(ct.id)) continue;
          existingSourceIds.add(ct.id);
          const q = nextQuotes[ct.symbol] || {};
          const op = state.orderPreset;
          const stopVal =
            ct.stopPrice ??
            (op.stopLoss && !Number.isNaN(parseFloat(op.stopLoss)) ? parseFloat(op.stopLoss) : null);
          let rMult = ct.rMultiple ?? null;
          if (rMult === null && stopVal !== null && Math.abs(ct.entryPrice - stopVal) > 1e-6) {
            const pts =
              ct.sideClosed === "LONG" ? ct.exitPrice - ct.entryPrice : ct.entryPrice - ct.exitPrice;
            rMult = Math.round((pts / Math.abs(ct.entryPrice - stopVal)) * 100) / 100;
          } else if (rMult === null && op.riskDollars > 0) {
            rMult = Math.round((ct.pnl / op.riskDollars) * 100) / 100;
          }
          const uncheckedCount = op.checklist.filter((c) => !c).length;
          newEntries.push({
            id: `jrnl-${ct.id}`,
            sourceTradeId: ct.id,
            ticker: ct.symbol,
            date: new Date(ct.ts || Date.now()).toISOString().slice(0, 16).replace("T", " "),
            catalystType: op.catalystType || "MOMENTUM / NEWS",
            catalystQuality: op.catalystQuality || 3,
            marketCap: fmtCompact(q.marketCap),
            floatShares: fmtCompact(q.floatShares || q.sharesOutstanding),
            premarketChangePct: q.preMarketChangePercent ?? q.changePercent ?? null,
            rvol: q.rvol ?? null,
            entryPrice: ct.entryPrice,
            stopPrice: stopVal,
            exitPrice: ct.exitPrice,
            positionSize: ct.qty,
            netPnl: ct.pnl,
            rMultiple: rMult,
            setupType: op.setupType || "PMH Breakout",
            ruleViolations: uncheckedCount > 0 ? `${uncheckedCount} checklist items unchecked` : "None",
            tradeNotes: `${ct.sideClosed} closed @ $${ct.exitPrice.toFixed(2)}`,
          });
        }
        if (newEntries.length > 0) {
          nextJournal = [...newEntries, ...state.journalEntries];
          persistJournalEntries(nextJournal);
        }
      }

      return {
        quotes: nextQuotes,
        trades: nextTrades,
        depths: nextDepths,
        scannerRows: batch.scanner ? batch.scanner.rows : state.scannerRows,
        scannerMeta: batch.scanner
          ? {
              universeCount: batch.scanner.universeCount,
              coveredCount: batch.scanner.coveredCount,
              ts: batch.scanner.ts,
            }
          : state.scannerMeta,
        halts: batch.halts ?? state.halts,
        news: nextNews,
        portfolio: batch.portfolio ?? state.portfolio,
        journalEntries: nextJournal,
        wsStatus: batch.status ? { ...state.wsStatus, ...batch.status } : state.wsStatus,
      };
    }),

  applyBroadcastPatch: (patch) => {
    const updates: Partial<TradingState> = {};
    if (typeof patch.authenticated === "boolean") {
      updates.authenticated = patch.authenticated;
      try {
        if (patch.authenticated) sessionStorage.setItem(AUTH_SESSION_KEY, "true");
        else sessionStorage.removeItem(AUTH_SESSION_KEY);
      } catch {}
    }
    if (typeof patch.activeSymbol === "string") {
      updates.activeSymbol = patch.activeSymbol;
    }
    if (Array.isArray(patch.presets)) {
      updates.presets = patch.presets;
    }
    if (typeof patch.activePresetId === "string") {
      updates.activePresetId = patch.activePresetId;
    }
    if (patch.monitors) {
      updates.monitors = patch.monitors;
    } else if (updates.presets || updates.activePresetId) {
      updates.monitors = deriveMonitors(
        updates.presets || get().presets,
        updates.activePresetId || get().activePresetId
      );
    }
    if (patch.zoomedMonitor !== undefined) {
      updates.zoomedMonitor = patch.zoomedMonitor;
    }
    if (patch.maximizedWidgetId !== undefined) {
      updates.maximizedWidgetId = patch.maximizedWidgetId;
    }
    if (patch.tradePlan !== undefined) {
      updates.tradePlan = patch.tradePlan;
    }
    if (Object.keys(updates).length > 0) {
      set(updates);
    }
  },
}));

// Wire BroadcastChannel listener once
const bc = getTerminalChannel();
if (bc) {
  bc.onmessage = (ev) => {
    const data = ev.data;
    if (data && data.sender !== WINDOW_ID && data.type === "SYNC_STATE" && data.patch) {
      useTradingStore.getState().applyBroadcastPatch(data.patch);
    }
  };
}
