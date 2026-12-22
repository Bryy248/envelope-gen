// Fast GP surrogate trained on physics runs, with leave-one-out error. Legacy `surTrain`, `surPredict`.
import type { Ctx } from '../context';
import type { DesignParams } from '../types';
import { normp, type ParamRange } from './bo';
import { ctxSig, mlParams, runDOE, type Doe, type JobOptions } from './doe';
import { chol, cholSolve, gpFit, gpPred, rbfK, type GpModel } from './gp';

export const SURM = ['ottv', 'sDA', 'ASE', 'cost'] as const;
export type SurMetric = (typeof SURM)[number];

export interface Surrogate {
  keys: ParamRange[];
  mods: Record<SurMetric, GpModel>;
  err: Record<SurMetric, { rmse: number; range: number }>;
  ctx: string;
  set: Set<string>;
}

/** Train on the existing DOE when it still matches, else run a 70-sample DOE first. */
export async function surTrain(ctx: Ctx, doe: Doe | null, o?: JobOptions): Promise<{ sur: Surrogate; doe: Doe }> {
  const keysNow = mlParams(ctx.S)
    .map((k) => k[0])
    .join();
  if (!doe || !doe.rows.length || doe.ctx !== ctxSig(ctx) || doe.keys.map((k) => k[0]).join() !== keysNow)
    doe = await runDOE(ctx, 70, o);
  const keys = doe.keys,
    X = doe.rows.map((r) => r.u),
    mods = {} as Record<SurMetric, GpModel>,
    err = {} as Record<SurMetric, { rmse: number; range: number }>;
  SURM.forEach((k) => {
    const y = doe!.rows.map((r) => r.m[k]),
      m = gpFit(X, y),
      n = X.length,
      Kn = X.map((a, i) => X.map((b, j) => rbfK(a, b, m.ls) + (i === j ? m.nz : 0)));
    let ss = 0;
    const Lc = chol(Kn)!,
      yn = y.map((v) => (v - m.my) / m.sy),
      al = cholSolve(Lc, yn);
    for (let i = 0; i < n; i++) {
      const e = new Float64Array(n);
      e[i] = 1;
      const col = cholSolve(Lc, e);
      ss += (al[i] / col[i]) ** 2;
    }
    mods[k] = m;
    err[k] = { rmse: Math.sqrt(ss / n) * m.sy, range: Math.max(...y) - Math.min(...y) };
  });
  return { sur: { keys, mods, err, ctx: doe.ctx, set: new Set(keys.map((k) => k[0])) }, doe };
}

export function surPredict(sur: Surrogate, S: DesignParams): Record<SurMetric, { v: number; e: number }> {
  const u = normp(S as unknown as Record<string, unknown>, sur.keys),
    o = {} as Record<SurMetric, { v: number; e: number }>;
  SURM.forEach((k) => {
    const r = gpPred(sur.mods[k], u);
    o[k] = { v: r.mu, e: sur.err[k].rmse };
  });
  return o;
}
