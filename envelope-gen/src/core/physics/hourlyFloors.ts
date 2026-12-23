// v3 §6.5 (prompt 1.4): optional per-floor version of the hourly heat balance. Each floor gets its own facade width
// (massing taper, setback, chamfer), its own azimuth (twist) and its own screen block (open area of the cells in its band,
// so an image map or vertical variation counts). Loads are summed per hour across floors; sDA and ASE are area-weighted.
// With one floor, no massing and a uniform screen it reproduces the lumped hourlyRun (tested).
import { clamp, R } from '../../lib/math';
import { synthHours } from '../climate/sun';
import { MATERIALS } from '../data/tables';
import { area } from '../geometry/basics';
import { massActive, warpPoint } from '../geometry/massing';
import { floorsOf } from '../components';
import type { BlockFn, Build, DesignParams, SunHour } from '../types';

export interface FloorResult {
  /** 1 = ground floor */
  floor: number;
  /** facade area of the floor (m²) */
  area: number;
  /** facade azimuth of the floor (°) */
  az: number;
  block: number;
  /** kWh/yr of cooling electricity during occupied hours, like HourlyResult.ec */
  ec: number;
  ec0: number;
  /** peak cooling load of the floor (kW) */
  kW: number;
  sDA: number;
  ASE: number;
}

interface FloorGeo {
  area: number;
  az: number;
  block: number;
  /** sensors (of 40) reaching the daylight threshold, fixed per floor for a static screen */
  nDA: number;
}

/** Width scale of a floor from the massing warp (ratio of the warped to the flat width at the floor's mid-height). */
function widthScale(S: DesignParams, t: number): number {
  if (!massActive(S)) return 1;
  const y = t * S.h - S.h / 2,
    a = warpPoint(S, -S.w / 2, y, 0),
    b = warpPoint(S, S.w / 2, y, 0);
  return Math.max(0.05, Math.hypot(b[0] - a[0], b[2] - a[2]) / Math.max(S.w, 0.01));
}

/** Mean open fraction of the live cells whose centre lies in the band [z0, z1] (metres from the ground). */
function bandOpen(Bk: Build | null, S: DesignParams, z0: number, z1: number): number | null {
  if (!Bk) return null;
  let s = 0,
    n = 0;
  for (const c of Bk.cells) {
    if (c.out) continue;
    const z = S.h - c.y;
    if (z >= z0 && z < z1) {
      s += c.o * c.cw * c.ch;
      n += c.cw * c.ch;
    }
  }
  return n > 0 ? s / n : null;
}

export function hourlyPerFloor(
  S: DesignParams,
  block0: number,
  blk: BlockFn | null | undefined,
  Bk: Build | null,
): {
  ec: number;
  ec0: number;
  kW: number;
  kW0: number;
  sDA: number;
  ASE: number;
  occH: number;
  perFloor: FloorResult[];
} {
  const nf = floorsOf(S),
    fh = S.h / nf,
    A = area(S),
    wwr = S.wwr / 100,
    mt = MATERIALS[S.mat],
    al = S.alb / 100,
    Uw = 2.2,
    Uf = 5.8,
    SC0 = 0.64,
    Hs: SunHour[] = S.epw ? S.epw.d : synthHours(S.lat),
    occ = (h: number) => h >= S.occS && h < S.occE,
    Lc = 2.2 * Math.max(0.3, ((S.wwr / 100) * 3.2) / 2 - 0.76),
    Fin = 0.2 * (0.5 + 0.5 * mt[2]) * (1 + 0.08 * Math.log10(mt[3] + 1)),
    oavg = Bk?.oavg ?? null;
  // the same fin/overhang/accessory term as the lumped model, for each floor's azimuth
  const addOf = (az: number) => {
    const b1 = ((0.9 * S.finD) / 100 / Math.max(S.fin, 0.1)) * (0.5 + 0.5 * Math.abs(Math.sin(az * R))),
      bo1 = (S.oh / 160) * (0.5 + 0.5 * Math.abs(Math.cos(az * R)));
    return S.fin > 0 || S.oh > 0
      ? 1 - (1 - clamp(S.fin > 0 ? b1 : 0, 0, 0.6)) * (1 - clamp(S.oh > 0 ? bo1 : 0, 0, 0.6))
      : 0;
  };
  const scales = Array.from({ length: nf }, (_v, f) => widthScale(S, (f + 0.5) / nf)),
    sTot = scales.reduce((a, b) => a + b, 0);
  const geo: FloorGeo[] = scales.map((sc, f) => {
    const o = bandOpen(Bk, S, f * fh, (f + 1) * fh),
      // a floor with a more open screen than average blocks less (block0 belongs to the mean open area)
      block =
        o == null || oavg == null || oavg >= 1 ? block0 : clamp(block0 * ((1 - o) / Math.max(1e-6, 1 - oavg)), 0, 0.98),
      az = (((S.az + S.twist * ((f + 0.5) / nf - 0.5)) % 360) + 360) % 360,
      Dp = 28 * 0.7 * (1 - block * (1 - addOf(az)) + block * al * 0.3) * wwr * 0.8;
    let nDA = 0;
    for (let k = 0; k < 40; k++) if (Dp * Math.exp(-(((k + 0.5) / 40) * S.fd) / Math.max(Lc, 0.3)) >= 1.5) nDA++;
    return { area: (A * sc) / sTot, az, block, nDA };
  });
  const F = geo.map((g) => {
    const tr = 1 - g.block + g.block * (1 - al) * Fin + g.block * al * 0.05,
      add = addOf(g.az);
    return {
      ...g,
      sc: SC0 * tr,
      add,
      Ua: 0.7 * Uw * (1 - wwr) * g.area + Uf * wwr * g.area,
      ec: 0,
      ec0: 0,
      kW: 0,
      da: 0,
      ase: 0,
    };
  });
  let ec = 0,
    ec0 = 0,
    kWmax = 0,
    kWmax0 = 0,
    occH = 0;
  for (const r of Hs) {
    if (r.al <= 0) continue;
    const blocked = blk && blk(r),
      ta = r.ta != null ? r.ta : 28,
      occFlag = occ(r.h != null ? r.h : 0),
      COP = clamp(3.4 - 0.02 * Math.max(0, ta - 30), 2.2, 3.6);
    let load = 0,
      load0 = 0;
    for (const f of F) {
      const cosI = Math.max(0, Math.cos(r.al) * Math.cos(r.az - f.az * R)),
        beam = blocked ? 0 : cosI * r.dni,
        Ivert = beam + 0.5 * r.dhi + 0.1 * r.ghi,
        Qcond = f.Ua * (ta - S.tset),
        l = Math.max(0, Qcond + Ivert * f.sc * wwr * f.area * (1 - f.add)),
        l0 = Math.max(0, Qcond + Ivert * SC0 * wwr * f.area);
      load += l;
      load0 += l0;
      f.kW = Math.max(f.kW, l / 1000);
      if (occFlag) {
        f.ec += l / COP;
        f.ec0 += l0 / COP;
        if (blocked ? false : cosI * r.dni * (1 - f.block) * 110 >= 1000) f.ase++;
      }
    }
    kWmax = Math.max(kWmax, load / 1000);
    kWmax0 = Math.max(kWmax0, load0 / 1000);
    if (occFlag) {
      ec += load / COP;
      ec0 += load0 / COP;
      occH++;
    }
  }
  // per floor: sDA = share of the 40 sensors lit for half the occupied hours (a static screen lights the same ones);
  // ASE = the 8 window-side sensors when direct sun exceeds 1000 lx for more than 250 h
  const perFloor: FloorResult[] = F.map((f, i) => ({
    floor: i + 1,
    area: f.area,
    az: f.az,
    block: f.block,
    ec: f.ec / 1000,
    ec0: f.ec0 / 1000,
    kW: f.kW,
    sDA: occH > 0 ? (f.nDA / 40) * 100 : 0,
    ASE: f.ase > 250 ? (8 / 40) * 100 : 0,
  }));
  const wsum = (k: 'sDA' | 'ASE') => perFloor.reduce((a, p) => a + p[k] * p.area, 0) / Math.max(1e-9, A);
  return { ec: ec / 1000, ec0: ec0 / 1000, kW: kWmax, kW0: kWmax0, sDA: wsum('sDA'), ASE: wsum('ASE'), occH, perFloor };
}
