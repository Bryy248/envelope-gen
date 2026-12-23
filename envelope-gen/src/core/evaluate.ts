// Evaluation entry points: compute the current design and score candidates.
// Legacy `run` (calculation part), `rank`, `scoreParams`, `evalFull`, `evalCand`, `xEval`, `compScore`, `goalBonus`.
import { pickWind } from './climate/windSource';
import { clamp } from '../lib/math';
import type { Ctx } from './context';
import { autoWind, ctxBlock, nearest, SFof, solarFactor } from './climate/irradiance';
import { sunPos } from './climate/sun';
import { CITIES, DESIGN_DAYS, MATERIALS } from './data/tables';
import { build } from './geometry/facade';
import { imgSim, matSimOf } from './image/match';
import { aestheticOf } from './physics/aesthetic';
import { calc } from './physics/calc';
import { blendMetrics, zoneParts } from './components';
import { runoffScoreFor } from './physics/wind';
import type { DesignParams, Metrics } from './types';

/** Compute geometry + physics for ctx.S into ctx.B / ctx.M / ctx.SUN. Legacy `run()` minus the DOM work. */
export function computeDesign(ctx: Ctx): Metrics {
  const S = ctx.S;
  if (S.wauto) {
    // v4: an explicit source picks the month or hour; absent keeps the legacy year-round rule (golden)
    const w = S.wsrc && S.wsrc !== 'year' ? pickWind(S) : S.epw ? { wd: S.epw.wdp, ws: S.epw.wsm } : autoWind(S.lat);
    S.wd = w.wd;
    S.ws = w.ws;
  }
  ctx.SUN = sunPos(S.lat, S.doy ?? DESIGN_DAYS[S.mon][1], S.hr);
  ctx.B = build(ctx);
  // v2 bare-glazing zone: no screen in front of the glass
  if (ctx.noScreen) ctx.B.oavg = 1;
  const blk = ctxBlock(ctx),
    sf = solarFactor(ctx, blk);
  const M = calc(ctx, ctx.B, sf, S.lat, blk);
  M.aes = aestheticOf(S, ctx.B);
  ctx.M = M;
  ctx.SUN = sunPos(S.lat, S.doy ?? DESIGN_DAYS[S.mon][1], S.hr);
  ctx.RUNOFF = null;
  // v2: facade-type zones are computed as their own designs and blended by area
  const parts = zoneParts(ctx, computeDesign);
  if (parts.length) {
    const blended = blendMetrics(
      parts.map((p) => ({ M: p.zone ? p.ctx.M! : M, w: p.share })),
      M,
    );
    blended.composite = {
      parts: parts.map((p) => ({
        type: p.zone?.type === 'none' ? ('none' as const) : p.ctx.S.ftype,
        share: p.share,
        zone: p.zone ? p.zone.id : null,
      })),
    };
    ctx.M = blended;
    return blended;
  }
  return M;
}

export interface CityRank {
  i: number;
  n: string;
  r: number;
  k: number;
}

/** This design at each of the 28 cities, sorted by OTTV reduction. Legacy `rank`. */
export function rankCities(ctx: Ctx): CityRank[] {
  const S = ctx.S;
  const hs0 = S.hourly,
    ks0 = ctx.KSTRIDE;
  S.hourly = false;
  ctx.KSTRIDE = 40;
  try {
    return CITIES.map((d, i) => {
      const m = calc(ctx, ctx.B!, SFof(d[1], S.az, d[3]), d[1]);
      return { i, n: d[0], r: m.red, k: m.kWh };
    }).sort((a, b) => b.r - a.r);
  } finally {
    S.hourly = hs0;
    ctx.KSTRIDE = ks0;
  }
}

/** Goal bonus added to the optimizer score. Legacy `goalBonus` (v5). */
export function goalBonus(m: Metrics | null, g: DesignParams['goal']): number {
  if (!m || !g || g === 'cool') return 0;
  const sda = m.sDA / 100,
    ase = m.ASE / 100,
    gl = Math.max(0, ((m.dgp || 30) - 40) / 40),
    eu = m.euiNet == null ? m.eui || 0 : m.euiNet;
  if (g === 'bal') return 0.25 * (sda - 0.5) - 0.15 * ase - 0.2 * gl - eu * 0.0015;
  if (g === 'day') return 0.6 * sda - 0.4 * ase - 0.4 * gl;
  if (g === 'en') return -0.008 * eu + 0.1 * sda;
  if (g === 'cost') return -m.cost / 60000;
  return 0;
}

export interface ScoreResult {
  score: number;
  aes: number;
  sim: number;
  red: number;
  load: number;
  open: number;
  runoff: number;
}

/** Composite optimizer score for a parameter patch. Legacy `scoreParams` (+ v5 goal bonus). */
export function scoreParams(ctx: Ctx, p: Partial<DesignParams>): ScoreResult {
  const S = ctx.S;
  const save = { ...S };
  Object.assign(S, p);
  S.hourly = false;
  if (p.mat && p.alb == null) S.alb = Math.round(MATERIALS[p.mat][1] * 100);
  const ks1 = ctx.KSTRIDE;
  ctx.KSTRIDE = 25;
  const Bt = build(ctx),
    AES = aestheticOf(S, Bt),
    SIM = S.img && S.img.desc && S.imgw > 0 ? imgSim(S, Bt) : 0,
    MATS = S.img && S.img.panelLab && S.imgw > 0 ? matSimOf(S, S.mat) : 0,
    blkT = ctxBlock(ctx),
    sfT = solarFactor(ctx, blkT),
    prevB = ctx.B,
    prevM = ctx.M;
  ctx.B = Bt;
  const Mt = calc(ctx, Bt, sfT, S.lat, blkT);
  ctx.KSTRIDE = ks1;
  ctx.B = prevB;
  ctx.M = prevM;
  Object.assign(S, save);
  const heatScore = Mt.red / 100,
    windRisk = clamp(Mt.load / 2.5, 0, 1),
    runoffRisk = runoffScoreFor(ctx, Bt);
  let score =
    heatScore -
    windRisk * 0.25 -
    runoffRisk * 0.2 +
    (S.aes / 100) * AES.score * 0.5 +
    (S.imgw / 100) * (SIM * 0.6 + MATS * 0.3);
  const r: ScoreResult = {
    score,
    aes: AES.score,
    sim: SIM,
    red: Mt.red,
    load: Mt.load,
    open: Bt.oavg,
    runoff: runoffRisk,
  };
  const m = ctx.lastCalc;
  if (m && isFinite(r.score)) {
    score = r.score + goalBonus(m, S.goal);
    r.score = score;
  }
  return r;
}

export interface EvalSummary {
  ottv: number;
  red: number;
  sDA: number;
  ASE: number;
  cost: number;
  net: number;
  load: number;
  kWh: number;
  runoff: number;
  aes: number;
  open: number;
}

/** Physics summary for a parameter patch, optionally at another city. Legacy `evalFull`. */
export function evalFull(ctx: Ctx, p: Partial<DesignParams>, city?: number | null): EvalSummary {
  const S = ctx.S;
  const save = { ...S },
    ks = ctx.KSTRIDE;
  let out: EvalSummary;
  Object.assign(S, p);
  S.hourly = false;
  if (p && p.mat && p.alb == null) S.alb = Math.round(MATERIALS[p.mat][1] * 100);
  ctx.KSTRIDE = 25;
  try {
    const Bt = build(ctx),
      ci = city != null ? city : nearest(S).i,
      blk = ctxBlock(ctx),
      lat = city != null ? CITIES[city][1] : S.lat,
      sf = city != null ? SFof(lat, S.az, CITIES[ci][3], blk) : solarFactor(ctx, blk),
      pB = ctx.B,
      pM = ctx.M;
    ctx.B = Bt;
    let m: Metrics;
    try {
      m = calc(ctx, Bt, sf, lat, blk);
    } finally {
      ctx.B = pB;
      ctx.M = pM;
    }
    out = {
      ottv: m.ottv,
      red: m.red,
      sDA: m.sDA,
      ASE: m.ASE,
      cost: m.cost,
      net: m.net,
      load: m.load,
      kWh: m.kWh,
      runoff: runoffScoreFor(ctx, Bt),
      aes: aestheticOf(S, Bt).score,
      open: Bt.oavg,
    };
  } finally {
    ctx.KSTRIDE = ks;
    Object.assign(S, save);
  }
  return out;
}

/** Composite score used by KNN. Legacy `compScore`. */
export const compScore = (m: EvalSummary): number =>
  m.red / 100 - clamp(m.load / 2.5, 0, 1) * 0.25 - m.runoff * 0.2 + 0.2 * m.aes;

/** Full metrics for a candidate (albedo reset to the material default). Legacy `evalCand` (v3). */
export function evalCand(ctx: Ctx, p: Partial<DesignParams>): Metrics {
  const S = ctx.S;
  const save = { ...S };
  let o: Metrics;
  const k1 = ctx.KSTRIDE;
  try {
    Object.assign(S, p);
    S.hourly = false;
    S.alb = Math.round(MATERIALS[S.mat][1] * 100);
    ctx.KSTRIDE = 25;
    const Bt = build(ctx),
      blk = ctxBlock(ctx),
      sf = solarFactor(ctx, blk),
      pB = ctx.B,
      pM = ctx.M;
    ctx.B = Bt;
    try {
      o = calc(ctx, Bt, sf, S.lat, blk);
    } finally {
      ctx.B = pB;
      ctx.M = pM;
    }
  } finally {
    ctx.KSTRIDE = k1;
    Object.assign(S, save);
  }
  return o;
}

/** Full metrics for a patch without touching albedo; null on error. Legacy `xEval` (analysis layers). */
export function xEval(ctx: Ctx, p: Partial<DesignParams>): Metrics | null {
  const S = ctx.S;
  const save = { ...S },
    pB = ctx.B,
    pM = ctx.M;
  let o: Metrics | null = null;
  try {
    Object.assign(S, p);
    S.hourly = false;
    const ks1 = ctx.KSTRIDE;
    ctx.KSTRIDE = 25;
    try {
      const Bt = build(ctx),
        blk = ctxBlock(ctx),
        sf = solarFactor(ctx, blk);
      ctx.B = Bt;
      try {
        o = calc(ctx, Bt, sf, S.lat, blk);
      } finally {
        ctx.B = pB;
        ctx.M = pM;
      }
    } finally {
      ctx.KSTRIDE = ks1;
    }
  } catch {
    o = null;
  } finally {
    Object.assign(S, save);
  }
  return o;
}
