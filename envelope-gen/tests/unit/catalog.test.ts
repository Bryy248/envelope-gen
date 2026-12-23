// v3 §3: catalog entries use stock panel sizes, keep the site, and report the fitted panel size.
import { describe, expect, it } from 'vitest';
import { createCtx } from '../../src/core/context';
import { defaultParams } from '../../src/core/data/defaults';
import { computeDesign } from '../../src/core/evaluate';
import { buildCatalog, PANEL_SIZES } from '../../src/core/catalog';
import { mulberry32 } from '../../src/lib/math';

describe('catalog', () => {
  it('builds the best design per type and panel size for the current site', async () => {
    const ctx = createCtx({ ...defaultParams(), lat: -7.25, lon: 112.75, az: 90 }, mulberry32(3));
    computeDesign(ctx);
    const t = performance.now();
    const all = await buildCatalog(ctx, { types: ['perf', 'bipv'], sizes: PANEL_SIZES.slice(1, 4) });
    const ms = performance.now() - t;
    expect(all).toHaveLength(6);
    for (const e of all) {
      expect(e.S.ftype).toBe(e.type);
      expect([e.S.lat, e.S.lon, e.S.az]).toEqual([-7.25, 112.75, 90]);
      expect(e.S.panel).toMatchObject({ w: e.size.w, h: e.size.h });
      expect(e.S.gv).toBe(0);
      // the fitted cell stays within 25 % of the stock size
      expect(Math.abs(e.panels.cellW - e.size.w) / e.size.w).toBeLessThan(0.25);
      expect(Math.abs(e.panels.cellH - e.size.h) / e.size.h).toBeLessThan(0.25);
      expect(Number.isFinite(e.m.ottv)).toBe(true);
    }
    console.log(`6 entries in ${ms.toFixed(0)} ms → 48 ≈ ${(((ms / 6) * 48) / 1000).toFixed(1)} s`);
  }, 120_000);
});
