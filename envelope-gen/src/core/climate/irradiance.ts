import { R } from '../../lib/math';
import { ALL_CITIES } from '../data/cities';
import type { Box6, Ctx } from '../context';
import { SNI_SF, type City } from '../data/tables';
import type { BlockFn, DesignParams, SunPos } from '../types';
import { sunPos } from './sun';

/** Annual vertical irradiation by clear-sky sun path scaled to GHI. Legacy `Qv`. */
export function Qv(lat: number, az: number, ghi: number, blk: BlockFn | null | undefined): number {
  let cg = 0,
    qv = 0;
  for (let m = 0; m < 12; m++)
    for (let h = 0; h < 24; h++) {
      const s = sunPos(lat, 15 + ((m * 30.4) | 0), h + 0.5);
      if (s.al <= 0.02) continue;
      const sa = Math.sin(s.al),
        dni = 1000 * Math.pow(0.7, Math.pow(1 / sa, 0.678)),
        dhi = 0.12 * dni,
        g = dni * sa + dhi;
      cg += g;
      qv += (blk && blk(s) ? 0 : Math.max(0, Math.cos(s.al) * Math.cos(s.az - az * R)) * dni) + dhi * 0.5 + g * 0.1;
    }
  return (qv * ghi) / cg;
}

/** Reference: Jakarta west facade. Legacy `QREF`. */
export const QREF = Qv(-6.21, 270, 1750, null);
/** Solar factor from latitude/orientation/GHI, scaled so Jakarta west = 243 (SNI). Legacy `SFof`. */
export const SFof = (lat: number, az: number, ghi: number, blk?: BlockFn | null): number =>
  (243 * Qv(lat, az, ghi, blk)) / QREF;

/** Annual vertical irradiation from the loaded EPW. Legacy `Qh` (reads S.epw). */
export function Qh(S: DesignParams, az: number, blk: BlockFn | null | undefined): number {
  let q = 0;
  for (const r of S.epw!.d) {
    if (r.al <= 0.02) continue;
    const b = blk && blk({ al: r.al, az: r.az });
    q += (b ? 0 : Math.max(0, Math.cos(r.al) * Math.cos(r.az - az * R)) * r.dni) + r.dhi * 0.5 + r.ghi * 0.1;
  }
  return q / 1000;
}

/** Nearest built-in city by great-circle distance. Legacy `nearest`. */
export function nearest(S: Pick<DesignParams, 'lat' | 'lon'>): { i: number; km: number } {
  let b = 0,
    bd = 1e9;
  ALL_CITIES.forEach((d, i) => {
    const a =
        Math.sin(((d[1] - S.lat) * R) / 2) ** 2 +
        Math.cos(S.lat * R) * Math.cos(d[1] * R) * Math.sin(((d[2] - S.lon) * R) / 2) ** 2,
      km = 12742 * Math.asin(Math.sqrt(a));
    if (km < bd) {
      bd = km;
      b = i;
    }
  });
  return { i: b, km: bd };
}

/** Ray/box intersection test shared by the context blocks and OSM boxes (facade origin). */
function rayHitsBoxes(S: DesignParams, bx: Box6[], s: SunPos): boolean {
  if (s.al <= 0) return false;
  const r = s.az - S.az * R,
    dd = [-Math.sin(r) * Math.cos(s.al), Math.sin(s.al), Math.cos(r) * Math.cos(s.al)];
  if (dd[2] <= 1e-6) return false;
  return bx.some((b) => {
    let t0 = 0,
      t1 = 1e9;
    for (let a = 0; a < 3; a++) {
      const lo = b[a * 2],
        hi = b[a * 2 + 1],
        d = dd[a];
      if (Math.abs(d) < 1e-9) {
        if (0 < lo || 0 > hi) return false;
      } else {
        let u = lo / d,
          v = hi / d;
        if (u > v) {
          const z = u;
          u = v;
          v = z;
        }
        t0 = Math.max(t0, u);
        t1 = Math.min(t1, v);
      }
    }
    return t0 <= t1;
  });
}

/** Manual context blocks A and B as boxes. */
export function contextBoxes(S: DesignParams): Box6[] {
  const bx: Box6[] = [];
  (
    [
      [S.c1h, S.c1d, S.c1w, S.c1x],
      [S.c2h, S.c2d, S.c2w, S.c2x],
    ] as const
  ).forEach(([h, d, w, x]) => {
    if (h > 0) bx.push([x - w / 2, x + w / 2, -S.h / 2, -S.h / 2 + h, d, d + 15]);
  });
  return bx;
}

/** Sun-blocking predicate from context blocks, then OSM boxes (v3 wrapper). Legacy `ctxBlock`. */
export function ctxBlock(ctx: Ctx): BlockFn | null {
  const S = ctx.S;
  const bx = contextBoxes(S);
  const f: BlockFn | null = bx.length ? (s) => rayHitsBoxes(S, bx, s) : null;
  if (!S.useOsm || !ctx.osm.boxes.length) return f;
  const ob = ctx.osm.boxes.map((b) => [b[0], b[1], b[2], b[3], b[4], b[5]] as Box6);
  return (s) => (f && f(s)) || rayHitsBoxes(S, ob, s);
}

/** Wind defaults from latitude. Legacy `autoWind`. */
export const autoWind = (l: number): { wd: number; ws: number } => {
  const a = Math.abs(l),
    n = l >= 0;
  return a < 30 ? { wd: n ? 60 : 120, ws: 3 } : a < 60 ? { wd: n ? 250 : 290, ws: 4.5 } : { wd: 90, ws: 5 };
};

/** Solar factor for the current design (the expression repeated across run, scoreParams, evalFull …). */
export function solarFactor(ctx: Ctx, blk: BlockFn | null): number {
  const S = ctx.S;
  const n = nearest(S);
  return S.sfsrc === 'sni'
    ? SNI_SF[S.az]
    : S.epw
      ? (243 * Qh(S, S.az, blk)) / QREF
      : SFof(S.lat, S.az, ALL_CITIES[n.i][3], blk);
}

/** Solar factor for another azimuth of the 360° envelope. Legacy `sfFor` (v3). */
export function sfFor(ctx: Ctx, az: number, blk: BlockFn | null, lat: number | null | undefined): number {
  const S = ctx.S;
  const cd = ALL_CITIES.find((x) => x[1] === lat) || ALL_CITIES[nearest(S).i];
  return S.sfsrc === 'sni'
    ? SNI_SF[((az % 360) + 360) % 360]
    : S.epw
      ? (243 * Qh(S, az, blk)) / QREF
      : SFof(lat == null ? S.lat : cd[1], az, cd[3], blk);
}

/** City row for a latitude (exact match, else nearest). Legacy `cityOf` (v2). */
export const cityOf = (S: DesignParams, lat: number | null | undefined): City =>
  ALL_CITIES.find((x) => x[1] === lat) || ALL_CITIES[nearest(S).i];

/** Vertical irradiation for typology physics (cached like legacy `hvOf`). */
export function hvOf(ctx: Ctx, blk: BlockFn | null | undefined, lat: number | null | undefined): number {
  const S = ctx.S;
  if (S.epw) {
    if (blk) return Qh(S, S.az, blk);
    const k = 'e' + S.epw.name + S.az;
    const c = ctx.hv.get(k);
    if (c) return c;
    const v = Qh(S, S.az, null);
    ctx.hv.set(k, v);
    return v;
  }
  const cd = cityOf(S, lat),
    g = cd[3],
    la = lat == null ? S.lat : cd[1];
  if (blk) return Qv(la, S.az, g, blk);
  const k = [la.toFixed(1), S.az, g].join();
  const c = ctx.hv.get(k);
  if (c) return c;
  const v = Qv(la, S.az, g, null);
  ctx.hv.set(k, v);
  return v;
}

/** Annual GHI. Legacy `ghiOf`. */
export const ghiOf = (S: DesignParams, lat: number | null | undefined): number =>
  S.epw ? S.epw.ghiA : cityOf(S, lat)[3];

/** Cosine of incidence of the design sun on the facade. Legacy `sunInc`. */
export const sunInc = (S: DesignParams, SUN: SunPos | null): number =>
  SUN && SUN.al > 0 ? Math.max(0, Math.cos(SUN.az - S.az * R)) * Math.cos(SUN.al) : 0;
