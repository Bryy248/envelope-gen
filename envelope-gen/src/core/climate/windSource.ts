// v4 §2: where the design wind comes from. 'year' is the legacy prevailing wind (EPW annual or latitude rule, golden);
// 'month' follows the design month (EPW wind rose of that month, else the typical monsoon of the region); 'hour' reads
// the EPW row of the design hour. The solver, the studio and the physics all read S.wd / S.ws after this is applied.
import { DESIGN_DAYS } from '../data/tables';
import type { DesignParams, EpwData } from '../types';
import { autoWind } from './irradiance';

export type WindSource = 'year' | 'month' | 'hour';
export interface WindPick {
  wd: number;
  ws: number;
  source: WindSource;
  /** a typical pattern rather than measured or weather-file data */
  estimate: boolean;
  /** one line for the Wind panel and the studio title */
  label: string;
}

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const CUM = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 365];

/** Day of year of the design date. */
export const designDoy = (S: Pick<DesignParams, 'mon'> & { doy?: number }): number => S.doy ?? DESIGN_DAYS[S.mon][1];
/** "23 Dec" for a day of year. */
export const doyLabel = (doy: number): string => {
  const m = monthOfDoy(doy);
  return `${doy - CUM[m - 1]} ${MONTHS[m - 1]}`;
};
/** Month 1–12 of a day of year. */
export const monthOfDoy = (doy: number): number => {
  let m = 1;
  while (m < 12 && doy > CUM[m]) m++;
  return m;
};

/** 16-sector wind rose of one month (1–12) or the whole year (0): share of hours and mean speed per sector. */
export function windRose(epw: EpwData, month = 0): { share: number[]; speed: number[]; n: number } {
  const cnt = new Array<number>(16).fill(0),
    sp = new Array<number>(16).fill(0);
  let n = 0;
  for (const r of epw.d) {
    if (month && r.m !== month) continue;
    if (!(r.ws >= 0.3 && r.ws < 90 && r.wd <= 360)) continue;
    const i = Math.round(r.wd / 22.5) % 16;
    cnt[i]++;
    sp[i] += r.ws;
    n++;
  }
  return { share: cnt.map((c) => (n ? c / n : 0)), speed: sp.map((s, i) => (cnt[i] ? s / cnt[i] : 0)), n };
}

/**
 * Typical monsoon wind for the Maritime Continent and mainland South-East Asia (after AeroBIM `cityWeather`):
 * south of 2° S the west monsoon (Nov–Mar) blows from about 295° and the east monsoon (May–Sep) from about 120°;
 * north of 2° N the north-east monsoon (Nov–Mar) from about 45° and the south-west monsoon (May–Sep) from about 225°;
 * near the equator the winds are weak and veer (280° / 150°). Outside this region there is no monthly pattern.
 */
export function monsoonWind(lat: number, lon: number, month: number): { wd: number; ws: number; zone: string } | null {
  if (!(lon >= 92 && lon <= 142 && lat >= -12 && lat <= 25)) return null;
  const wet = month >= 11 || month <= 3,
    dry = month >= 5 && month <= 9,
    zone = lat < -2 ? 'S' : lat > 2 ? 'N' : 'E';
  const wd =
    zone === 'S'
      ? wet
        ? 295
        : dry
          ? 120
          : 200
      : zone === 'N'
        ? wet
          ? 45
          : dry
            ? 225
            : 135
        : wet
          ? 280
          : dry
            ? 150
            : 210;
  const ws = autoWind(lat).ws * (zone === 'E' ? 0.75 : wet || dry ? 1.1 : 0.85);
  return { wd, ws: Math.round(ws * 10) / 10, zone };
}

const yearPick = (S: DesignParams): WindPick =>
  S.epw
    ? {
        wd: S.epw.wdp,
        ws: S.epw.wsm,
        source: 'year',
        estimate: false,
        label: `Prevailing over the year from the weather file: from ${S.epw.wdp}° at ${S.epw.wsm.toFixed(1)} m/s`,
      }
    : {
        ...autoWind(S.lat),
        source: 'year',
        estimate: true,
        label: `Prevailing over the year from latitude (estimate): from ${autoWind(S.lat).wd}° at ${autoWind(S.lat).ws} m/s`,
      };

function monthPick(S: DesignParams): WindPick {
  const m = monthOfDoy(designDoy(S)),
    mn = MONTHS[m - 1];
  if (S.epw) {
    const r = windRose(S.epw, m);
    if (r.n) {
      let k = 0;
      for (let i = 1; i < 16; i++) if (r.share[i] > r.share[k]) k = i;
      const wd = Math.round(k * 22.5) % 360,
        ws = Math.round(r.speed[k] * 10) / 10;
      return {
        wd,
        ws,
        source: 'month',
        estimate: false,
        label: `Weather file, ${mn}: most often from ${wd}° (${Math.round(r.share[k] * 100)} % of hours) at ${ws} m/s`,
      };
    }
  }
  const w = monsoonWind(S.lat, S.lon, m);
  if (w)
    return {
      wd: w.wd,
      ws: w.ws,
      source: 'month',
      estimate: true,
      label: `Typical monsoon for ${mn} (estimate, not station data): from ${w.wd}° at ${w.ws} m/s`,
    };
  const y = yearPick(S);
  return {
    ...y,
    source: 'month',
    label: `No monthly pattern for this region without a weather file; ${y.label.charAt(0).toLowerCase()}${y.label.slice(1)}`,
  };
}

function hourPick(S: DesignParams): WindPick {
  if (S.epw && S.epw.d.length >= 8760) {
    const doy = designDoy(S),
      h = Math.min(24, Math.max(1, Math.round(S.hr))),
      r = S.epw.d[(doy - 1) * 24 + h - 1];
    if (r && r.ws < 90 && r.wd <= 360) {
      const d = doy - CUM[r.m - 1];
      return {
        wd: Math.round(r.wd),
        ws: Math.round(r.ws * 10) / 10,
        source: 'hour',
        estimate: false,
        label: `Weather file, ${d} ${MONTHS[r.m - 1]} ${String(h).padStart(2, '0')}:00: from ${Math.round(r.wd)}° at ${r.ws.toFixed(1)} m/s`,
      };
    }
  }
  const m = monthPick(S);
  return {
    ...m,
    source: 'hour',
    label: `The design hour needs a weather file (.epw); using the month instead. ${m.label}`,
  };
}

/** The wind the design uses when Auto is on. */
export function pickWind(S: DesignParams): WindPick {
  const src = S.wsrc ?? 'year';
  return src === 'month' ? monthPick(S) : src === 'hour' ? hourPick(S) : yearPick(S);
}
