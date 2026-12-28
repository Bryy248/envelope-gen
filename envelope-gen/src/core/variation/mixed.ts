// v5 Mixed Facade (spec v5 decision 1): pick a facade type for each band of floors and write the result as the
// existing v2 "Facade type zone" components, so it is edited, drawn, computed and exported like any other zone.
// Every type is evaluated once with zones; each band then takes the type that admits the least sun where its own sun
// lands (plus PV, cost, daylight and safety terms), lone bands with a small gain are merged into their neighbours (fewer
// type changes read calmer and are cheaper to build), and the mix is kept only if the whole composite scores better.
import { clamp } from '../../lib/math';
import { createCtx, type Ctx } from '../context';
import { newComponent, type FacadeComponent } from '../components';
import { FACADE_TYPES, FACADE_TYPE_NAMES, type FacadeType } from '../data/tables';
import { switchFacadeType } from '../data/defaults';
import { computeDesign, goalBonus } from '../evaluate';
import type { DesignParams, Metrics } from '../types';
import { firmPenalty } from './optimize';
import { vxOf } from './params';
import { zoneProfile } from './zones';

export const MIX_PREFIX = 'mix-';
export const isMixZone = (c: FacadeComponent): boolean => c.id.startsWith(MIX_PREFIX);

const objective = (M: Metrics, S: DesignParams): number =>
  M.red / 100 - clamp(M.load / 2.5, 0, 1) * 0.25 + goalBonus(M, S.goal) - firmPenalty(M, vxOf(S)!);

export function autoMixed(
  ctx: Ctx,
  types: readonly FacadeType[] = FACADE_TYPES,
  onProgress?: (f: number) => void,
): string {
  const S = ctx.S;
  if (!S.vx) S.vx = {};
  const kept = (S.components ?? []).filter((c) => !isMixZone(c)),
    P = zoneProfile(ctx),
    H = S.h,
    cands = types.filter((t) => t !== S.ftype);
  const evalWith = (comps: FacadeComponent[]): number => {
    const c = createCtx({ ...S, components: comps, hourly: false, ov: { ...S.ov } }, ctx.rng);
    c.osm = ctx.osm;
    c.xt = ctx.xt;
    c.KSTRIDE = 25;
    return objective(computeDesign(c), c.S);
  };
  const band = (k0: number, k1: number, t: FacadeType): FacadeComponent =>
    newComponent('screen', S, {
      id: `${MIX_PREFIX}${k0}-${k1}`,
      type: t,
      region: { x0: 0, x1: S.w, y0: H - P.zones[k1].y1, y1: H - P.zones[k0].y0 },
    });
  const base = evalWith(kept),
    n = P.zones.length,
    vx = vxOf(S)!,
    A = Math.max(1, S.w * S.h),
    g = S.goal;
  // zone score of a type: sun admitted where the sun lands, PV, cost, daylight and the zone's safety factor
  const wCost = g === 'cost' ? 0.5 : 0.08,
    wPv = g === 'en' ? 1 : 0.3,
    wDay = g === 'day' || g === 'bal' ? 0.4 : 0.15;
  const zoneScores = (t: FacadeType): number[] => {
    const c = createCtx({ ...S, components: kept, hourly: false, ov: { ...S.ov } }, ctx.rng);
    c.osm = ctx.osm;
    c.xt = ctx.xt;
    c.KSTRIDE = 25;
    switchFacadeType(c.S, t);
    const M = computeDesign(c),
      Z = M.zones ?? [],
      capex = M.cost / A;
    return P.zones.map((z, k) => {
      const q = Z[k],
        shade = q ? q.shade / 100 : 0.5,
        sf = q ? q.sf : 9.9;
      return (
        -z.expo * (1 - shade) -
        wCost * (capex / 1000) +
        wPv * ((q?.pv ?? 0) / 1000) -
        (wDay * Math.max(0, shade - 0.7)) / 0.3 -
        0.5 * Math.max(0, (vx.sfT - sf) / vx.sfT)
      );
    });
  };
  const all = [S.ftype, ...cands].map((t) => {
    const sc = zoneScores(t);
    onProgress?.(0.8 * ((cands.indexOf(t as FacadeType) + 2) / (cands.length + 1)));
    return { t, sc };
  });
  const choice: FacadeType[] = new Array(n).fill(S.ftype),
    gain: number[] = new Array(n).fill(0);
  for (let k = 0; k < n; k++) {
    const b = all[0].sc[k];
    for (const { t, sc } of all.slice(1))
      if (sc[k] - b > gain[k] + 1e-6) {
        gain[k] = sc[k] - b;
        choice[k] = t;
      }
  }
  // merge: a lone band takes its neighbours' type when its own gain is small
  const penalty = 0.01 + 0.04 * (vx.smooth / 100);
  for (let k = 1; k < n - 1; k++)
    if (choice[k - 1] === choice[k + 1] && choice[k] !== choice[k - 1] && gain[k] < penalty) choice[k] = choice[k - 1];
  const comps: FacadeComponent[] = [];
  for (let k = 0; k < n; ) {
    let e = k;
    while (e + 1 < n && choice[e + 1] === choice[k]) e++;
    if (choice[k] !== S.ftype) comps.push(band(k, e, choice[k]));
    k = e + 1;
  }
  if (comps.length === 1 && choice.every((c) => c === choice[0])) {
    S.components = kept.length ? kept : undefined;
    computeDesign(ctx);
    return `Every zone does best as ${FACADE_TYPE_NAMES[choice[0]]}: switch the whole facade to that type instead of mixing (Compare → all 8 facade types).`;
  }
  onProgress?.(0.9);
  const final = comps.length ? evalWith([...kept, ...comps]) : base;
  if (!comps.length || final <= base + 1e-6) {
    S.components = kept.length ? kept : undefined;
    computeDesign(ctx);
    return `Tried ${cands.length} facade types on each of ${n} zones: none beat ${FACADE_TYPE_NAMES[S.ftype]} on its own, so the facade stays single-type.`;
  }
  S.components = [...kept, ...comps];
  computeDesign(ctx);
  const list = comps
    .map((c) => {
      const [a, b] = c.id.slice(MIX_PREFIX.length).split('-').map(Number);
      return `${b > a ? `zones ${a + 1}–${b + 1}` : `zone ${a + 1}`} ${FACADE_TYPE_NAMES[c.type as FacadeType]}`;
    })
    .join(', ');
  const rest = choice.includes(S.ftype) ? `; the rest stays ${FACADE_TYPE_NAMES[S.ftype]}` : '';
  return `Mixed facade: ${list}${rest}. Score +${(final - base).toFixed(3)} over the single type. The zones appear under Components as facade-type zones and can be edited or removed there.`;
}

export function clearMixed(S: DesignParams): void {
  const kept = (S.components ?? []).filter((c) => !isMixZone(c));
  S.components = kept.length ? kept : undefined;
}
