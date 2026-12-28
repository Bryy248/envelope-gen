// v5 "Optimize this type": searches the active type's parameters together with its variation parameters (massing
// response, smoothing, type-specific sliders). The score is the usual optimiser score (heat, wind, runoff, aesthetics,
// goal) plus the type's weight sliders, minus a penalty when the governing safety factor falls below the target and
// a small one for hard zone-to-zone steps.
import { clamp } from '../../lib/math';
import type { Ctx } from '../context';
import type { NewTypology } from '../data/tables';
import { switchFacadeType } from '../data/defaults';
import { computeDesign, scoreParams } from '../evaluate';
import { TYML } from '../ml/doe';
import { ridgeRegress } from '../ml/regression';
import type { DesignParams, Metrics } from '../types';
import { VX_TYPE, vxOf, type VxParams } from './params';

const row = (M: Metrics, re: RegExp): number =>
  [...(M.fx?.rows ?? []), ...(M.vxRows ?? [])].find((r) => re.test(r[0]))?.[1] ?? 0;

/** Extra objective from the type's weight sliders (each 0–100 %), on a scale comparable to the base score. */
export function weightTerms(S: DesignParams, vx: VxParams, M: Metrics): number {
  const A = Math.max(1, S.w * S.h),
    w = (v: number) => v / 100;
  switch (S.ftype) {
    case 'perf':
      return -w(vx.pfDgpW) * ((M.dgp ?? 30) / 100);
    case 'kin':
      return -w(vx.knActW) * clamp(row(M, /actuator energy/i) / (A * 5), 0, 1);
    case 'dsf':
      return (
        w(vx.dsfStackW) * clamp(row(M, /stack airflow/i) / 5, 0, 1) +
        w(vx.dsfAcoW) * clamp((row(M, /Rw/) - 28) / 20, 0, 1)
      );
    case 'bipv':
      return w(vx.bvYieldW) * clamp((M.pv ?? 0) / (A * 150), 0, 1);
    case 'origami':
      return -w(vx.orFatW) * clamp(row(M, /crease cycles/i) / 2000, 0, 1);
    case 'green':
      return (
        -w(vx.grWaterW) * clamp(row(M, /irrigation water/i) / 5, 0, 1) -
        w(vx.grMaintW) * clamp((M.fx?.opex ?? 0) / (A * 10), 0, 1) +
        w(vx.grRain) * clamp(((M.fx?.ret ?? 60) - 60) / 20, 0, 1)
      );
    case 'eggcrate':
      return (
        w(vx.egBounce) * clamp(row(M, /light-shelf/i) / 18, 0, 1) -
        w(vx.egAesP) * clamp(row(M, /visual heaviness/i) / 100, 0, 1) -
        w(vx.egBrW) * clamp(row(M, /bracket cost/i) / (A * 60), 0, 1)
      );
    case 'etfe':
      return (
        w(vx.etViewW) * clamp(row(M, /view clarity/i) / 100, 0, 1) -
        w(vx.etAcoW) * clamp((30 - row(M, /Rw/)) / 30, 0, 1)
      );
    default:
      return 0;
  }
}

/** Safety-factor shortfall and roughness penalty. */
export const firmPenalty = (M: Metrics, vx: VxParams): number =>
  M.firm ? 0.6 * clamp((vx.sfT - M.firm.sf) / vx.sfT, 0, 1) + 0.05 * M.firm.rough : 0;

type Key = { k: string; lo: number; hi: number; vx: boolean };

/** Categorical choices tried before the continuous search. */
const CATS: Partial<Record<DesignParams['ftype'], { key: keyof DesignParams; values: string[]; label: string }>> = {
  green: { key: 'grSys', values: ['mod', 'trel', 'hyd'], label: 'planting systems' },
  dsf: { key: 'dsfVent', values: ['box', 'shaft', 'multi'], label: 'ventilation types' },
  bipv: { key: 'bvTech', values: ['mono', 'thin', 'color'], label: 'cell technologies' },
  origami: { key: 'orGrid', values: ['tri', 'hex', 'dia'], label: 'tessellation grids' },
};

export function vxSearchKeys(S: DesignParams, vx: VxParams): Key[] {
  const keys: Key[] = [
    { k: 'mass', lo: 0, hi: 100, vx: true },
    { k: 'smooth', lo: 20, hi: 100, vx: true },
  ];
  (TYML[S.ftype as NewTypology] || []).forEach(([k, lo, hi]) => {
    if (k === 'dsfW')
      keys.push({ k, lo: Math.min(vx.dsfWmin, vx.dsfWmax), hi: Math.max(vx.dsfWmin, vx.dsfWmax), vx: false });
    else keys.push({ k, lo, hi, vx: false });
  });
  VX_TYPE[S.ftype]
    .filter((d) => !d.weight && !['knEase', 'waterP', 'etYears', 'etRed', 'pfRhythm'].includes(d.k))
    .forEach((d) => keys.push({ k: d.k, lo: d.min, hi: d.max, vx: true }));
  return keys;
}

function patchOf(vx0: VxParams, keys: Key[], p: Record<string, number>): Partial<DesignParams> {
  const vx: Partial<VxParams> = { ...vx0 },
    out: Record<string, unknown> = {};
  keys.forEach(({ k, vx: isVx }) => {
    if (isVx) (vx as Record<string, number>)[k] = p[k];
    else out[k] = p[k];
  });
  return { ...(out as Partial<DesignParams>), vx };
}

export function runOptimizeVx(ctx: Ctx): string {
  const S = ctx.S;
  if (!S.vx) S.vx = {};
  const vx0 = vxOf(S)!,
    rng = ctx.rng,
    keys = vxSearchKeys(S, vx0),
    score = (p: Record<string, number>) => {
      const r = scoreParams(ctx, patchOf(vx0, keys, p)),
        M = ctx.lastCalc;
      return M
        ? r.score +
            weightTerms({ ...S, ...patchOf(vx0, keys, p) } as DesignParams, { ...vx0, ...p } as VxParams, M) -
            firmPenalty(M, vx0)
        : r.score;
    };
  // categorical stage: system / grid / ventilation type picked first for this site and orientation
  const cat = CATS[S.ftype];
  let catMsg = '';
  if (cat) {
    let bestV = S[cat.key] as string,
      bestS = -1e9;
    for (const v of cat.values) {
      const r = scoreParams(ctx, { [cat.key]: v, vx: { ...vx0 } } as Partial<DesignParams>),
        M = ctx.lastCalc;
      const sc = M
        ? r.score + weightTerms({ ...S, [cat.key]: v } as DesignParams, vx0, M) - firmPenalty(M, vx0)
        : r.score;
      if (sc > bestS) {
        bestS = sc;
        bestV = v;
      }
    }
    (S as unknown as Record<string, string>)[cat.key] = bestV;
    catMsg = ` Stage 0 compared ${cat.values.length} ${cat.label} and picked ${bestV}.`;
  }
  const start: Record<string, number> = {};
  keys.forEach(
    ({ k, vx: isVx }) =>
      (start[k] = isVx ? (vx0 as unknown as Record<string, number>)[k] : (S[k as keyof DesignParams] as number)),
  );
  const s0 = score(start);
  const samples: { p: Record<string, number>; s: number }[] = [{ p: start, s: s0 }];
  for (let t = 0; t < 12; t++) {
    const p: Record<string, number> = {};
    keys.forEach(({ k, lo, hi }) => (p[k] = lo + rng() * (hi - lo)));
    samples.push({ p, s: score(p) });
  }
  samples.sort((a, b) => b.s - a.s);
  let best = samples[0];
  const norm = (p: Record<string, number>) => keys.map(({ k, lo, hi }) => (p[k] - lo) / (hi - lo || 1)),
    beta = ridgeRegress(
      samples.map((s) => [1, ...norm(s.p)]),
      samples.map((s) => s.s),
      0.5,
    ).slice(1);
  for (let t = 0; t < 8; t++) {
    const p = { ...best.p };
    keys.forEach(({ k, lo, hi }, i) => {
      const step = (hi - lo) * 0.12 * (0.4 + 0.6 * rng()) * (beta[i] >= 0 ? 1 : -1) * (rng() < 0.85 ? 1 : -1);
      p[k] = clamp(p[k] + step, lo, hi);
    });
    const s = score(p);
    if (s > best.s) best = { p, s };
  }
  // round to the slider steps
  const p: Record<string, number> = {};
  keys.forEach(({ k, lo, hi }) => {
    const def = VX_TYPE[S.ftype].find((d) => d.k === k),
      step = def ? def.step : k === 'mass' || k === 'smooth' ? 5 : 1;
    p[k] = clamp(Math.round(best.p[k] / step) * step, lo, hi);
  });
  Object.assign(S, patchOf(vx0, keys, p));
  const M = computeDesign(ctx),
    gain = best.s - s0;
  const sf = M.firm ? ` Governing safety factor ${M.firm.sf.toFixed(2)} (target ${vx0.sfT.toFixed(1)}).` : '';
  return gain > 1e-6
    ? `${catMsg.trim()} Searched ${keys.length} parameters (massing response, smoothing and the type's own sliders) with 13 samples and 8 ridge-guided refinements. Score improved by ${gain.toFixed(3)}. Massing response ${p.mass} %, smoothing ${p.smooth} %.${sf}`
    : `${catMsg.trim()} No better variation found than the current one after 21 evaluations.${sf}`.trim();
}

export interface VxCompareRow {
  label: string;
  type: DesignParams['ftype'];
  ottv: number;
  sDA: number;
  ASE: number;
  dgp: number;
  pv: number;
  cost: number;
  pay: number;
  sf: number | null;
  smooth: number | null;
}

const summaryOf = (label: string, S: DesignParams, M: Metrics): VxCompareRow => ({
  label,
  type: S.ftype,
  ottv: M.ottv,
  sDA: M.sDA,
  ASE: M.ASE,
  dgp: M.dgp ?? 0,
  pv: M.pv ?? 0,
  cost: M.cost,
  pay: M.pay,
  sf: M.firm ? M.firm.sf : null,
  smooth: M.firm ? (1 - M.firm.rough) * 100 : null,
});

/** Roadmap "Compare": the massing-aware variant against the same type without variation, optionally against a
 *  complementary type optimised with the same variation settings. */
export function compareVariation(
  ctx: Ctx,
  other: DesignParams['ftype'] | null,
  make: (S: DesignParams) => Ctx,
): VxCompareRow[] {
  const S = ctx.S,
    cur = computeDesign(ctx),
    out: VxCompareRow[] = [];
  const b = make({ ...S, vx: undefined });
  out.push(summaryOf('Baseline (no variation)', b.S, computeDesign(b)));
  out.push(summaryOf('This design (variation)', S, cur));
  if (other && other !== S.ftype) {
    const c = make({ ...S, vx: { ...(S.vx ?? {}) } });
    switchFacadeType(c.S, other);
    computeDesign(c);
    runOptimizeVx(c);
    out.push(summaryOf('Other type, optimised', c.S, c.M!));
  }
  return out;
}
