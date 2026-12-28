// Annual / hourly kinetic louver performance. Legacy `kinArr`, `kinMix`, `kinAnnual`, `kinHour`.
import { clamp, R } from '../../lib/math';
import type { Ctx } from '../context';
import { synthS } from '../climate/sun';
import { kap, kinGlobal } from '../geometry/facade';
import { kinVx, kinVxS, type KinVx } from '../variation/kin';
import type { BlockFn, Build, DesignParams, KinArrays, SunHour } from '../types';

export function kinArr(Bk: Build): KinArrays {
  if (Bk._a) return Bk._a;
  const live = Bk.cells.filter((q) => !q.out),
    n = live.length,
    o = new Float64Array(n),
    jt = new Float64Array(n),
    kw = new Float64Array(n);
  live.forEach((q, i) => {
    o[i] = q.open0!;
    jt[i] = q.jit!;
    kw[i] = q.kw! * q.fill!;
  });
  return (Bk._a = { n, o, jt, kw });
}

export function kinMix(
  S: DesignParams,
  Bk: Build,
  tg: number,
  phi: number,
  ap: number,
  /** v5: angle per zone, indexed by kinArr().zi */
  tz?: number[],
): { fb: number; fd: number; tm: number } {
  const a = kinArr(Bk),
    c = S.kcl / 100,
    cm = S.kmode === 'cluster';
  let fb = 0,
    fd = 0,
    tm = 0;
  for (let i = 0; i < a.n; i++) {
    const g = tz && a.zi ? tz[a.zi[i]] : tg;
    let th = (cm ? (1 - c) * g + c * 90 * a.o[i] : g) + a.jt[i];
    th = th < 0 ? 0 : th > 90 ? 90 : th;
    const kw = a.kw[i];
    const b = kw * Math.abs(Math.cos((th - phi) * R)) * (1 - ap),
      d = kw * Math.cos(th * R) * (1 - ap);
    fb += b > 0.97 ? 0.97 : b;
    fd += d > 0.97 ? 0.97 : d < 0 ? 0 : d;
    tm += th;
  }
  return { fb: fb / a.n, fd: fd / a.n, tm: tm / a.n };
}

/** v5: zone index of each live blade, cached on the blade arrays. */
function zoneIndex(Bk: Build, kv: KinVx): KinArrays {
  const a = kinArr(Bk);
  if (!a.zi) a.zi = Int8Array.from(Bk.cells.filter((q) => !q.out).map((q) => kv.zoneOf(q.y)));
  return a;
}

/** v5: blade mix for one hour with per-zone angles and the hours flattened by wind. */
function kinMixVx(
  S: DesignParams,
  Bk: Build,
  kv: KinVx,
  r: SunHour,
  blk: BlockFn | null | undefined,
  phi: number,
  ap: number,
): { fb: number; fd: number; tm: number } {
  zoneIndex(Bk, kv);
  const tz = kv.angles(r as SunHour & { dni: number; dhi: number; ghi: number }, blk),
    m = kinMix(S, Bk, 0, phi, ap, tz);
  if (kv.pFlatMean <= 1e-4) return m;
  const f = kinMix(S, Bk, 90, phi, ap),
    p = kv.pFlatMean;
  return { fb: (1 - p) * m.fb + p * f.fb, fd: (1 - p) * m.fd + p * f.fd, tm: (1 - p) * m.tm + p * f.tm };
}

export function kinAnnual(
  ctx: Ctx,
  Bk: Build,
  blk: BlockFn | null | undefined,
  lat?: number,
): { block: number; T: number; theta: number } {
  const S = ctx.S;
  const a = kinArr(Bk);
  if (!a.n) return { block: 0.3, T: 0.7, theta: 45 };
  const Hs: SunHour[] = S.epw ? S.epw.d : synthS(lat === undefined ? S.lat : lat),
    ST = S.epw ? ctx.KSTRIDE : 1,
    ap = kap(S),
    kv = kinVx(ctx, kinGlobal);
  let num = 0,
    den = 0,
    tsum = 0,
    w = 0,
    cnt = 0;
  for (let h = 0; h < Hs.length; h++) {
    const r = Hs[h];
    if (r.al <= 0) continue;
    if (cnt++ % ST) continue;
    const cs = Math.cos(r.az - S.az * R),
      beam = blk && blk(r) ? 0 : Math.max(0, Math.cos(r.al) * cs) * r.dni,
      dif = 0.5 * r.dhi + 0.1 * r.ghi,
      phi = cs > 0 ? Math.min(90, Math.atan(Math.tan(r.al) / cs) / R) : 0,
      m = kv
        ? kinMixVx(S, Bk, kv, r, blk, phi, ap)
        : kinMix(S, Bk, kinGlobal(S, r.al, r.az, r.dni, r.dhi, r.ghi, blk), phi, ap);
    num += beam * (1 - m.fb) + dif * (1 - m.fd);
    den += beam + dif;
    tsum += m.tm * (beam + dif);
    w += beam + dif;
  }
  const T = den ? num / den : 0.7;
  return { block: clamp(1 - T, 0, 0.95), T, theta: w ? tsum / w : 45 };
}

export function kinHour(
  S: DesignParams,
  r: SunHour,
  blk: BlockFn | null | undefined,
  Bk: Build,
  /** v5: per-zone variation (from kinHourVx); absent = one angle for every blade */
  kv?: KinVx | null,
): { fb: number; fd: number } {
  const cs = Math.cos(r.az - S.az * R),
    phi = cs > 0 ? Math.min(90, Math.atan(Math.tan(r.al) / cs) / R) : 0,
    m = kv
      ? kinMixVx(S, Bk, kv, r, blk, phi, kap(S))
      : kinMix(S, Bk, kinGlobal(S, r.al, r.az, r.dni, r.dhi, r.ghi, blk), phi, kap(S));
  return { fb: m.fb, fd: m.fd };
}

/** v5: the kinetic variation for the hourly model (null without variation). */
export const kinHourVx = (S: DesignParams): KinVx | null => kinVxS(S, kinGlobal);
