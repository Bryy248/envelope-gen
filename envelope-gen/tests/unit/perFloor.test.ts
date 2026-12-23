// v3 §6.5: the per-floor hourly model reproduces the lumped one for a single uniform floor, varies with massing and
// stays within ~2× the lumped run time.
import { describe, expect, it } from 'vitest';
import { createCtx } from '../../src/core/context';
import { defaultParams } from '../../src/core/data/defaults';
import { computeDesign } from '../../src/core/evaluate';
import { hourlyRun } from '../../src/core/physics/hourly';
import { mulberry32 } from '../../src/lib/math';
import type { DesignParams } from '../../src/core/types';

const run = (p: Partial<DesignParams>) => {
  const ctx = createCtx({ ...defaultParams(), hourly: true, ...p }, mulberry32(1));
  return computeDesign(ctx);
};

describe('per-floor hourly model', () => {
  it('matches the lumped model for one floor without massing', () => {
    const S = { ...defaultParams(), h: 3.2, sv: 0, cl: 0 } as DesignParams;
    const lumped = hourlyRun(S, 0.4, null, null),
      floors = hourlyRun({ ...S, perFloor: true }, 0.4, null, null);
    expect(floors.perFloor).toHaveLength(1);
    for (const k of ['ec', 'ec0', 'kW', 'kW0', 'sDA', 'ASE', 'occH'] as const)
      expect(floors[k]).toBeCloseTo(lumped[k], 6);
  });

  it('sums floors to the facade total and reacts to a setback', () => {
    const flat = run({ perFloor: true, h: 32 }),
      setback = run({ perFloor: true, h: 32, setback: 40, setbackFloor: 50 });
    expect(flat.perFloor).toHaveLength(10);
    const pf = setback.perFloor!;
    expect(pf.reduce((a, f) => a + f.ec, 0)).toBeCloseTo(setback.ec, 3);
    // upper floors are narrower after the setback, so they carry less load
    expect(pf[9].area).toBeLessThan(pf[0].area);
    expect(pf[9].ec).toBeLessThan(pf[0].ec);
    // lumped results carry no per-floor data
    expect(run({ h: 32 }).perFloor).toBeUndefined();
  });

  it('takes at most about twice the lumped time for 10 floors', () => {
    const S = { ...defaultParams(), h: 32, hourly: true } as DesignParams;
    // best of several runs, so a busy machine (parallel test files) does not decide the ratio
    const time = (p: DesignParams) => {
      let best = Infinity;
      for (let i = 0; i < 7; i++) {
        const t = performance.now();
        hourlyRun(p, 0.4, null, null);
        best = Math.min(best, performance.now() - t);
      }
      return best;
    };
    time(S);
    time({ ...S, perFloor: true });
    const a = time(S),
      b = time({ ...S, perFloor: true });
    console.log(`lumped ${a.toFixed(1)} ms, per-floor ${b.toFixed(1)} ms (×${(b / a).toFixed(2)})`);
    expect(b / a).toBeLessThan(2.5);
  });
});
