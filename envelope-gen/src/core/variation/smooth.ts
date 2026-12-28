// v5 shared engine: transitions between zones. Zone values are first blurred with a Gaussian kernel (width from the
// smoothing slider), then read at any height with a monotone cubic (no overshoot), blended with the hard step.
import { clamp } from '../../lib/math';

/** Gaussian blur of per-zone values; smooth 0 keeps them as they are. */
export function smoothZones(vals: readonly number[], smooth: number): number[] {
  const n = vals.length,
    sig = (clamp(smooth, 0, 100) / 100) * 1.2;
  if (n < 2 || sig < 0.05) return vals.slice();
  return vals.map((_v, i) => {
    let s = 0,
      w = 0;
    for (let j = 0; j < n; j++) {
      const k = Math.exp(-((i - j) ** 2) / (2 * sig * sig));
      s += k * vals[j];
      w += k;
    }
    return s / w;
  });
}

/** Monotone cubic (Fritsch–Carlson) through (i + 0.5) / n, evaluated at t ∈ [0, 1]. */
function monotone(v: readonly number[], t: number): number {
  const n = v.length,
    x = clamp(t * n - 0.5, 0, n - 1),
    i = Math.min(n - 2, Math.floor(x)),
    u = x - i;
  if (n === 1) return v[0];
  const d = (k: number) => v[k + 1] - v[k],
    tan = (k: number) => {
      if (k <= 0) return d(0);
      if (k >= n - 1) return d(n - 2);
      const a = d(k - 1),
        b = d(k);
      return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
    },
    m0 = tan(i),
    m1 = tan(i + 1),
    u2 = u * u,
    u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * v[i] + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * v[i + 1] + (u3 - u2) * m1;
}

/** Value at height fraction t (0 = bottom) of zone values `vals` already passed through smoothZones. */
export function fieldAt(vals: readonly number[], t: number, smooth: number): number {
  const n = vals.length,
    step = vals[clamp(Math.floor(t * n), 0, n - 1)],
    s = clamp(smooth, 0, 100) / 100;
  if (n < 2 || s <= 0) return step;
  return (1 - s) * step + s * monotone(vals, t);
}

/** Largest jump between neighbouring zones relative to the range of values (0 = uniform, 1 = one hard step). */
export function roughness(vals: readonly number[]): number {
  if (vals.length < 2) return 0;
  const lo = Math.min(...vals),
    hi = Math.max(...vals);
  if (hi - lo < 1e-9) return 0;
  let mx = 0;
  for (let i = 1; i < vals.length; i++) mx = Math.max(mx, Math.abs(vals[i] - vals[i - 1]));
  return mx / (hi - lo);
}
