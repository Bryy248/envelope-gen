// v2 composite facade: accessories shade and cost, zones blend by area, no components = legacy result.
import { describe, expect, it } from 'vitest';
import { createCtx } from '../../src/core/context';
import { defaultParams } from '../../src/core/data/defaults';
import { computeDesign } from '../../src/core/evaluate';
import { accBlock, newComponent, zoneRects } from '../../src/core/components';
import type { DesignParams } from '../../src/core/types';

const run = (S: DesignParams) => computeDesign(createCtx(S));

describe('composite facade', () => {
  it('an empty component list gives the legacy result exactly', () => {
    const S = defaultParams();
    // df is a fresh closure each time; compare every value
    expect(JSON.stringify(run({ ...S, components: [] }))).toBe(JSON.stringify(run(S)));
  });
  it('fins shade, lower OTTV and add cost', () => {
    const S = defaultParams();
    const fins = newComponent('fin', S, { depth: 0.8, params: { spacing: 1.5, width: 0.3, profile: 'curved' } });
    const a = run(S),
      b = run({ ...S, components: [fins] });
    expect(accBlock({ ...S, components: [fins] })).toBeGreaterThan(0.1);
    expect(b.ottv).toBeLessThan(a.ottv);
    expect(b.block).toBeGreaterThan(a.block);
    expect(b.capex.acc).toBeGreaterThan(0);
    expect(b.cost).toBeGreaterThan(a.cost);
    // hidden components do nothing
    expect(run({ ...S, components: [{ ...fins, hidden: true }] }).ottv).toBe(a.ottv);
  });
  it('deeper louvers shade more', () => {
    const S = defaultParams();
    const l = (depth: number) => run({ ...S, components: [newComponent('louver', S, { depth })] }).ottv;
    expect(l(0.5)).toBeLessThan(l(0.1));
  });
  it('a zone over the whole facade equals that facade type', () => {
    const S = defaultParams();
    const z = newComponent('screen', S, { type: 'bipv' });
    const whole = run({ ...S, components: [z] }),
      single = run({ ...S, ftype: 'bipv' });
    expect(whole.ottv).toBeCloseTo(single.ottv, 9);
    expect(whole.composite!.parts).toEqual([{ type: 'bipv', share: 1, zone: z.id }]);
  });
  it('half and half blends by area', () => {
    const S = defaultParams();
    const z = newComponent('screen', S, { type: 'green', region: { x0: 0, x1: S.w / 2, y0: 0, y1: S.h } });
    const mix = run({ ...S, components: [z] }),
      a = run(S),
      b = run({ ...S, ftype: 'green' });
    expect(mix.ottv).toBeCloseTo((a.ottv + b.ottv) / 2, 9);
    expect(zoneRects({ ...S, components: [z] }).map((p) => p.rects.length)).toEqual([1, 1]);
  });
});
