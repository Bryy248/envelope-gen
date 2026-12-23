// v3 §6.2: the EPW parser follows the official layout and skips EnergyPlus missing-value codes.
import { describe, expect, it } from 'vitest';
import { parseEPW } from '../../src/core/climate/epw';
import { ALL_CITIES, cityIndex, EXTRA_CITIES } from '../../src/core/data/cities';
import { CITIES } from '../../src/core/data/tables';
import { nearest } from '../../src/core/climate/irradiance';

function epw(row: (m: number, d: number, h: number) => (string | number)[]): string {
  const head = [
    'LOCATION,Jakarta Soekarno-Hatta Intl AP,JK,IDN,SRC-TMYx,967490,-6.125,106.656,7.0,10.0',
    'DESIGN CONDITIONS,0',
    'TYPICAL/EXTREME PERIODS,0',
    'GROUND TEMPERATURES,0',
    'HOLIDAYS/DAYLIGHT SAVINGS,No,0,0,0',
    'COMMENTS 1,test',
    'COMMENTS 2,test',
    'DATA PERIODS,1,1,Data,Sunday, 1/ 1,12/31',
  ];
  const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31],
    rows: string[] = [];
  days.forEach((n, mi) => {
    for (let d = 1; d <= n; d++) for (let h = 1; h <= 24; h++) rows.push(row(mi + 1, d, h).join(','));
  });
  return [...head, ...rows].join('\r\n');
}
// 35 columns like the official format; values put at their documented positions
const line = (m: number, d: number, h: number, ghi: number | string, ta: number | string = 28) => {
  const c: (string | number)[] = Array(35).fill(0);
  c[0] = 2020;
  c[1] = m;
  c[2] = d;
  c[3] = h;
  c[4] = 60;
  c[5] = 'A7A7';
  c[6] = ta;
  c[13] = ghi;
  c[14] = 0;
  c[15] = ghi === 9999 ? 9999 : Number(ghi) / 2;
  c[18] = 20000;
  c[20] = 270;
  c[21] = 3;
  return c;
};

describe('EPW parser', () => {
  it('reads the header and the documented columns', () => {
    const e = parseEPW(epw((m, d, h) => line(m, d, h, h >= 7 && h <= 17 ? 500 : 0)));
    expect(e.d).toHaveLength(8760);
    expect([e.lat, e.lon, e.tz]).toEqual([-6.125, 106.656, 7]);
    expect(e.name).toBe('Jakarta Soekarno-Hatta Intl AP, IDN');
    expect(e.ghiA).toBeCloseTo((365 * 11 * 500) / 1000, 6);
    expect(e.wdp).toBe(270);
    expect(e.wsm).toBeCloseTo(3, 9);
    expect(e.d[12]).toMatchObject({ m: 1, h: 13, ghi: 500, dhi: 250, ta: 28 });
  });

  it('treats 9999 radiation and 99.9 dry-bulb as missing', () => {
    const e = parseEPW(
      epw((m, d, h) =>
        line(m, d, h, m === 1 && d === 1 ? 9999 : h === 12 ? 1000 : 0, m === 1 && d === 1 && h === 2 ? 99.9 : 28),
      ),
    );
    expect(e.d[0].ghi).toBe(0);
    expect(e.d[1].ta).toBe(28);
    expect(e.ghiA).toBeCloseTo((364 * 1000) / 1000, 6);
  });

  it('rejects files that are not EPW or too short', () => {
    expect(() => parseEPW('hello,world')).toThrow('not an EPW file');
    expect(() =>
      parseEPW(
        epw((m, d, h) => line(m, d, h, 0))
          .split('\r\n')
          .slice(0, 2000)
          .join('\n'),
      ),
    ).toThrow(/hourly rows/);
  });
});

describe('climate stations', () => {
  it('keeps the 28 built-in cities first and adds sourced ones', () => {
    expect(ALL_CITIES.slice(0, 28)).toEqual(CITIES);
    expect(ALL_CITIES.length).toBeGreaterThanOrEqual(80);
    expect(ALL_CITIES.length).toBeLessThanOrEqual(100);
    expect(new Set(ALL_CITIES.map((c) => c[0])).size).toBe(ALL_CITIES.length);
    for (const c of EXTRA_CITIES) {
      expect(Math.abs(c[1])).toBeLessThanOrEqual(70);
      expect(c[3]).toBeGreaterThan(900);
      expect(c[3]).toBeLessThan(2700);
    }
    expect(cityIndex('makassar')).toBeGreaterThanOrEqual(28);
    // a built-in city is still its own nearest station
    expect(nearest({ lat: -6.21, lon: 106.85 })).toMatchObject({ i: 0 });
    expect(ALL_CITIES[nearest({ lat: -5.1, lon: 119.4 }).i][0]).toBe('Makassar');
  });
});
