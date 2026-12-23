import { R } from '../../lib/math';
import type { EpwData, EpwHour } from '../types';
import { sunPos } from './sun';

/** Radiation column, 0 for a missing value (9999) or an unreadable cell. */
const rad = (v: string): number => {
  const x = +v;
  return Number.isFinite(x) && x >= 0 && x < 9999 ? x : 0;
};

/**
 * Parse an EnergyPlus weather file. Legacy `parseEPW`; throws on invalid input.
 * Layout: 8 header lines (LOCATION: city, state, country, source, WMO, latitude, longitude, time zone,
 * elevation), then 8,760 hourly rows. Columns used (0-based): 1 month, 2 day, 3 hour, 6 dry-bulb °C, 13 GHI, 14 DNI,
 * 15 DHI (Wh/m²), 18 diffuse illuminance (lux), 20 wind direction (°), 21 wind speed (m/s).
 */
export function parseEPW(tx: string): EpwData {
  const L = tx.split(/\r?\n/),
    h = L[0].split(',');
  if (h[0].trim().toUpperCase() !== 'LOCATION') throw new Error('not an EPW file');
  const lat = +h[6],
    lon = +h[7],
    tz = +h[8],
    cum = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334],
    d: EpwHour[] = [],
    lux: number[] = [];
  let gA = 0,
    sx = 0,
    sy = 0,
    ws = 0,
    wn = 0;
  for (let i = 8; i < L.length; i++) {
    const c = L[i].split(',');
    if (c.length < 22) continue;
    const m = +c[1],
      dd = +c[2],
      hh = +c[3],
      n = cum[m - 1] + dd,
      Bq = (2 * Math.PI * (n - 81)) / 365,
      E = 9.87 * Math.sin(2 * Bq) - 7.53 * Math.cos(Bq) - 1.5 * Math.sin(Bq),
      ts = hh - 0.5 + (lon - 15 * tz) / 15 + E / 60,
      p = sunPos(lat, n, ts),
      r: EpwHour = {
        m,
        h: hh,
        // EnergyPlus missing-value codes: radiation 9999, dry-bulb 99.9 (then the previous hour is kept)
        ghi: rad(c[13]),
        dni: rad(c[14]),
        dhi: rad(c[15]),
        wd: +c[20],
        ws: +c[21],
        ta: +c[6] >= 99.9 ? (d.length ? d[d.length - 1].ta : 27) : +c[6],
        al: p.al,
        az: p.az,
      };
    d.push(r);
    gA += r.ghi;
    if (r.ws < 90 && r.wd <= 360) {
      sx += r.ws * Math.sin(r.wd * R);
      sy += r.ws * Math.cos(r.wd * R);
      ws += r.ws;
      wn++;
    }
    if (hh >= 9 && hh <= 18) {
      const il = +c[18];
      lux.push(il > 0 && il < 999990 ? il : r.dhi * 110);
    }
  }
  if (d.length < 8000) throw new Error('only ' + d.length + ' hourly rows');
  lux.sort((a, b) => a - b);
  return {
    name: (h[1] || '').trim() + (h[3] ? ', ' + h[3].trim() : ''),
    lat,
    lon,
    tz,
    d,
    ghiA: gA / 1000,
    wdp: (Math.round(((Math.atan2(sx, sy) / R + 360) % 360) / 5) * 5) % 360,
    wsm: wn ? ws / wn : 3,
    E50: lux[Math.floor(lux.length / 2)] || 20000,
  };
}
