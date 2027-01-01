// Optimizers and searches that change the design. Legacy `runOptimize` (+v5 typology keys), `runOptimizeKinetic`,
// `compareTypes`, massing shuffle, seed shuffle, `optimizeMetric`, `compareAll`, `randCand`, `parRun`, `front`.
// Each mutates ctx.S and recomputes (legacy `run()`), returning a message for the UI.
import { clamp } from '../lib/math';
import type { Ctx } from './context';
import { ctxBlock, solarFactor } from './climate/irradiance';
import { MASSING_DEFAULTS, TYPOLOGY_PRESETS } from './data/defaults';
import {
  FACADE_TYPES,
  MATERIALS,
  ALL_MATERIAL_KEYS,
  MATERIAL_KEYS,
  MOTIFS,
  MOTIF_KEYS,
  type FacadeType,
  type NewTypology,
} from './data/tables';
import { computeDesign, evalCand, goalBonus, scoreParams, xEval, type ScoreResult } from './evaluate';
import { bayesRefine, type ParamRange } from './ml/bo';
import { checkAbort, TYML, type JobOptions } from './ml/doe';
import { ridgeRegress } from './ml/regression';
import { ridgeRefine } from './image/match';
import { calc } from './physics/calc';
import { runoffScoreFor } from './physics/wind';
import type { DesignParams, Metrics } from './types';

type P = Partial<DesignParams>;
const asP = (o: Record<string, number | string | boolean>): P => o as unknown as P;

export interface OptimizeOptions {
  /** use GP Bayesian optimisation instead of ridge refinement (Insights → BO checkbox) */
  useBo: boolean;
  /** #010: also try the market materials (default: the legacy seven, golden parity) */
  allMat?: boolean;
  /** #013: keep the material the user picked (iOS Quickstart); default off, so the search picks it */
  lockMat?: boolean;
}

/** Materials Auto-design tries, first stage. */
const materialsToTry = (S: DesignParams, opt: OptimizeOptions): readonly DesignParams['mat'][] =>
  opt.lockMat ? [S.mat] : opt.allMat ? ALL_MATERIAL_KEYS : MATERIAL_KEYS;

/** Continuous parameters for the perforated search. Legacy `PKEYS`. */
export const PKEYS: readonly ParamRange[] = [
  ['open', 15, 70],
  ['depth', 0, 70],
  ['angle', 0, 70],
  ['sz', 0, 80],
  ['gv', 0, 70],
  ['cl', 0, 85],
  ['asp', 60, 200],
  ['rot', 0, 35],
  ['rsc', 0, 25],
  ['fold', 0, 30],
];
/** Continuous parameters for the kinetic search. Legacy `KKEYS`. */
export const KKEYS: readonly ParamRange[] = [
  ['kang', 0, 90],
  ['kdepth', 50, 180],
  ['kcl', 0, 100],
  ['kdl', 0, 100],
  ['kaper', 0, 60],
  ['kskew', -30, 30],
  ['sz', 0, 80],
  ['gv', 0, 60],
  ['cl', 0, 85],
  ['rot', 0, 35],
];

const albOf = (m: DesignParams['mat']) => Math.round(MATERIALS[m][1] * 100);

/** Three-stage search: material → motif → continuous refinement. Legacy `runOptimize`. */
export function runOptimize(ctx: Ctx, opt: OptimizeOptions): string {
  const S = ctx.S,
    rng = ctx.rng;
  if (S.ftype === 'kin') return runOptimizeKinetic(ctx, opt);
  // v5: typology parameters join the continuous search
  const keys: ParamRange[] = [...PKEYS];
  (TYML[S.ftype as NewTypology] || [])
    .filter(([k]) => !keys.some((p) => p[0] === k))
    .forEach(([k, lo, hi]) => keys.push([k, lo, hi]));
  const mid = { open: 40, depth: 35, angle: 30, sz: 35, gv: 30, cl: 40, asp: 100, rot: 0, rsc: 0, fold: 0 };
  let bestMat = S.mat,
    bestMatScore = -1e9;
  materialsToTry(S, opt).forEach((ma) => {
    const r = scoreParams(ctx, { mat: ma, ...mid });
    if (r.score > bestMatScore) {
      bestMatScore = r.score;
      bestMat = ma;
    }
  });
  S.mat = bestMat;
  S.alb = albOf(bestMat);
  let bestMotif = S.motif,
    bestMotifScore = -1e9;
  MOTIF_KEYS.forEach((mo) => {
    const r = scoreParams(ctx, { motif: mo, mat: bestMat, ...mid });
    if (r.score > bestMotifScore) {
      bestMotifScore = r.score;
      bestMotif = mo;
    }
  });
  if (opt.useBo) {
    const st: Record<string, number> = {};
    keys.forEach(([k]) => (st[k] = S[k as keyof DesignParams] as number));
    const rb = bayesRefine((p) => scoreParams(ctx, { motif: bestMotif, ...asP(p) }).score, keys, st, 10, 6, rng),
      rr = scoreParams(ctx, { motif: bestMotif, ...asP(rb.p) });
    Object.assign(S, { mat: bestMat, alb: albOf(bestMat), motif: bestMotif, ...rb.p });
    computeDesign(ctx);
    return `Stage 0 picked ${MATERIALS[bestMat][0]}, stage 1 picked ${MOTIFS[bestMotif][0]}. Stage 2 used Gaussian-process Bayesian optimisation (RBF kernel, Expected Improvement; 11 initial + 6 guided physics evaluations) instead of ridge regression. Result: OTTV −${rr.red.toFixed(1)}%, wind load ${rr.load.toFixed(2)} kPa, runoff risk ${(rr.runoff * 100).toFixed(0)}%, aesthetics ${rr.aes.toFixed(2)}. Classical machine learning, not a neural network.`;
  }
  const randParams = () => {
    const p: Record<string, number> = {};
    keys.forEach(([k, lo, hi]) => (p[k] = Math.round(lo + rng() * (hi - lo))));
    return p;
  };
  const samples: { p: Record<string, number>; r: ScoreResult }[] = [];
  for (let t = 0; t < 10; t++) {
    const p = randParams();
    const r = scoreParams(ctx, { motif: bestMotif, ...asP(p) });
    samples.push({ p, r: { ...r } });
  }
  samples.sort((a, b) => b.r.score - a.r.score);
  let best = samples[0];
  const norm = (p: Record<string, number>) => keys.map(([k, lo, hi]) => (p[k] - lo) / (hi - lo));
  const X = samples.map((s) => [1, ...norm(s.p)]),
    y = samples.map((s) => s.r.score),
    beta = ridgeRegress(X, y, 0.5);
  const grad = beta.slice(1);
  for (let t = 0; t < 6; t++) {
    const p = { ...best.p };
    keys.forEach(([k, lo, hi], idx) => {
      const step = (hi - lo) * 0.15 * (rng() * 0.6 + 0.4) * (grad[idx] >= 0 ? 1 : -1) * (rng() < 0.85 ? 1 : -1);
      p[k] = Math.round(clamp(p[k] + step, lo, hi));
    });
    const r = scoreParams(ctx, { motif: bestMotif, ...asP(p) });
    if (r.score > best.r.score) best = { p, r };
  }
  Object.assign(S, { mat: bestMat, alb: albOf(bestMat), motif: bestMotif, ...best.p });
  computeDesign(ctx);
  const imgNote =
    S.img && S.img.desc && S.imgw > 0
      ? ` The loaded image counted for ${S.imgw}% of the score (opening-pattern similarity ${(best.r.sim * 100).toFixed(0)}% plus material colour match).`
      : '';
  return `Stage 0 tested all ${materialsToTry(S, opt).length} materials and picked ${MATERIALS[bestMat][0]}. Stage 1 evaluated all ${MOTIF_KEYS.length} motifs with that material and picked ${MOTIFS[bestMotif][0]}. Stage 2 sampled 10 random variations of that motif, fit a ridge-regression surrogate over open area, depth, angle, size variation, grid rhythm, clustering, aspect, rotation, scale and fold, then tried 6 refined candidates along its improving direction and confirmed each with the physics model. Result: aesthetic score ${best.r.aes.toFixed(2)}, OTTV −${best.r.red.toFixed(1)}%, wind load ${best.r.load.toFixed(2)} kPa, runoff risk ${(best.r.runoff * 100).toFixed(0)}%, mean open ${(best.r.open * 100).toFixed(0)}%. Massing is optimized separately with Shuffle massing in Base model.${imgNote}`;
}

/** Kinetic search: material → blade shape → control rule → refinement. Legacy `runOptimizeKinetic`. */
export function runOptimizeKinetic(ctx: Ctx, opt: OptimizeOptions): string {
  const S = ctx.S;
  let bestMat = S.mat,
    bm = -1e9;
  materialsToTry(S, opt).forEach((ma) => {
    const r = scoreParams(ctx, { mat: ma });
    if (r.score > bm) {
      bm = r.score;
      bestMat = ma;
    }
  });
  S.mat = bestMat;
  S.alb = albOf(bestMat);
  let bestMo = S.motif,
    bmo = -1e9;
  S.kshape = 'motif';
  MOTIF_KEYS.forEach((mo) => {
    const r = scoreParams(ctx, { motif: mo });
    if (r.score > bmo) {
      bmo = r.score;
      bestMo = mo;
    }
  });
  S.motif = bestMo;
  let rule: Pick<DesignParams, 'kmode' | 'kadapt'> = { kmode: S.kmode, kadapt: S.kadapt },
    br = -1e9;
  (
    [
      ['global', true],
      ['global', false],
      ['cluster', true],
      ['cluster', false],
    ] as const
  ).forEach(([m, a]) => {
    const r = scoreParams(ctx, { kmode: m, kadapt: a });
    if (r.score > br) {
      br = r.score;
      rule = { kmode: m, kadapt: a };
    }
  });
  const start: Record<string, number> = {};
  KKEYS.forEach(([k]) => (start[k] = S[k as keyof DesignParams] as number));
  const best = ridgeRefine(
    (p) => scoreParams(ctx, { ...rule, ...asP(p) }).score,
    KKEYS,
    start,
    12,
    6,
    ctx.rng,
    opt.useBo,
  );
  Object.assign(S, { mat: bestMat, alb: albOf(bestMat), motif: bestMo, kshape: 'motif' }, rule, best.p);
  const M = computeDesign(ctx);
  return `Kinetic search: material ${MATERIALS[bestMat][0]}; blade shape ${MOTIFS[bestMo][0]}; control rule ${rule.kmode === 'cluster' ? 'local clusters' : 'global'}, ${rule.kadapt ? 'adaptive (follows the sun)' : 'fixed angle'}; then a ridge-regression-guided refinement of angle, blade depth, cluster influence, daylight priority, aperture, skew and variation. Result: OTTV −${M.red.toFixed(1)}%, wind load ${M.load.toFixed(2)} kPa, mean annual blade angle ${M.kin ? M.kin.theta.toFixed(0) : '–'}°. Same scoring as the perforated search (heat, wind, runoff, aesthetics${S.img && S.img.desc && S.imgw > 0 ? ', image match' : ''}).`;
}

/** Best perforated vs best kinetic. Legacy `compareTypes`. */
export function compareTypes(ctx: Ctx, opt: OptimizeOptions): string {
  const S = ctx.S;
  S.ftype = 'perf';
  runOptimize(ctx, opt);
  const s1 = scoreParams(ctx, {}).score,
    c1 = { ...S };
  S.ftype = 'kin';
  runOptimizeKinetic(ctx, opt);
  const s2 = scoreParams(ctx, {}).score,
    c2 = { ...S };
  const win = s2 > s1 ? c2 : c1;
  Object.assign(S, win);
  computeDesign(ctx);
  return `Compared the best optimised perforated panel (score ${s1.toFixed(2)}) with the best optimised kinetic facade (score ${s2.toFixed(2)}). Applied: ${win.ftype === 'kin' ? 'kinetic louvers' : 'perforated panel'}. The score combines heat, wind, runoff and aesthetics (and image match when an image is loaded). Kinetic cost includes ${S.kactc} $/blade actuators (assumed).`;
}

/** Try 8 random massing combinations and keep the best. Legacy "Shuffle massing" handler. */
export function shuffleMassing(ctx: Ctx): string {
  const S = ctx.S,
    rng = ctx.rng;
  const save = { ...S },
    trials = 8;
  let best: typeof MASSING_DEFAULTS | null = null,
    bestScore = -1e9,
    bestR: Metrics | null = null;
  for (let t = 0; t < trials; t++) {
    const cfg = {
      bow: Math.round((rng() - 0.5) * 160),
      taper: Math.round((rng() - 0.5) * 80),
      twist: Math.round((rng() - 0.5) * 70),
      shear: Math.round((rng() - 0.5) * 50),
      setback: Math.round(rng() * 50),
      setbackFloor: Math.round(30 + rng() * 50),
      chamfer: Math.round(rng() * 50),
      wave: Math.round(rng() * 70),
      waveFreq: Math.round(1 + rng() * 4),
    };
    Object.assign(S, cfg);
    const blkT = ctxBlock(ctx),
      sfT = solarFactor(ctx, blkT),
      Mt = calc(ctx, ctx.B!, sfT, S.lat, blkT);
    const score = Mt.red / 100 - clamp(Mt.load / 2.5, 0, 1) * 0.25 - runoffScoreFor(ctx, ctx.B!) * 0.15;
    if (score > bestScore) {
      bestScore = score;
      best = cfg as unknown as typeof MASSING_DEFAULTS;
      bestR = Mt;
    }
  }
  Object.assign(S, save);
  if (!best || !bestR) return '';
  Object.assign(S, best);
  computeDesign(ctx);
  return `Tried ${trials} random massing combinations, scored by heat, wind load and runoff with the facade physics, and kept the best: OTTV −${bestR.red.toFixed(1)}%, wind load ${bestR.load.toFixed(2)} kPa.`;
}

/** Try 4 quick variations of the seed and pattern controls. Legacy "Shuffle seed" handler. */
export function shuffleSeed(ctx: Ctx): string {
  const S = ctx.S,
    rng = ctx.rng;
  const q = (a: number, b: number, s = 1) => Math.round((a + rng() * (b - a)) / s) * s;
  let best: P | null = null,
    bestScore = -1e9;
  for (let t = 0; t < 4; t++) {
    const p: P = {
      seed: Math.floor(rng() * 9999) + 1,
      sz: q(30, 85),
      gv: q(15, 70),
      asp: q(70, 170, 5),
      cl: q(30, 90),
    };
    const r = scoreParams(ctx, p);
    if (r.score > bestScore) {
      bestScore = r.score;
      best = p;
    }
  }
  if (!best) return '';
  Object.assign(S, best);
  computeDesign(ctx);
  return `Shuffle checked 4 quick variations of ${MOTIFS[S.motif][0]} against heat, wind and runoff and kept the best (score ${bestScore.toFixed(2)}). For a deeper search across motifs and materials, use Optimize for performance.`;
}

export type TuneMetric = 'cooling' | 'daylight' | 'glare' | 'wind' | 'payback';
export const TUNE_LABEL: Record<TuneMetric, string> = {
  cooling: 'Cooling (OTTV)',
  daylight: 'Daylight (sDA)',
  glare: 'Glare (ASE)',
  wind: 'Wind load',
  payback: 'Payback',
};
const TUNE: Record<string, [number, number]> = {
  wwr: [10, 90],
  oh: [0, 150],
  fin: [0, 6],
  finD: [10, 100],
  pl: [0, 80],
  alb: [5, 90],
  kang: [0, 90],
  kdepth: [50, 180],
  kaper: [0, 60],
};
const MSCORE: Record<TuneMetric, (o: Metrics) => number> = {
  cooling: (o) => -o.ottv,
  daylight: (o) => o.sDA - 0.4 * Math.max(0, o.ASE - 10),
  glare: (o) => -o.ASE + 0.12 * o.sDA,
  wind: (o) => -Math.abs(o.load),
  payback: (o) => -(Number.isFinite(o.pay) ? o.pay : 1e6),
};

/** Local search over the current design's continuous controls for one metric. Legacy `optimizeMetric`. */
export function optimizeMetric(ctx: Ctx, key: TuneMetric): string {
  const S = ctx.S,
    rng = ctx.rng;
  const keys =
    S.ftype === 'kin' ? ['wwr', 'alb', 'kang', 'kdepth', 'kaper'] : ['wwr', 'oh', 'fin', 'finD', 'pl', 'alb'];
  const score = MSCORE[key],
    base = xEval(ctx, {});
  if (!base) return '';
  let bestP: Record<string, number> = {},
    bestSc = score(base);
  for (let t = 0; t < 36; t++) {
    const span = t < 20 ? 0.5 : 0.22,
      p: Record<string, number> = {};
    keys.forEach((k) => {
      const [lo, hi] = TUNE[k],
        cur = S[k as keyof DesignParams] as number,
        cv = cur != null ? cur : lo,
        v = clamp(cv + (rng() * 2 - 1) * (hi - lo) * span, lo, hi);
      p[k] = Math.round(v * 10) / 10;
    });
    const o = xEval(ctx, asP(p));
    if (o) {
      const sc = score(o);
      if (sc > bestSc) {
        bestSc = sc;
        bestP = p;
      }
    }
  }
  if (Object.keys(bestP).length) {
    Object.assign(S, bestP);
    computeDesign(ctx);
    return `Tuned ${keys.join(', ')} on the current ${MOTIFS[S.motif] ? MOTIFS[S.motif][0] : S.motif} design for ${TUNE_LABEL[key]}. Motif, material and massing were kept.`;
  }
  return `${TUNE_LABEL[key]} is already near its best for the current design’s controls.`;
}

/** Random candidate for the current facade type. Legacy `randCand` (+ v4 `TYRAND`). */
export function randCand(ctx: Ctx): P {
  const S = ctx.S,
    rng = ctx.rng;
  const q = (a: number, b: number, s = 1) => Math.round((a + rng() * (b - a)) / s) * s,
    mo = MOTIF_KEYS,
    ma = MATERIAL_KEYS,
    p: P = { mat: ma[q(0, ma.length - 1)], wwr: q(25, 65), seed: q(1, 9999) };
  if (S.ftype === 'kin')
    Object.assign(p, {
      kang: q(0, 90),
      kdepth: q(50, 180, 5),
      kaper: q(0, 60, 5),
      kcl: q(0, 100, 5),
      sz: q(0, 80),
      gv: q(0, 60),
    });
  else
    Object.assign(p, {
      motif: mo[q(0, mo.length - 1)],
      open: q(15, 70),
      depth: q(0, 70),
      angle: q(0, 70),
      sz: q(0, 80),
      gv: q(0, 60),
      cl: q(0, 85),
      asp: q(60, 200, 5),
    });
  // Legacy TYRAND builds every typology's patch (17 draws) and then picks one; keep the draws for parity.
  const all: Record<string, P> = {
    dsf: { dsfW: q(30, 120, 5), dsfTop: q(0, 100, 10), dsfBot: q(0, 100, 10), dsfBlind: q(0, 100, 10) },
    bipv: { bvCov: q(10, 100, 5), bvTilt: q(0, 60, 5) },
    origami: { orOpen: q(0, 100, 10), orDepth: q(10, 80, 5) },
    green: { grLAI: q(1, 5, 0.5), grCan: q(20, 100, 10), grIrr: q(0, 100, 10) },
    eggcrate: { egDepth: q(20, 100, 5), egCh: q(-30, 30, 5), egAttr: q(0, 100, 10) },
    etfe: { etLay: q(2, 5), etFrit: q(10, 80, 5), etMid: q(0, 100, 10) },
  };
  Object.assign(p, all[S.ftype] || {});
  return p;
}

export interface ParetoPoint {
  p: P;
  ottv: number;
  sda: number;
  dgp: number;
  cost: number;
  net: number;
}

/** Sample random designs for the Pareto chart. Legacy `parRun`. */
export async function paretoSample(ctx: Ctx, N: number, o?: JobOptions): Promise<ParetoPoint[]> {
  const out: ParetoPoint[] = [];
  for (let i = 0; i < N; i++) {
    checkAbort(o);
    const p = randCand(ctx);
    try {
      const m = evalCand(ctx, p);
      out.push({ p, ottv: m.ottv, sda: m.sDA, dgp: m.dgp!, cost: m.cost, net: m.net });
    } catch (e) {
      console.warn(e);
    }
    if (i % 3 === 2) {
      o?.onProgress?.(`Exploring… ${i + 1}/${N}`, (i + 1) / N);
      await o?.tick?.();
    }
  }
  return out;
}

export type ParetoMode = 'sda' | 'dgp' | 'cost';
export const PARETO_Y: Record<ParetoMode, { k: ParetoMode; l: string; up: boolean }> = {
  sda: { k: 'sda', l: 'sDA (%)', up: true },
  dgp: { k: 'dgp', l: 'DGP (%)', up: false },
  cost: { k: 'cost', l: 'Cost ($)', up: false },
};

/** Indices of the non-dominated points (OTTV down, y per mode). Legacy `front`. */
export function paretoFront(pts: ParetoPoint[], mode: ParetoMode): number[] {
  const my = PARETO_Y[mode],
    f: number[] = [];
  pts.forEach((a, i) => {
    if (
      !pts.some(
        (b, j) =>
          j !== i &&
          b.ottv <= a.ottv &&
          (my.up ? b[my.k] >= a[my.k] : b[my.k] <= a[my.k]) &&
          (b.ottv < a.ottv || (my.up ? b[my.k] > a[my.k] : b[my.k] < a[my.k])),
      )
    )
      f.push(i);
  });
  return f;
}

export interface CompareAllRow {
  T: FacadeType;
  pre: P;
  sc: number;
  p: P;
  m: Metrics;
}

/** Best of 16 random designs for each of the 8 facade types. Legacy `compareAll`. */
export async function compareAll(ctx: Ctx, o?: JobOptions): Promise<CompareAllRow[]> {
  const S = ctx.S;
  const save = { ...S },
    rows: CompareAllRow[] = [];
  for (const T of FACADE_TYPES) {
    checkAbort(o);
    S.ftype = T;
    const pre = TYPOLOGY_PRESETS[T as NewTypology];
    if (pre) Object.assign(S, pre);
    let best: { sc: number; p: P; m: Metrics } | null = null;
    for (let i = 0; i < 16; i++) {
      const p = randCand(ctx);
      let m: Metrics;
      try {
        m = evalCand(ctx, p);
      } catch {
        continue;
      }
      const sc = m.red / 100 + goalBonus(m, S.goal) - (m.load > 1.5 ? 0.1 : 0);
      if (!best || sc > best.sc) best = { sc, p, m };
    }
    if (best) rows.push({ T, pre: pre || {}, ...best });
    Object.assign(S, save);
    o?.onProgress?.(`Comparing… ${rows.length}/${FACADE_TYPES.length} types done`, rows.length / FACADE_TYPES.length);
    await o?.tick?.();
  }
  Object.assign(S, save);
  computeDesign(ctx);
  rows.sort((a, b) => b.sc - a.sc);
  return rows;
}

/** Apply a compare-all row. Legacy "Use" button. */
export function applyCompareRow(ctx: Ctx, r: CompareAllRow): void {
  Object.assign(ctx.S, r.pre, r.p, { ftype: r.T });
  ctx.S.alb = Math.round(MATERIALS[ctx.S.mat][1] * 100);
  computeDesign(ctx);
}
