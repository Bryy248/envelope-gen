// v2: repeat the per-metric local search until the metric passes its target (spec v2 §2).
// Round 1 draws the same random numbers as legacy `optimizeMetric`, so with the same seed it lands on the same design.
// Facade type, motif, material and massing are never touched.
import type { Ctx } from './context';
import { computeDesign, xEval } from './evaluate';
import { clamp } from '../lib/math';
import type { DesignParams, Metrics } from './types';

export type FixMetric = 'cooling' | 'daylight' | 'glare' | 'dgp' | 'comfort' | 'wind' | 'payback';

interface FixDef {
  label: string;
  unit: string;
  digits: number;
  lowGood: boolean;
  /** default pass threshold, used to protect the other metrics */
  target: number;
  value: (o: Metrics) => number;
  /** search score, higher is better (legacy `MSCORE` where it exists) */
  score: (o: Metrics) => number;
}

const pay = (o: Metrics) => (Number.isFinite(o.pay) ? o.pay : 1e6);

export const FIX: Record<FixMetric, FixDef> = {
  cooling: {
    label: 'Cooling (OTTV)',
    unit: 'W/m²',
    digits: 1,
    lowGood: true,
    target: 35,
    value: (o) => o.ottv,
    score: (o) => -o.ottv,
  },
  daylight: {
    label: 'Daylight (sDA)',
    unit: '%',
    digits: 0,
    lowGood: false,
    target: 55,
    value: (o) => o.sDA,
    score: (o) => o.sDA - 0.4 * Math.max(0, o.ASE - 10),
  },
  glare: {
    label: 'Direct sun (ASE)',
    unit: '%',
    digits: 0,
    lowGood: true,
    target: 10,
    value: (o) => o.ASE,
    score: (o) => -o.ASE + 0.12 * o.sDA,
  },
  dgp: {
    label: 'Glare (DGP)',
    unit: '%',
    digits: 0,
    lowGood: true,
    target: 35,
    value: (o) => o.dgp || 0,
    score: (o) => -(o.dgp || 0) + 0.05 * o.sDA,
  },
  comfort: {
    label: 'Comfort (PPD)',
    unit: '%',
    digits: 0,
    lowGood: true,
    target: 10,
    value: (o) => (o.comfort ? o.comfort.ppd : 100),
    score: (o) => -(o.comfort ? o.comfort.ppd : 100),
  },
  wind: {
    label: 'Wind load',
    unit: 'kPa',
    digits: 2,
    lowGood: true,
    target: 1,
    value: (o) => o.load,
    score: (o) => -Math.abs(o.load),
  },
  payback: { label: 'Payback', unit: 'yr', digits: 1, lowGood: true, target: 10, value: pay, score: (o) => -pay(o) },
};
export const FIX_KEYS = Object.keys(FIX) as FixMetric[];

export const FIX_RANGE: Record<string, [number, number]> = {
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
export const fixKeys = (S: DesignParams): string[] =>
  S.ftype === 'kin' ? ['wwr', 'alb', 'kang', 'kdepth', 'kaper'] : ['wwr', 'oh', 'fin', 'finD', 'pl', 'alb'];

export const passes = (key: FixMetric, v: number, target: number): boolean =>
  FIX[key].lowGood ? v <= target : v >= target;

export interface FixOptions {
  key: FixMetric;
  target: number;
  maxRounds: number;
  /** penalise candidates that make another, currently passing metric fail */
  protect: boolean;
  onEval?: (p: FixPoint) => void;
}
export interface FixPoint {
  i: number;
  round: number;
  /** metric value of this candidate */
  v: number;
  /** best value so far */
  best: number;
}
export type FixStatus = 'pass' | 'stuck' | 'limit' | 'already';
export interface FixResult {
  key: FixMetric;
  target: number;
  status: FixStatus;
  rounds: number;
  evals: number;
  start: number;
  final: number;
  points: FixPoint[];
  /** every metric before and after, for side effects */
  before: Record<FixMetric, number>;
  after: Record<FixMetric, number>;
  /** the tuned controls and their new values */
  changed: Record<string, number>;
  message: string;
}

const allValues = (o: Metrics) =>
  Object.fromEntries(FIX_KEYS.map((k) => [k, FIX[k].value(o)])) as Record<FixMetric, number>;

const ROUND = 36;
const STUCK_AFTER = 3;

export function fixMetric(ctx: Ctx, o: FixOptions): FixResult {
  const S = ctx.S,
    rng = ctx.rng,
    def = FIX[o.key],
    keys = fixKeys(S);
  const base = xEval(ctx, {});
  if (!base) throw new Error('The current design could not be evaluated.');
  const before = allValues(base),
    start = before[o.key];
  const guard = o.protect ? FIX_KEYS.filter((k) => k !== o.key && passes(k, before[k], FIX[k].target)) : [];
  const score = (m: Metrics) =>
    def.score(m) - 1e4 * guard.filter((k) => !passes(k, FIX[k].value(m), FIX[k].target)).length;
  const result = (
    status: FixStatus,
    rounds: number,
    points: FixPoint[],
    best: Metrics,
    changed: Record<string, number>,
  ): FixResult => {
    const after = allValues(best);
    return {
      key: o.key,
      target: o.target,
      status,
      rounds,
      evals: points.length,
      start,
      final: after[o.key],
      points,
      before,
      after,
      changed,
      message: '',
    };
  };
  if (passes(o.key, start, o.target)) {
    const r = result('already', 0, [], base, {});
    r.message = `${def.label} already passes (${start.toFixed(def.digits)} ${def.unit}).`;
    return r;
  }
  let cur: Record<string, number> = {},
    bestM = base,
    bestSc = score(base),
    bestV = start,
    stale = 0,
    round = 0;
  const points: FixPoint[] = [];
  let status: FixStatus = 'limit';
  while (round < o.maxRounds) {
    round++;
    let improved = false;
    const from = { ...cur };
    for (let t = 0; t < ROUND; t++) {
      const span = t < 20 ? 0.5 : 0.22,
        p: Record<string, number> = {};
      keys.forEach((k) => {
        const [lo, hi] = FIX_RANGE[k],
          c = from[k] ?? (S[k as keyof DesignParams] as number),
          cv = c != null ? c : lo,
          v = clamp(cv + (rng() * 2 - 1) * (hi - lo) * span, lo, hi);
        p[k] = Math.round(v * 10) / 10;
      });
      const m = xEval(ctx, p as Partial<DesignParams>);
      if (!m) continue;
      const sc = score(m);
      if (sc > bestSc) {
        bestSc = sc;
        bestM = m;
        bestV = def.value(m);
        cur = p;
        improved = true;
      }
      const pt = { i: points.length, round, v: def.value(m), best: bestV };
      points.push(pt);
      o.onEval?.(pt);
    }
    if (passes(o.key, bestV, o.target) && !(o.protect && bestSc < -5e3)) {
      status = 'pass';
      break;
    }
    stale = improved ? 0 : stale + 1;
    if (stale >= STUCK_AFTER) {
      status = 'stuck';
      break;
    }
  }
  if (Object.keys(cur).length) {
    Object.assign(S, cur);
    computeDesign(ctx);
  }
  const r = result(status, round, points, bestM, cur);
  const f = (v: number) => v.toFixed(def.digits) + ' ' + def.unit;
  r.message =
    status === 'pass'
      ? `${def.label} now passes: ${f(start)} → ${f(r.final)} after ${round} round${round > 1 ? 's' : ''}. Facade type, motif, material and massing were kept.`
      : status === 'stuck'
        ? `${def.label} stopped improving at ${f(r.final)} (target ${f(o.target)}). The controls of this facade type have reached their limit. Try another material, glazing or facade type, or open Pareto.`
        : `${def.label} reached ${f(r.final)} after ${round} rounds (target ${f(o.target)}). Raise the round limit or try another option.`;
  return r;
}
