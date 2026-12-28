// v5 phase 6: compare, savings and exports with variation.
import { describe, expect, it } from 'vitest';
import { createCtx } from '../../src/core/context';
import { defaultParams, switchFacadeType } from '../../src/core/data/defaults';
import type { FacadeType } from '../../src/core/data/tables';
import { computeDesign } from '../../src/core/evaluate';
import { csvStr, dxfStr, jsonStr } from '../../src/core/export/formats';
import { mulberry32 } from '../../src/lib/math';
import type { DesignParams } from '../../src/core/types';
import { compareVariation } from '../../src/core/variation/optimize';
import { savingsOf } from '../../src/features/report/savings';

const make = (type: FacadeType, p: Partial<DesignParams> = {}) => {
  const S = { ...defaultParams(), h: 24 } as DesignParams;
  switchFacadeType(S, type);
  Object.assign(S, p);
  const ctx = createCtx(S, mulberry32(11));
  computeDesign(ctx);
  return ctx;
};
const IN = { tariff: 0.12, currency: 'USD' as const, escalation: 0, life: 20, disc: 6, fx: 16000 };

describe('variation across features', () => {
  it('compares against the baseline and a complementary type', () => {
    const ctx = make('origami', { vx: { mass: 80 } });
    const rows = compareVariation(ctx, 'eggcrate', (S) => createCtx(S, mulberry32(1)));
    expect(rows.map((r) => r.label)).toEqual([
      'Baseline (no variation)',
      'This design (variation)',
      'Other type, optimised',
    ]);
    expect(rows[0].sf).toBeNull();
    expect(rows[1].sf).not.toBeNull();
    expect(rows[2].type).toBe('eggcrate');
  });

  it('savings count irrigation water only when variation is on', () => {
    const off = make('green'),
      on = make('green', { vx: { waterP: 3 } });
    const a = savingsOf(off.S, off.M!, IN),
      b = savingsOf(on.S, on.M!, IN);
    expect(a.rows.some((r) => r.key === 'water')).toBe(false);
    expect(b.rows.find((r) => r.key === 'water')!.facade).toBeGreaterThan(0);
    expect(b.yearly).toBeLessThan(a.yearly);
  });

  it('savings of BIPV include the PV generation with variation on', () => {
    const off = make('bipv'),
      on = make('bipv', { vx: {} });
    expect(savingsOf(on.S, on.M!, IN).yearly).toBeGreaterThan(savingsOf(off.S, off.M!, IN).yearly);
  });

  it('exports the zone table in JSON, CSV and DXF', () => {
    const ctx = make('eggcrate', { vx: { mass: 60 } });
    const j = JSON.parse(jsonStr(ctx));
    expect(j.zones).toHaveLength(8);
    expect(j.zones[0]).toMatchObject({ zone: 1, y0_mm: 0 });
    expect(j.zones[0].egDepth).toBeGreaterThan(0);
    expect(csvStr(ctx)).toContain('ZONES (variation');
    expect(dxfStr(ctx)).toContain('\nZONES\n');
    const legacy = make('eggcrate');
    expect(JSON.parse(jsonStr(legacy)).zones).toBeUndefined();
    expect(dxfStr(legacy)).not.toContain('\nZONES\n');
  });
});
