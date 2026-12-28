// v5 phase 4: double-skin facade and green wall variation.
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
  return createCtx(S, mulberry32(7));
};
const run = (type: FacadeType, p: Partial<DesignParams> = {}): Metrics => computeDesign(make(type, p));
const row = (m: Metrics, re: RegExp) => m.fx!.rows.find((r) => re.test(r[0]))?.[1];

describe('double-skin variation', () => {
  it('fire-stops shorten the stack and vent less heat', () => {
    const open = run('dsf', { dsfVent: 'multi', vx: {} }),
      stops = run('dsf', { dsfVent: 'multi', vx: { dsfFire: 3.5 } });
    expect(row(stops, /DSF stack airflow/)!).toBeLessThan(row(open, /DSF stack airflow/)!);
    expect(stops.ottv).toBeGreaterThan(open.ottv);
    expect(row(open, /without fire-stops/)).toBe(1);
  });

  it('a closed buffer season trades venting for insulation, and slats change shading', () => {
    const vented = run('dsf', { vx: {} }),
      closed = run('dsf', { vx: { dsfSeason: 0 } });
    expect(row(closed, /Solar heat vented/)!).toBe(0);
    expect(closed.ottv).not.toBeCloseTo(vented.ottv, 6);
    const flat = run('dsf', { dsfBlind: 80, vx: { dsfSlat: 0 } }),
      shut = run('dsf', { dsfBlind: 80, vx: { dsfSlat: 85 } });
    expect(shut.ottv).toBeLessThan(flat.ottv);
    expect(shut.sDA).toBeLessThanOrEqual(flat.sDA);
  });

  it('cavity widens on tapered floors with massing response', () => {
    const m = run('dsf', { taper: 40, vx: { mass: 100, smooth: 0 } });
    const w = m.zones!.map((z) => z.params.dsfW);
    expect(Math.max(...w) - Math.min(...w)).toBeGreaterThan(5);
  });
});

describe('green wall variation', () => {
  it('reports irrigation water from the climate and its cost', () => {
    const m = run('green', { vx: { waterP: 2 } });
    expect(row(m, /Irrigation water per year/)!).toBeGreaterThan(0);
    expect(row(m, /Irrigation water cost/)!).toBeCloseTo(row(m, /Irrigation water per year/)! * 2, 6);
  });

  it('climbers make a modular wall lighter and cheaper; deciduous plants shade less', () => {
    const base = run('green', { grSys: 'mod', vx: {} }),
      mix = run('green', { grSys: 'mod', vx: { grMix: 60 } }),
      dec = run('green', { grSys: 'mod', vx: { grDecid: 100 } });
    expect(mix.cost).toBeLessThan(base.cost);
    expect(mix.fx!.kg).toBeLessThan(base.fx!.kg);
    expect(dec.ottv).toBeGreaterThan(base.ottv);
  });

  it('the type optimiser picks a planting system first', () => {
    const ctx = make('green', { vx: { grWaterW: 50 } });
    computeDesign(ctx);
    expect(runOptimizeVx(ctx)).toMatch(/compared 3 planting systems/);
  });
});
