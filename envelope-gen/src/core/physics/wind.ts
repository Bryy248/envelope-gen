// Wind pressure field (v4 2D staggered-grid solve), per-cell wind index, heat index and runoff.
// Legacy `windField`, `wsample`, `windVal`, `heatVal`, `computeRunoff`, `runoffVal`, `runoffScoreFor`.
import { clamp } from '../../lib/math';
import type { Ctx, WindFieldCache } from '../context';
import type { Build, Cell } from '../types';
import { greenRet } from './typology';

/** Pressure-coefficient field over the facade. Single-entry cache keyed on rounded values (legacy behaviour). */
export function windField(ctx: Ctx, Cp: number, oa: number): WindFieldCache {
  const S = ctx.S,
    WF = ctx.wf;
  const key = [S.w, S.h, Cp.toFixed(2), oa.toFixed(2)].join();
  if (WF.key === key) return WF;
  const nx = WF.nx,
    ny = WF.ny,
    p = new Float32Array(nx * ny),
    src = new Float32Array(nx * ny),
    fix = new Uint8Array(nx * ny),
    sc = Math.abs(Cp) + 0.15,
    wind = Cp > 0;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i,
        x = (i + 0.5) / nx,
        z = 1 - (j + 0.5) / ny;
      src[k] = wind ? Math.exp(-((x - 0.5) ** 2 / (2 * 0.28 * 0.28) + (z - 0.65) ** 2 / (2 * 0.3 * 0.3))) : 0;
      if (i === 0 || i === nx - 1) {
        p[k] = -0.55 * sc;
        fix[k] = 1;
      } else if (j === 0) {
        p[k] = -0.75 * sc;
        fix[k] = 1;
      } else if (j === ny - 1) {
        p[k] = (wind ? 0.25 : -0.1) * sc;
        fix[k] = 1;
      }
    }
  const h2 = 1 / (nx * nx);
  for (let it = 0; it < 140; it++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i;
        p[k] += 1.7 * ((p[k - 1] + p[k + 1] + p[k - nx] + p[k + nx] + h2 * src[k] * 900) / 4 - p[k]);
      }
  if (wind) {
    let mx = 0;
    for (let k = 0; k < p.length; k++) if (!fix[k]) mx = Math.max(mx, p[k]);
    const g = mx > 1e-6 ? Cp / mx : 1;
    for (let k = 0; k < p.length; k++) if (!fix[k] || p[k] > 0) p[k] *= g;
  } else
    for (let k = 0; k < p.length; k++)
      p[k] = Cp * (0.85 + 0.15 * (p[k] / (-0.75 * sc))) * (0.9 + 0.4 * Math.abs(p[k] / sc));
  let pk = 0;
  for (let k = 0; k < p.length; k++) {
    p[k] *= 1 - 0.6 * oa;
    if (Math.abs(p[k]) > Math.abs(pk)) pk = p[k];
  }
  WF.key = key;
  WF.p = p;
  WF.peak = pk;
  return WF;
}

export const wsample = (f: WindFieldCache, u: number, z: number): number => {
  const nx = f.nx,
    ny = f.ny,
    x = clamp(u * nx - 0.5, 0, nx - 1.001),
    y = clamp((1 - z) * ny - 0.5, 0, ny - 1.001),
    i = x | 0,
    j = y | 0,
    a = x - i,
    b = y - j,
    P = f.p!,
    k = j * nx + i;
  return P[k] * (1 - a) * (1 - b) + P[k + 1] * a * (1 - b) + P[k + nx] * (1 - a) * b + P[k + nx + 1] * a * b;
};

/** Heat-map index for a cell (needs ctx.M and ctx.B). Legacy `heatVal`. */
export const heatVal = (ctx: Ctx, c: Cell): number => {
  const S = ctx.S,
    M = ctx.M!,
    B = ctx.B!;
  const ex = 0.6 + 0.4 * (1 - c.j / (B.r - 1 || 1));
  return (M.sf / 300) * (1 - c.o) * 1.6 * ex * (1 - S.alb / 150) + (1 - c.o) * 0.2;
};

/** Base wind index, before the v4 field. */
const windValBase = (ctx: Ctx, c: Cell): number => {
  const S = ctx.S,
    M = ctx.M!;
  const z = clamp(S.h - c.y, 3, 100),
    ed = Math.min(c.x, S.w - c.x) / S.w;
  let v = M.Cp * Math.pow(z / 10, 0.25);
  if (ed < 0.1) v -= 0.3 * (1 - ed / 0.1);
  return (v + 0.9) / 2;
};

/** Wind-pressure index 0..1 for a cell. Legacy `windVal` (v4 wrapper). */
export function windVal(ctx: Ctx, c: Cell): number {
  const S = ctx.S,
    M = ctx.M,
    B = ctx.B;
  try {
    if (ctx.cpCfd) return clamp((cpAt(ctx.cpCfd, c.x / S.w, clamp((S.h - c.y) / S.h, 0, 1)) + 0.9) / 2, 0, 1);
    if (!M || M.Cp == null || !B) return windValBase(ctx, c);
    const f = windField(ctx, M.Cp, B.oavg != null ? B.oavg : 0.4);
    return clamp((wsample(f, c.x / S.w, clamp((S.h - c.y) / S.h, 0, 1)) + 0.9) / 2, 0, 1);
  } catch {
    return windValBase(ctx, c);
  }
}

/** Bilinear sample of a CFD facade Cp map at (u along the facade, v up), both 0…1. */
export function cpAt(m: import('../cfd/sim').FacadeCp, u: number, v: number): number {
  const x = clamp(u * m.nx - 0.5, 0, m.nx - 1),
    z = clamp(v * m.nz - 0.5, 0, m.nz - 1),
    i = Math.floor(x),
    k = Math.floor(z),
    i1 = Math.min(m.nx - 1, i + 1),
    k1 = Math.min(m.nz - 1, k + 1),
    fx = x - i,
    fz = z - k,
    at = (a: number, b: number) => m.cp[b * m.nx + a];
  return (at(i, k) * (1 - fx) + at(i1, k) * fx) * (1 - fz) + (at(i, k1) * (1 - fx) + at(i1, k1) * fx) * fz;
}

/** Rainwater accumulation per cell (base → green retention → wind-driven rain). Legacy composed `computeRunoff`. */
export function computeRunoff(ctx: Ctx): Record<string, number> {
  const S = ctx.S,
    B = ctx.B;
  // base
  if (!B || !B.rows) return {};
  const acc: Record<string, number> = {},
    nf = Math.max(1, Math.round(S.h / 3.2)),
    fb = S.h / nf;
  for (let j = 0; j < B.rows.length; j++) {
    const row = B.rows[j];
    const prow = j > 0 ? B.rows[j - 1] : null;
    for (const c of row) {
      if (c.out) {
        acc[c.i + ',' + c.j] = 0;
        continue;
      }
      let prev = 0;
      if (prow && prow.length) {
        let best: Cell | null = null,
          bd = 1e9;
        for (const pc of prow) {
          const d = Math.abs(pc.x - c.x);
          if (d < bd) {
            bd = d;
            best = pc;
          }
        }
        if (best) prev = acc[best.i + ',' + best.j] || 0;
      }
      const catchv = 1 - c.o,
        leak = 0.12 * c.o;
      let v = prev * (1 - leak) + catchv;
      if (S.oh > 0 && Math.abs(c.y % fb) < c.ch) v *= 0.6;
      acc[c.i + ',' + c.j] = v;
    }
  }
  // v2: vegetation retention
  if (S.ftype === 'green') {
    const k = 1 - greenRet(S) / 100;
    for (const key in acc) acc[key] *= k;
  }
  // v4: wind-driven rain
  try {
    const M = ctx.M;
    if (!M || M.Cp == null) return acc;
    const f = windField(ctx, M.Cp, B.oavg != null ? B.oavg : 0.4),
      k = 0.8 * clamp((M.v || S.ws) / 8, 0.3, 1.5),
      sh = S.oh > 0 ? 0.85 : 1;
    B.rows.forEach((row) =>
      row.forEach((c) => {
        const key = c.i + ',' + c.j;
        if (acc[key] != null)
          acc[key] *= (1 + k * Math.max(0, wsample(f, c.x / S.w, clamp((S.h - c.y) / S.h, 0, 1)))) * sh;
      }),
    );
  } catch {
    /* legacy ignores errors here */
  }
  return acc;
}

/** Normalised runoff 0..1 for a cell (cached on ctx.RUNOFF). Legacy `runoffVal`. */
export function runoffVal(ctx: Ctx, c: Cell): number {
  if (!ctx.RUNOFF) ctx.RUNOFF = computeRunoff(ctx);
  const B = ctx.B!;
  const v = ctx.RUNOFF[c.i + ',' + c.j] || 0,
    mx = Math.max(1, (B.rows ? B.rows.length : 10) * 0.6);
  return clamp(v / mx, 0, 1);
}

/** Mean runoff risk of a candidate build, evaluated against the *current* ctx.M. Legacy `runoffScoreFor`. */
export function runoffScoreFor(ctx: Ctx, Bt: Build): number {
  const prevB = ctx.B,
    prevR = ctx.RUNOFF;
  ctx.B = Bt;
  ctx.RUNOFF = null;
  const r = computeRunoff(ctx);
  let tot = 0,
    cnt = 0;
  for (const k in r) {
    tot += r[k];
    cnt++;
  }
  ctx.B = prevB;
  ctx.RUNOFF = prevR;
  return cnt ? clamp(tot / cnt / Math.max(1, (Bt.rows ? Bt.rows.length : 10) * 0.6), 0, 1) : 0;
}

/** Runoff colour ramp. Legacy `runoffCol`. */
export const runoffCol = (v: number): string =>
  `hsl(${Math.round(210 - 40 * (1 - v))},${Math.round(60 + 30 * v)}%,${Math.round(70 - 35 * v)}%)`;
/** Heat colour ramp (blue → red). Legacy `heat`. */
export const heatCol = (v: number): string => `hsl(${Math.round((1 - clamp(v, 0, 1)) * 230)},75%,52%)`;
