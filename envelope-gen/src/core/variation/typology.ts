// v5 zoned typology physics: the type's main parameter follows each zone's exposure (or width / curvature), the
// per-type physics runs once per zone, and the results are blended. Shading is weighted by each zone's sun exposure,
// so shading placed where the sun lands counts for more. With massing response 0 every zone is identical and the
// blend equals the single-zone result.
import { clamp } from '../../lib/math';
import type { Ctx } from '../context';
import type { NewTypology } from '../data/tables';
import type { DesignParams, Metrics } from '../types';
import { typologySf, type Firm } from './firmitas';
import { vxOf, type VxParams } from './params';
import { fieldAt, roughness, smoothZones } from './smooth';
import { HOOKS, PRE } from './hooks';
import { zoneProfile, zoneProfileS, type Zone, type ZoneProfile } from './zones';

type NumParam = { [K in keyof DesignParams]-?: DesignParams[K] extends number ? K : never }[keyof DesignParams];

export interface ModSpec {
  key: NumParam;
  /** what drives the variation */
  by: 'expo' | 'taper' | 'curv';
  dir: 1 | -1;
  /** share of the slider range moved at full massing response and full deviation */
  gain: number;
  lo: number;
  hi: number;
  int?: boolean;
}

/** "X by massing" for each v2 typology (roadmap: Variation & Optimize, first item of each type). */
export const MOD: Record<NewTypology, ModSpec[]> = {
  dsf: [{ key: 'dsfW', by: 'taper', dir: 1, gain: 0.5, lo: 30, hi: 120 }],
  bipv: [{ key: 'bvCov', by: 'expo', dir: 1, gain: 0.6, lo: 10, hi: 100 }],
  origami: [
    { key: 'orDepth', by: 'expo', dir: 1, gain: 0.5, lo: 10, hi: 80 },
    { key: 'orFolds', by: 'curv', dir: 1, gain: 1, lo: 4, hi: 12, int: true },
  ],
  green: [{ key: 'grCan', by: 'expo', dir: 1, gain: 0.6, lo: 20, hi: 100 }],
  eggcrate: [{ key: 'egDepth', by: 'expo', dir: 1, gain: 0.6, lo: 20, hi: 100 }],
  etfe: [{ key: 'etFrit', by: 'expo', dir: 1, gain: 0.6, lo: 10, hi: 80 }],
};

/** Deviation of each zone from the facade mean, −1…1, for the driver of a spec. */
export function deviations(P: ZoneProfile, by: ModSpec['by']): number[] {
  const z = P.zones;
  if (by === 'expo') return z.map((q) => clamp((q.expo - P.eMean) / Math.max(P.eMean, 0.05), -1, 1));
  const raw = z.map((q) => (by === 'taper' ? Math.abs(1 - q.wScale) : q.curv)),
    mean = raw.reduce((a, v, i) => a + v * z[i].share, 0),
    span = Math.max(...raw.map((v) => Math.abs(v - mean)), 1e-9);
  return raw.map((v) => clamp((v - mean) / (by === 'curv' ? Math.max(span, 0.25) : Math.max(span, 0.1)), -1, 1));
}

/** Per-zone values of one parameter, smoothed. */
export function zoneValues(S: DesignParams, vx: VxParams, P: ZoneProfile, m: ModSpec): number[] {
  const base = S[m.key] as number,
    hi = m.key === 'orFolds' ? Math.max(m.lo, vx.orFmax) : m.hi,
    dev = deviations(P, m.by),
    k = vx.mass / 100;
  const raw = dev.map((d) =>
    clamp(base + k * m.dir * d * m.gain * (hi - m.lo), Math.min(m.lo, base), Math.max(hi, base)),
  );
  return smoothZones(raw, vx.smooth);
}

/** Value of a modulated parameter at a height measured from the top (geometry: 2D, 3D, exports). */
export function paramAtS(S: DesignParams, key: NumParam, yFromTop: number): number {
  const vx = vxOf(S),
    base = S[key] as number;
  if (!vx || !vx.mass) return base;
  const m = (MOD[S.ftype as NewTypology] || []).find((q) => q.key === key);
  if (!m) return base;
  const P = zoneProfileS(S),
    v = fieldAt(zoneValues(S, vx, P, m), clamp(1 - yFromTop / Math.max(S.h, 1e-6), 0, 1), vx.smooth);
  return m.int ? Math.round(v) : v;
}

export const paramAt = (ctx: Ctx, key: NumParam, yFromTop: number): number => {
  zoneProfile(ctx);
  return paramAtS(ctx.S, key, yFromTop);
};

export interface ZoneResult {
  k: number;
  y0: number;
  y1: number;
  share: number;
  az: number;
  expo: number;
  ctxShade: number;
  selfShade: number;
  /** design suction, kPa */
  p: number;
  /** modulated parameters of this zone */
  params: Record<string, number>;
  /** shading of direct sun, % */
  shade: number;
  /** conduction reduction, % */
  u: number;
  /** PV yield of the zone, kWh/m²·yr of facade */
  pv: number;
  sf: number;
  sfWhat: string;
}

export interface FirmSummary {
  sf: number;
  target: number;
  zone: number;
  what: string;
  /** largest jump between neighbouring zones of the main parameter (0–1): massing smoothness */
  rough: number;
}

/** Shape of the typology result the zoned evaluation needs (mirrors physics/typology TypologyResult). */
export interface TyRes {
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
  rows: [string, number, string][];
}

export interface HookArgs {
  ctx: Ctx;
  S: DesignParams;
  vx: VxParams;
  z: Zone;
  P: ZoneProfile;
  r: Metrics;
  d: TyRes;
  A: number;
  wwr: number;
}
/** Type-specific variation physics (phases 2–5), applied to each zone's result. */
export type TypeHook = (h: HookArgs) => void;
/** Type-specific changes to a zone's parameters before its physics runs. */
export type PreHook = (S: DesignParams, vx: VxParams, z: Zone, base: DesignParams) => void;

const PV_ROW = /PV|yield|irradiation/i;

/** Zoned evaluation of a v2 typology. `ph` runs the type's physics with ctx.S set to the zone's parameters. */
export function zonedTypology(
  ctx: Ctx,
  r: Metrics,
  type: NewTypology,
  A: number,
  wwr: number,
  ph: () => TyRes,
): { d: TyRes; zones: ZoneResult[]; firm: FirmSummary } {
  const S0 = ctx.S,
    vx = vxOf(S0)!,
    P = zoneProfile(ctx),
    specs = MOD[type],
    vals = specs.map((m) => zoneValues(S0, vx, P, m)),
    res: TyRes[] = [],
    zr: ZoneResult[] = [];
  try {
    P.zones.forEach((z, k) => {
      const Sz: DesignParams = { ...S0 },
        params: Record<string, number> = {};
      specs.forEach((m, i) => {
        const v = m.int ? Math.round(vals[i][k]) : vals[i][k];
        (Sz as unknown as Record<string, number>)[m.key] = v;
        params[m.key] = v;
      });
      PRE[type]?.(Sz, vx, z, S0);
      specs.forEach((m) => (params[m.key] = (Sz as unknown as Record<string, number>)[m.key]));
      ctx.S = Sz;
      const d = ph();
      HOOKS[type]?.({ ctx, S: Sz, vx, z, P, r, d, A, wwr });
      const f: Firm = typologySf(type, { S: Sz, vx, z, kg: d.kg });
      res.push(d);
      zr.push({
        k,
        y0: z.y0,
        y1: z.y1,
        share: z.share,
        az: z.az,
        expo: z.expo,
        ctxShade: z.ctxShade,
        selfShade: z.selfShade,
        p: z.p,
        params,
        shade: d.s * 100,
        u: d.u * 100,
        pv: (d.pv * (z.expo / Math.max(P.eMean, 1e-6))) / Math.max(A, 1e-6),
        sf: f.sf,
        sfWhat: f.what,
      });
    });
  } finally {
    ctx.S = S0;
  }
  const Z = P.zones,
    eW = Z.map((z) => z.share * z.expo),
    eSum = eW.reduce((a, v) => a + v, 0),
    sw = (i: number) => (eSum > 1e-9 ? eW[i] / eSum : Z[i].share),
    pvw = (i: number) => Z[i].share * (Z[i].expo / Math.max(P.eMean, 1e-6)),
    mean = (f: (x: TyRes) => number, w: (i: number) => number = (i) => Z[i].share) =>
      res.reduce((a, x, i) => a + f(x) * w(i), 0);
  const d: TyRes = {
    u: mean((x) => x.u),
    s: mean((x) => x.s, sw),
    dS: mean((x) => x.dS),
    dA: mean((x) => x.dA),
    capex: mean((x) => x.capex),
    opex: mean((x) => x.opex),
    pv: mean((x) => x.pv, pvw),
    wind: mean((x) => x.wind),
    kg: mean((x) => x.kg),
    ret: res[0].ret == null ? undefined : mean((x) => x.ret || 0),
    rows: res[0].rows.map(([l, _v, u], j) => [
      l,
      mean((x) => x.rows[j]?.[1] ?? 0, PV_ROW.test(l) ? pvw : undefined),
      u,
    ]),
  };
  let worst = 0;
  zr.forEach((z, i) => {
    if (z.sf < zr[worst].sf) worst = i;
  });
  const firm: FirmSummary = {
    sf: zr[worst].sf,
    target: vx.sfT,
    zone: worst,
    what: zr[worst].sfWhat,
    rough: specs.length ? roughness(vals[0]) : 0,
  };
  d.rows.push(
    ['Safety factor, governing zone (estimate)', firm.sf, `× (target ${vx.sfT.toFixed(1)})`],
    ['Zone-to-zone smoothness', (1 - firm.rough) * 100, '%'],
  );
  return { d, zones: zr, firm };
}
