// v2 Ground truth: the step-by-step explanation reproduces the real model exactly.
import { describe, expect, it } from 'vitest';
import { createCtx } from '../../src/core/context';
import { defaultParams } from '../../src/core/data/defaults';
import { FACADE_TYPES } from '../../src/core/data/tables';
import { computeDesign } from '../../src/core/evaluate';
import { newComponent } from '../../src/core/components';
import { groundTruth, groundTruthCsv } from '../../src/core/trace';
import type { DesignParams } from '../../src/core/types';

const gt = (p: Partial<DesignParams>, hour: number | null = null) => {
  const ctx = createCtx({ ...defaultParams(), ...p });
  computeDesign(ctx);
  return groundTruth(ctx, hour);
};

describe('ground truth', () => {
  it.each(FACADE_TYPES)('matches the model for facade type %s', (ftype) => {
    const g = gt({ ftype });
    expect(g.final.filter((f) => !f.match)).toEqual([]);
    expect(g.steps.filter((s) => !s.check).map((s) => s.id)).toEqual([]);
    expect(g.stages.map((s) => s.fn)).toEqual([
      'calcBase',
      'applyGlazing',
      'applyDaylightGrid',
      'applyTypology',
      'structOf + reecon',
      'dgp2 + comfortOf + uhiOf + windField',
    ]);
  });
  it('matches with fins, overhangs, other glazing and components', () => {
    const S = defaultParams();
    const g = gt({
      fin: 1.5,
      finD: 60,
      oh: 80,
      pl: 30,
      glz: 'dle',
      wwr: 55,
      components: [newComponent('louver', S, { depth: 0.4 })],
    });
    expect(g.final.filter((f) => !f.match)).toEqual([]);
    expect(g.stages[1].changed.map((c) => c.key)).toContain('ottv');
  });
  it('explains the hourly model and one hour', () => {
    const g = gt({ hourly: true }, 24 * 172 + 12);
    expect(g.final.filter((f) => !f.match)).toEqual([]);
    expect(g.hourly!.match).toBe(true);
    expect(g.hourly!.months.reduce((s, m) => s + m.occH, 0)).toBe(g.hourly!.occH);
    expect(g.hourly!.hour!.month).toBe(6);
    expect(g.hourly!.hour!.values.find((v) => v.name.startsWith('Cooling load'))).toBeTruthy();
  });
  it('exports CSV with one row per step', () => {
    const g = gt({});
    expect(groundTruthCsv(g).split('\n').length).toBe(g.steps.length + 1);
  });
});

describe('ground truth over the golden scenarios', () => {
  it('matches the model in all 493 physics scenarios', async () => {
    const { applyScenario, freshLoadedCtx, loadGz, physicsFiles } = await import('../golden/helpers');
    const recs = physicsFiles().flatMap((f) => loadGz<import('../golden/scenario').Scenario[]>(f));
    const { ctx, S0 } = freshLoadedCtx();
    const bad: string[] = [];
    for (const rec of recs) {
      applyScenario(ctx, S0, rec);
      computeDesign(ctx);
      const g = groundTruth(ctx);
      for (const f of g.final)
        if (!f.match) bad.push(`${rec.id ?? recs.indexOf(rec)}: ${f.key} ${f.trace} vs ${f.model}`);
    }
    expect(recs.length).toBe(493);
    expect(bad.slice(0, 10)).toEqual([]);
  }, 300_000);
});
