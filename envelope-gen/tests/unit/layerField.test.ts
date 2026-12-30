// #008: analysis-layer colour field shared by the 2D elevation and the 3D model.
import { describe, expect, it } from 'vitest';
import { createCtx, type Ctx } from '../../src/core/context';
import { defaultParams } from '../../src/core/data/defaults';
import { FACADE_TYPE_CARDS } from '../../src/core/data/tables';
import { computeDesign } from '../../src/core/evaluate';
import { LAYER_KEYS, LAYERS, layerColor, layerVal, OK_COLOR, worstOf } from '../../src/core/physics/layers';
import { layerField, rgbOf, safeCss } from '../../src/render/colors';

function ctxFor(ftype: string): Ctx {
  const ctx = createCtx({ ...defaultParams(), ftype } as ReturnType<typeof defaultParams>);
  computeDesign(ctx);
  return ctx;
}
const types = FACADE_TYPE_CARDS.map((c) => c[0]);

describe('colour strings three r128 can read', () => {
  it('fractional hsl() turns into whole-number rgb()', () => {
    expect(rgbOf('hsl(120,100%,25%)')).toEqual([0, 128, 0]);
    expect(rgbOf('hsl(152.5,70.2%,54.5%)')).toEqual(rgbOf(safeCss('hsl(152.5,70.2%,54.5%)')));
    expect(safeCss('hsl(152.5,70.2%,54.5%)')).toMatch(/^rgb\(\d+,\d+,\d+\)$/);
    expect(rgbOf('#2b6cb0')).toEqual([0x2b, 0x6c, 0xb0]);
  });
});

describe.each(types)('layer field, %s facade', (ftype) => {
  const ctx = ctxFor(ftype),
    B = ctx.B!,
    cells = B.cells.filter((c) => !c.out);
  it.each(LAYER_KEYS)('%s: panel centres keep the legacy colour, between them the value is interpolated', (k) => {
    const f = layerField(ctx, k, 'target')!;
    expect(f).not.toBeNull();
    for (const c of cells.slice(0, 40)) {
      expect(f.at(c.x, c.y)).toEqual(rgbOf(layerColor(ctx, k, c)));
      expect(f.value(c.x, c.y)).toBeCloseTo(layerVal(ctx, k, c), 9);
    }
    // midway between two neighbours in a row: between their values
    const row = B.rows.find((r) => r.filter((c) => !c.out).length > 2)!.filter((c) => !c.out),
      [a, b] = [row[0], row[1]],
      v = f.value((a.x + b.x) / 2, a.y),
      va = layerVal(ctx, k, a),
      vb = layerVal(ctx, k, b);
    expect(v).toBeGreaterThanOrEqual(Math.min(va, vb) - 1e-9);
    expect(v).toBeLessThanOrEqual(Math.max(va, vb) + 1e-9);
  });
  it('this-facade scale spans the facade min to max', () => {
    for (const k of LAYER_KEYS) {
      const f = layerField(ctx, k, 'facade')!,
        vs = cells.map((c) => layerVal(ctx, k, c));
      expect(f.lo).toBeCloseTo(Math.min(...vs), 9);
      expect(f.hi).toBeCloseTo(Math.max(...vs), 9);
      if (k !== 'pressure' && f.hi - f.lo > 1e-6) {
        const lo = cells[vs.indexOf(f.lo)];
        expect(f.at(lo.x, lo.y)).toEqual(rgbOf(LAYERS[k].pal(0)));
      }
    }
  });
  it('worst issue: in-range panels grey, others in their issue hue', () => {
    const f = layerField(ctx, 'worst')!;
    for (const c of cells) {
      const got = f.at(c.x, c.y)!.join(),
        k = worstOf(ctx, c);
      if (!k) expect(got).toBe(rgbOf(OK_COLOR).join());
      else expect(got).not.toBe(rgbOf(OK_COLOR).join());
    }
  });
});

it('plain, heat, wind and runoff have no layer field', () => {
  const ctx = ctxFor('perf');
  for (const k of ['plain', 'heat', 'wind', 'runoff'] as const) expect(layerField(ctx, k)).toBeNull();
});
