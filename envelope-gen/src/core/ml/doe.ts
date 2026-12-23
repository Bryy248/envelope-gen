// Parameter spaces, context signature, design of experiments, sensitivity and Bayesian optimisation runs.
// Legacy `mlParams` (+v5 TYML), `ctxSig` (+v5), `runDOE`, `sensRun`, `boRun`, `MET`, `PFEAT`.
import type { Ctx } from '../context';
import { NEW_TYPOLOGIES, type NewTypology } from '../data/tables';
import { evalFull, scoreParams, type EvalSummary } from '../evaluate';
import type { DesignParams } from '../types';
import { boNext, denorm, lhs, normp, type ParamRange } from './bo';
import { gpFit, type GpModel } from './gp';

export interface JobOptions {
  onProgress?: (message: string, fraction: number) => void;
  signal?: AbortSignal;
  /** yield to the event loop (main-thread fallback); a no-op inside the worker */
  tick?: () => Promise<void>;
}

export class CancelledError extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'AbortError';
  }
}
export const checkAbort = (o?: JobOptions): void => {
  if (o?.signal?.aborted) throw new CancelledError();
};

export type MetricKey = 'ottv' | 'sDA' | 'ASE' | 'cost' | 'red' | 'load' | 'runoff' | 'aes';
/** Metrics offered in the Insights selectors. Legacy `MET`. */
export const MET: readonly (readonly [MetricKey, string])[] = [
  ['ottv', 'OTTV (W/m²)'],
  ['sDA', 'sDA (%)'],
  ['ASE', 'ASE (%)'],
  ['cost', 'Cost ($)'],
  ['red', 'OTTV reduction (%)'],
  ['load', 'Wind load (kPa)'],
  ['runoff', 'Runoff risk'],
  ['aes', 'Aesthetics'],
];

/** Typology parameters added to ML and the optimizer (v5). Legacy `TYML`. */
export const TYML: Record<NewTypology, ParamRange[]> = {
  dsf: [
    ['dsfW', 30, 120, 'Cavity width'],
    ['dsfTop', 0, 100, 'Top damper'],
    ['dsfBot', 0, 100, 'Bottom damper'],
    ['dsfBlind', 0, 100, 'Cavity blind'],
  ],
  bipv: [
    ['bvCov', 10, 100, 'PV coverage'],
    ['bvTilt', 0, 60, 'PV tilt'],
  ],
  origami: [
    ['orOpen', 0, 100, 'Fold opening'],
    ['orDepth', 10, 80, 'Pyramid depth'],
  ],
  green: [
    ['grLAI', 1, 5, 'Leaf area index'],
    ['grCan', 20, 100, 'Canopy density'],
    ['grIrr', 0, 100, 'Irrigation'],
  ],
  eggcrate: [
    ['egDepth', 20, 100, 'Cell depth'],
    ['egCh', -30, 30, 'Chamfer'],
    ['egAttr', 0, 100, 'Attractor'],
  ],
  etfe: [
    ['etLay', 2, 5, 'Layers'],
    ['etFrit', 10, 80, 'Fritting'],
    ['etMid', 0, 100, 'Middle-layer shading'],
  ],
};

/** Parameters the ML panels vary for the current facade type. Legacy `mlParams`. */
export function mlParams(S: DesignParams): ParamRange[] {
  const a: ParamRange[] =
    S.ftype === 'kin'
      ? [
          ['kang', 0, 90, 'Global angle'],
          ['kdepth', 50, 180, 'Blade depth'],
          ['kcl', 0, 100, 'Cluster influence'],
          ['kdl', 0, 100, 'Daylight priority'],
          ['kaper', 0, 60, 'Aperture'],
          ['sz', 0, 80, 'Size variation'],
          ['gv', 0, 60, 'Grid rhythm'],
          ['cl', 0, 85, 'Clustering'],
          ['wwr', 20, 80, 'Window ratio'],
          ['thick', 1, 10, 'Thickness'],
        ]
      : [
          ['open', 15, 70, 'Open area'],
          ['depth', 0, 70, 'Depth'],
          ['angle', 0, 70, 'Sun angle'],
          ['thick', 1, 10, 'Thickness'],
          ['sz', 0, 80, 'Size variation'],
          ['gv', 0, 60, 'Grid rhythm'],
          ['cl', 0, 85, 'Clustering'],
          ['asp', 60, 200, 'Aspect'],
          ['wwr', 20, 80, 'Window ratio'],
          ['alb', 20, 85, 'Albedo'],
        ];
  const t = TYML[S.ftype as NewTypology];
  return t ? a.concat(t) : a;
}

/** Features used by PCA. Legacy `PFEAT` after v5 appended the typology keys. */
export const PFEAT: string[] = (() => {
  const f = [
    'open',
    'depth',
    'angle',
    'thick',
    'sz',
    'gv',
    'cl',
    'asp',
    'wwr',
    'alb',
    'kdepth',
    'kang',
    'kdl',
    'kcl',
    'kaper',
  ];
  NEW_TYPOLOGIES.forEach((t) => TYML[t].forEach(([k]) => (f.includes(k) ? 0 : f.push(k))));
  return f;
})();

/** Signature of everything a trained model depends on. Legacy `ctxSig` (+ v5 extension). */
export function ctxSig(ctx: Ctx): string {
  const S = ctx.S;
  return (
    JSON.stringify([
      S.ftype,
      S.motif,
      S.mat,
      S.az,
      +S.lat.toFixed(1),
      +S.lon.toFixed(1),
      S.w,
      S.h,
      S.kshape,
      S.kmode,
      S.kadapt,
      !!S.polyN,
      !!S.epw,
      S.fin,
      S.oh,
      S.pl,
      S.c1h,
      S.c2h,
      S.gdir,
      S.gstr,
      S.mod,
      S.kc,
      S.kr,
      S.sfsrc,
    ]) +
    JSON.stringify([
      S.glz,
      S.gU,
      S.gSHGC,
      S.gVLT,
      S.env360,
      S.useOsm,
      ctx.osm.boxes.length,
      S.kShade,
      S.kCost,
      S.kPV,
      S.goal,
      ...NEW_TYPOLOGIES.flatMap((t) => TYML[t]).map((a) => S[a[0] as keyof DesignParams]),
    ])
  );
}

export interface DoeRow {
  u: number[];
  p: Record<string, number>;
  m: EvalSummary;
}
export interface Doe {
  rows: DoeRow[];
  keys: ParamRange[];
  ctx: string;
}

/** Latin-hypercube design of experiments over mlParams. Legacy `runDOE`. */
export async function runDOE(ctx: Ctx, n: number, o?: JobOptions): Promise<Doe> {
  const keys = mlParams(ctx.S),
    U = lhs(n, keys.length, ctx.rng),
    rows: DoeRow[] = [];
  for (let i = 0; i < n; i++) {
    checkAbort(o);
    const p = denorm(U[i], keys);
    rows.push({ u: U[i], p, m: evalFull(ctx, p as Partial<DesignParams>) });
    if (i % 4 === 3) {
      o?.onProgress?.(`Evaluating the physics model ${i + 1}/${n}…`, (i + 1) / n);
      await o?.tick?.();
    }
  }
  return { rows, keys, ctx: ctxSig(ctx) };
}

export interface Sensitivity {
  doe: Doe;
  oat: Record<string, EvalSummary[]>;
}

/** 60-sample DOE plus 7-point one-at-a-time sweeps. Legacy `sensRun`. */
export async function sensitivityRun(ctx: Ctx, o?: JobOptions): Promise<Sensitivity> {
  const doe = await runDOE(ctx, 60, {
    ...o,
    onProgress: (m, f) => o?.onProgress?.(m, f * 0.6),
  });
  const keys = doe.keys,
    base = normp(ctx.S as unknown as Record<string, unknown>, keys),
    oat: Record<string, EvalSummary[]> = {};
  for (let a = 0; a < keys.length; a++) {
    checkAbort(o);
    const arr: EvalSummary[] = [];
    for (let t = 0; t < 7; t++) {
      const u = base.slice();
      u[a] = t / 6;
      arr.push(evalFull(ctx, denorm(u, keys) as Partial<DesignParams>));
    }
    oat[keys[a][0]] = arr;
    if (a % 2) {
      o?.onProgress?.(`One-at-a-time sweeps ${a + 1}/${keys.length}…`, 0.6 + (0.4 * (a + 1)) / keys.length);
      await o?.tick?.();
    }
  }
  return { doe, oat };
}

export interface BoState {
  keys: ParamRange[];
  X: number[][];
  y: number[];
  P: Record<string, number>[];
  hist: number[];
  model: GpModel;
  bi: number;
  nextU: number[];
  nIt: number;
}

/** GP Bayesian optimisation over the composite score. Legacy `boRun`. */
export async function boRun(ctx: Ctx, nIt: number, o?: JobOptions): Promise<BoState> {
  const keys = mlParams(ctx.S),
    d = keys.length,
    X: number[][] = [],
    y: number[] = [],
    P: Record<string, number>[] = [],
    hist: number[] = [];
  const bu = normp(ctx.S as unknown as Record<string, unknown>, keys);
  const add = (u: number[]) => {
    const p = denorm(u, keys),
      s = scoreParams(ctx, p as Partial<DesignParams>).score;
    X.push(u);
    y.push(s);
    P.push(p);
    hist.push(Math.max(...y));
  };
  add(bu);
  lhs(8, d, ctx.rng).forEach((u) => add(u));
  o?.onProgress?.('Gaussian-process Bayesian optimisation running (RBF kernel, Expected Improvement)…', 0.1);
  for (let t = 0; t < nIt; t++) {
    checkAbort(o);
    const m = gpFit(X, y),
      bi = y.indexOf(Math.max(...y));
    const nx = boNext(m, y[bi], d, X[bi], ctx.rng);
    add(nx.u);
    if (t % 2) {
      o?.onProgress?.(
        `Iteration ${t + 1}/${nIt}, best score ${Math.max(...y).toFixed(3)}`,
        0.1 + (0.9 * (t + 1)) / nIt,
      );
      await o?.tick?.();
    }
  }
  const m = gpFit(X, y),
    bi = y.indexOf(Math.max(...y)),
    nx = boNext(m, y[bi], d, X[bi], ctx.rng);
  return { keys, X, y, P, hist, model: m, bi, nextU: nx.u, nIt };
}
