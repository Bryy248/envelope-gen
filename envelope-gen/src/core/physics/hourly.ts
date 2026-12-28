// 8,760-hour (or 365-day synthetic) single-zone heat balance + hourly illuminance. Legacy `hourlyRun`.
import { hourlyPerFloor, type FloorResult } from './hourlyFloors';
import { accBlock } from '../components';
import { clamp, R } from '../../lib/math';
import { synthHours } from '../climate/sun';
import { MATERIALS } from '../data/tables';
import { area } from '../geometry/basics';
import type { BlockFn, Build, DesignParams, SunHour } from '../types';
import { kinHour, kinHourVx } from './kinetic';

export interface HourlyResult {
  ec: number;
  ec0: number;
  kW: number;
  kW0: number;
  sDA: number;
  ASE: number;
  occH: number;
  /** v3 per-floor detail, when S.perFloor is on */
  perFloor?: FloorResult[];
}

export function hourlyRun(
  S: DesignParams,
  block0: number,
  blk: BlockFn | null | undefined,
  Bk: Build | null,
): HourlyResult {
  // kinetic screens keep the lumped model (their blade angle is solved per hour for the whole facade)
  if (S.perFloor && !Bk?.kin) return hourlyPerFloor(S, block0, blk, Bk);
  const A = area(S),
    wwr = S.wwr / 100,
    mt = MATERIALS[S.mat],
    al = S.alb / 100,
    Uw = 2.2,
    Uf = 5.8,
    SC0 = 0.64,
    Ua = 0.7 * Uw * (1 - wwr) * A + Uf * wwr * A,
    Hs: SunHour[] = S.epw ? S.epw.d : synthHours(S.lat),
    occ = (h: number) => h >= S.occS && h < S.occE,
    Lc = 2.2 * Math.max(0.3, ((S.wwr / 100) * 3.2) / 2 - 0.76 + ((3.2 - (S.wwr / 100) * 3.2) / 2) * 0);
  let ec = 0,
    ec0 = 0,
    kWmax = 0,
    kWmax0 = 0,
    occH = 0;
  const sumDA = new Array<number>(40).fill(0),
    sumASE = new Array<number>(40).fill(0);
  const KL = Bk && Bk.kin ? Bk : null,
    // v5: per-zone blade angles and wind flattening, the same as the instant and annual models
    KV = KL && S.vx ? kinHourVx(S) : null,
    Fin = 0.2 * (0.5 + 0.5 * mt[2]) * (1 + 0.08 * Math.log10(mt[3] + 1)),
    tr = 1 - block0 + block0 * (1 - al) * Fin + block0 * al * 0.05,
    sc = SC0 * tr,
    sc0 = SC0;
  const b1 = ((0.9 * S.finD) / 100 / Math.max(S.fin, 0.1)) * (0.5 + 0.5 * Math.abs(Math.sin(S.az * R))),
    bo1 = (S.oh / 160) * (0.5 + 0.5 * Math.abs(Math.cos(S.az * R))),
    bAdd0 =
      S.fin > 0 || S.oh > 0 ? 1 - (1 - clamp(S.fin > 0 ? b1 : 0, 0, 0.6)) * (1 - clamp(S.oh > 0 ? bo1 : 0, 0, 0.6)) : 0,
    acc = accBlock(S),
    bAdd = acc > 0 ? 1 - (1 - bAdd0) * (1 - acc) : bAdd0;
  for (const r of Hs) {
    if (r.al <= 0) continue;
    const blocked = blk && blk(r),
      beam = blocked ? 0 : Math.max(0, Math.cos(r.al) * Math.cos(r.az - S.az * R)) * r.dni,
      Ivert = beam + 0.5 * r.dhi + 0.1 * r.ghi,
      ta = r.ta != null ? r.ta : 28;
    const KH = KL ? kinHour(S, r, blk, KL, KV) : null,
      Qs =
        (KL
          ? SC0 * (beam * (1 - KH!.fb) + (0.5 * r.dhi + 0.1 * r.ghi) * (1 - KH!.fd)) * wwr * A
          : Ivert * sc * wwr * A) *
        (1 - bAdd),
      Qs0 = Ivert * sc0 * wwr * A,
      Qcond = Ua * (ta - S.tset),
      occFlag = occ(r.h != null ? r.h : 0);
    const load = Math.max(0, Qcond + Qs),
      load0 = Math.max(0, Qcond + Qs0);
    kWmax = Math.max(kWmax, load / 1000);
    kWmax0 = Math.max(kWmax0, load0 / 1000);
    if (occFlag) {
      const COP = clamp(3.4 - 0.02 * Math.max(0, ta - 30), 2.2, 3.6);
      ec += load / COP;
      ec0 += load0 / COP;
      occH++;
      const bk = KL ? KH!.fd : block0,
        Dp = 28 * 0.7 * (1 - bk * (1 - bAdd) + bk * al * 0.3) * wwr * 0.8;
      for (let k = 0; k < 40; k++) {
        const x = ((k + 0.5) / 40) * S.fd,
          DF = Dp * Math.exp(-x / Math.max(Lc, 0.3));
        if (DF >= 1.5) sumDA[k]++;
      }
      const Idir = blocked ? 0 : Math.max(0, Math.cos(r.al) * Math.cos(r.az - S.az * R)) * r.dni,
        luxDir = Idir * (KL ? 1 - KH!.fb : 1 - block0) * 110;
      if (luxDir >= 1000) for (let k = 0; k < 40; k++) if (k < 8) sumASE[k]++;
    }
  }
  const sDA = (sumDA.filter((v) => v >= 0.5 * occH).length / 40) * 100,
    ASE = (sumASE.filter((v) => v > 250).length / 40) * 100;
  return { ec: ec / 1000, ec0: ec0 / 1000, kW: kWmax, kW0: kWmax0, sDA, ASE, occH };
}
