// v2 "find a passing option": round 1 matches the legacy one-shot search; later rounds keep the facade type.
import { describe, expect, it } from 'vitest';
import { createCtx } from '../../src/core/context';
import { defaultParams } from '../../src/core/data/defaults';
import { computeDesign } from '../../src/core/evaluate';
import { fixMetric, FIX, passes } from '../../src/core/fixMetric';
import { optimizeMetric } from '../../src/core/optimize';
import { mulberry32 } from '../../src/lib/math';

const ctxFor = (seed: number, extra = {}) => {
  const ctx = createCtx({ ...defaultParams(), ...extra }, mulberry32(seed));
  computeDesign(ctx);
  return ctx;
};

describe('fixMetric', () => {
  it.each(['cooling', 'daylight', 'glare', 'wind', 'payback'] as const)(
    'one round of %s equals the legacy optimizeMetric',
    (key) => {
      const a = ctxFor(19),
        b = ctxFor(19);
      optimizeMetric(a, key);
      // an unreachable target forces exactly one full round
      fixMetric(b, { key, target: FIX[key].lowGood ? -1e9 : 1e9, maxRounds: 1, protect: false });
      expect(b.S).toEqual(a.S);
    },
  );
  it('keeps searching until cooling passes and never changes the facade type', () => {
    const ctx = ctxFor(7);
    const keep = { ftype: ctx.S.ftype, motif: ctx.S.motif, mat: ctx.S.mat, w: ctx.S.w, h: ctx.S.h };
    const start = ctx.M!.ottv;
    const target = Math.round(start * 0.8);
    const r = fixMetric(ctx, { key: 'cooling', target, maxRounds: 30, protect: false });
    expect(r.status).toBe('pass');
    expect(passes('cooling', r.final, target)).toBe(true);
    expect(r.points.length).toBe(r.rounds * 36);
    expect(ctx.M!.ottv).toBeCloseTo(r.final, 6);
    expect({ ftype: ctx.S.ftype, motif: ctx.S.motif, mat: ctx.S.mat, w: ctx.S.w, h: ctx.S.h }).toEqual(keep);
    // best-so-far never gets worse
    r.points.forEach((p, i) => i && expect(p.best).toBeLessThanOrEqual(r.points[i - 1].best));
  });
  it('reports an already passing metric without changing anything', () => {
    const ctx = ctxFor(3);
    const S = { ...ctx.S };
    const r = fixMetric(ctx, { key: 'cooling', target: 1e6, maxRounds: 5, protect: false });
    expect(r.status).toBe('already');
    expect(ctx.S).toEqual(S);
  });
  it('stops as stuck when the controls cannot reach the target', () => {
    const r = fixMetric(ctxFor(5), { key: 'cooling', target: -100, maxRounds: 30, protect: false });
    expect(['stuck', 'limit']).toContain(r.status);
    expect(r.message).toMatch(/limit|stopped improving/);
  });
});
