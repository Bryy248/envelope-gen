// v5 shared engine: vertical zone profile of the facade. Each zone (a band of floors) gets its own effective
// orientation (twist), annual sun exposure (orientation, wave/bow self-shading, context blocks and OSM) and wind
// pressure by height. Estimates for design-stage comparison, not a structural or daylight simulation.
import { clamp, R } from '../../lib/math';
import type { Box6, Ctx } from '../context';
import { contextBoxes } from '../climate/irradiance';
import { sunPos } from '../climate/sun';
import { massingFactors } from '../physics/ottv';
import type { DesignParams, SunPos } from '../types';
import { vxOf } from './params';

export interface Zone {
  k: number;
  /** band from the bottom, metres */
  y0: number;
  y1: number;
  /** mid-height fraction, 0 = bottom, 1 = top */
  t: number;
  /** share of the facade area (sums to 1) */
  share: number;
  /** width relative to the base (taper, setback) */
  wScale: number;
  /** effective facade azimuth, degrees (twist turns the facade with height) */
  az: number;
  /** annual direct-sun exposure relative to an unshaded flat facade of the same orientation */
  expo: number;
  /** of the direct sun, the share blocked by neighbours (context blocks, OSM) */
  ctxShade: number;
  /** of the direct sun, the share lost to the facade's own massing (wave, bow) */
  selfShade: number;
  /** mean wind speed at mid-height, m/s */
  v: number;
  /** design cladding pressure (suction) at mid-height, kPa */
  p: number;
  /** surface curvature (wave, bow, twist) per floor height, 0–1 */
  curv: number;
}

export interface ZoneProfile {
  zones: Zone[];
  /** area-weighted mean exposure */
  eMean: number;
}

const nFl = (S: DesignParams) => Math.max(1, Math.round(S.h / 3.2));
export const zoneCount = (S: DesignParams): number => {
  const v = vxOf(S);
  return clamp(v && v.zones > 0 ? Math.round(v.zones) : Math.min(8, nFl(S)), 1, 8);
};

/** Ray from a facade point towards the sun, tested against boxes (facade coordinates, origin at the facade centre). */
function hits(o: [number, number, number], d: number[], bx: Box6[]): boolean {
  return bx.some((b) => {
    let t0 = 0,
      t1 = 1e9;
    for (let a = 0; a < 3; a++) {
      const lo = b[a * 2] - o[a],
        hi = b[a * 2 + 1] - o[a],
        v = d[a];
      if (Math.abs(v) < 1e-9) {
        if (0 < lo || 0 > hi) return false;
      } else {
        let u = lo / v,
          w = hi / v;
        if (u > w) [u, w] = [w, u];
        t0 = Math.max(t0, u);
        t1 = Math.min(t1, w);
      }
    }
    return t0 <= t1;
  });
}

/** 12 months × daylight hours with clear-sky DNI weights (shared by every zone). */
let SKY: { lat: number; s: (SunPos & { w: number })[] } | null = null;
function sky(lat: number) {
  if (SKY && SKY.lat === lat) return SKY.s;
  const s: (SunPos & { w: number })[] = [];
  for (let m = 0; m < 12; m++)
    for (let h = 6.5; h <= 18; h += 1) {
      const p = sunPos(lat, 15 + ((m * 30.4) | 0), h);
      if (p.al <= 0.02) continue;
      s.push({ ...p, w: 1000 * Math.pow(0.7, Math.pow(1 / Math.sin(p.al), 0.678)) });
    }
  SKY = { lat, s };
  return s;
}

/** ASCE 7 style velocity pressure × net cladding coefficient, exposure B (urban), kPa. */
export function claddingPressure(V: number, z: number, windMit = 0): number {
  const Kz = 2.01 * Math.pow(Math.max(z, 9.1) / 365.76, 2 / 7),
    q = 0.613 * Kz * 0.85 * V * V;
  return (q * 1.58 * (1 - windMit)) / 1000;
}

const cache = new Map<string, ZoneProfile>();

/** OSM boxes of the last computed design, so geometry (which only sees S) reads the same zones as the physics. */
let lastOsm: Box6[] = [];

export function zoneProfile(ctx: Ctx): ZoneProfile {
  lastOsm = ctx.osm.boxes;
  return zoneProfileS(ctx.S, ctx.osm.boxes);
}

export function zoneProfileS(S: DesignParams, osmBoxes: Box6[] = lastOsm): ZoneProfile {
  const vx = vxOf(S) ?? vxOf({ vx: {} })!;
  const osm = S.useOsm ? osmBoxes : [];
  const key = JSON.stringify([
    S.lat,
    S.az,
    S.w,
    S.h,
    S.taper,
    S.setback,
    S.setbackFloor,
    S.twist,
    S.bow,
    S.wave,
    S.waveFreq,
    S.chamfer,
    S.shear,
    S.c1h,
    S.c1d,
    S.c1w,
    S.c1x,
    S.c2h,
    S.c2d,
    S.c2w,
    S.c2x,
    S.ws,
    vx.zones,
    vx.vDes,
    osm.length,
    osm.length ? osm[0] : 0,
  ]);
  const hit = cache.get(key);
  if (hit) return hit;
  const n = zoneCount(S),
    H = S.h,
    W = S.w,
    bx = [...contextBoxes(S), ...osm],
    sun = sky(S.lat),
    MF = massingFactors(S),
    xs = [-W / 3, 0, W / 3],
    zones: Zone[] = [];
  // unshaded reference: flat facade at S.az
  let ref = 0;
  for (const s of sun) ref += s.w * Math.max(0, Math.cos(s.al) * Math.cos(s.az - S.az * R));
  let aSum = 0;
  for (let k = 0; k < n; k++) {
    const y0 = (k / n) * H,
      y1 = ((k + 1) / n) * H,
      t = (k + 0.5) / n;
    let wScale = 1 + (S.taper / 100) * (t - 0.5);
    if (S.setback > 0) {
      const sf = S.setbackFloor / 100;
      if (t > sf) wScale *= 1 - (S.setback / 100) * ((t - sf) / Math.max(0.01, 1 - sf));
    }
    const az = S.az + S.twist * (t - 0.5),
      // wave: the surface leans out (normal tips down) where z grows with height
      wv = S.wave / 100,
      slope = wv ? ((wv * 2 * Math.PI * S.waveFreq) / Math.max(H, 1)) * Math.cos(t * S.waveFreq * 2 * Math.PI) : 0,
      beta = Math.atan(slope),
      yc = (y0 + y1) / 2 - H / 2;
    let free = 0,
      tilt = 0,
      open = 0;
    for (const x of xs) {
      // bow turns the normal sideways across the width
      const bm = S.bow / 100,
        side = bm ? Math.atan((-8 * bm * x) / Math.max(W * W, 0.01)) : 0,
        azx = az * R + side;
      for (const s of sun) {
        const flat = Math.max(0, Math.cos(s.al) * Math.cos(s.az - azx));
        if (flat <= 0) continue;
        const inc = Math.max(
          0,
          Math.cos(beta) * Math.cos(s.al) * Math.cos(s.az - azx) - Math.sin(beta) * Math.sin(s.al),
        );
        open += s.w * flat;
        tilt += s.w * inc;
        if (!inc) continue;
        const r = s.az - S.az * R,
          d = [-Math.sin(r) * Math.cos(s.al), Math.sin(s.al), Math.cos(r) * Math.cos(s.al)];
        if (d[2] <= 1e-6 || !bx.length || !hits([x, yc, 0], d, bx)) free += s.w * inc;
      }
    }
    const m = xs.length,
      expo = ref > 0 ? free / m / ref : 1,
      selfShade = open > 0 ? clamp(1 - tilt / open, 0, 1) : 0,
      ctxShade = tilt > 0 ? clamp(1 - free / tilt, 0, 1) : 0,
      zm = (y0 + y1) / 2,
      v = S.ws * Math.pow(Math.max(zm, 2) / 10, 0.22),
      kWave = wv
        ? wv * ((2 * Math.PI * S.waveFreq) / Math.max(H, 1)) ** 2 * Math.abs(Math.sin(t * S.waveFreq * 2 * Math.PI))
        : 0,
      curv = clamp(
        (kWave + (8 * Math.abs(S.bow / 100)) / Math.max(W * W, 0.01)) * 3.2 +
          ((Math.abs(S.twist) * R) / Math.max(H, 1)) * (W / 2),
        0,
        1,
      );
    zones.push({
      k,
      y0,
      y1,
      t,
      share: wScale,
      wScale,
      az: ((az % 360) + 360) % 360,
      expo,
      ctxShade,
      selfShade,
      v,
      p: claddingPressure(vx.vDes, zm, MF.windMit),
      curv,
    });
    aSum += wScale;
  }
  let eMean = 0;
  for (const z of zones) {
    z.share /= aSum || 1;
    eMean += z.share * z.expo;
  }
  const out = { zones, eMean };
  if (cache.size > 16) cache.clear();
  cache.set(key, out);
  return out;
}

/** Zone that contains a height measured from the bottom. */
export const zoneAt = (P: ZoneProfile, yFromBottom: number, H: number): Zone =>
  P.zones[clamp(Math.floor((yFromBottom / Math.max(H, 1e-6)) * P.zones.length), 0, P.zones.length - 1)];

/** Sun-blocking test from a zone's mid-height on the facade centre line (context blocks + OSM). */
export function zoneBlock(S: DesignParams, z: Zone): ((s: SunPos) => boolean) | null {
  const bx = [...contextBoxes(S), ...(S.useOsm ? lastOsm : [])];
  if (!bx.length) return null;
  const yc = (z.y0 + z.y1) / 2 - S.h / 2;
  return (s) => {
    if (s.al <= 0) return false;
    const r = s.az - S.az * R,
      d = [-Math.sin(r) * Math.cos(s.al), Math.sin(s.al), Math.cos(r) * Math.cos(s.al)];
    return d[2] > 1e-6 && hits([0, yc, 0], d, bx);
  };
}
