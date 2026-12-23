// v3 §6: uncertainty stays null until validated, SNI 6389 screening, and the optional Wienold DGP.
import { describe, expect, it } from 'vitest';
import { createCtx } from '../../src/core/context';
import { defaultParams } from '../../src/core/data/defaults';
import { computeDesign } from '../../src/core/evaluate';
import { complianceReport, defaultCode, dgpCategory } from '../../src/core/quality/compliance';
import { UNCERTAINTY, uncertaintyOf } from '../../src/core/quality/validation';
import { dgpFormula, guthP } from '../../src/core/physics/wienold';
import { mulberry32 } from '../../src/lib/math';

describe('model quality', () => {
  it('reports every metric as not validated', () => {
    for (const v of Object.values(UNCERTAINTY))
      expect([v.lumped, v.hourly, v.massing, v.source]).toEqual([null, null, null, null]);
    expect(uncertaintyOf('ottv', defaultParams()).pct).toBeNull();
  });

  it('screens OTTV against SNI 6389 and leaves the roof unassessed', () => {
    const ctx = createCtx(defaultParams(), mulberry32(1));
    const M = computeDesign(ctx);
    expect(defaultCode({ lat: -6.2, lon: 106.8 }).id).toBe('sni6389');
    const rep = complianceReport(ctx.S, M);
    const ottv = rep.items.find((i) => i.metric.startsWith('OTTV'))!;
    expect(ottv.pass).toBe(M.ottv <= 35);
    expect(rep.items.find((i) => i.metric.startsWith('RTTV'))!.pass).toBeNull();
    expect(rep.pass).toBe(rep.items.filter((i) => i.pass != null).every((i) => i.pass));
  });

  it('follows the Wienold formula and categories', () => {
    // no sources → 5.87e-5·Ev + 0.16
    expect(dgpFormula(2000, [])).toBeCloseTo(5.87e-5 * 2000 + 0.16, 10);
    expect(guthP(0, 0)).toBeCloseTo(1, 10);
    expect(guthP(0, 40)).toBeGreaterThan(guthP(0, 10));
    expect(dgpCategory(34).label).toBe('imperceptible');
    expect(dgpCategory(38).label).toBe('perceptible');
    expect(dgpCategory(42).label).toBe('disturbing');
    expect(dgpCategory(50).label).toBe('intolerable');
  });

  it('keeps the default DGP unless Wienold mode is chosen, and the mode reacts to shading', () => {
    const base = computeDesign(createCtx(defaultParams(), mulberry32(1))).dgp!;
    const again = computeDesign(createCtx(defaultParams(), mulberry32(1))).dgp!;
    expect(again).toBe(base);
    const w = (open: number) =>
      computeDesign(createCtx({ ...defaultParams(), dgpMode: 'wienold', open }, mulberry32(1))).dgp!;
    const open = w(75),
      closed = w(15);
    expect(open).toBeGreaterThanOrEqual(20);
    expect(open).toBeLessThanOrEqual(90);
    expect(open).toBeGreaterThan(closed);
    console.log({ base, wienoldOpen: open, wienoldClosed: closed });
  });
});
