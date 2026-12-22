import { clamp, R } from '../../lib/math';
import type { SunHour, SunPos } from '../types';

/** Solar position for latitude, day of year and solar time. Legacy `sunPos`. */
export function sunPos(lat: number, doy: number, ts: number): SunPos {
  const d = 23.45 * Math.sin((2 * Math.PI * (284 + doy)) / 365) * R,
    p = lat * R,
    w = ((ts - 12) * Math.PI) / 12,
    sa = Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(w),
    al = Math.asin(clamp(sa, -1, 1));
  const ca = clamp((Math.sin(d) - sa * Math.sin(p)) / (Math.cos(al) * Math.cos(p) || 1e-6), -1, 1);
  let az = Math.acos(ca);
  if (w > 0) az = 2 * Math.PI - az;
  return { al, az };
}

/** Clear-sky irradiance at the design sun. Legacy `designIrr`. */
export function designIrr(SUN: SunPos): { dni: number; dhi: number; ghi: number } {
  const al = SUN.al;
  if (al <= 0) return { dni: 0, dhi: 0, ghi: 0 };
  const dni = 1000 * Math.pow(0.7, Math.pow(1 / Math.max(Math.sin(al), 0.02), 0.678)),
    dhi = 0.12 * dni;
  return { dni, dhi, ghi: dni * Math.sin(al) + dhi };
}

/** 365-day synthetic hourly climate. Legacy `synthHours`. */
export function synthHours(lat: number): Required<SunHour>[] {
  const H: Required<SunHour>[] = [];
  for (let n = 1; n <= 365; n++) {
    const Tm = 26 - (6 * Math.cos(((2 * Math.PI * (n - 200)) / 365) * (lat < 0 ? -1 : 1)) * Math.abs(lat)) / 30;
    for (let h = 0; h < 24; h += 1) {
      const s = sunPos(lat, n, h + 0.5),
        sa = Math.sin(s.al),
        dni = s.al > 0 ? 1000 * Math.pow(0.7, Math.pow(1 / Math.max(sa, 0.02), 0.678)) : 0,
        dhi = 0.12 * dni,
        ghi = dni * sa + dhi,
        ta = Tm - 4 * Math.cos(((h - 15) / 24) * 2 * Math.PI);
      H.push({ al: s.al, az: s.az, dni, dhi, ghi, ta, h });
    }
  }
  return H;
}

// Legacy `_SSC`: cached by lat.toFixed(2) but computed with the exact lat (kept for parity).
const SSC: Record<string, SunHour[]> = {};
/** 12 representative days × daylight hours. Legacy `synthS`. */
export function synthS(lat: number): SunHour[] {
  const k = (+lat).toFixed(2);
  if (SSC[k]) return SSC[k];
  const H: SunHour[] = [];
  for (let m = 0; m < 12; m++) {
    const doy = 15 + ((m * 30.4) | 0);
    for (let h = 0; h < 24; h++) {
      const s = sunPos(lat, doy, h + 0.5);
      if (s.al <= 0.02) continue;
      const sa = Math.sin(s.al),
        dni = 1000 * Math.pow(0.7, Math.pow(1 / sa, 0.678)),
        dhi = 0.12 * dni;
      H.push({ al: s.al, az: s.az, dni, dhi, ghi: dni * sa + dhi });
    }
  }
  return (SSC[k] = H);
}

/** Annual sun samples (12 months × 7 hours) in front of the facade. Legacy `sunSamples` (cached on lat|az). */
let SS: SunPos[] = [];
let SSK = '';
export function sunSamples(lat: number, az: number): SunPos[] {
  const k = lat + '|' + az;
  if (SSK === k) return SS;
  SSK = k;
  SS = [];
  for (let m = 0; m < 12; m++)
    for (let h = 7; h <= 17; h += 1.7) {
      const s = sunPos(lat, 15 + ((m * 30.4) | 0), h);
      if (s.al > 0.02 && Math.cos(s.az - az * R) > 0.02) SS.push(s);
    }
  return SS;
}
