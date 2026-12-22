import { mean } from '../../lib/math';
import type { Rng } from '../types';

/** 1D k-means with evenly spaced initial centroids. Legacy `kmeans1D`. */
export function kmeans1D(vals: ArrayLike<number>, k: number, iters: number): { centroids: number[]; order: number[] } {
  let lo = Infinity,
    hi = -Infinity;
  for (let i = 0; i < vals.length; i++) {
    if (vals[i] < lo) lo = vals[i];
    if (vals[i] > hi) hi = vals[i];
  }
  if (hi <= lo) hi = lo + 1e-6;
  const C: number[] = [];
  for (let c = 0; c < k; c++) C.push(lo + ((hi - lo) * (c + 0.5)) / k);
  for (let it = 0; it < iters; it++) {
    const sum = new Array<number>(k).fill(0),
      cnt = new Array<number>(k).fill(0);
    for (let i = 0; i < vals.length; i++) {
      const v = vals[i];
      let bi = 0,
        bd = 1e9;
      for (let c = 0; c < k; c++) {
        const d = Math.abs(v - C[c]);
        if (d < bd) {
          bd = d;
          bi = c;
        }
      }
      sum[bi] += v;
      cnt[bi]++;
    }
    for (let c = 0; c < k; c++) if (cnt[c]) C[c] = sum[c] / cnt[c];
  }
  const order = C.map((_v, i) => i).sort((a, b) => C[a] - C[b]);
  return { centroids: C, order };
}

export interface KmeansResult {
  asg: number[];
  C: number[][];
  inertia: number;
}

/** k-means++ with restarts, keeping the lowest inertia. Legacy `kmeansND`. */
export function kmeansND(X: number[][], k: number, restarts: number, rng: Rng): KmeansResult {
  let best: KmeansResult | null = null;
  for (let r = 0; r < restarts; r++) {
    const C: number[][] = [X[Math.floor(rng() * X.length)].slice()];
    while (C.length < k) {
      const d = X.map((x) => Math.min(...C.map((c) => c.reduce((s, v, i) => s + (v - x[i]) ** 2, 0))));
      const sum = d.reduce((a, b) => a + b, 0);
      let t = rng() * sum,
        i = 0;
      while (i < d.length - 1 && (t -= d[i]) > 0) i++;
      C.push(X[i].slice());
    }
    let asg = new Array<number>(X.length).fill(0);
    for (let it = 0; it < 25; it++) {
      asg = X.map((x) => {
        let bi = 0,
          bd = 1e18;
        C.forEach((c, j) => {
          const dd = c.reduce((s, v, i) => s + (v - x[i]) ** 2, 0);
          if (dd < bd) {
            bd = dd;
            bi = j;
          }
        });
        return bi;
      });
      for (let j = 0; j < k; j++) {
        const m = X.filter((_x, i) => asg[i] === j);
        if (m.length) C[j] = C[j].map((_v, d) => mean(m.map((x) => x[d])));
      }
    }
    const inertia = X.reduce((s, x, i) => s + C[asg[i]].reduce((a, v, d) => a + (v - x[d]) ** 2, 0), 0);
    if (!best || inertia < best.inertia) best = { asg, C, inertia };
  }
  return best!;
}
