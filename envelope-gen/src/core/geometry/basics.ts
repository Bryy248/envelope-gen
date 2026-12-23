import { clamp } from '../../lib/math';
import type { AxisSeg, DesignParams, Poly, Pt } from '../types';

/** Deterministic per-cell noise seeded by `S.seed`. Legacy `hash`. */
export const hash = (seed: number, i: number, j: number, k: number): number => {
  const x = Math.sin(i * 127.1 + j * 311.7 + k * 74.7 + seed * 17.3) * 43758.5453;
  return x - Math.floor(x);
};

/** n points around a circle. Legacy `ng`. */
export function ng(n: number, f: (a: number) => Pt): Poly {
  const p: Poly = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * 2 * Math.PI;
    p.push(f(a));
  }
  return p;
}

/** Variable-width axis subdivision. Legacy `ax`. */
export function ax(seed: number, n: number, tot: number, v: number, k: number): AxisSeg[] {
  const w: number[] = [];
  let s = 0;
  for (let i = 0; i < n; i++) {
    const x = 1 + v * (hash(seed, i, k, 9) - 0.5) * 1.6;
    w.push(x);
    s += x;
  }
  let c = 0;
  return w.map((x) => {
    const L = (x / s) * tot,
      o = { s: c, l: L };
    c += L;
    return o;
  });
}

/** Smooth value noise. Legacy `vn`. */
export const vn = (seed: number, x: number, y: number): number => {
  const s = 2.5,
    u = x / s,
    v = y / s,
    i = Math.floor(u),
    j = Math.floor(v),
    f = u - i,
    g = v - j,
    m = (q: number) => q * q * (3 - 2 * q),
    a = hash(seed, i, j, 21),
    b = hash(seed, i + 1, j, 21),
    c = hash(seed, i, j + 1, 21),
    d = hash(seed, i + 1, j + 1, 21),
    t1 = a + (b - a) * m(f),
    t2 = c + (d - c) * m(f);
  return t1 + (t2 - t1) * m(g);
};

/** Facade outline in metres, or null for a rectangle. Legacy `poly`. */
export function poly(S: Pick<DesignParams, 'polyN' | 'w' | 'h'>): Poly | null {
  return S.polyN ? S.polyN.map((p) => [p[0] * S.w, p[1] * S.h] as Pt) : null;
}

/** Polygon area. Legacy `parea`. */
export const parea = (p: readonly Pt[]): number => {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i][0] * q[1] - q[0] * p[i][1];
  }
  return Math.abs(a) / 2;
};

/** Facade area. Legacy `area`. */
export const area = (S: DesignParams): number => {
  const p = poly(S);
  return p ? parea(p) : S.w * S.h;
};

/** Even-odd point in polygon. Legacy `inPoly`. */
export function inPoly(x: number, y: number, p: readonly Pt[]): boolean {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0])
      c = !c;
  return c;
}

/** Horizontal span of the outline at height y. Legacy `spanAt`. */
export function spanAt(S: DesignParams, y: number): [number, number] {
  const p = poly(S);
  if (!p) return [0, S.w];
  const xs: number[] = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i],
      b = p[(i + 1) % p.length];
    if (a[1] > y !== b[1] > y) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
  }
  xs.sort((u, v) => u - v);
  return xs.length > 1 ? [xs[0], xs[xs.length - 1]] : [0, 0];
}

/** Andrew's monotone-chain convex hull. Legacy `hull`. */
export function hull(P: Pt[]): Pt[] {
  P = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]),
    lo: Pt[] = [],
    up: Pt[] = [];
  for (const q of P) {
    while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  for (const q of P.slice().reverse()) {
    while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
    up.push(q);
  }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

/** Normalise a drawn polygon into S.polyN / w / h. Legacy `applyPoly`. Returns false if too small. */
export function applyPoly(S: DesignParams, P: readonly Pt[]): boolean {
  const xs = P.map((q) => q[0]),
    ys = P.map((q) => q[1]),
    x0 = Math.min(...xs),
    y0 = Math.min(...ys),
    w = Math.max(...xs) - x0,
    h = Math.max(...ys) - y0;
  if (w < 1 || h < 1) return false;
  const k = Math.min(1, 40 / w, 40 / h);
  S.polyN = P.map((q) => [(q[0] - x0) / w, (q[1] - y0) / h] as Pt);
  S.w = clamp(+(w * k).toFixed(1), 6, 40);
  S.h = clamp(+(h * k).toFixed(1), 4, 40);
  S.sel = null;
  return true;
}

/** Bounding box [minX, minY, maxX, maxY]. */
export const bbox = (q: readonly Pt[]): [number, number, number, number] => {
  let a = 1e9,
    b = 1e9,
    c = -1e9,
    d = -1e9;
  q.forEach((z) => {
    if (z[0] < a) a = z[0];
    if (z[0] > c) c = z[0];
    if (z[1] < b) b = z[1];
    if (z[1] > d) d = z[1];
  });
  return [a, b, c, d];
};
