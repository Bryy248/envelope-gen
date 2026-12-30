// #012 Find sweet spots: minimax over normalised glance metrics, deterministic, and never worse than the current design.
import { describe, expect, it } from 'vitest';
import { createCtx } from '../../src/core/context';
import { defaultParams } from '../../src/core/data/defaults';
import { computeDesign, xEval } from '../../src/core/evaluate';
import { FIX, type FixMetric } from '../../src/core/fixMetric';
import { rank, sweetKeys, sweetSpots, SWEET_KEYS } from '../../src/core/sweetSpot';
import type { DesignParams } from '../../src/core/types';

const vals = (v: Partial<Record<FixMetric, number>>) =>
  ({ cooling: 40, daylight: 50, glare: 10, dgp: 30, comfort: 10, payback: 20, ...v }) as Record<FixMetric, number>;

describe('ranking', () => {
  it('prefers the balanced design over one that is best in a single metric', () => {
    const rows = [
      { patch: { a: 1 }, values: vals({ cooling: 30, payback: 40 }) }, // best cooling, worst payback
      { patch: { a: 2 }, values: vals({ cooling: 50, payback: 10 }) }, // best payback, worst cooling
      { patch: { a: 3 }, values: vals({ cooling: 36, payback: 18 }) }, // close to both
    ];
    const r = rank(rows as never);
    expect(r[0].patch).toEqual({ a: 3 });
    expect(r[0].score).toBeLessThan(0.5);
  });
  it('daylight counts higher as better', () => {
    const r = rank([
      { patch: { a: 1 }, values: vals({ daylight: 70 }) },
      { patch: { a: 2 }, values: vals({ daylight: 40 }) },
    ] as never);
    expect(r[0].patch).toEqual({ a: 1 });
    expect(r[0].norm.daylight).toBe(0);
    expect(r[1].norm.daylight).toBe(1);
  });
});

describe.each(['perf', 'kin'] as const)('sweet spots, %s facade', (ftype) => {
  const S = { ...defaultParams(), ftype } as DesignParams;
  it('searches the type parameters, glass and material, and finds designs no less balanced than the current', async () => {
    expect(sweetKeys(S).length).toBeGreaterThan(4);
    const ctx = createCtx({ ...S });
    computeDesign(ctx);
    const res = await sweetSpots(ctx, { n: 60, seed: 7 });
    expect(res.evals).toBeGreaterThan(60);
    expect(res.spots.length).toBeGreaterThan(0);
    expect(res.spots[0].score).toBeLessThanOrEqual(res.current.score + 1e-9);
    // the design itself is untouched by the search
    expect(ctx.S.mat).toBe(S.mat);
    // a spot's numbers are what the model gives when the patch is applied
    const m = xEval(createCtx({ ...S, ...(res.spots[0].patch as Partial<DesignParams>) }), {})!;
    for (const k of SWEET_KEYS) if (k !== 'payback') expect(FIX[k].value(m)).toBeCloseTo(res.spots[0].values[k], 6);
  }, 60_000);
  it('same seed, same answer (seeded RNG and Fisher–Yates)', async () => {
    const a = await sweetSpots(Object.assign(createCtx({ ...S }), {}), { n: 40, seed: 3 }),
      b = await sweetSpots(createCtx({ ...S }), { n: 40, seed: 3 });
    expect(JSON.stringify(a.spots.map((r) => r.patch))).toBe(JSON.stringify(b.spots.map((r) => r.patch)));
  }, 60_000);
});
