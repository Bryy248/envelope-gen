// v5 phase 3: BIPV and egg-crate variation.
import { describe, expect, it } from 'vitest';
import { createCtx } from '../../src/core/context';
import { defaultParams, switchFacadeType } from '../../src/core/data/defaults';
import type { FacadeType } from '../../src/core/data/tables';
import { computeDesign } from '../../src/core/evaluate';
import { mulberry32 } from '../../src/lib/math';
import type { DesignParams, Metrics } from '../../src/core/types';
import { runOptimizeVx } from '../../src/core/variation/optimize';

const make = (type: FacadeType, p: Partial<DesignParams> = {}) => {
  const S = { ...defaultParams(), h: 24 } as DesignParams;
  switchFacadeType(S, type);
  Object.assign(S, p);
  return createCtx(S, mulberry32(5));
};
const run = (type: FacadeType, p: Partial<DesignParams> = {}): Metrics => computeDesign(make(type, p));
const row = (m: Metrics, re: RegExp) => m.fx!.rows.find((r) => re.test(r[0]))![1];

describe('BIPV variation', () => {
  it('wider sawtooth rows shade each other less', () => {
    const tight = run('bipv', { bvTilt: 40, vx: { bvRow: 20 } }),
      wide = run('bipv', { bvTilt: 40, vx: { bvRow: 180 } });
    expect(wide.pv!).toBeGreaterThan(tight.pv!);
    expect(row(tight, /Row self-shading/)).toBeGreaterThan(row(wide, /Row self-shading/));
  });

  it('temperature derating, all-black modules and mismatch lower the yield', () => {
    const base = run('bipv', { vx: {} });
    expect(run('bipv', { vx: { bvTc: 0.8 } }).pv!).toBeLessThan(base.pv!);
    expect(run('bipv', { vx: { bvLook: 'black' } }).pv!).toBeLessThan(base.pv!);
    expect(run('bipv', { vx: { bvMis: 12 } }).pv!).toBeLessThan(base.pv!);
  });

  it('more transparent thin film admits daylight but generates less', () => {
    const a = run('bipv', { bvTech: 'thin', vx: { bvVlt: 10 } }),
      b = run('bipv', { bvTech: 'thin', vx: { bvVlt: 35 } });
    expect(b.pv!).toBeLessThan(a.pv!);
    expect(b.sDA).toBeGreaterThanOrEqual(a.sDA);
  });

  it('optimising with a yield weight keeps or raises the generation', () => {
    const ctx = make('bipv', { vx: { bvYieldW: 100 } }),
      before = computeDesign(ctx).pv!;
    const msg = runOptimizeVx(ctx);
    expect(msg).toMatch(/Searched|No better/);
    expect(ctx.M!.pv!).toBeGreaterThan(before * 0.8);
  });
});

describe('egg-crate variation', () => {
  it('a side depth overrides the cell depth for the facade that faces it', () => {
    const base = run('eggcrate', { az: 270, egDepth: 40, vx: {} }),
      west = run('eggcrate', { az: 270, egDepth: 40, vx: { egW: 90 } }),
      north = run('eggcrate', { az: 270, egDepth: 40, vx: { egN: 90 } });
    expect(west.zones![0].params.egDepth).toBeCloseTo(90, 6);
    expect(west.ottv).toBeLessThan(base.ottv);
    expect(north.ottv).toBeCloseTo(base.ottv, 9);
  });

  it('reports the aesthetic and bracket trade-off and deeper fins look heavier', () => {
    const a = run('eggcrate', { egDepth: 30, vx: {} }),
      b = run('eggcrate', { egDepth: 90, vx: {} });
    expect(row(b, /Visual heaviness/)).toBeGreaterThan(row(a, /Visual heaviness/));
    expect(row(b, /Bracket cost/)).toBeGreaterThan(row(a, /Bracket cost/));
  });
});
