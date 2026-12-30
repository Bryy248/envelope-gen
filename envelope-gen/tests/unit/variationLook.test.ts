// #009: every shape slider of Variation & Optimize changes the facade drawing (the 2D elevation and the 3D model read
// the same geometry and look functions), score-only sliders never do, and a design without `S.vx` looks as before.
import { describe, expect, it } from 'vitest';
import { createCtx } from '../../src/core/context';
import { defaultParams } from '../../src/core/data/defaults';
import type { FacadeType, NewTypology } from '../../src/core/data/tables';
import { computeDesign } from '../../src/core/evaluate';
import { egDep, fxPolys } from '../../src/core/geometry/typology';
import * as look from '../../src/core/variation/look';
import { VX_DEFAULTS, VX_SHARED, VX_TYPE, type VxNumKey } from '../../src/core/variation/params';
import type { DesignParams } from '../../src/core/types';

const r = (v: number) => Math.round(v * 1000);
/** Everything the 2D and 3D renderers draw from, as one string. */
function drawing(S: DesignParams): string {
  const ctx = createCtx(S);
  computeDesign(ctx);
  const B = ctx.B!,
    ys = [0.1, 0.3, 0.5, 0.7, 0.9].map((t) => t * S.h),
    xs = [0.1, 0.3, 0.5, 0.7, 0.9].map((t) => t * S.w);
  const typ =
    S.ftype === 'perf' || S.ftype === 'kin'
      ? []
      : fxPolys(ctx, S.ftype as NewTypology).map((o) => [o.k, o.p.map((q) => [r(q[0]), r(q[1])]), r(o.d ?? 0)]);
  return JSON.stringify({
    sh: B.sh.map((p) => p.map((q) => [r(q[0]), r(q[1])])),
    typ,
    fire: look.fireStopLines(S),
    slat: [r(look.slatTilt(S)), r(look.slatCover(S))],
    bv: [r(look.bvRowShare(S)), look.bvModuleRgb(S, 0), look.bvModuleRgb(S, 1), r(look.bvThinOpacity(S))],
    or: [
      look.origamiShift(S).map(r),
      ys.map((y) => look.origamiFolds(S, y)),
      xs.flatMap((x) => ys.map((y) => look.origamiPv(S, x, y))),
    ],
    gr: [
      r(look.greenCanMax(S)),
      Array.from({ length: 60 }, (_v, i) => look.greenLeafDry(S, i)),
      ys.map((y) => [0.2, 0.5, 0.8].map((u) => look.greenLeafKeep(S)(y, u))),
    ],
    et: ys.map((y) => r(look.etfeFrit(S, y))),
    eg: S.ftype === 'eggcrate' ? xs.flatMap((x) => ys.map((y) => r(egDep(S, B, x, y)))) : [],
  });
}

const base = (ftype: FacadeType, vx: Record<string, unknown> = {}) =>
  ({ ...defaultParams(), ftype, vx: { ...vx } }) as DesignParams;
/** Does moving the slider to either end of its range change the drawing? */
function moves(ftype: FacadeType, k: VxNumKey, extra: Record<string, unknown> = {}): boolean {
  const d = [...VX_SHARED, ...VX_TYPE[ftype]].find((x) => x.k === k)!,
    s0 = drawing(base(ftype, extra));
  return [d.min, d.max, d.min + (d.max - d.min) / 4]
    .filter((v) => v !== VX_DEFAULTS[k])
    .some((v) => drawing(base(ftype, { ...extra, [k]: v })) !== s0);
}

const SHAPE: Partial<Record<FacadeType, VxNumKey[]>> = {
  perf: ['pfZones', 'pfBlend', 'pfLig', 'pfRhythm'],
  dsf: ['dsfFire', 'dsfSlat'],
  bipv: ['bvRow', 'bvVlt'],
  origami: ['orFmax', 'orPv', 'orBalT', 'orBalB', 'orBalL', 'orBalR'],
  green: ['grMix', 'grDecid'],
  eggcrate: ['egW'],
  etfe: ['etFritG', 'etSpan'],
};

describe.each(Object.entries(SHAPE) as [FacadeType, VxNumKey[]][])('%s shape sliders', (ftype, keys) => {
  it.each(keys)('%s changes the drawing', (k) => {
    const S = ftype === 'bipv' && k === 'bvVlt' ? 'thin' : null;
    if (S) {
      const d = VX_TYPE.bipv.find((x) => x.k === 'bvVlt')!;
      const a = drawing({ ...base('bipv'), bvTech: 'thin' } as DesignParams),
        b = drawing({ ...base('bipv', { bvVlt: d.max }), bvTech: 'thin' } as DesignParams);
      expect(b).not.toBe(a);
    } else expect(moves(ftype, k)).toBe(true);
  });
});

it('the BIPV module look changes the module colour', () => {
  const a = drawing(base('bipv')),
    b = drawing(base('bipv', { bvLook: 'black' })),
    c = drawing(base('bipv', { bvLook: 'bicolor' }));
  expect(new Set([a, b, c]).size).toBe(3);
});

it('canopy and frit follow the zones with massing response', () => {
  // a facade with a context block so the zones see different sun
  const ctxS = { h: 30, c1h: 15, c1d: 12 };
  const g0 = drawing({ ...base('green', { mass: 0 }), ...ctxS } as DesignParams),
    g1 = drawing({ ...base('green', { mass: 100 }), ...ctxS } as DesignParams);
  expect(g1).not.toBe(g0);
  const e0 = drawing({ ...base('etfe', { mass: 0 }), ...ctxS } as DesignParams),
    e1 = drawing({ ...base('etfe', { mass: 100 }), ...ctxS } as DesignParams);
  expect(e1).not.toBe(e0);
});

describe.each(['perf', 'kin', 'dsf', 'bipv', 'origami', 'green', 'eggcrate', 'etfe'] as FacadeType[])(
  '%s score-only sliders',
  (ftype) => {
    const keys = [...VX_SHARED, ...VX_TYPE[ftype]].filter((d) => look.SCORE_ONLY.has(d.k) || d.weight).map((d) => d.k);
    it.each(keys)('%s leaves the drawing alone', (k) => expect(moves(ftype, k)).toBe(false));
  },
);

it('a design without variation draws exactly as before', () => {
  for (const ftype of ['dsf', 'bipv', 'origami', 'green', 'etfe'] as FacadeType[]) {
    const S = { ...defaultParams(), ftype } as DesignParams;
    expect(look.fireStopLines(S)).toEqual([]);
    expect(look.slatTilt(S)).toBe(-0.5);
    expect(look.bvRowShare(S)).toBe(1);
    expect(look.bvThinOpacity(S)).toBe(0.55);
    expect(look.origamiShift(S)).toEqual([0, 0]);
    expect(look.origamiFolds(S, 3)).toBe(S.orFolds);
    expect(look.greenCanMax(S)).toBe(S.grCan);
    expect(look.etfeFrit(S, 3)).toBe(S.etFrit / 100);
  }
});
