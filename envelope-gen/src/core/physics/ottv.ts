// Instant OTTV model: the base of every result. Legacy `massingFactors`, `matShare`, base `calc`.
import { accBlock } from '../components';
import { clamp, R } from '../../lib/math';
import type { Ctx } from '../context';
import { MATERIALS, MOTIFS } from '../data/tables';
import { area } from '../geometry/basics';
import type { BlockFn, Build, Capex, DesignParams, Metrics } from '../types';
import { hourlyRun, type HourlyResult } from './hourly';
import { kinAnnual } from './kinetic';

/** Named financial / energy assumptions (spec: no scattered magic numbers in UI code). */
export const ASSUMPTIONS = {
  /** chiller coefficient of performance */
  COP: 3.2,
  /** default electricity tariff, US$/kWh (savings table uses this fixed value) */
  tariffUsd: 0.12,
  /** default PLN tariff, Rp/kWh, for savings shown in rupiah (web Savings page default, iOS app) */
  tariffIdr: 1444.7,
  /** grid emission factor, kg CO₂/kWh */
  co2PerKwh: 0.8,
  /** lighting power density, W/m² */
  lightingWm2: 10,
  /** lighting hours per year */
  lightingHours: 2500,
} as const;

/** Wind-load and self-shading discounts from parametric massing. Legacy `massingFactors`. */
export function massingFactors(S: DesignParams): { windMit: number; selfShade: number } {
  const windMit = clamp(
      (Math.abs(S.taper) / 50) * 0.12 +
        (S.setback / 50) * 0.18 +
        (S.chamfer / 50) * 0.2 +
        (Math.abs(S.twist) / 45) * 0.08,
      0,
      0.45,
    ),
    selfShade = clamp((Math.abs(S.bow) / 100) * 0.08 + (S.wave / 100) * 0.06, 0, 0.12);
  return { windMit, selfShade };
}

/** Area share of the primary/secondary material. Legacy `matShare` (reads the current build). */
export function matShare(S: DesignParams, B: Build | null): { f1: number; f2: number } {
  if (S.mat2 === 'none' || !B) return { f1: 1, f2: 0 };
  let a1 = 0,
    a2 = 0;
  B.cells.forEach((c) => {
    if (c.out) return;
    const side = S.msplitDir === 'h' ? c.x / S.w : c.y / S.h,
      ar = c.cw * c.ch;
    if (side < S.msplit / 100) a1 += ar;
    else a2 += ar;
  });
  const tot = a1 + a2 || 1;
  return { f1: a1 / tot, f2: a2 / tot };
}

/** Base physics. Legacy `calc` before any extension wrappers. */
export function calcBase(ctx: Ctx, Bq: Build, sf0: number, lat: number, blkG: BlockFn | null | undefined): Metrics {
  const S = ctx.S;
  const MF = massingFactors(S),
    sf = sf0 * (1 - MF.selfShade),
    A = area(S),
    wwr = S.wwr / 100,
    mk = MOTIFS[S.motif],
    mt = MATERIALS[S.mat],
    mt2 = MATERIALS[S.mat2 === 'none' ? S.mat : S.mat2],
    ms = matShare(S, ctx.B),
    al = ms.f1 * (S.alb / 100) + ms.f2 * mt2[1],
    e = ms.f1 * mt[2] + ms.f2 * mt2[2],
    k = ms.f1 * mt[3] + ms.f2 * mt2[3],
    cf = ms.f1 * mt[5] + ms.f2 * mt2[5],
    nf = Math.max(1, Math.round(S.h / 3.2));
  const dn = 0.75 + 0.5 * Math.min(S.depth / 60, 1),
    af = S.motif === 'folded' || S.motif === 'kinetic' ? 1 + 0.4 * Math.sin(S.angle * R) : 1,
    KA = Bq.kin ? kinAnnual(ctx, Bq, blkG, lat) : null,
    b0 = Bq.kin ? clamp(KA!.block, 0, 0.95) : clamp((1 - Bq.oavg) * mk[1] * dn * af, 0, 0.95),
    az0 = S.az * R,
    bf = S.fin > 0 ? clamp(((0.9 * S.finD) / 100 / S.fin) * (0.5 + 0.5 * Math.abs(Math.sin(az0))), 0, 0.6) : 0,
    bo = S.oh > 0 ? clamp((S.oh / 160) * (0.5 + 0.5 * Math.abs(Math.cos(az0))), 0, 0.6) : 0,
    bp = clamp((S.pl / 100) * 0.3, 0, 0.25),
    // v2 accessories: × (1 − 0) leaves legacy designs bit-identical
    acc = accBlock(S),
    block = Math.min(0.97, 1 - (1 - b0) * (1 - bf) * (1 - bo) * (1 - bp) * (1 - acc));
  const Fin = 0.2 * (0.5 + 0.5 * e) * (1 + 0.08 * Math.log10(k + 1)),
    tr = 1 - block + block * (1 - al) * Fin + block * al * 0.05;
  const ott = (sc: number, bl: number) => 0.7 * 2.2 * (1 - wwr) * 15 * (1 - 0.4 * bl) + 5.8 * wwr * 5 + sc * wwr * sf,
    base = ott(0.64, 0),
    sc = 0.64 * tr,
    o = ott(sc, block);
  const kW = ((o * A) / 1000) * 1.15,
    kW0 = ((base * A) / 1000) * 1.15,
    fl = clamp(3200 - 40 * Math.abs(lat), 1400, 3200),
    ec = (kW * fl) / 3.2,
    ec0 = (kW0 * fl) / 3.2;
  const wh = wwr * 3.2,
    sill = (3.2 - wh) / 2,
    head = sill + wh,
    Lc = 2.2 * Math.max(0.3, head - 0.76),
    Dpf = (bl: number) => 28 * 0.7 * (1 - bl + bl * al * 0.3) * wwr * 0.8 * (1 + 0.3 * bl * al),
    df = (x: number) => Dpf(block) * Math.exp(-x / Lc);
  const dft = 30000 / (S.epw ? S.epw.E50 : 20000),
    sda = (bl: number) => {
      let n = 0;
      for (let q = 0; q < 40; q++) if (Dpf(bl) * Math.exp(((-(q + 0.5) / 40) * S.fd) / Lc) >= dft) n++;
      return (n / 40) * 100;
    },
    sDA = sda(block),
    sDA0 = sda(0);
  const aseF = (bl: number) => clamp(((100 * Math.pow(1 - bl, 1.5) * wwr * sf) / 130) * 1.1, 0, 100);
  const fa = S.w * S.fd * nf,
    li = (x: number) => fa * 10 * 2.5 * (1 - (0.5 * x) / 100),
    L0 = li(sDA0),
    L1 = li(sDA);
  const rr = (S.wd - S.az) * R,
    cs = Math.cos(rr),
    Cp = cs >= 0 ? 0.8 * cs : 0.35 * cs,
    v = S.ws * Math.pow(clamp(S.h / 2, 3, 100) / 10, 0.25),
    vt = v * Math.abs(cs) * Math.sqrt(Bq.oavg) * 0.7,
    load = ((0.5 * 1.2 * v * v) / 1000) * Math.abs(Cp) * (0.5 + 0.5 * (1 - Bq.oavg)) * (1 - MF.windMit);
  let HR: HourlyResult | null = null;
  if (S.hourly) {
    try {
      HR = hourlyRun(S, block, blkG, Bq);
    } catch {
      HR = null;
    }
  }
  const ecF = HR ? HR.ec : ec,
    ec0F = HR ? HR.ec0 : ec0,
    kWF = HR ? HR.kW : kW,
    kW0F = HR ? HR.kW0 : kW0,
    sDAf = HR ? HR.sDA : sDA,
    ASEf = HR ? HR.ASE : aseF(block),
    kWhF = ec0F - ecF,
    netF = kWhF + (L0 - li(sDAf));
  const nB = Bq.kin ? Bq.cells.filter((q) => !q.out).length : 0,
    capex: Capex = {
      screen: Bq.kin
        ? Bq.cells.reduce((s, q) => s + (q.out ? 0 : q.kw! * q.fill! * q.ch * q.cw), 0) * S.thick * 11 * 2.2 * cf
        : A * (1 - Bq.oavg) * S.thick * 11 * mk[2] * cf,
      fab: Bq.kin ? 0 : ((A * S.depth) / 100) * 45 * mk[2],
      act: nB * S.kactc,
      fin: S.fin > 0 ? (((S.w / S.fin) * S.h * S.finD) / 100) * 55 : 0,
      oh: S.oh > 0 ? ((S.w * nf * S.oh) / 100) * 70 : 0,
      pl: S.pl > 0 ? ((S.w * nf * S.pl) / 100) * 120 : 0,
    };
  const capexTot = Object.values(capex).reduce((a: number, b) => a + (b as number), 0),
    annualSave = netF * S.tar,
    disc = S.disc / 100;
  let npv = -capexTot;
  for (let y = 1; y <= S.life; y++) npv += annualSave / Math.pow(1 + disc, y);
  let irr: number;
  {
    let lo = -0.5,
      hi = 2;
    for (let it = 0; it < 40; it++) {
      const mid = (lo + hi) / 2;
      let vv = -capexTot;
      for (let y = 1; y <= S.life; y++) vv += annualSave / Math.pow(1 + mid, y);
      if (vv > 0) lo = mid;
      else hi = mid;
    }
    irr = lo * 100;
  }
  const fa2 = S.w * S.fd * nf,
    eui = ecF / Math.max(fa2, 1),
    eui0 = ec0F / Math.max(fa2, 1),
    embC = capexTot * S.emb;
  return {
    ottv: o,
    base,
    red: ((base - o) / base) * 100,
    shgc: sc * 0.87,
    kW: kWF,
    kW0: kW0F,
    kWh: kWhF,
    ec: ecF,
    ec0: ec0F,
    L0,
    L1,
    net: netF,
    co2: kWhF * 0.8,
    pay: capexTot / Math.max(1, netF * S.tar),
    sDA: sDAf,
    sDA0,
    ASE: ASEf,
    ASE0: aseF(0),
    cost: capexTot,
    capex,
    eff: capexTot ? kWhF / (capexTot / 1000) : 0,
    block,
    sf,
    df,
    sill,
    head,
    wh,
    Cp,
    v,
    vt,
    load,
    dft,
    npv,
    irr,
    eui,
    eui0,
    embC,
    hourly: !!HR,
    ...(HR?.perFloor ? { perFloor: HR.perFloor } : {}),
    massWindMit: MF.windMit,
    massSelfShade: MF.selfShade,
    kin: Bq.kin ? { theta: KA!.theta, T: KA!.T } : null,
    ...(acc > 0 ? { accBlock: acc } : {}),
  };
}
