// Isolation forest + EPW outlier scan. Legacy `isoForest`, `outRun` (numeric part).
import { mean } from '../../lib/math';
import type { EpwData, Rng } from '../types';

interface Node {
  s?: number;
  f?: number;
  sp?: number;
  l?: Node;
  r?: Node;
}

export function isoForest(X: number[][], nT: number, sub: number, rng: Rng): number[] {
  const n = X.length,
    d = X[0].length,
    cF = (m: number) => (m <= 1 ? 0 : 2 * (Math.log(m - 1) + 0.5772) - (2 * (m - 1)) / m),
    hl = Math.ceil(Math.log2(sub));
  const trees: Node[] = [];
  for (let t = 0; t < nT; t++) {
    const idx: number[] = [];
    for (let i = 0; i < sub; i++) idx.push(Math.floor(rng() * n));
    const bld = (ix: number[], dp: number): Node => {
      if (dp >= hl || ix.length <= 1) return { s: ix.length };
      const f = Math.floor(rng() * d);
      let lo = 1e18,
        hi = -1e18;
      ix.forEach((i) => {
        const v = X[i][f];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      });
      if (hi <= lo) return { s: ix.length };
      const sp = lo + rng() * (hi - lo);
      return {
        f,
        sp,
        l: bld(
          ix.filter((i) => X[i][f] < sp),
          dp + 1,
        ),
        r: bld(
          ix.filter((i) => X[i][f] >= sp),
          dp + 1,
        ),
      };
    };
    trees.push(bld(idx, 0));
  }
  const pl = (nd: Node, x: number[], dp: number): number =>
      nd.f === undefined ? dp + cF(nd.s!) : pl(x[nd.f] < nd.sp! ? nd.l! : nd.r!, x, dp + 1),
    cs = cF(sub);
  return X.map((x) => Math.pow(2, -mean(trees.map((tr) => pl(tr, x, 0))) / cs));
}

export interface OutlierResult {
  n: number;
  flagged: number;
  extreme: number;
  flags: Uint8Array;
  ghi: number[];
}

/** Isolation forest (60 trees) top 1 % AND robust z > 3.5 on GHI, DNI, DHI, dry-bulb, wind. Legacy `outRun`. */
export function epwOutliers(epw: EpwData, rng: Rng): OutlierResult {
  const H = epw.d,
    X = H.map((r) => [r.ghi, r.dni, r.dhi, isFinite(r.ta) ? r.ta : 25, r.ws < 90 ? r.ws : 0]),
    n = X.length,
    cols = [0, 1, 2, 3, 4],
    med0 = (a: number[]) => {
      const s = a.slice().sort((p, q) => p - q);
      return s[s.length >> 1];
    },
    z = cols.map((j) => {
      const v = X.map((r) => r[j]),
        m = med0(v),
        mad = med0(v.map((q) => Math.abs(q - m))) * 1.4826 || 1e-6;
      return { m, mad };
    }),
    zmax = X.map((r) => Math.max(...cols.map((j) => Math.abs(r[j] - z[j].m) / z[j].mad)));
  const sc = isoForest(X, 60, 256, rng),
    thr = sc.slice().sort((a, b) => b - a)[Math.floor(n * 0.01)],
    flags = new Uint8Array(n);
  sc.forEach((s, i) => (flags[i] = s >= thr && zmax[i] > 3.5 ? 1 : 0));
  const extreme = zmax.filter((v) => v > 6).length,
    flagged = flags.reduce((a, b) => a + b, 0);
  return { n, flagged, extreme, flags, ghi: X.map((r) => r[0]) };
}
