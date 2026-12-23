import { mean, sdNZ } from '../../lib/math';

/** Ridge regression via Gauss–Jordan with partial pivoting. Legacy `ridgeRegress`. */
export function ridgeRegress(X: number[][], y: number[], lambda: number): number[] {
  const n = X.length,
    p = X[0].length,
    XtX = Array.from({ length: p }, () => new Array<number>(p).fill(0)),
    Xty = new Array<number>(p).fill(0);
  for (let i = 0; i < n; i++)
    for (let a = 0; a < p; a++) {
      Xty[a] += X[i][a] * y[i];
      for (let b = 0; b < p; b++) XtX[a][b] += X[i][a] * X[i][b];
    }
  for (let a = 0; a < p; a++) XtX[a][a] += lambda;
  const M = XtX.map((row, i) => [...row, Xty[i]]);
  for (let col = 0; col < p; col++) {
    let piv = col;
    for (let r = col + 1; r < p; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    const tmp = M[col];
    M[col] = M[piv];
    M[piv] = tmp;
    const pv = M[col][col] || 1e-9;
    for (let c = col; c <= p; c++) M[col][c] /= pv;
    for (let r = 0; r < p; r++)
      if (r !== col) {
        const f = M[r][col];
        for (let c = col; c <= p; c++) M[r][c] -= f * M[col][c];
      }
  }
  return M.map((row) => row[p]);
}

/** Standardized regression coefficients and R². Legacy `mlStdReg`. */
export function mlStdReg(U: number[][], y: number[]): { beta: number[]; r2: number } {
  const n = U.length,
    d = U[0].length,
    mx: number[] = [],
    sx: number[] = [];
  for (let j = 0; j < d; j++) {
    const c = U.map((r) => r[j]);
    mx.push(mean(c));
    sx.push(sdNZ(c));
  }
  const my = mean(y),
    sy = sdNZ(y),
    Z = U.map((r) => [1, ...r.map((v, j) => (v - mx[j]) / sx[j])]),
    zy = y.map((v) => (v - my) / sy),
    b = ridgeRegress(Z, zy, (0.05 * n) / 10);
  let ss = 0;
  Z.forEach((r, i) => {
    let p = 0;
    r.forEach((v, j) => (p += v * b[j]));
    ss += (zy[i] - p) ** 2;
  });
  return { beta: b.slice(1), r2: 1 - ss / zy.reduce((a, v) => a + v * v, 0) };
}

/** Pearson correlation. Legacy `mlCorr`. */
export const mlCorr = (a: number[], b: number[]): number => {
  const ma = mean(a),
    mb = mean(b);
  return a.reduce((s, v, i) => s + (v - ma) * (b[i] - mb), 0) / (a.length * sdNZ(a) * sdNZ(b));
};

/** Ordinary least squares calibration y ≈ a + b·x. Legacy `calFit` (numeric part). */
export function calFitNumbers(
  x: number[],
  y: number[],
): { a: number; b: number; r2: number; rmse: number; res: number[] } {
  const mx = mean(x),
    my = mean(y);
  let sxy = 0,
    sxx = 0;
  x.forEach((v, i) => {
    sxy += (v - mx) * (y[i] - my);
    sxx += (v - mx) ** 2;
  });
  const b = sxy / sxx,
    a = my - b * mx,
    res = y.map((v, i) => v - (a + b * x[i])),
    ssr = res.reduce((s, v) => s + v * v, 0),
    sst = y.reduce((s, v) => s + (v - my) ** 2, 0),
    r2 = 1 - ssr / sst,
    rmse = Math.sqrt(ssr / y.length);
  return { a, b, r2, rmse, res };
}

/** Parse "model, measured" lines. Legacy `calFit` input handling. */
export function parseCalibration(text: string): [number, number][] {
  return text
    .split(/\r?\n/)
    .map((l) => l.split(/[,;\t ]+/).map(Number))
    .filter((r) => r.length >= 2 && isFinite(r[0]) && isFinite(r[1]))
    .map((r) => [r[0], r[1]] as [number, number]);
}
