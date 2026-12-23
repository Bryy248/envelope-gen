// Design-of-experiments and Bayesian optimisation (Expected Improvement). Legacy `lhs`, `denorm`, `normp`,
// `erf`, `Phi`, `phi`, `mkCands`, `boNext`, `bayesRefine`.
import { clamp } from '../../lib/math';
import type { Rng } from '../types';
import { gpFit, gpPred, type GpModel } from './gp';

/** [key, lo, hi, label?] parameter range. */
export type ParamRange = readonly [key: string, lo: number, hi: number, label?: string];

/** Latin hypercube sample in [0,1]^d. Legacy `lhs`. */
export function lhs(n: number, d: number, rng: Rng): number[][] {
  const X = Array.from({ length: n }, () => new Array<number>(d));
  for (let j = 0; j < d; j++) {
    const pm = Array.from({ length: n }, (_v, i) => i).sort(() => rng() - 0.5);
    for (let i = 0; i < n; i++) X[i][j] = (pm[i] + rng()) / n;
  }
  return X;
}

export const denorm = (u: number[], keys: readonly ParamRange[]): Record<string, number> => {
  const p: Record<string, number> = {};
  keys.forEach(([k, lo, hi], i) => (p[k] = +(lo + clamp(u[i], 0, 1) * (hi - lo)).toFixed(2)));
  return p;
};
export const normp = (p: Record<string, unknown>, keys: readonly ParamRange[]): number[] =>
  keys.map(([k, lo, hi]) => clamp(((p[k] as number) - lo) / (hi - lo), 0, 1));

const erf = (x: number): number => {
  const s = x < 0 ? -1 : 1;
  x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  return (
    s *
    (1 -
      ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
        t *
        Math.exp(-x * x))
  );
};
const Phi = (z: number) => 0.5 * (1 + erf(z / 1.4142136)),
  phi = (z: number) => Math.exp((-z * z) / 2) / 2.5066283;

function mkCands(d: number, bu: number[], n: number, rng: Rng): number[][] {
  const C: number[][] = [];
  for (let i = 0; i < n; i++) C.push(Array.from({ length: d }, () => rng()));
  for (let i = 0; i < n / 2; i++) C.push(bu.map((v) => clamp(v + (rng() - 0.5) * 0.3, 0, 1)));
  return C;
}

/** Candidate with the highest Expected Improvement. Legacy `boNext`. */
export function boNext(m: GpModel, bestY: number, d: number, bu: number[], rng: Rng): { u: number[]; ei: number } {
  let bi: number[] | null = null,
    be = -1;
  mkCands(d, bu, 260, rng).forEach((u) => {
    const { mu, sd } = gpPred(m, u),
      imp = mu - bestY - 0.01 * m.sy,
      z = imp / sd,
      ei = imp * Phi(z) + sd * phi(z);
    if (ei > be) {
      be = ei;
      bi = u;
    }
  });
  return { u: bi!, ei: be };
}

/** GP-BO local refinement used by Optimize / Fit kinetic / Match image. Legacy `bayesRefine`. */
export function bayesRefine(
  ev: (p: Record<string, number>) => number,
  keys: readonly ParamRange[],
  start: Record<string, number>,
  nS: number,
  nStep: number,
  rng: Rng,
): { p: Record<string, number>; s: number } {
  const d = keys.length,
    fx = (k: string, v: number) => (k === 'mod' ? +v.toFixed(2) : Math.round(v)),
    X: number[][] = [],
    y: number[] = [],
    P: Record<string, number>[] = [];
  const add = (p: Record<string, number>) => {
    const s = ev(p);
    X.push(normp(p, keys));
    y.push(s);
    P.push(p);
    return s;
  };
  add({ ...start });
  for (let t = 0; t < nS; t++) {
    const p = { ...start };
    keys.forEach(([k, lo, hi]) => {
      p[k] = fx(k, clamp(start[k] + (rng() - 0.5) * 2 * 0.18 * (hi - lo), lo, hi));
    });
    add(p);
  }
  for (let t = 0; t < nStep; t++) {
    const m = gpFit(X, y),
      bi = y.indexOf(Math.max(...y)),
      nx = boNext(m, y[bi], d, X[bi], rng),
      p = { ...start };
    keys.forEach(([k, lo, hi], i) => (p[k] = fx(k, lo + nx.u[i] * (hi - lo))));
    add(p);
  }
  const bi = y.indexOf(Math.max(...y));
  return { p: P[bi], s: y[bi] };
}
