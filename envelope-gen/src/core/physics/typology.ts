// Six facade typologies (v2 extension): per-typology physics applied on top of the base result. Legacy `PH`.
import { clamp, R } from '../../lib/math';
import type { Ctx } from '../context';
import { ghiOf, hvOf, sunInc } from '../climate/irradiance';
import { TYPOLOGY_NAMES, type NewTypology } from '../data/tables';
import { area } from '../geometry/basics';
import type { BlockFn, DesignParams, FxRow, Metrics } from '../types';
import { vxOf } from '../variation/params';
import { zonedTypology } from '../variation/typology';

const sq = Math.sqrt;
export const isFX = (S: DesignParams): S is DesignParams & { ftype: NewTypology } => S.ftype in TYPOLOGY_NAMES;
export const nFl = (S: DesignParams): number => Math.max(1, Math.round(S.h / 3.2));

export interface TypologyCtx {
  A: number;
  wwr: number;
  nf: number;
  fa: number;
  blk: BlockFn | null | undefined;
  lat: number;
}

export interface TypologyResult {
  u: number;
  s: number;
  dS: number;
  dA: number;
  capex: number;
  opex: number;
  pv: number;
  wind: number;
  kg: number;
  ret?: number;
  rows: FxRow[];
}

/** Origami opening for the design sun. Legacy `eoOf`. */
export const eoOf = (ctx: Ctx): number =>
  ctx.S.orAdapt ? clamp(1 - 0.95 * sunInc(ctx.S, ctx.SUN), 0.05, 1) : ctx.S.orOpen / 100;
/** Green-wall stormwater retention %. Legacy `greenRet`. */
export const greenRet = (S: DesignParams): number =>
  clamp({ mod: 78, trel: 62, hyd: 70 }[S.grSys] * (0.92 + (0.08 * S.grLAI) / 5) - (4 * S.grIrr) / 100, 60, 80);

type PhFn = (ctx: Ctx, r: Metrics, c: TypologyCtx) => TypologyResult;

export const PH: Record<NewTypology, PhFn> = {
  dsf(ctx, r, c) {
    const S = ctx.S;
    const cav = S.dsfW / 100,
      op = (S.dsfTop + S.dsfBot) / 200,
      om = Math.min(S.dsfTop, S.dsfBot) / 100,
      bl = S.dsfBlind / 100,
      v = S.dsfVent,
      nf = c.nf;
    const H = v === 'box' ? 2.9 : v === 'shaft' ? 11.2 : Math.max(3.2, S.h) * 0.92,
      Ao = v === 'multi' ? S.w * cav * om : S.w * 0.2 * om,
      fh = S.h / nf;
    const Pabs = Math.max(50, r.sf * S.w * (v === 'multi' ? S.h : fh) * c.wwr * 0.55 * (1 + 0.5 * bl));
    let dT = 6,
      Q = 0;
    for (let i = 0; i < 14; i++) {
      Q = 0.6 * Ao * sq((2 * 9.81 * H * dT) / 304);
      dT = 0.5 * dT + 0.5 * clamp(Pabs / (1209 * Math.max(Q, 1e-3)), 0.4, 28);
    }
    const Qt = v === 'multi' ? Q : Q * nf,
      fv = 1 - Math.exp(-Q / (0.12 * S.w * (v === 'multi' ? nf : 1))),
      s = 0.08 + 0.34 * fv + 0.3 * bl * (0.6 + 0.4 * fv),
      u = clamp(0.18 + (0.2 * (cav - 0.3)) / 0.9 - 0.05 * op, 0.1, 0.45),
      dTg = clamp(0.07 * r.sf * s * 0.55, 0, 14),
      Rw = 38 + (8 * (cav - 0.3)) / 0.9 - 14 * op + (v === 'multi' ? -2 : v === 'box' ? 1 : 0);
    return {
      u,
      s,
      dS: -2 - 14 * bl,
      dA: -(0.15 + 0.35 * bl),
      capex: c.A * c.wwr * 92 + c.A * (80 + 0.45 * S.dsfW) + c.A * c.wwr * 38 * bl + nf * S.w * 12,
      opex: c.A * 0.35,
      pv: 0,
      wind: 0.05,
      kg: 26 * c.wwr + 14 + 4 * bl,
      rows: [
        ['DSF stack airflow', Qt, 'm³/s'],
        ['Cavity air temperature rise', dT, 'K'],
        ['Inner glass temperature drop', dTg, '°C'],
        ['Solar heat vented from cavity', fv * 100, '%'],
        ['Conduction (U) reduction', u * 100, '%'],
        ['Acoustic insulation Rw (single glazing ≈ 28)', Rw, 'dB'],
      ],
    };
  },
  bipv(ctx, _r, c) {
    const S = ctx.S;
    const cov = S.bvCov / 100,
      T = S.bvTilt,
      t = S.bvTech,
      mult = { mono: 1, thin: 0.55, color: 0.8 }[t],
      tt = { mono: 0.95, thin: 0.6, color: 0.85 }[t],
      vlt = { mono: 0.02, thin: 0.22, color: 0.08 }[t],
      w = clamp(T / 60, 0, 1) * 0.8,
      G = (hvOf(ctx, c.blk, c.lat) * (1 - w) + ghiOf(S, c.lat) * 0.95 * w) * (1 - (0.12 * T) / 60),
      eff = (S.bvEff / 100) * mult,
      Apv = c.A * cov,
      E = Apv * G * eff * 0.78,
      kWp = Apv * eff;
    const cx = Apv * { mono: 210, thin: 320, color: 360 }[t] * (1 + T / 150) + kWp * 1000 * 0.25;
    return {
      u: 0.04 * cov,
      s: cov * tt * 0.62 + (T / 60) * 0.06 * cov,
      dS: -cov * (1 - vlt) * 30,
      dA: -cov * (1 - vlt) * 0.7,
      capex: cx,
      opex: cx * 0.005,
      pv: E,
      wind: 0.03,
      kg: 12.5 * cov + 8 + (T > 0 ? 2 : 0),
      rows: [
        ['PV generation', E, 'kWh/yr'],
        ['Specific yield', kWp > 0 ? E / kWp : 0, 'kWh/kWp·yr'],
        ['PV area', Apv, 'm²'],
        ['Plane-of-array irradiation', G, 'kWh/m²·yr'],
        ['PV income / avoided cost', E * S.tar, '$/yr'],
        ['Module efficiency (effective)', eff * 100, '%'],
      ],
    };
  },
  origami(ctx, _r, c) {
    const S = ctx.S;
    const p = clamp(S.mod * 1.6, 0.6, 1.4),
      dr = S.orDepth / 100 / p,
      g = { tri: 1.06, hex: 1, dia: 0.94 }[S.orGrid],
      f = Math.pow(S.orFolds / 6, 0.25),
      eo = S.orOpen / 100,
      closed = (0.28 + 0.52 * clamp(dr / 0.55, 0, 1)) * g * f,
      s = S.orAdapt ? closed * 0.68 : (1 - eo) * closed,
      eoE = S.orAdapt ? clamp(0.55 + 0.3 * eo, 0, 1) : eo,
      vsa = Math.atan(S.orDepth / 100 / (0.5 * p * (1 - 0.7 * eoE))) / R,
      view = clamp(14 + 78 * eoE - 8 * dr, 8, 95);
    return {
      u: 0.05 + 0.12 * s,
      s,
      dS: S.orAdapt ? -s * 100 * 0.18 : -s * 100 * 0.45,
      dA: -s * 0.85,
      capex: c.A * (115 + S.orFolds * 7 + S.orDepth * 0.9) + (S.orAdapt ? c.A * 45 : 0),
      opex: S.orAdapt ? c.A * 0.6 : c.A * 0.15,
      pv: 0,
      wind: 0.1,
      kg: 6 + S.orFolds * 0.5 + S.orDepth * 0.06,
      rows: [
        ['Shading, direct sun blocked (VSA+HSA)', s * 100, '%'],
        ['Vertical / horizontal shadow angle', Math.min(85, vsa), '°'],
        ['View-out retained', view, '%'],
        ['Pyramid depth', S.orDepth, 'cm'],
        ['Effective opening', eoE * 100, '%'],
      ],
    };
  },
  green(ctx, _r, c) {
    const S = ctx.S;
    const le = (S.grLAI * S.grCan) / 100,
      sf = { mod: 1, trel: 0.78, hyd: 0.9 }[S.grSys],
      s = (1 - Math.exp(-0.68 * le)) * sf * 0.9,
      irr = S.grIrr / 100,
      cf = clamp(ghiOf(S, c.lat) / 1800, 0.6, 1.3),
      ET = (1.2 + (2.8 * S.grLAI) / 5) * irr * cf,
      Wl = (ET * 2.45e6) / 36000,
      dTm = clamp((Wl / 25) * 0.45, 0, 6),
      u = clamp(0.05 + 0.045 * le + (S.grSys === 'mod' ? 0.06 : 0) + 0.02 * dTm, 0.05, 0.3),
      co2 = 0.72 * le * (0.45 + 0.55 * irr) * { mod: 1.15, trel: 0.8, hyd: 1 }[S.grSys],
      ret = greenRet(S),
      cx = c.A * { mod: 420, trel: 140, hyd: 360 }[S.grSys] + c.A * 8;
    return {
      u,
      s,
      dS: -s * 100 * 0.3,
      dA: -s * 0.9,
      capex: cx,
      opex: c.A * { mod: 6.5, trel: 2.2, hyd: 5 }[S.grSys] * (0.5 + irr),
      pv: 0,
      wind: 0.08,
      ret,
      kg: { mod: 95, trel: 25, hyd: 42 }[S.grSys] * (0.7 + (0.3 * S.grLAI) / 5),
      rows: [
        ['Evapotranspiration cooling (facade micro-climate)', -dTm, '°C'],
        ['Evapotranspiration rate', ET, 'L/m²·day'],
        ['Carbon sequestration', co2, 'kg CO₂/m²·yr'],
        ['Carbon sequestered (whole facade)', co2 * c.A, 'kg CO₂/yr'],
        ['Stormwater retention (feeds Runoff map)', ret, '%'],
        ['Seasonal solar shading', s * 100, '%'],
      ],
    };
  },
  eggcrate(ctx, _r, c) {
    const S = ctx.S;
    const p = S.mod * 100,
      a = S.egDepth / p,
      ch = S.egCh,
      fs = clamp((2 * S.egThk) / (p * 10), 0, 0.4),
      s = clamp((1 - Math.exp(-1.7 * a)) * 0.88 * (1 - 0.006 * ch) * (1 - (0.12 * S.egAttr) / 100), 0, 0.9),
      vsa = Math.atan(a) / R,
      ls = (clamp(ch, 0, 30) / 30) * 18,
      view = clamp(100 * (1 - fs) * Math.max(0.15, 1 - 0.55 * a), 5, 95);
    return {
      u: 0.03,
      s,
      dS: -s * 100 * 0.32 + (ch > 0 ? 0.28 * ch : 0),
      dA: -s * 0.85,
      capex: c.A * (95 + 1.15 * S.egDepth + 6 * S.egThk),
      opex: c.A * 0.2,
      pv: 0,
      wind: 0.15,
      kg: (((2700 * S.egThk) / 1000) * (S.egDepth / 100) * 2) / S.mod,
      rows: [
        ['Combined VSA = HSA cut-off angle', vsa, '°'],
        ['Direct sun blocked', s * 100, '%'],
        ['Light-shelf diffuse gain to ceiling', ls, '%'],
        ['View-out retained', view, '%'],
        ['Cell depth / pitch ratio', a, '×'],
      ],
    };
  },
  etfe(ctx, r, c) {
    const S = ctx.S;
    const n = S.etLay,
      fr = S.etFrit / 100,
      mid = S.etMid / 100,
      tau = Math.pow(0.93, n) * (1 - fr * (0.42 + 0.4 * mid)),
      shgc = 0.87 * tau,
      U = [0, 5.6, 2.9, 1.95, 1.45, 1.15][n],
      gs = (5.8 * c.wwr * 5) / Math.max(1e-6, 0.7 * 2.2 * (1 - c.wwr) * 15 * (1 - 0.4 * r.block) + 5.8 * c.wwr * 5),
      vis = Math.pow(0.93, n) * (1 - fr * (0.5 + 0.35 * mid) * 0.8),
      Lc = clamp(S.mod * 2.5, 1, 2.5),
      bulge = 100 * 0.15 * Lc * sq(S.etPa / 300),
      dif = clamp(55 + (38 * fr) / 0.8, 0, 98);
    return {
      u: gs * (1 - U / 5.8),
      s: clamp(1 - shgc / 0.64, -0.1, 0.85),
      dS: clamp((vis - 0.64) * 60 + 8 * fr, -35, 10),
      dA: -(1 - vis) * 0.9,
      capex: c.A * (62 + 22 * n + 0.3 * S.etFrit) + c.A * 9,
      opex: c.A * 0.8,
      pv: 0,
      wind: 0,
      kg: 0.5 + 0.62 * n,
      rows: [
        ['ETFE assembly U-value', U, 'W/m²K'],
        ['Cushion bulge (convex)', bulge, 'cm'],
        ['Solar transmission (frit + middle layer)', tau * 100, '%'],
        ['Diffuse light fraction (no sharp glare)', dif, '%'],
        ['Pressure margin vs wind suction', Math.min(99, S.etPa / Math.max(1, r.load * 1000)), '×'],
      ],
    };
  },
};

/** v2 post-processing of a base+glazing+daylight result for the six new typologies. */
export function applyTypology(ctx: Ctx, r: Metrics, blkG: BlockFn | null | undefined, lat: number): Metrics {
  const S = ctx.S;
  if (!isFX(S)) {
    r.fx = null;
    return r;
  }
  const A = area(S),
    wwr = S.wwr / 100,
    nf = nFl(S),
    fa = S.w * S.fd * nf,
    c: TypologyCtx = { A, wwr, nf, fa, blk: blkG, lat },
    T = S.ftype;
  let d: TypologyResult;
  // v5: per-zone variation (absent = the legacy single evaluation)
  if (vxOf(S)) {
    const z = zonedTypology(ctx, r, T, A, wwr, () => PH[T](ctx, r, c));
    d = z.d;
    r.zones = z.zones;
    r.firm = z.firm;
  } else d = PH[T](ctx, r, c);
  {
    const K = { sh: S.kShade, cost: S.kCost, pv: S.kPV };
    d.s *= K.sh;
    d.u *= K.sh;
    d.capex *= K.cost;
    d.opex *= K.cost;
    d.pv *= K.pv;
  }
  const cond = 0.7 * 2.2 * (1 - wwr) * 15 * (1 - 0.4 * r.block) + (r.gU || 5.8) * wwr * 5,
    sol = Math.max(0, r.ottv - cond),
    ott = cond * (1 - clamp(d.u, 0, 0.6)) + sol * (1 - clamp(d.s, -0.2, 0.92)),
    rho = ott / Math.max(1e-6, r.ottv);
  r.ottv = ott;
  r.red = ((r.base - ott) / r.base) * 100;
  r.kW *= rho;
  r.ec *= rho;
  r.kWh = r.ec0 - r.ec;
  r.shgc *= 1 - clamp(d.s, 0, 0.9) * 0.5;
  r.sDA = clamp(r.sDA + d.dS, 0, 100);
  r.ASE = clamp(r.ASE * (1 + d.dA), 0, 100);
  r.L1 = fa * 25 * (1 - 0.005 * r.sDA);
  r.pv = d.pv;
  r.net = r.kWh + (r.L0 - r.L1) + d.pv;
  r.load *= 1 - d.wind;
  r.cost += d.capex;
  r.capex = { ...r.capex, fx: d.capex };
  const an = r.net * S.tar - d.opex,
    ds = S.disc / 100;
  r.pay = r.cost / Math.max(1, an);
  let npv = -r.cost;
  for (let y = 1; y <= S.life; y++) npv += an / Math.pow(1 + ds, y);
  r.npv = npv;
  let lo = -0.5,
    hi = 2;
  for (let it = 0; it < 40; it++) {
    const m = (lo + hi) / 2;
    let v = -r.cost;
    for (let y = 1; y <= S.life; y++) v += an / Math.pow(1 + m, y);
    if (v > 0) lo = m;
    else hi = m;
  }
  r.irr = lo * 100;
  r.co2 = (r.kWh + d.pv) * 0.8;
  r.eff = r.cost ? r.kWh / (r.cost / 1000) : 0;
  r.embC = r.cost * S.emb;
  r.eui = r.ec / Math.max(fa, 1);
  r.euiNet = (r.ec + r.L1 - d.pv) / Math.max(fa, 1);
  const rows = d.rows.slice();
  rows.push(['Dead load of typology', d.kg, 'kg/m²']);
  if (d.pv) rows.push(['Net EUI (cooling + lighting − PV)', r.euiNet, 'kWh/m²·yr']);
  r.fx = { type: S.ftype, name: TYPOLOGY_NAMES[S.ftype], rows, kg: d.kg, ret: d.ret || 0, pv: d.pv, opex: d.opex };
  return r;
}
