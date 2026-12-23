// Gaussian mixture segmentation with brightness, Sobel gradient and LBP texture. Legacy `texFeat`, `gmmFit`, `gmmRun`.
import { clamp, mean } from '../../lib/math';
import { kmeans1D } from './kmeans';

export function texFeat(L: ArrayLike<number>, w: number, h: number): { gr: Float32Array; tx: Float32Array } {
  const gr = new Float32Array(w * h),
    tx = new Float32Array(w * h),
    at = (x: number, y: number) => L[clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)];
  let gm = 1e-6;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const gx =
          at(x + 1, y - 1) +
          2 * at(x + 1, y) +
          at(x + 1, y + 1) -
          at(x - 1, y - 1) -
          2 * at(x - 1, y) -
          at(x - 1, y + 1),
        gy =
          at(x - 1, y + 1) +
          2 * at(x, y + 1) +
          at(x + 1, y + 1) -
          at(x - 1, y - 1) -
          2 * at(x, y - 1) -
          at(x + 1, y - 1),
        m = Math.hypot(gx, gy);
      gr[y * w + x] = m;
      if (m > gm) gm = m;
      const c = at(x, y),
        nb = (
          [
            [-1, -1],
            [0, -1],
            [1, -1],
            [1, 0],
            [1, 1],
            [0, 1],
            [-1, 1],
            [-1, 0],
          ] as const
        ).map(([dx, dy]) => (at(x + dx, y + dy) >= c ? 1 : 0));
      let tr = 0;
      for (let i = 0; i < 8; i++) if (nb[i] !== nb[(i + 1) % 8]) tr++;
      tx[y * w + x] = tr / 8;
    }
  for (let i = 0; i < w * h; i++) gr[i] /= gm;
  return { gr, tx };
}

export interface GmmModel {
  R: Float32Array;
  lab: Int32Array;
  mu: number[][];
  k: number;
}

/** EM with diagonal covariance, initialised from 1D k-means on feature 0. Legacy `gmmFit`. */
export function gmmFit(F: number[][], k: number, it: number): GmmModel {
  const n = F.length,
    d = F[0].length,
    km = kmeans1D(
      F.map((f) => f[0]),
      k,
      8,
    ),
    mu = km.centroids.map((c) => {
      const m = new Array<number>(d).fill(0);
      m[0] = c;
      return m;
    }),
    va = Array.from({ length: k }, () => new Array<number>(d).fill(0.05)),
    pi = new Array<number>(k).fill(1 / k);
  for (let j = 0; j < k; j++) for (let q = 1; q < d; q++) mu[j][q] = mean(F.map((f) => f[q]));
  const R = new Float32Array(n * k);
  for (let t = 0; t < it; t++) {
    for (let i = 0; i < n; i++) {
      let s = 0;
      const lp: number[] = [];
      for (let j = 0; j < k; j++) {
        let l = Math.log(pi[j] + 1e-12);
        for (let q = 0; q < d; q++) {
          const dv = F[i][q] - mu[j][q];
          l -= 0.5 * (Math.log(2 * Math.PI * va[j][q]) + (dv * dv) / va[j][q]);
        }
        lp.push(l);
      }
      const mx = Math.max(...lp);
      for (let j = 0; j < k; j++) {
        lp[j] = Math.exp(lp[j] - mx);
        s += lp[j];
      }
      for (let j = 0; j < k; j++) R[i * k + j] = lp[j] / s;
    }
    for (let j = 0; j < k; j++) {
      let nj = 0;
      for (let i = 0; i < n; i++) nj += R[i * k + j];
      nj = Math.max(nj, 1e-6);
      pi[j] = nj / n;
      for (let q = 0; q < d; q++) {
        let m = 0;
        for (let i = 0; i < n; i++) m += R[i * k + j] * F[i][q];
        m /= nj;
        let v = 0;
        for (let i = 0; i < n; i++) v += R[i * k + j] * (F[i][q] - m) ** 2;
        mu[j][q] = m;
        va[j][q] = Math.max(v / nj, 1e-3);
      }
    }
  }
  const lab = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    let b = 0;
    for (let j = 1; j < k; j++) if (R[i * k + j] > R[i * k + b]) b = j;
    lab[i] = b;
  }
  return { R, lab, mu, k };
}

export interface GmmResult {
  G: GmmModel;
  k: number;
  gr: Float32Array;
  tx: Float32Array;
  rank: number[];
  w: number;
  h: number;
}

/** Segment an image's luminance into k soft clusters. Legacy `gmmRun` (numeric part). */
export function gmmRun(L: ArrayLike<number>, w: number, h: number, segk: number): GmmResult {
  const k = clamp(segk, 2, 6),
    { gr, tx } = texFeat(L, w, h),
    n = w * h,
    F = new Array<number[]>(n);
  for (let i = 0; i < n; i++) F[i] = [L[i], gr[i], tx[i]];
  const G = gmmFit(F, k, 14),
    ord = G.mu.map((_m, i) => i).sort((a, b) => G.mu[a][0] - G.mu[b][0]),
    rank = new Array<number>(k);
  ord.forEach((ci, r) => (rank[ci] = r / (k - 1 || 1)));
  return { G, k, gr, tx, rank, w, h };
}

/** Per-pixel ranks from GMM labels (to replace the k-means K map). Legacy `gmmApply` (numeric part). */
export function gmmLabelsToK(res: GmmResult): Float32Array {
  const K = new Float32Array(res.w * res.h);
  for (let i = 0; i < K.length; i++) K[i] = res.rank[res.G.lab[i]];
  return K;
}
