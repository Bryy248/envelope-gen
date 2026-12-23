// v3 §6.3 (prompt 2.5): screening against building-code limits. Only codes whose method matches what the model
// computes are listed; everything else is marked "not assessed" rather than forced into an OTTV limit.
import type { DesignParams, Metrics } from '../types';

export interface CodeItem {
  metric: string;
  value: number | null;
  unit: string;
  limit: string;
  pass: boolean | null;
  note: string;
}
export interface ComplianceReport {
  code: string;
  edition: string;
  pass: boolean;
  items: CodeItem[];
  scope: string;
}

export interface BuildingCode {
  id: string;
  name: string;
  edition: string;
  /** countries (ISO 3166 alpha-2) where it is the default */
  countries: string[];
  check: (S: DesignParams, M: Metrics) => CodeItem[];
}

export const CODES: readonly BuildingCode[] = [
  {
    id: 'sni6389',
    name: 'SNI 6389 · Energy conservation of the building envelope',
    edition: 'SNI 6389:2020',
    countries: ['ID'],
    check: (S, M) => [
      {
        metric: 'OTTV (wall + glazing)',
        value: M.ottv,
        unit: 'W/m²',
        limit: '≤ 35 W/m²',
        pass: M.ottv <= 35,
        note: 'Overall thermal transfer value of this facade orientation.',
      },
      {
        metric: 'RTTV (roof)',
        value: null,
        unit: 'W/m²',
        limit: '≤ 10 W/m²',
        pass: null,
        note: 'Not assessed: the model covers the facade, not the roof.',
      },
      {
        metric: 'Whole-building OTTV',
        value: S.env360 ? M.ottv : null,
        unit: 'W/m²',
        limit: '≤ 35 W/m²',
        pass: S.env360 ? M.ottv <= 35 : null,
        note: S.env360
          ? 'Four sides combined (Whole building 360°).'
          : 'Not assessed: switch Scope to Whole building (360°) to combine all sides.',
      },
    ],
  },
];

/** Default code for a location (Indonesia by its bounding box; everything else falls back to SNI as a reference). */
export function defaultCode(S: Pick<DesignParams, 'lat' | 'lon'>): BuildingCode {
  const inIndonesia = S.lat > -11.5 && S.lat < 6.5 && S.lon > 94.5 && S.lon < 141.5;
  return CODES.find((c) => c.countries.includes(inIndonesia ? 'ID' : '')) ?? CODES[0];
}

export function complianceReport(S: DesignParams, M: Metrics, code: BuildingCode = defaultCode(S)): ComplianceReport {
  const items = code.check(S, M),
    assessed = items.filter((i) => i.pass != null);
  return {
    code: code.name,
    edition: code.edition,
    pass: assessed.length > 0 && assessed.every((i) => i.pass),
    items,
    scope: 'Screening only: this is an early-design check, not an official compliance document.',
  };
}

/** DGP categories (Wienold): imperceptible, perceptible, disturbing, intolerable. */
export function dgpCategory(dgpPercent: number): { label: string; level: 'g' | 'o' | 'r' } {
  const v = dgpPercent / 100;
  if (v < 0.35) return { label: 'imperceptible', level: 'g' };
  if (v < 0.4) return { label: 'perceptible', level: 'o' };
  if (v < 0.45) return { label: 'disturbing', level: 'r' };
  return { label: 'intolerable', level: 'r' };
}
