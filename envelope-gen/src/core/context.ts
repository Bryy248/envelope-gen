// The engine context: the state the legacy code kept in globals (S, B, M, SUN, KSTRIDE, RUNOFF, OSM, caches).
// Core functions receive it as their first argument instead of reading globals.
import { defaultParams } from './data/defaults';
import type { Build, DesignParams, Metrics, Rng, SunPos } from './types';

/** [x0, x1, y0, y1, z0, z1] axis-aligned box in facade coordinates (metres). */
export type Box6 = [number, number, number, number, number, number];

export interface OsmContext {
  boxes: Box6[];
  src: string;
}

export interface WindFieldCache {
  key: string;
  p: Float32Array | null;
  nx: number;
  ny: number;
  peak: number;
}

export type TargetKey = 'daylight' | 'glare' | 'sky' | 'shadow' | 'surface' | 'pressure' | 'carbon';
export interface LayerTargets {
  daylight: { min: number; max: number };
  glare: { max: number };
  sky: { min: number };
  shadow: { max: number };
  surface: { max: number };
  pressure: { max: number };
  carbon: { max: number };
}

export const DEFAULT_TARGETS: LayerTargets = {
  daylight: { min: 2, max: 6 },
  glare: { max: 35 },
  sky: { min: 0.5 },
  shadow: { max: 0.6 },
  surface: { max: 60 },
  pressure: { max: 0.6 },
  carbon: { max: 25 },
};

export interface Ctx {
  S: DesignParams;
  /** current build (legacy global `B`) */
  B: Build | null;
  /** current metrics (legacy global `M`) */
  M: Metrics | null;
  SUN: SunPos;
  /** EPW hour stride for the kinetic integrator (legacy `KSTRIDE`) */
  KSTRIDE: number;
  /** runoff cache for the current build (legacy `RUNOFF`) */
  RUNOFF: Record<string, number> | null;
  osm: OsmContext;
  /** result of the last outermost calc() (legacy `window.LASTCALC`) */
  lastCalc: Metrics | null;
  rng: Rng;
  /** v2: compute this design without its screen (bare-glazing zone) */
  noScreen?: boolean;
  /** single-entry wind-field cache (legacy `WF`); keyed on rounded values, kept for parity */
  wf: WindFieldCache;
  /** v3 §6.7: facade Cp from a settled CFD run of this design (used by the 2D wind layer); absent = analytic */
  cpCfd?: import('./cfd/sim').FacadeCp | null;
  /** typology irradiation cache (legacy `hvC`) */
  hv: Map<string, number>;
  /** analysis layer targets (legacy `XT`, persisted in `envgen_xt`) */
  xt: LayerTargets;
  /** called once per physics evaluation; used for job progress */
  onCalc?: () => void;
}

export function createCtx(S: DesignParams = defaultParams(), rng: Rng = Math.random): Ctx {
  return {
    S,
    B: null,
    M: null,
    SUN: { al: 0, az: 0 },
    KSTRIDE: 10,
    RUNOFF: null,
    osm: { boxes: [], src: '' },
    lastCalc: null,
    rng,
    wf: { key: '', p: null, nx: 32, ny: 48, peak: 0 },
    hv: new Map(),
    xt: JSON.parse(JSON.stringify(DEFAULT_TARGETS)) as LayerTargets,
  };
}

/** Run `fn` with temporary changes to `ctx.S`, restoring every key afterwards (legacy `save={...S}` pattern). */
export function withParams<T>(ctx: Ctx, patch: Partial<DesignParams>, fn: () => T): T {
  const save = { ...ctx.S };
  Object.assign(ctx.S, patch);
  try {
    return fn();
  } finally {
    Object.assign(ctx.S, save);
  }
}
