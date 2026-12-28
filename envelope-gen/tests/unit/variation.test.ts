// v5 shared variation engine: neutral defaults reproduce the legacy result, zones follow exposure, smoothing and
// safety factors behave sensibly.
import { describe, expect, it } from 'vitest';
import { createCtx } from '../../src/core/context';
import { defaultParams, switchFacadeType } from '../../src/core/data/defaults';
import { FACADE_TYPES, type FacadeType } from '../../src/core/data/tables';
import { computeDesign } from '../../src/core/evaluate';
import { mulberry32 } from '../../src/lib/math';
import type { DesignParams, Metrics } from '../../src/core/types';
import { fieldAt, roughness, smoothZones } from '../../src/core/variation/smooth';
import { claddingPressure, zoneProfile } from '../../src/core/variation/zones';
import { paramAt } from '../../src/core/variation/typology';

const make = (type: FacadeType, p: Partial<DesignParams> = {}) => {
  const S = { ...defaultParams(), h: 24, ...p } as DesignParams;
  switchFacadeType(S, type);
  Object.assign(S, p);
  return createCtx(S, mulberry32(3));
};
const run = (type: FacadeType, p: Partial<DesignParams> = {}): Metrics => computeDesign(make(type, p));
const KEYS = ['ottv', 'sDA', 'ASE', 'cost', 'net', 'load', 'pv', 'dgp'] as const;

describe('variation engine', () => {
  it.each(FACADE_TYPES)('neutral vx reproduces the legacy result (%s)', (t) => {
    const a = run(t),
      b = run(t, { vx: {} });
    for (const k of KEYS) expect(b[k] ?? 0).toBeCloseTo(a[k] ?? 0, 9);
    expect(a.zones).toBeUndefined();
    expect(b.zones!.length).toBe(8);
    expect(b.firm!.sf).toBeGreaterThan(0);
  });

  it('a tall neighbour shades the lower zones', () => {
    const ctx = make('bipv', { vx: {}, c1h: 12, c1d: 8, c1w: 40, c1x: 0, az: 270, lat: -6.2 });
    const P = zoneProfile(ctx);
    expect(P.zones[0].expo).toBeLessThan(P.zones[7].expo);
    expect(P.zones[0].ctxShade).toBeGreaterThan(0.2);
    expect(P.zones[7].ctxShade).toBeLessThan(0.05);
  });

  it('massing response puts more PV where the sun lands and raises yield', () => {
    const p = { c1h: 12, c1d: 8, c1w: 40, c1x: 0, bvCov: 50 } as Partial<DesignParams>;
    const flat = run('bipv', { ...p, vx: {} }),
      resp = run('bipv', { ...p, vx: { mass: 100, smooth: 0 } });
    const z = resp.zones!;
    expect(z[0].params.bvCov).toBeLessThan(z[7].params.bvCov);
    // the same mean coverage is not guaranteed, but the yield per covered area improves
    expect(resp.pv! / (z.reduce((a, q) => a + q.params.bvCov * q.share, 0) || 1)).toBeGreaterThan(flat.pv! / 50 - 1e-6);
  });

  it('wind pressure grows with height and with the design speed', () => {
    expect(claddingPressure(32, 30)).toBeGreaterThan(claddingPressure(32, 5));
    expect(claddingPressure(40, 20)).toBeGreaterThan(claddingPressure(32, 20));
    const ctx = make('perf', { vx: {} });
    const P = zoneProfile(ctx);
    expect(P.zones[7].p).toBeGreaterThan(P.zones[0].p);
  });

  it('smoothing removes hard steps without overshoot', () => {
    const v = [0, 0, 0, 1, 1, 1];
    expect(roughness(v)).toBe(1);
    const s = smoothZones(v, 100);
    expect(roughness(s)).toBeLessThan(0.6);
    for (let t = 0; t <= 1; t += 0.05) {
      const f = fieldAt(s, t, 100);
      expect(f).toBeGreaterThanOrEqual(-1e-9);
      expect(f).toBeLessThanOrEqual(1 + 1e-9);
    }
    expect(fieldAt(v, 0.1, 0)).toBe(0);
    expect(fieldAt(v, 0.9, 0)).toBe(1);
  });

  it('paramAt follows the zones and is the base value without massing response', () => {
    const ctx = make('eggcrate', { vx: { mass: 0 }, c1h: 12, c1d: 8, c1w: 40 });
    expect(paramAt(ctx, 'egDepth', 1)).toBe(ctx.S.egDepth);
    ctx.S.vx = { mass: 100 };
    expect(paramAt(ctx, 'egDepth', ctx.S.h - 0.5)).toBeLessThan(paramAt(ctx, 'egDepth', 0.5));
  });

  it('deeper egg-crate fins lower the safety factor', () => {
    const a = run('eggcrate', { vx: {}, egDepth: 30 }),
      b = run('eggcrate', { vx: {}, egDepth: 90 });
    expect(b.firm!.sf).toBeLessThan(a.firm!.sf);
  });

  it('adaptive kinetic louvers are governed by actuator fatigue', () => {
    const m = run('kin', { vx: {}, kadapt: true, life: 25 });
    expect(m.firm!.what).toMatch(/fatigue/);
  });
});
