// v5 phase 5: origami and ETFE variation.
import { describe, expect, it } from 'vitest';
import { createCtx } from '../../src/core/context';
import { defaultParams, switchFacadeType } from '../../src/core/data/defaults';
import type { FacadeType } from '../../src/core/data/tables';
import { computeDesign } from '../../src/core/evaluate';
import { mulberry32 } from '../../src/lib/math';
import type { DesignParams, Metrics } from '../../src/core/types';

const run = (type: FacadeType, p: Partial<DesignParams> = {}): Metrics => {
  const S = { ...defaultParams(), h: 24 } as DesignParams;
  switchFacadeType(S, type);
  Object.assign(S, p);
  return computeDesign(createCtx(S, mulberry32(9)));
};
const row = (m: Metrics, re: RegExp) => m.fx!.rows.find((r) => re.test(r[0]))?.[1];

describe('origami variation', () => {
  it('more folds on curved zones, up to the maximum', () => {
    const m = run('origami', { wave: 60, waveFreq: 3, orFolds: 4, vx: { mass: 100, smooth: 0, orFmax: 12 } });
    const f = m.zones!.map((z) => z.params.orFolds);
    expect(Math.max(...f)).toBeGreaterThan(4);
    expect(Math.max(...f)).toBeLessThanOrEqual(12);
  });

  it('multi-DOF petals shade more but fold more often and cost more', () => {
    const a = run('origami', { orAdapt: true, vx: {} }),
      b = run('origami', { orAdapt: true, vx: { orDof: 100 } });
    expect(b.ottv).toBeLessThan(a.ottv);
    expect(b.cost).toBeGreaterThan(a.cost);
    expect(row(b, /Crease cycles/)!).toBeGreaterThan(row(a, /Crease cycles/)!);
    expect(b.firm!.sf).toBeLessThanOrEqual(a.firm!.sf);
  });

  it('PV on facets generates electricity and the blocking bias moves shading', () => {
    const pv = run('origami', { vx: { orPv: 60 } });
    expect(pv.pv!).toBeGreaterThan(0);
    const top = run('origami', { vx: { orBalT: 100, orBalB: 100, orBalL: 100, orBalR: 100 } }),
      none = run('origami', { vx: { orBalT: 0, orBalB: 0, orBalL: 0, orBalR: 0 } });
    expect(top.ottv).toBeLessThan(none.ottv);
  });
});

describe('ETFE variation', () => {
  it('a switchable middle layer cuts solar gain against a static one', () => {
    const a = run('etfe', { etMid: 30, vx: {} }),
      b = run('etfe', { etMid: 30, vx: { etSched: 100 } });
    expect(b.ottv).toBeLessThan(a.ottv);
    expect(row(b, /View clarity/)!).toBeLessThan(row(a, /View clarity/)!);
  });

  it('a fritting gradient varies by zone, ageing fades the frit, backups cut outage hours', () => {
    const g = run('etfe', { vx: { etFritG: 80 } });
    expect(g.zones![7].params.etFrit).toBeGreaterThan(g.zones![0].params.etFrit);
    expect(run('etfe', { vx: { etYears: 20 } }).ottv).toBeGreaterThan(run('etfe', { vx: {} }).ottv);
    expect(row(run('etfe', { vx: { etRed: 2 } }), /without inflation/)!).toBeLessThan(
      row(run('etfe', { vx: { etRed: 0 } }), /without inflation/)!,
    );
  });

  it('a larger reserve over the suction lowers the inflation safety factor', () => {
    const a = run('etfe', { etPa: 300, vx: { etBlow: 100 } }),
      b = run('etfe', { etPa: 300, vx: { etBlow: 300 } });
    expect(b.firm!.sf).toBeLessThan(a.firm!.sf);
  });
});
