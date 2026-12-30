// #012 Find sweet spots: the designs whose worst "Results at a glance" metric is as good as possible. Each metric is
// put on 0…1 against the range this facade type can reach (0 = the best value found, 1 = the worst), and a candidate
// scores by its worst metric (minimax), ties broken by the mean. A metric that is always high, such as payback, then
// counts by how close it gets to its own best, so no metric is given up far for the others.
// Seeded RNG and a Fisher–Yates shuffle, so every JS engine finds the same designs (unlike BUGS.md #1).
import { clamp, mulberry32 } from '../lib/math';
import type { Ctx } from './context';
import { ALL_MATERIAL_KEYS, GLAZING_KEYS, MATERIALS, NOT_TYPICAL, type MaterialKey } from './data/tables';
import { xEval } from './evaluate';
import { FIX, FIX_RANGE, type FixMetric } from './fixMetric';
import { CancelledError, mlParams, type JobOptions } from './ml/doe';
import type { DesignParams, Metrics } from './types';

/** The six tiles of Results at a glance. */
export const SWEET_KEYS: FixMetric[] = ['cooling', 'daylight', 'glare', 'dgp', 'comfort', 'payback'];
/** Payback is capped here before normalising (a 400-year payback is not 8 × worse than a 50-year one). */
export const PAYBACK_CAP = 60;

export type SweetPatch = Partial<Record<keyof DesignParams, number | string>>;
export interface SweetRow {
  patch: SweetPatch;
  values: Record<FixMetric, number>;
  /** 0 = best found, 1 = worst found, per metric */
  norm: Record<FixMetric, number>;
  /** worst normalised metric (lower is better) */
  score: number;
  mean: number;
}
export interface SweetResult {
  current: SweetRow;
  spots: SweetRow[];
  evals: number;
  /** best and worst found per metric, in metric units */
  range: Record<FixMetric, [number, number]>;
}
export interface SweetOptions {
  /** candidates in the first sweep (default 360) */
  n?: number;
  seed?: number;
}

const val = (k: FixMetric, m: Metrics) => {
  const v = FIX[k].value(m);
  return k === 'payback' ? Math.min(Number.isFinite(v) ? v : PAYBACK_CAP, PAYBACK_CAP) : v;
};

function shuffle<T>(a: T[], rng: () => number): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Numeric parameters searched for this facade type, with ranges. Albedo follows the material. */
export function sweetKeys(S: DesignParams): [string, number, number][] {
  const out = new Map<string, [number, number]>();
  for (const [k, lo, hi] of mlParams(S)) if (k !== 'alb') out.set(k, [lo, hi]);
  for (const k of S.ftype === 'kin' ? [] : ['oh', 'fin', 'finD', 'pl']) out.set(k, FIX_RANGE[k]);
  return [...out].map(([k, [lo, hi]]) => [k, lo, hi]);
}

const materialsFor = (S: DesignParams): MaterialKey[] =>
  ALL_MATERIAL_KEYS.filter((m) => !(NOT_TYPICAL[S.ftype] ?? []).includes(m));

export async function sweetSpots(ctx: Ctx, opts: SweetOptions = {}, o?: JobOptions): Promise<SweetResult> {
  const S = ctx.S,
    rng = mulberry32((opts.seed ?? S.seed ?? 1) >>> 0),
    keys = sweetKeys(S),
    mats = materialsFor(S),
    N = opts.n ?? 360,
    rows: { patch: SweetPatch; values: Record<FixMetric, number> }[] = [];
  let evals = 0;
  const evaluate = (patch: SweetPatch) => {
    evals++;
    const m = xEval(ctx, patch as Partial<DesignParams>);
    if (!m) return;
    const values = Object.fromEntries(SWEET_KEYS.map((k) => [k, val(k, m)])) as Record<FixMetric, number>;
    if (SWEET_KEYS.every((k) => Number.isFinite(values[k]))) rows.push({ patch, values });
  };
  const check = () => {
    if (o?.signal?.aborted) throw new CancelledError();
  };
  evaluate({});
  if (!rows.length) throw new Error('The current design could not be evaluated.');
  // sweep: a Latin hypercube over the numeric parameters, glazing and material drawn per sample
  const strata = keys.map(() =>
    shuffle(
      Array.from({ length: N }, (_v, i) => i),
      rng,
    ),
  );
  for (let i = 0; i < N; i++) {
    check();
    const patch: SweetPatch = {};
    keys.forEach(([k, lo, hi], j) => {
      const t = (strata[j][i] + rng()) / N;
      patch[k as keyof DesignParams] = Math.round(lo + (hi - lo) * t);
    });
    const mat = mats[Math.floor(rng() * mats.length)];
    patch.mat = mat;
    patch.alb = Math.round(MATERIALS[mat][1] * 100);
    patch.glz = GLAZING_KEYS[Math.floor(rng() * GLAZING_KEYS.length)];
    evaluate(patch);
    if (i % 6 === 5) {
      o?.onProgress?.(`Trying designs… ${i + 1}/${N}`, ((i + 1) / N) * 0.75);
      await o?.tick?.();
    }
  }
  // refine: small steps around the eight most balanced designs so far
  const R = 30;
  const seeds = rank(rows).slice(0, 8);
  for (let s = 0; s < seeds.length; s++) {
    for (let t = 0; t < R; t++) {
      check();
      const patch: SweetPatch = { ...seeds[s].patch };
      keys.forEach(([k, lo, hi]) => {
        const c = (patch[k as keyof DesignParams] as number | undefined) ?? (S[k as keyof DesignParams] as number);
        patch[k as keyof DesignParams] = Math.round(clamp(c + (rng() * 2 - 1) * (hi - lo) * 0.12, lo, hi));
      });
      evaluate(patch);
    }
    o?.onProgress?.(`Refining… ${s + 1}/${seeds.length}`, 0.75 + (0.25 * (s + 1)) / seeds.length);
    await o?.tick?.();
  }
  const ranked = rank(rows),
    current = ranked.find((r) => r.patch === rows[0].patch)!,
    spots: SweetRow[] = [];
  for (const r of ranked) {
    if (spots.length === 3) break;
    if (r.patch === rows[0].patch) continue;
    // keep the three distinct: at least one metric differs by 3 % of its range from a spot already kept
    if (spots.some((q) => SWEET_KEYS.every((k) => Math.abs(q.norm[k] - r.norm[k]) < 0.03))) continue;
    spots.push(r);
  }
  return { current, spots, evals, range: rangeOf(rows) };
}

function rangeOf(rows: { values: Record<FixMetric, number> }[]): Record<FixMetric, [number, number]> {
  return Object.fromEntries(
    SWEET_KEYS.map((k) => {
      const vs = rows.map((r) => r.values[k]),
        lo = Math.min(...vs),
        hi = Math.max(...vs);
      return [k, FIX[k].lowGood ? [lo, hi] : [hi, lo]];
    }),
  ) as Record<FixMetric, [number, number]>;
}

/** Normalise against the rows and sort by worst metric, then mean (lower first). */
export function rank(rows: { patch: SweetPatch; values: Record<FixMetric, number> }[]): SweetRow[] {
  const rg = rangeOf(rows);
  return rows
    .map((r) => {
      const norm = Object.fromEntries(
        SWEET_KEYS.map((k) => {
          const [best, worst] = rg[k],
            span = worst - best;
          return [k, Math.abs(span) < 1e-9 ? 0 : clamp((r.values[k] - best) / span, 0, 1)];
        }),
      ) as Record<FixMetric, number>;
      const ns = SWEET_KEYS.map((k) => norm[k]);
      return { ...r, norm, score: Math.max(...ns), mean: ns.reduce((a, v) => a + v, 0) / ns.length };
    })
    .sort((a, b) => a.score - b.score || a.mean - b.mean);
}
