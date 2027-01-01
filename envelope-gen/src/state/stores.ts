// Zustand stores. The UI changes `useDesign` only; results are derived (see recompute.ts).
import { create } from 'zustand';
import type { Box6, LayerTargets } from '../core/context';
import { DEFAULT_TARGETS } from '../core/context';
import { defaultParams } from '../core/data/defaults';
import type { Variant } from '../core/export/tables';
import type { BoState, Doe, Sensitivity } from '../core/ml/doe';
import type { GmmResult } from '../core/ml/gmm';
import type { OutlierResult } from '../core/ml/isoforest';
import type { KnnResult } from '../core/ml/knn';
import type { NsgaResult } from '../core/ml/nsga2';
import type { PcaResult } from '../core/ml/pca';
import type { Surrogate } from '../core/ml/surrogate';
import type { CompareAllRow, ParetoMode, ParetoPoint } from '../core/optimize';
import type { Build, DesignParams, Metrics, SunPos } from '../core/types';
import { KEYS, lsGet, lsJson, lsSet } from '../lib/storage';

// ------------------------------------------------------------------ design
export type ChangeSource = 'slider' | 'commit' | 'system';

export interface DesignState {
  params: DesignParams;
  osm: { boxes: Box6[]; src: string };
  /** last change source, read by the recompute scheduler */
  source: ChangeSource;
  /** last slider key (for the surrogate fast preview) */
  sliderKey: string | null;
  set: (patch: Partial<DesignParams>, source?: ChangeSource, sliderKey?: string) => void;
  replace: (S: DesignParams, source?: ChangeSource) => void;
  setOsm: (o: { boxes: Box6[]; src: string }) => void;
}

export const useDesign = create<DesignState>((setState) => ({
  params: defaultParams(),
  osm: { boxes: [], src: '' },
  source: 'system',
  sliderKey: null,
  set: (patch, source = 'commit', sliderKey) =>
    setState((s) => ({ params: { ...s.params, ...patch }, source, sliderKey: sliderKey ?? null })),
  replace: (S, source = 'commit') => setState({ params: S, source, sliderKey: null }),
  setOsm: (osm) => setState({ osm }),
}));

// ------------------------------------------------------------------ result
export interface ResultState {
  B: Build | null;
  M: Metrics | null;
  SUN: SunPos | null;
  rev: number;
  computing: boolean;
  fast: { ottv: [number, number]; sDA: [number, number] } | null;
  /** OTTV of the last 30 results (legacy `HIST`) */
  hist: number[];
  /** metrics of the previous result, for run-over-run deltas (legacy `PREVM`) */
  prev: { ottv: number; sDA: number; ASE: number; load: number; embC: number } | null;
}
export const useResult = create<ResultState>(() => ({
  hist: [],
  prev: null,
  B: null,
  M: null,
  SUN: null,
  rev: 0,
  computing: false,
  fast: null,
}));

// ------------------------------------------------------------------ ui
export type Section = 'design' | 'performance' | 'insights' | 'library' | 'compare' | 'savings' | 'export';
export type StartPath = 'quick' | 'manual' | 'precedent' | 'compare' | 'site' | 'import';
export type BrushMode = null | 'open' | 'solid' | 'select';
export type Currency = 'USD' | 'IDR';

export interface Toast {
  id: number;
  text: string;
  tone?: 'info' | 'good' | 'warn';
}
export interface JobState {
  label: string;
  progress: number;
  message?: string;
}

export interface UiState {
  /** v4: the 3D Wind/Heat layer is shown as the full-width wind & heat studio */
  studio: boolean;
  /** #008: colour range of the analysis layers (fixed target scale, or this facade's own min–max) */
  lscale: 'target' | 'facade';
  setLscale: (v: 'target' | 'facade') => void;
  /** #015: studio background, dark like before #011 (studio) or the #011 site with sky and trees */
  studioBg: 'studio' | 'site';
  setStudioBg: (v: 'studio' | 'site') => void;
  section: Section;
  landing: boolean;
  path: StartPath | null;
  simple: boolean;
  brush: BrushMode;
  selection: string[];
  xt: LayerTargets;
  baseline: { ottv: number; sDA: number; ASE: number; load: number; embC: number; kWh: number } | null;
  currency: Currency;
  idrTariff: number;
  toasts: Toast[];
  job: JobState | null;
  notes: Record<string, string>;
  dayMap: 'df' | 'ase';
  helpOpen: boolean;
  outlineOpen: boolean;
  dxfOpen: boolean;
  /** kinetic day animation running */
  kplay: boolean;
  /** sun & glare timeline running */
  timeline: boolean;
  set: (p: Partial<Omit<UiState, 'set' | 'toast' | 'note' | 'setSimple' | 'setXt'>>) => void;
  setSimple: (v: boolean) => void;
  setXt: (xt: LayerTargets) => void;
  toast: (text: string, tone?: Toast['tone']) => void;
  note: (key: string, text: string) => void;
}

interface Prefs {
  currency: Currency;
  idrTariff: number;
}
// default PLN tariff = ASSUMPTIONS.tariffIdr (core/physics/ottv.ts; kept literal here, tests/unit/iosEngine.test.ts
// checks they match): importing the physics module into the store changes module order and breaks live slider edits
export const DEFAULT_IDR_TARIFF = 1444.7;
const prefs = lsJson<Prefs>(KEYS.prefs, { currency: 'USD', idrTariff: DEFAULT_IDR_TARIFF });
let toastId = 0;

export const useUi = create<UiState>((setState, get) => ({
  section: 'design',
  landing: true,
  path: null,
  simple: lsGet(KEYS.mode) !== 'a',
  brush: null,
  selection: [],
  xt: { ...JSON.parse(JSON.stringify(DEFAULT_TARGETS)), ...lsJson<Partial<LayerTargets>>(KEYS.xt, {}) },
  baseline: lsJson(KEYS.base, null),
  currency: prefs.currency,
  idrTariff: prefs.idrTariff,
  toasts: [],
  job: null,
  notes: {},
  dayMap: 'df',
  helpOpen: false,
  outlineOpen: false,
  dxfOpen: false,
  kplay: false,
  studio: false,
  lscale: lsGet(KEYS.lscale) === 'facade' ? 'facade' : 'target',
  setLscale: (v) => {
    setState({ lscale: v });
    lsSet(KEYS.lscale, v);
  },
  studioBg: lsGet(KEYS.studioBg) === 'site' ? 'site' : 'studio',
  setStudioBg: (v) => {
    setState({ studioBg: v });
    lsSet(KEYS.studioBg, v);
  },
  timeline: false,
  set: (p) => {
    setState(p);
    if (p.currency !== undefined || p.idrTariff !== undefined)
      lsSet(KEYS.prefs, JSON.stringify({ currency: get().currency, idrTariff: get().idrTariff }));
    if (p.baseline !== undefined) lsSet(KEYS.base, JSON.stringify(p.baseline));
  },
  setSimple: (v) => {
    setState({ simple: v });
    lsSet(KEYS.mode, v ? 's' : 'a');
  },
  setXt: (xt) => {
    setState({ xt });
    lsSet(KEYS.xt, JSON.stringify(xt));
  },
  toast: (text, tone = 'info') => {
    const id = ++toastId;
    setState((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, tone }] }));
    setTimeout(() => setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 5200);
  },
  note: (key, text) => setState((s) => ({ notes: { ...s.notes, [key]: text } })),
}));

// ------------------------------------------------------------------ library
export interface LibraryState {
  variants: Variant[];
  loaded: boolean;
  setVariants: (v: Variant[]) => void;
}
export const useLibrary = create<LibraryState>((setState) => ({
  variants: [],
  loaded: false,
  setVariants: (variants) => setState({ variants }),
}));

// ------------------------------------------------------------------ ML (memory only)
export interface MlState {
  tab: number;
  useBo: boolean;
  fast: boolean;
  seed: number | null;
  doe: Doe | null;
  sens: Sensitivity | null;
  bo: BoState | null;
  pca: PcaResult | null;
  nsga: (NsgaResult & { sel: number }) | null;
  knn: KnnResult | null;
  gmm: GmmResult | null;
  sur: Surrogate | null;
  outliers: OutlierResult | null;
  pareto: ParetoPoint[];
  paretoMode: ParetoMode;
  compareAll: CompareAllRow[] | null;
  set: (p: Partial<Omit<MlState, 'set'>>) => void;
}
export const useMl = create<MlState>((setState) => ({
  tab: 0,
  useBo: false,
  fast: false,
  seed: null,
  doe: null,
  sens: null,
  bo: null,
  pca: null,
  nsga: null,
  knn: null,
  gmm: null,
  sur: null,
  outliers: null,
  pareto: [],
  paretoMode: 'sda',
  compareAll: null,
  set: (p) => setState(p),
}));

// ------------------------------------------------------------------ history (undo/redo)
export interface HistoryState {
  /** parameter snapshots (legacy workspace undo, max 40) */
  undo: string[];
  /** panel-override snapshots for the brush (legacy, max 50) */
  ovUndo: string[];
  ovRedo: string[];
  set: (p: Partial<Omit<HistoryState, 'set'>>) => void;
}
export const useHistory = create<HistoryState>((setState) => ({
  undo: [],
  ovUndo: [],
  ovRedo: [],
  set: (p) => setState(p),
}));
