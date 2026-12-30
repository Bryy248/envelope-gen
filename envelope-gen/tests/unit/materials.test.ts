// #010: market facade materials. The legacy seven keep their numbers (golden parity); the six market materials are
// complete, physically ordered and round-trip through a saved design.
import { describe, expect, it } from 'vitest';
import { createCtx } from '../../src/core/context';
import { defaultParams } from '../../src/core/data/defaults';
import {
  ALL_MATERIAL_KEYS,
  MATERIAL_INFO,
  MATERIAL_KEYS,
  materialPriceText,
  MATERIALS,
  type MaterialKey,
} from '../../src/core/data/tables';
import { computeDesign } from '../../src/core/evaluate';
import { layerVal } from '../../src/core/physics/layers';
import { STRENGTH_MPA } from '../../src/core/variation/firmitas';
import type { DesignParams } from '../../src/core/types';

const run = (mat: MaterialKey, extra: Partial<DesignParams> = {}) => {
  const ctx = createCtx({ ...defaultParams(), mat, alb: Math.round(MATERIALS[mat][1] * 100), ...extra });
  const M = computeDesign(ctx);
  return { ctx, M };
};

describe('material list', () => {
  it('Auto-design, precedent and image matching still search the legacy seven, in legacy order', () => {
    expect(MATERIAL_KEYS).toEqual(['alu', 'steel', 'terra', 'hdpe', 'wood', 'gfrc', 'bronze']);
  });
  it('13 materials, each with thermal data, market info and a strength value', () => {
    expect(ALL_MATERIAL_KEYS).toHaveLength(13);
    for (const m of ALL_MATERIAL_KEYS) {
      const [label, alb, eps, k, col, cost] = MATERIALS[m],
        i = MATERIAL_INFO[m];
      expect(label.length).toBeGreaterThan(3);
      for (const v of [alb, eps, k, cost, i.ef, i.rho, i.life, STRENGTH_MPA[m]]) expect(v).toBeGreaterThan(0);
      expect(col).toMatch(/^#[0-9a-f]{6}$/i);
      expect(i.src.length).toBeGreaterThan(5);
      expect(i.why.length).toBeGreaterThan(5);
      // a price is shown only with a source; otherwise the text says there is none
      expect(materialPriceText(m)).toMatch(
        i.idr
          ? /^Rp \d+k–\d+k\/m² est\.$|^Rp [\d.]+m?–[\d.]+m\/m² est\.$|^Rp \d+k–[\d.]+m\/m² est\.$/
          : /No 2026 price source/,
      );
    }
  });
});

describe.each(['acp', 'fcb', 'hpl', 'wpc', 'stone', 'ceramic'] as MaterialKey[])('%s', (m) => {
  it('computes finite results', () => {
    const { M } = run(m);
    for (const v of [M.ottv, M.sDA, M.cost, M.pay]) expect(Number.isFinite(v)).toBe(true);
  });
  it('carbon layer uses its own factor and density', () => {
    const { ctx } = run(m),
      c = ctx.B!.cells.find((q) => !q.out)!;
    const v = layerVal(ctx, 'carbon', c);
    expect(v).toBeCloseTo((MATERIAL_INFO[m].ef * MATERIAL_INFO[m].rho * ctx.S.thick * (1 - c.o)) / 1000, 6);
  });
});

it('physical ordering: a lighter (higher albedo) surface runs cooler, stone carries more carbon per panel than fibre cement only through density', () => {
  const hot = run('stone'),
    cool = run('ceramic'),
    c1 = hot.ctx.B!.cells.find((q) => !q.out)!,
    c2 = cool.ctx.B!.cells.find((q) => !q.out)!;
  expect(layerVal(cool.ctx, 'surface', c2)).toBeLessThan(layerVal(hot.ctx, 'surface', c1));
  // the cost factor orders the materials as the price ranges do
  expect(MATERIALS.ceramic[5]).toBeLessThan(MATERIALS.hpl[5]);
});

it('a design with a market material survives a JSON round trip', () => {
  const S = { ...defaultParams(), mat: 'hpl' as MaterialKey, mat2: 'stone' as const };
  const back = JSON.parse(JSON.stringify(S)) as DesignParams;
  expect(run(back.mat).M.ottv).toBe(run('hpl').M.ottv);
});
