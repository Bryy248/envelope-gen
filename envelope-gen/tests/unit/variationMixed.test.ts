// v5 phase 7 + decisions: mixed facade by zone, acoustic check, research-based defaults.
import { describe, expect, it } from 'vitest';
import { createCtx } from '../../src/core/context';
import { defaultParams, switchFacadeType } from '../../src/core/data/defaults';
import type { FacadeType } from '../../src/core/data/tables';
import { computeDesign } from '../../src/core/evaluate';
import { mulberry32 } from '../../src/lib/math';
import type { DesignParams } from '../../src/core/types';
import { autoMixed, clearMixed, isMixZone } from '../../src/core/variation/mixed';
import { VX_DEFAULTS } from '../../src/core/variation/params';

const make = (type: FacadeType, p: Partial<DesignParams> = {}) => {
  const S = { ...defaultParams(), h: 24 } as DesignParams;
  switchFacadeType(S, type);
  Object.assign(S, p);
  const ctx = createCtx(S, mulberry32(13));
  computeDesign(ctx);
  return ctx;
};

describe('mixed facade by zone', () => {
  it('writes facade-type zones that the composite model computes, or keeps a single type', () => {
    const ctx = make('perf', { vx: { mass: 60 }, c1h: 14, c1d: 8, c1w: 40, az: 270, goal: 'bal' });
    const msg = autoMixed(ctx);
    const mix = (ctx.S.components ?? []).filter(isMixZone);
    expect(mix.length).toBeGreaterThan(0);
    {
      expect(msg).toMatch(/Mixed facade/);
      expect(ctx.M!.composite).toBeDefined();
      // the shaded bottom zone keeps the base type
      expect(mix.every((c) => c.region.y1 < ctx.S.h - 1e-6)).toBe(true);
      // bands are whole-width and stacked without overlap
      const ys = mix.map((c) => [c.region.y0, c.region.y1]).sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < ys.length; i++) expect(ys[i][0]).toBeGreaterThanOrEqual(ys[i - 1][1] - 1e-9);
    }
    clearMixed(ctx.S);
    expect((ctx.S.components ?? []).some(isMixZone)).toBe(false);
  });

  it('keeps the user’s own components', () => {
    const ctx = make('perf', { vx: {} });
    ctx.S.components = [
      {
        id: 'u1',
        kind: 'fin',
        region: { x0: 0, x1: 5, y0: 0, y1: 5 },
        params: { spacing: 3, width: 0.3 },
        depth: 0.6,
        assumedDepth: false,
        source: 'user',
      },
    ];
    autoMixed(ctx, ['perf', 'eggcrate']);
    expect(ctx.S.components!.some((c) => c.id === 'u1')).toBe(true);
  });
});

describe('research-based decisions', () => {
  it('uses the ADM yield safety factor, Jakarta water price and an indoor noise check', () => {
    expect(VX_DEFAULTS.sfT).toBe(1.65);
    expect(VX_DEFAULTS.waterP).toBe(1.4);
    const quiet = make('perf', { vx: { noise: 0 } }).M!;
    expect(quiet.acoustic).toBeUndefined();
    const loud = make('perf', { vx: { noise: 75, use: 'residential' }, glz: 'sc', wwr: 60 }).M!;
    expect(loud.acoustic!.target).toBe(35);
    expect(loud.acoustic!.inside).toBeGreaterThan(35);
    const dsf = make('dsf', { vx: { noise: 75, use: 'residential' }, wwr: 60 }).M!;
    expect(dsf.acoustic!.rw).toBeGreaterThan(loud.acoustic!.rw);
    const etfe = make('etfe', { vx: { noise: 75 } }).M!;
    expect(etfe.acoustic!.rw).toBeLessThan(loud.acoustic!.rw);
    expect(etfe.fx!.rows.find((r) => /Blower electricity/.test(r[0]))![1]).toBeGreaterThan(0);
  });

  it('a maintenance benchmark replaces the model estimate only when set', () => {
    const a = make('green', { vx: {} }).M!,
      b = make('green', { vx: { grMaintC: 100 } }).M!;
    expect(b.fx!.opex).toBeGreaterThan(a.fx!.opex);
  });
});
