// v3 §6.1 (prompts 1.1 + 1.2): what the model assumes, how far it is from reference tools, and KPI uncertainty.
// Nothing here is a measured error yet: every range stays null until a real validation study fills it in.
import type { DesignParams } from '../types';
import { massActive } from '../geometry/massing';
import { ASSUMPTIONS } from '../physics/ottv';

export type UMetric = 'ottv' | 'sDA' | 'ASE' | 'load' | 'dgp';

/** ± % per metric and model condition. null = not validated. Fill ONLY from a real study (and cite it in `source`). */
export const UNCERTAINTY: Record<
  UMetric,
  { lumped: number | null; hourly: number | null; massing: number | null; source: string | null }
> = {
  ottv: { lumped: null, hourly: null, massing: null, source: null },
  sDA: { lumped: null, hourly: null, massing: null, source: null },
  ASE: { lumped: null, hourly: null, massing: null, source: null },
  load: { lumped: null, hourly: null, massing: null, source: null },
  dgp: { lumped: null, hourly: null, massing: null, source: null },
};

export interface ModelCondition {
  key: 'lumped' | 'hourly' | 'massing';
  text: string;
}
/** The model conditions that apply to a design (the uncertainty differs per condition). */
export function conditionOf(S: DesignParams): ModelCondition {
  if (massActive(S))
    return { key: 'massing', text: 'Parametric massing is on: self-shading and wind mitigation use simple factors.' };
  if (S.hourly) return { key: 'hourly', text: 'Hourly model: single-zone heat balance over 8,760 hours.' };
  return { key: 'lumped', text: 'Instant model: OTTV per SNI 6389 with annual factors.' };
}

export function uncertaintyOf(m: UMetric, S: DesignParams): { pct: number | null; condition: ModelCondition } {
  const condition = conditionOf(S);
  return { pct: UNCERTAINTY[m][condition.key], condition };
}

/** Main assumptions, taken from the code (calcBase, hourlyRun, comfortOf, windField). */
export const MODEL_NOTES: readonly [topic: string, assumption: string][] = [
  [
    'Thermal model',
    'Single-zone, lumped heat balance for the room behind the facade; no inter-zone exchange, no thermal mass lag in the instant model.',
  ],
  [
    'OTTV',
    'SNI 6389: wall U 2.2 W/m²K × (1 − WWR) × ΔT 15 K + glass U 5.8 W/m²K × WWR × ΔT 5 K + SC × WWR × solar factor. Bare-glazing shading coefficient SC₀ = 0.64.',
  ],
  [
    'Screen',
    'The screen blocks a share of the sun from its open area, motif, depth and angle; fins, overhangs and components combine multiplicatively.',
  ],
  [
    'Cooling energy',
    `Peak load × 1.15, equivalent full-load hours from latitude (1,400–3,200 h), chiller COP ${ASSUMPTIONS.COP}.`,
  ],
  [
    'Daylight',
    'Daylight factor at the window from WWR, screen and albedo, decaying exponentially with depth; sDA counts points reaching the 300 lx threshold.',
  ],
  ['Direct sun', 'ASE scales with the unblocked share of the screen, WWR and the solar factor.'],
  [
    'Glare',
    'Simplified DGP (Wienold) at the design hour with a position index of 1.6; the per-panel glare layer is a heuristic.',
  ],
  [
    'Wind',
    'Analytic pressure coefficient Cp = 0.8 cos θ on the windward side, 0.35 cos θ on the leeward side; wind speed by a 0.25 power law. The CFD preview is a lattice Boltzmann solver for flow patterns.',
  ],
  ['Comfort', 'Fanger PMV/PPD near the window with a simple mean radiant temperature from the inner glass surface.'],
];

/** Error against reference tools; every row "not yet validated" until a study exists. */
export const VALIDATION: readonly {
  metric: UMetric;
  label: string;
  reference: string;
  range: string | null;
  note: string;
}[] = [
  {
    metric: 'ottv',
    label: 'OTTV',
    reference: 'EnergyPlus (envelope heat gain)',
    range: null,
    note: 'Compare annual solar + conduction gains per m² of facade.',
  },
  {
    metric: 'sDA',
    label: 'sDA',
    reference: 'Radiance / Daysim',
    range: null,
    note: 'Climate-based annual simulation of the same room.',
  },
  { metric: 'ASE', label: 'ASE', reference: 'Radiance / Daysim', range: null, note: 'Direct-sun hours above 1000 lx.' },
  {
    metric: 'load',
    label: 'Wind load',
    reference: 'CFD (OpenFOAM) or wind tunnel',
    range: null,
    note: 'Peak facade pressure for the design wind.',
  },
  {
    metric: 'dgp',
    label: 'DGP',
    reference: 'Evalglare (Radiance)',
    range: null,
    note: 'Fisheye render from the same eye position.',
  },
];
