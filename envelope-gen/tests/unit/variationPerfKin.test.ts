// v5 phase 2: perforated and kinetic variation.
import { describe, expect, it } from 'vitest';
import { createCtx } from '../../src/core/context';
import { defaultParams, switchFacadeType } from '../../src/core/data/defaults';
import type { FacadeType } from '../../src/core/data/tables';
import { computeDesign } from '../../src/core/evaluate';
import { mulberry32 } from '../../src/lib/math';
import type { Build, DesignParams } from '../../src/core/types';
import { hotness } from '../../src/core/variation/kin';
import { sunPos } from '../../src/core/climate/sun';

const ctxOf = (type: FacadeType, p: Partial<DesignParams> = {}) => {
  const S = { ...defaultParams(), h: 24 } as DesignParams;
  switchFacadeType(S, type);
  Object.assign(S, p);
  const ctx = createCtx(S, mulberry32(3));
  computeDesign(ctx);
  return ctx;
};
const zoneOpen = (B: Build, H: number, top: boolean) => {
  const c = B.cells.filter((q) => !q.out && (top ? q.y < H / 4 : q.y > (3 * H) / 4));
  return c.reduce((a, q) => a + q.o, 0) / c.length;
};
const shade = { c1h: 12, c1d: 8, c1w: 40, c1x: 0, az: 270 } as Partial<DesignParams>;

describe('perforated variation', () => {
  it('opens the shaded lower zones and closes the exposed upper ones', () => {
    const flat = ctxOf('perf', { ...shade, vx: {}, gstr: 0, sz: 0, cl: 0 }),
      resp = ctxOf('perf', { ...shade, vx: { mass: 100 }, gstr: 0, sz: 0, cl: 0 });
    const H = 24;
    expect(zoneOpen(resp.B!, H, false) - zoneOpen(resp.B!, H, true)).toBeGreaterThan(
      zoneOpen(flat.B!, H, false) - zoneOpen(flat.B!, H, true) + 0.02,
    );
  });

  it('the minimum ligament and the safety cap limit the openings', () => {
    const lig = ctxOf('perf', { vx: { pfLig: 30 }, open: 80 });
    expect(Math.max(...lig.B!.cells.filter((q) => !q.out).map((q) => q.o))).toBeLessThanOrEqual(0.49 + 0.02);
    const loose = ctxOf('perf', { vx: { vDes: 55 }, open: 75, thick: 1.5 }),
      safe = ctxOf('perf', { vx: { vDes: 55, pfSafe: true }, open: 75, thick: 1.5 });
    expect(safe.M!.firm!.sf).toBeGreaterThan(loose.M!.firm!.sf);
  });

  it('aligns pattern rows to the floors', () => {
    const c = ctxOf('perf', { vx: { pfRhythm: 100 }, mod: 0.7, h: 24 });
    expect(c.B!.r % Math.round(24 / 3.2)).toBe(0);
  });

  it('a second motif and multi-zone gradients change the pattern', () => {
    const a = ctxOf('perf', { vx: {} }),
      b = ctxOf('perf', { vx: { pfBlend: 60, pfMotifB: 'vslot' } }),
      z = ctxOf('perf', { vx: { pfZones: 3 }, gdir: 'top', gstr: 80 });
    expect(b.B!.sh.map((p) => p.length).join()).not.toBe(a.B!.sh.map((p) => p.length).join());
    expect(z.B!.oavg).not.toBeCloseTo(a.B!.oavg, 4);
    expect(a.M!.vxRows!.length).toBeGreaterThan(0);
  });
});

describe('kinetic variation', () => {
  it('control zones give different angles to shaded and exposed floors', () => {
    const c = ctxOf('kin', { ...shade, kadapt: true, kmode: 'global', vx: { knZones: 4, smooth: 0 } });
    const th = c.B!.cells.filter((q) => !q.out).map((q) => q.theta!);
    expect(new Set(th.map((t) => Math.round(t))).size).toBeGreaterThan(1);
    expect(c.M!.vxRows!.find((r) => /Independent control zones/.test(r[0]))![1]).toBe(4);
  });

  it('strong wind flattens the blades and lowers shading', () => {
    const calm = ctxOf('kin', { vx: { knFlat: 40 }, ws: 6 }),
      gusty = ctxOf('kin', { vx: { knFlat: 6 }, ws: 6 });
    expect(gusty.M!.vxRows!.find((r) => /flattened/.test(r[0]))![1]).toBeGreaterThan(10);
    expect(gusty.M!.block).toBeLessThan(calm.M!.block);
  });

  it('a seasonal profile opens fixed louvers in the cool season', () => {
    const fixed = ctxOf('kin', { kadapt: false, kang: 20, vx: {} }),
      season = ctxOf('kin', { kadapt: false, kang: 20, vx: { knSeason: 100 } });
    expect(season.M!.block).toBeLessThan(fixed.M!.block);
  });

  it('the hourly model uses the zone angles and the wind flattening too', () => {
    const calm = ctxOf('kin', { hourly: true, vx: { knFlat: 40 }, ws: 6 }),
      gusty = ctxOf('kin', { hourly: true, vx: { knFlat: 6 }, ws: 6 }),
      legacy = ctxOf('kin', { hourly: true, ws: 6 });
    expect(calm.M!.hourly).toBe(true);
    // gusty: blades flattened part of the time, more sun through, more cooling
    expect(gusty.M!.ec).toBeGreaterThan(calm.M!.ec);
    // without the variation the hourly result is unchanged
    expect(ctxOf('kin', { hourly: true, ws: 6, vx: {} }).M!.ec).toBeCloseTo(legacy.M!.ec, 9);
  });

  it('hotness follows the seasons outside and inside the tropics', () => {
    expect(hotness(51.5, sunPos(51.5, 172, 12))).toBeGreaterThan(0.9);
    expect(hotness(51.5, sunPos(51.5, 355, 12))).toBeLessThan(0.1);
    expect(hotness(-6.2, sunPos(-6.2, 330, 12))).toBeGreaterThan(hotness(-6.2, sunPos(-6.2, 172, 12)));
  });
});
