// v3 §2: optimise only the sizes of facade components (depth, spacing, width, pitch, angle) for performance — the
// "enhance an existing facade" step after reading a client's photo. Type, openings, colours and count stay as they are.
import { clamp } from '../lib/math';
import { createCtx, type Ctx } from './context';
import type { FacadeComponent } from './components';
import { computeDesign } from './evaluate';
import type { DesignParams, Metrics } from './types';

export type CompGoal = 'balanced' | 'cooling' | 'daylight' | 'glare';
export const COMP_GOALS: readonly (readonly [CompGoal, string])[] = [
  ['balanced', 'Balanced'],
  ['cooling', 'Cooling (OTTV)'],
  ['daylight', 'Daylight (sDA)'],
  ['glare', 'Direct sun (ASE)'],
];

export interface CompLimits {
  /** largest projection a component may get (m) */
  maxDepth: number;
  /** closest fin spacing (m) */
  minSpacing: number;
  /** closest louver slat pitch (m) */
  minPitch: number;
}
export const DEFAULT_LIMITS: CompLimits = { maxDepth: 1.2, minSpacing: 0.6, minPitch: 0.06 };

/** Goal score, higher is better. Balanced weighs every metric against its target so none is sacrificed. */
export function goalScore(goal: CompGoal, m: Metrics): number {
  const dgp = m.dgp ?? 0;
  if (goal === 'cooling') return -m.ottv;
  if (goal === 'daylight') return m.sDA - 0.4 * Math.max(0, m.ASE - 10);
  if (goal === 'glare') return -m.ASE + 0.12 * m.sDA;
  return -m.ottv / 35 + 0.6 * (m.sDA / 55) - 0.4 * (m.ASE / 10) - 0.3 * Math.max(0, (dgp - 35) / 10);
}

interface Knob {
  ci: number;
  key: 'depth' | string;
  lo: number;
  hi: number;
  step: number;
}

/** The tunable sizes of each component, within buildable limits. Explicit fin positions from a photo stay fixed. */
export function knobsOf(comps: FacadeComponent[], L: CompLimits): Knob[] {
  const out: Knob[] = [];
  comps.forEach((c, ci) => {
    if (c.hidden || c.kind === 'screen') return;
    out.push({ ci, key: 'depth', lo: 0.05, hi: L.maxDepth, step: 0.05 });
    if (c.kind === 'fin') {
      if (!(typeof c.params.xs === 'string' && c.params.xs))
        out.push({ ci, key: 'spacing', lo: L.minSpacing, hi: 6, step: 0.05 });
      out.push({ ci, key: 'width', lo: 0.05, hi: 1, step: 0.01 });
    } else if (c.kind === 'louver') {
      out.push({ ci, key: 'pitch', lo: L.minPitch, hi: 0.5, step: 0.01 });
      out.push({ ci, key: 'angle', lo: -45, hi: 45, step: 1 });
    } else if (c.kind === 'frame') out.push({ ci, key: 'width', lo: 0.02, hi: 0.3, step: 0.01 });
  });
  return out;
}

const get = (comps: FacadeComponent[], k: Knob): number => {
  const c = comps[k.ci];
  if (k.key === 'depth') return c.depth;
  const v = c.params[k.key];
  return typeof v === 'number' ? v : (k.lo + k.hi) / 2;
};
function withValues(comps: FacadeComponent[], knobs: Knob[], vals: number[]): FacadeComponent[] {
  const out = comps.map((c) => ({ ...c, params: { ...c.params } }));
  knobs.forEach((k, i) => {
    const c = out[k.ci],
      v = +(Math.round(clamp(vals[i], k.lo, k.hi) / k.step) * k.step).toFixed(4);
    if (k.key === 'depth') {
      c.depth = v;
      c.assumedDepth = false;
    } else c.params[k.key] = v;
    c.edited = true;
  });
  return out;
}

export interface CompPoint {
  i: number;
  round: number;
  v: number;
  best: number;
}
export interface CompOptResult {
  goal: CompGoal;
  status: 'improved' | 'unchanged';
  rounds: number;
  start: number;
  final: number;
  points: CompPoint[];
  components: FacadeComponent[];
  before: { ottv: number; sDA: number; ASE: number; dgp: number; cost: number };
  after: { ottv: number; sDA: number; ASE: number; dgp: number; cost: number };
  changed: { id: string; label: string; from: number; to: number }[];
}

const summary = (m: Metrics) => ({ ottv: m.ottv, sDA: m.sDA, ASE: m.ASE, dgp: m.dgp ?? 0, cost: m.cost });
const PASS = {
  ottv: (v: number) => v <= 35,
  sDA: (v: number) => v >= 55,
  ASE: (v: number) => v <= 10,
  dgp: (v: number) => v <= 35,
};

export interface CompOptOptions {
  goal: CompGoal;
  limits: CompLimits;
  maxRounds: number;
  protect: boolean;
  onEval?: (p: CompPoint) => void;
}

export function optimizeComponents(ctx: Ctx, o: CompOptOptions): CompOptResult {
  const S0 = ctx.S,
    comps0 = S0.components ?? [];
  const evalWith = (comps: FacadeComponent[]): Metrics => {
    const c = createCtx({ ...S0, ov: { ...S0.ov }, components: comps } as DesignParams, ctx.rng);
    c.osm = ctx.osm;
    c.xt = ctx.xt;
    return computeDesign(c);
  };
  const knobs = knobsOf(comps0, o.limits);
  const base = evalWith(comps0),
    before = summary(base);
  // with "protect", a candidate that makes a passing metric fail is ranked below every candidate that does not
  const guard = (m: Metrics) =>
    o.protect
      ? (Object.keys(PASS) as (keyof typeof PASS)[]).filter((k) => PASS[k](before[k]) && !PASS[k](summary(m)[k])).length
      : 0;
  const score = (m: Metrics) => goalScore(o.goal, m) - 1e3 * guard(m);
  let bestVals = knobs.map((k) => get(comps0, k)),
    bestM = base,
    bestSc = score(base),
    stale = 0,
    round = 0;
  const start = goalScore(o.goal, base),
    points: CompPoint[] = [];
  const rng = ctx.rng;
  if (knobs.length)
    while (round < o.maxRounds) {
      round++;
      let improved = false;
      const from = bestVals.slice();
      for (let t = 0; t < 24; t++) {
        const span = t < 12 ? 0.5 : 0.2;
        const vals = knobs.map((k, i) => clamp(from[i] + (rng() * 2 - 1) * (k.hi - k.lo) * span, k.lo, k.hi));
        const m = evalWith(withValues(comps0, knobs, vals)),
          sc = score(m);
        if (sc > bestSc) {
          bestSc = sc;
          bestM = m;
          bestVals = vals;
          improved = true;
        }
        const pt = { i: points.length, round, v: goalScore(o.goal, m), best: goalScore(o.goal, bestM) };
        points.push(pt);
        o.onEval?.(pt);
      }
      stale = improved ? 0 : stale + 1;
      if (stale >= 2) break;
    }
  const improvedAny = bestM !== base;
  const components = improvedAny ? withValues(comps0, knobs, bestVals) : comps0;
  const changed = improvedAny
    ? knobs
        .map((k) => ({ k, from: get(comps0, k), to: get(components, k) }))
        .filter((x) => Math.abs(x.to - x.from) > 1e-9)
        .map(({ k, from, to }) => ({ id: comps0[k.ci].id, label: `${comps0[k.ci].kind} ${k.key}`, from, to }))
    : [];
  return {
    goal: o.goal,
    status: improvedAny ? 'improved' : 'unchanged',
    rounds: round,
    start,
    final: goalScore(o.goal, bestM),
    points,
    components,
    before,
    after: summary(bestM),
    changed,
  };
}
