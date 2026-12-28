// v5 kinetic louver variation (roadmap §2): control zones that follow the floors of the massing, each aimed for its
// own orientation and neighbours; a seasonal angle profile for fixed louvers; blades flattened above a wind speed;
// and smoothing ("alignment") between neighbouring zones. Used by kinPose / kinAnnual only when it is active.
import { clamp, R } from '../../lib/math';
import type { Ctx } from '../context';
import type { BlockFn, DesignParams, SunPos } from '../types';
import { vxOf, type VxParams } from './params';
import { smoothZones } from './smooth';
import { deviations } from './typology';
import { zoneBlock, zoneProfile, zoneProfileS, type ZoneProfile } from './zones';

export interface SunIrr extends SunPos {
  dni: number;
  dhi: number;
  ghi: number;
}
type GlobalFn = (
  S: DesignParams,
  al: number,
  az: number,
  dni: number,
  dhi: number,
  ghi: number,
  blk: BlockFn | null | undefined,
) => number;

/** 0 = cool (or wet) season, 1 = hot season, from the sun's declination (spec v5 assumption A2). */
export function hotness(lat: number, s: SunPos): number {
  const sd = Math.sin(s.al) * Math.sin(lat * R) + Math.cos(s.al) * Math.cos(lat * R) * Math.cos(s.az),
    dec = Math.asin(clamp(sd, -1, 1)) / R;
  if (Math.abs(lat) >= 23.5) return clamp(0.5 + (0.5 * Math.sign(lat) * dec) / 23.45, 0, 1);
  return clamp(1 - Math.abs(dec - lat) / 30, 0, 1);
}

export interface KinVx {
  vx: VxParams;
  P: ZoneProfile;
  /** probability per zone that the gust exceeds the flatten threshold */
  pFlat: number[];
  /** share-weighted mean of pFlat */
  pFlatMean: number;
  /** zone index (of P.zones) for a height from the top */
  zoneOf: (yTop: number) => number;
  /** blade angle per zone for one sun position */
  angles: (s: SunIrr, blk: BlockFn | null | undefined) => number[];
}

export const kinVx = (ctx: Ctx, kinGlobal: GlobalFn): KinVx | null =>
  kinActive(ctx.S) ? kinVxOf(ctx.S, zoneProfile(ctx), kinGlobal) : null;

/** For callers without an engine context (hourly model): zones from the last computed site context. */
export const kinVxS = (S: DesignParams, kinGlobal: GlobalFn): KinVx | null =>
  kinActive(S) ? kinVxOf(S, zoneProfileS(S), kinGlobal) : null;

function kinActive(S: DesignParams): boolean {
  const vx = vxOf(S);
  return !!vx && !(vx.knZones <= 1 && !vx.knSeason && vx.knFlat >= 40);
}

function kinVxOf(S: DesignParams, P: ZoneProfile, kinGlobal: GlobalFn): KinVx {
  const vx = vxOf(S)!;
  const Z = P.zones,
    n = Z.length,
    groups = clamp(Math.round(vx.knZones), 1, n),
    dev = deviations(P, 'expo'),
    blks = Z.map((z) => zoneBlock(S, z)),
    pFlat = Z.map((z) => Math.exp((-Math.PI / 4) * (vx.knFlat / Math.max(0.1, 1.5 * z.v)) ** 2)),
    pFlatMean = pFlat.reduce((a, p, i) => a + p * Z[i].share, 0);
  const base = (Sz: DesignParams, s: SunIrr, blk: BlockFn | null | undefined) => {
    if (Sz.kadapt) return kinGlobal(Sz, s.al, s.az, s.dni, s.dhi, s.ghi, blk);
    return Sz.kang + (vx.knSeason / 100) * (1 - hotness(Sz.lat, s)) * (90 - Sz.kang);
  };
  return {
    vx,
    P,
    pFlat,
    pFlatMean,
    zoneOf: (yTop) => clamp(Math.floor((1 - yTop / Math.max(S.h, 1e-6)) * n), 0, n - 1),
    angles: (s, blk) => {
      if (groups <= 1) {
        const a = base(S, s, blk);
        return Z.map(() => a);
      }
      const raw = Z.map((z, k) => {
        const a = base({ ...S, az: z.az }, s, blks[k] ?? blk);
        return S.kadapt ? a : clamp(a - (vx.mass / 100) * dev[k] * 30, 0, 90);
      });
      // control groups: consecutive zones share one actuator signal
      const out = new Array<number>(n);
      for (let g = 0; g < groups; g++) {
        const k0 = Math.floor((g * n) / groups),
          k1 = Math.floor(((g + 1) * n) / groups);
        let a = 0,
          w = 0;
        for (let k = k0; k < k1; k++) {
          a += raw[k] * Z[k].share;
          w += Z[k].share;
        }
        for (let k = k0; k < k1; k++) out[k] = a / (w || 1);
      }
      return smoothZones(out, vx.smooth);
    },
  };
}
