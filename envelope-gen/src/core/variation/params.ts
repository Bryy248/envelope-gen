// v5 (spec v5, roadmap "Kustomisasi Panel Fasad"): per-type variation parameters. They live in the optional `S.vx`;
// a design without `vx` is computed exactly as before. Every default is neutral (no change until moved).
import type { FacadeType, MotifKey } from '../data/tables';
import type { DesignParams } from '../types';

export interface VxParams {
  // shared engine
  /** vertical zones; 0 = one per floor (max 8) */
  zones: number;
  /** % of the type's main parameter that follows the zone's sun exposure */
  mass: number;
  /** transition smoothing between zones, % (0 = hard steps) */
  smooth: number;
  /** target safety factor */
  sfT: number;
  /** structural design wind speed, m/s (3-s gust at 10 m) */
  vDes: number;
  /** building use: sets the indoor noise target and tags library presets */
  use: 'office' | 'residential' | 'school' | 'retail' | 'hospital';
  /** outdoor noise level at the facade, dB(A); 0 = no acoustic check */
  noise: number;
  // perforated
  pfZones: number;
  pfOrient: boolean;
  pfBlend: number;
  pfMotifB: MotifKey;
  pfLig: number;
  pfDgpW: number;
  pfRhythm: number;
  /** cap openings per zone so the plate keeps the target safety factor */
  pfSafe: boolean;
  // kinetic
  knSeason: number;
  knFlat: number;
  knZones: number;
  knActW: number;
  knEase: number;
  // double-skin
  dsfSeason: number;
  dsfFire: number;
  dsfSlat: number;
  dsfStackW: number;
  dsfAcoW: number;
  dsfWmin: number;
  dsfWmax: number;
  // BIPV
  bvRow: number;
  bvYieldW: number;
  bvTc: number;
  bvVlt: number;
  bvMis: number;
  bvLook: 'std' | 'black' | 'bicolor';
  // origami
  orFmax: number;
  orDof: number;
  orFatW: number;
  orPv: number;
  orBalT: number;
  orBalB: number;
  orBalL: number;
  orBalR: number;
  orSched: number;
  // green wall
  grMix: number;
  grWaterW: number;
  grDecid: number;
  grMaintW: number;
  grRain: number;
  waterP: number;
  /** maintenance cost, $/m²·yr; 0 = the model's own estimate */
  grMaintC: number;
  // egg-crate
  egN: number;
  egE: number;
  egS: number;
  egW: number;
  egBounce: number;
  egAesP: number;
  egBrW: number;
  // ETFE
  etSched: number;
  etBlow: number;
  etRed: number;
  etYears: number;
  etViewW: number;
  etAcoW: number;
  etSpan: number;
  etFritG: number;
}

export type VxKey = keyof VxParams;
export type VxNumKey = { [K in VxKey]: VxParams[K] extends number ? K : never }[VxKey];

export const VX_DEFAULTS: VxParams = {
  zones: 0,
  mass: 0,
  smooth: 60,
  sfT: 1.65,
  vDes: 32,
  use: 'office',
  noise: 0,
  pfZones: 1,
  pfOrient: false,
  pfBlend: 0,
  pfMotifB: 'hex',
  pfLig: 5,
  pfDgpW: 0,
  pfRhythm: 0,
  pfSafe: false,
  knSeason: 0,
  knFlat: 40,
  knZones: 1,
  knActW: 0,
  knEase: 0,
  dsfSeason: 100,
  dsfFire: 0,
  dsfSlat: 45,
  dsfStackW: 0,
  dsfAcoW: 0,
  dsfWmin: 30,
  dsfWmax: 120,
  bvRow: 0,
  bvYieldW: 0,
  bvTc: 0.4,
  bvVlt: 22,
  bvMis: 2,
  bvLook: 'std',
  orFmax: 8,
  orDof: 0,
  orFatW: 0,
  orPv: 0,
  orBalT: 50,
  orBalB: 50,
  orBalL: 50,
  orBalR: 50,
  orSched: 0,
  grMix: 0,
  grWaterW: 0,
  grDecid: 0,
  grMaintW: 0,
  grRain: 0,
  waterP: 1.4,
  grMaintC: 0,
  egN: 0,
  egE: 0,
  egS: 0,
  egW: 0,
  egBounce: 0,
  egAesP: 0,
  egBrW: 0,
  etSched: 0,
  etBlow: 150,
  etRed: 1,
  etYears: 0,
  etViewW: 0,
  etAcoW: 0,
  etSpan: 0,
  etFritG: 0,
};

/** Variation parameters with defaults filled in, or null for a legacy design. */
export const vxOf = (S: Pick<DesignParams, 'vx'>): VxParams | null => (S.vx ? { ...VX_DEFAULTS, ...S.vx } : null);

export interface VxDef {
  k: VxNumKey;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  /** shown in the optimiser-weight block rather than the design block */
  weight?: boolean;
  note?: string;
}

const d = (
  k: VxNumKey,
  label: string,
  min: number,
  max: number,
  step: number,
  unit: string,
  o: Partial<VxDef> = {},
) => ({
  k,
  label,
  min,
  max,
  step,
  unit,
  ...o,
});

export const VX_SHARED: VxDef[] = [
  d('zones', 'Zones (0 = one per floor, max 8)', 0, 8, 1, ''),
  d('mass', 'Massing response', 0, 100, 5, ' %', {
    note: 'How strongly each zone follows its own sun exposure (self-shading by massing and neighbours).',
  }),
  d('smooth', 'Transition smoothing between zones', 0, 100, 5, ' %'),
  d('sfT', 'Target safety factor', 1, 3, 0.1, ''),
  d('vDes', 'Structural design wind speed', 20, 60, 1, ' m/s'),
  d('noise', 'Outdoor noise at the facade (0 = no check)', 0, 85, 1, ' dB(A)'),
];

/** Type-specific sliders (design block first, optimiser weights flagged). */
export const VX_TYPE: Record<FacadeType, VxDef[]> = {
  perf: [
    d('pfZones', 'Gradient zones', 1, 4, 1, ''),
    d('pfBlend', 'Motif B share', 0, 100, 5, ' %'),
    d('pfLig', 'Minimum ligament (structural margin)', 5, 30, 1, ' %'),
    d('pfRhythm', 'Align pattern rows to floors', 0, 100, 5, ' %'),
    d('pfDgpW', 'Glare (DGP) weight', 0, 100, 5, ' %', { weight: true }),
  ],
  kin: [
    d('knSeason', 'Seasonal profile blend (hot ↔ cool season)', 0, 100, 5, ' %'),
    d('knFlat', 'Auto-flatten above wind speed', 5, 40, 1, ' m/s'),
    d('knZones', 'Independent control zones', 1, 8, 1, ''),
    d('knEase', 'Motion easing (animation)', 0, 100, 5, ' %'),
    d('knActW', 'Actuator energy weight', 0, 100, 5, ' %', { weight: true }),
  ],
  dsf: [
    d('dsfSeason', 'Vented share of the year (rest closed buffer)', 0, 100, 5, ' %'),
    d('dsfFire', 'Fire-stop interval (0 = none)', 0, 12, 0.5, ' m'),
    d('dsfSlat', 'Blind slat angle', -90, 90, 5, '°'),
    d('dsfWmin', 'Cavity search range, min', 30, 120, 5, ' cm', { weight: true }),
    d('dsfWmax', 'Cavity search range, max', 30, 120, 5, ' cm', { weight: true }),
    d('dsfStackW', 'Stack airflow weight', 0, 100, 5, ' %', { weight: true }),
    d('dsfAcoW', 'Acoustic weight', 0, 100, 5, ' %', { weight: true }),
  ],
  bipv: [
    d('bvRow', 'Sawtooth row spacing (0 = simple model)', 0, 200, 5, ' cm'),
    d('bvTc', 'Temperature derating', 0, 1, 0.05, ' %/°C'),
    d('bvVlt', 'Thin-film transparency (VLT)', 5, 40, 1, ' %'),
    d('bvMis', 'String / inverter mismatch loss', 0, 20, 0.5, ' %'),
    d('bvYieldW', 'Energy yield vs shading weight', 0, 100, 5, ' %', { weight: true }),
  ],
  origami: [
    d('orFmax', 'Max folds per module (zones)', 4, 12, 1, ''),
    d('orDof', 'Kinematics: single ↔ multi DOF', 0, 100, 5, ' %'),
    d('orSched', 'Seasonal adaptive schedule', 0, 100, 5, ' %'),
    d('orPv', 'PV on facets ("solar origami")', 0, 100, 5, ' %'),
    d('orBalT', 'Blocking bias, top facets', 0, 100, 5, ' %'),
    d('orBalB', 'Blocking bias, bottom facets', 0, 100, 5, ' %'),
    d('orBalL', 'Blocking bias, left facets', 0, 100, 5, ' %'),
    d('orBalR', 'Blocking bias, right facets', 0, 100, 5, ' %'),
    d('orFatW', 'Crease fatigue weight', 0, 100, 5, ' %', { weight: true }),
  ],
  green: [
    d('grMix', 'Species mix (share of climbers)', 0, 100, 5, ' %'),
    d('grDecid', 'Deciduous share (seasonal LAI)', 0, 100, 5, ' %'),
    d('waterP', 'Water price', 0, 5, 0.1, ' $/m³'),
    d('grMaintC', 'Maintenance (0 = model estimate)', 0, 150, 5, ' $/m²·yr'),
    d('grWaterW', 'Water budget weight', 0, 100, 5, ' %', { weight: true }),
    d('grMaintW', 'Maintenance cost weight', 0, 100, 5, ' %', { weight: true }),
    d('grRain', 'Rainwater retention priority', 0, 100, 5, ' %', { weight: true }),
  ],
  eggcrate: [
    d('egN', 'Fin depth, north side (0 = cell depth)', 0, 100, 5, ' cm'),
    d('egE', 'Fin depth, east side (0 = cell depth)', 0, 100, 5, ' cm'),
    d('egS', 'Fin depth, south side (0 = cell depth)', 0, 100, 5, ' cm'),
    d('egW', 'Fin depth, west side (0 = cell depth)', 0, 100, 5, ' cm'),
    d('egBounce', 'Light-shelf daylight weight', 0, 100, 5, ' %', { weight: true }),
    d('egAesP', 'Aesthetic penalty in score', 0, 100, 5, ' %', { weight: true }),
    d('egBrW', 'Bracket / structure cost weight', 0, 100, 5, ' %', { weight: true }),
  ],
  etfe: [
    d('etSched', 'Switchable middle layer (static ↔ daily schedule)', 0, 100, 5, ' %'),
    d('etFritG', 'Fritting gradient (bottom ↔ top)', -100, 100, 5, ' %'),
    d('etSpan', 'Cushion span (0 = from module)', 0, 4, 0.25, ' m'),
    d('etBlow', 'Pressure reserve over wind suction', 100, 300, 10, ' Pa'),
    d('etRed', 'Backup blowers', 0, 2, 1, ''),
    d('etYears', 'UV ageing horizon (0 = new)', 0, 20, 1, ' yr'),
    d('etViewW', 'View-clarity weight', 0, 100, 5, ' %', { weight: true }),
    d('etAcoW', 'Acoustic penalty in score', 0, 100, 5, ' %', { weight: true }),
  ],
};
