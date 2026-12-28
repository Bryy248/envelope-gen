// PCA over variants + k-means clusters. Legacy `jacobi`, `pcaItems`, `pcaRun`.
import { clamp, mean, sdNZ } from '../../lib/math';
import type { DesignParams } from '../types';
import type { EvalSummary } from '../evaluate';
import type { Rng } from '../types';
import { PFEAT, type DoeRow } from './doe';
import { kmeansND } from './kmeans';

/** Jacobi eigen-decomposition of a symmetric matrix. Legacy `jacobi`. */
export function jacobi(A0: number[][]): { vals: number[]; vecs: number[][] } {
  const n = A0.length,
    V: number[][] = Array.from({ length: n }, (_v, i) => Array.from({ length: n }, (_w, j) => (i === j ? 1 : 0)));
  const A = A0.map((r) => r.slice());
  for (let sw = 0; sw < 80; sw++) {
    let p = 0,
      q = 1,
      mx = 0;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++)
        if (Math.abs(A[i][j]) > mx) {
          mx = Math.abs(A[i][j]);
          p = i;
          q = j;
        }
    if (mx < 1e-10) break;
    const th = (A[q][q] - A[p][p]) / (2 * A[p][q]),
      t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)),
      c = 1 / Math.sqrt(t * t + 1),
      s = t * c;
    for (let k = 0; k < n; k++) {
      const a = A[k][p],
        b = A[k][q];
      A[k][p] = c * a - s * b;
      A[k][q] = s * a + c * b;
    }
    for (let k = 0; k < n; k++) {
      const a = A[p][k],
        b = A[q][k];
      A[p][k] = c * a - s * b;
      A[q][k] = s * a + c * b;
    }
    for (let k = 0; k < n; k++) {
      const a = V[k][p],
        b = V[k][q];
      V[k][p] = c * a - s * b;
      V[k][q] = s * a + c * b;
    }
  }
  return { vals: A.map((r, i) => r[i]), vecs: V };
}

export interface PcaItem {
  P: Partial<DesignParams> & Record<string, unknown>;
  m: Partial<EvalSummary> & Record<string, unknown>;
  name: string;
  /** library index of a saved variant */
  lib?: number;
  /** the parameters a DOE sample changed (applied on click instead of the whole snapshot) */
  patch?: Record<string, number>;
}

/** Library variants, plus DOE samples as virtual variants when asked (or too few). Legacy `pcaItems`. */
export function pcaItems(
  variants: { P: DesignParams; M: object; name: string }[],
  doe: DoeRow[],
  includeDoe: boolean,
  S: DesignParams,
): PcaItem[] {
  const items: PcaItem[] = variants.map((v, i) => ({
    P: v.P as PcaItem['P'],
    m: v.M as PcaItem['m'],
    name: v.name,
    lib: i,
  }));
  if (includeDoe || items.length < 4)
    doe.forEach((r, i) =>
      items.push({
        P: { ...S, ...r.p, epw: null, img: null } as PcaItem['P'],
        m: r.m as unknown as PcaItem['m'],
        name: 'sample ' + (i + 1),
        patch: r.p as Record<string, number>,
      }),
    );
  return items;
}

export interface PcaResult {
  items: PcaItem[];
  pc: number[][];
  asg: number[];
  cols: { n: string; v: number[] }[];
  ord: number[];
  E: { vals: number[]; vecs: number[][] };
  tot: number;
  k: number;
  loadings: (c: number) => number[];
}

export function pcaRun(items: PcaItem[], kWanted: number, rng: Rng): PcaResult | null {
  if (items.length < 4) return null;
  const F: [string, (it: PcaItem) => number][] = [];
  PFEAT.forEach((k) => F.push([k, (it) => +(it.P[k] as number) || 0]));
  F.push(['kinetic', (it) => (it.P.ftype === 'kin' ? 1 : 0)]);
  ['ottv', 'sDA', 'ASE', 'cost', 'net'].forEach((k) => F.push([k, (it) => +(it.m[k] as number) || 0]));
  const cols = F.map(([n, f]) => ({ n, v: items.map(f) })).filter((c) => sdNZ(c.v) > 1e-6);
  const Z = items.map((_it, i) => cols.map((c) => (c.v[i] - mean(c.v)) / sdNZ(c.v))),
    n = Z.length,
    d = cols.length,
    Cv = Array.from({ length: d }, (_a, a) =>
      Array.from({ length: d }, (_b, b) => Z.reduce((s, r) => s + r[a] * r[b], 0) / (n - 1)),
    );
  const E = jacobi(Cv),
    ord = E.vals.map((_v, i) => i).sort((a, b) => E.vals[b] - E.vals[a]),
    tot = E.vals.reduce((a, b) => a + Math.max(b, 0), 0),
    vec = (c: number) => E.vecs.map((r) => r[ord[c]]),
    pc = Z.map((r) => [0, 1, 2].map((c) => r.reduce((s, v, i) => s + v * vec(c)[i], 0)));
  const k = clamp(kWanted, 2, Math.min(6, n - 1)),
    km = kmeansND(pc, k, 6, rng);
  return { items, pc, asg: km.asg, cols, ord, E, tot, k, loadings: vec };
}
