// v4 §2: the design wind follows the chosen source; the legacy year-round rule stays the default.
import { describe, expect, it } from 'vitest';
import { createCtx } from '../../src/core/context';
import { defaultParams } from '../../src/core/data/defaults';
import { computeDesign } from '../../src/core/evaluate';
import { monsoonWind, monthOfDoy, pickWind, windRose } from '../../src/core/climate/windSource';
import type { DesignParams, EpwData, EpwHour } from '../../src/core/types';
import { mulberry32 } from '../../src/lib/math';

const jakarta = (p: Partial<DesignParams> = {}) =>
  ({ ...defaultParams(), lat: -6.21, lon: 106.85, ...p }) as DesignParams;
// synthetic weather file: from 270° in Dec, 90° otherwise; the 13:00 row of Dec 21 from 200°
const epw = (): EpwData => {
  const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31],
    d: EpwHour[] = [];
  days.forEach((n, mi) => {
    for (let day = 1; day <= n; day++)
      for (let h = 1; h <= 24; h++)
        d.push({
          m: mi + 1,
          h,
          ghi: 0,
          dni: 0,
          dhi: 0,
          ta: 28,
          al: 0,
          az: 0,
          wd: mi === 11 ? (day === 21 && h === 13 ? 200 : 270) : 90,
          ws: mi === 11 ? 4 : 2,
        });
  });
  return { name: 'Test', lat: -6.21, lon: 106.85, tz: 7, d, ghiA: 1700, wdp: 90, wsm: 2.2, E50: 20000 };
};

describe('wind source', () => {
  it('keeps the legacy year-round wind when no source is set', () => {
    const ctx = createCtx(jakarta(), mulberry32(1));
    computeDesign(ctx);
    expect([ctx.S.wd, ctx.S.ws]).toEqual([120, 3]);
  });

  it('uses the typical monsoon of the design month without a weather file', () => {
    expect(monsoonWind(-6.21, 106.85, 12)!.wd).toBe(295);
    expect(monsoonWind(-6.21, 106.85, 7)!.wd).toBe(120);
    expect(monsoonWind(3.59, 98.67, 1)!.wd).toBe(45);
    expect(monsoonWind(51.5, -0.12, 1)).toBeNull();
    // mon 3 = Dec 21
    const ctx = createCtx(jakarta({ wsrc: 'month', mon: 3 }), mulberry32(1));
    computeDesign(ctx);
    expect(ctx.S.wd).toBe(295);
    expect(pickWind(ctx.S).estimate).toBe(true);
    expect(pickWind(ctx.S).label).toMatch(/Typical monsoon for Dec/);
    // London has no monthly pattern: falls back to the year-round rule and says so
    expect(pickWind(jakarta({ lat: 51.5, lon: -0.12, wsrc: 'month' })).label).toMatch(/No monthly pattern/);
  });

  it('reads the month and the hour from a weather file', () => {
    const e = epw();
    expect(windRose(e, 12).share[12]).toBeGreaterThan(0.9);
    const m = pickWind(jakarta({ epw: e, wsrc: 'month', mon: 3 }));
    expect([m.wd, m.ws, m.estimate]).toEqual([270, 4, false]);
    const h = pickWind(jakarta({ epw: e, wsrc: 'hour', mon: 3, hr: 13 }));
    expect([h.wd, h.ws]).toEqual([200, 4]);
    expect(h.label).toMatch(/21 Dec 13:00/);
    // the hour without a weather file falls back to the month
    expect(pickWind(jakarta({ wsrc: 'hour', mon: 3 })).wd).toBe(295);
    expect(monthOfDoy(355)).toBe(12);
  });
});
