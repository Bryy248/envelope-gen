// Gaussian-process regression with an RBF kernel. Legacy `rbfK`, `chol`, `cholSolve`, `gpFit`, `gpPred`.
import { mean, sdNZ } from '../../lib/math';

export const rbfK = (a: ArrayLike<number>, b: ArrayLike<number>, ls: number): number => {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return Math.exp(-s / (2 * ls * ls * a.length));
};

export function chol(K: number[][]): Float64Array[] | null {
  const n = K.length,
    L = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      let s = K[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      if (i === j) {
        if (s <= 1e-12) return null;
        L[i][i] = Math.sqrt(s);
      } else L[i][j] = s / L[j][j];
    }
  return L;
}

export function cholSolve(L: Float64Array[], b: ArrayLike<number>): Float64Array {
  const n = L.length,
    y = new Float64Array(n),
    x = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= L[i][k] * y[k];
    y[i] = s / L[i][i];
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k];
    x[i] = s / L[i][i];
  }
  return x;
}

export interface GpModel {
  ls: number;
  nz: number;
  L: Float64Array[];
  a: Float64Array;
  ll: number;
  X: number[][];
  my: number;
  sy: number;
}

/** Fit by grid search over length-scale and noise, maximising log-likelihood. Legacy `gpFit`. */
export function gpFit(X: number[][], y: number[]): GpModel {
  const n = X.length,
    my = mean(y),
    sy = sdNZ(y),
    yn = y.map((v) => (v - my) / sy);
  let best: Omit<GpModel, 'X' | 'my' | 'sy'> | null = null;
  [0.15, 0.25, 0.4, 0.6, 0.9, 1.4].forEach((ls) =>
    [1e-3, 1e-2, 5e-2].forEach((nz) => {
      const K = X.map((a, i) => X.map((b, j) => rbfK(a, b, ls) + (i === j ? nz : 0))),
        L = chol(K);
      if (!L) return;
      const a = cholSolve(L, yn);
      let ll = -0.5 * yn.reduce((s, v, i) => s + v * a[i], 0);
      for (let i = 0; i < n; i++) ll -= Math.log(L[i][i]);
      if (!best || ll > best.ll) best = { ls, nz, L, a, ll };
    }),
  );
  if (!best) {
    const K = X.map((a, i) => X.map((b, j) => rbfK(a, b, 0.5) + (i === j ? 0.5 : 0))),
      L = chol(K)!;
    best = { ls: 0.5, nz: 0.5, L, a: cholSolve(L, yn), ll: 0 };
  }
  return { ...(best as Omit<GpModel, 'X' | 'my' | 'sy'>), X, my, sy };
}

export function gpPred(m: GpModel, x: ArrayLike<number>): { mu: number; sd: number } {
  const n = m.X.length,
    k = new Float64Array(n);
  let mu = 0;
  for (let i = 0; i < n; i++) {
    k[i] = rbfK(m.X[i], x, m.ls);
    mu += k[i] * m.a[i];
  }
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = k[i];
    for (let j = 0; j < i; j++) s -= m.L[i][j] * y[j];
    y[i] = s / m.L[i][i];
  }
  let v = 1;
  for (let i = 0; i < n; i++) v -= y[i] * y[i];
  return { mu: m.my + m.sy * mu, sd: m.sy * Math.sqrt(Math.max(v, 1e-6)) };
}
