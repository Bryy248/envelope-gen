// Static data tables, copied verbatim from the legacy HTML (constants D, MOT, MAT, AZ, MON, SNI, PRE).

/** [name, lat, lon, annual GHI kWh/m²·yr]. Legacy `D`. */
export type City = readonly [name: string, lat: number, lon: number, ghi: number];

export const CITIES: readonly City[] = [
  ['Jakarta', -6.21, 106.85, 1750],
  ['Surabaya', -7.25, 112.75, 1850],
  ['Bandung', -6.91, 107.61, 1650],
  ['Medan', 3.59, 98.67, 1700],
  ['Denpasar', -8.65, 115.22, 1900],
  ['Singapore', 1.35, 103.82, 1630],
  ['Kuala Lumpur', 3.14, 101.69, 1650],
  ['Bangkok', 13.75, 100.5, 1750],
  ['Manila', 14.6, 120.98, 1700],
  ['Ho Chi Minh', 10.82, 106.63, 1850],
  ['Hanoi', 21.03, 105.85, 1400],
  ['Dubai', 25.2, 55.27, 2200],
  ['Riyadh', 24.71, 46.68, 2300],
  ['Mumbai', 19.08, 72.88, 1900],
  ['Delhi', 28.61, 77.21, 1950],
  ['Tokyo', 35.68, 139.69, 1300],
  ['Sydney', -33.87, 151.21, 1650],
  ['Perth', -31.95, 115.86, 1950],
  ['Cairo', 30.04, 31.24, 2150],
  ['Nairobi', -1.29, 36.82, 1900],
  ['Lagos', 6.52, 3.38, 1600],
  ['London', 51.5, -0.12, 1000],
  ['Madrid', 40.42, -3.7, 1750],
  ['New York', 40.71, -74, 1400],
  ['Los Angeles', 34.05, -118.24, 2000],
  ['Mexico City', 19.43, -99.13, 1900],
  ['Sao Paulo', -23.55, -46.63, 1550],
  ['Johannesburg', -26.2, 28.04, 2000],
];

export type MotifKey =
  | 'square'
  | 'circle'
  | 'hex'
  | 'diamond'
  | 'leaf'
  | 'cross'
  | 'vslot'
  | 'hslot'
  | 'voronoi'
  | 'folded'
  | 'kinetic'
  | 'mixed';

/** [label, shading factor, cost factor]. Legacy `MOT`. Key order matters (optimizers iterate it). */
export const MOTIFS: Record<MotifKey, readonly [label: string, shade: number, cost: number]> = {
  square: ['Perforated square', 0.9, 1],
  circle: ['Circular / elliptical', 0.85, 1.1],
  hex: ['Hexagon', 0.87, 1.15],
  diamond: ['Diamond', 0.88, 1.1],
  leaf: ['Leaf / lens', 0.86, 1.3],
  cross: ['Cross / plus', 0.9, 1.3],
  vslot: ['Vertical slot', 0.95, 1],
  hslot: ['Horizontal slot', 1, 1],
  voronoi: ['Voronoi cellular', 0.88, 1.4],
  folded: ['Folded triangular', 1, 1.3],
  kinetic: ['Kinetic louver', 1.1, 2.2],
  mixed: ['Mixed random mosaic', 0.9, 1.5],
};
export const MOTIF_KEYS = Object.keys(MOTIFS) as MotifKey[];

export type MaterialKey = 'alu' | 'steel' | 'terra' | 'hdpe' | 'wood' | 'gfrc' | 'bronze';

/** [label, albedo, emissivity, conductivity W/m·K, colour, cost factor]. Legacy `MAT`. */
export const MATERIALS: Record<
  MaterialKey,
  readonly [label: string, albedo: number, emissivity: number, conductivity: number, color: string, cost: number]
> = {
  alu: ['Anodized aluminum', 0.6, 0.2, 160, '#b9bec2', 1],
  steel: ['Galvanized steel', 0.45, 0.25, 50, '#8a9096', 0.8],
  terra: ['Terracotta', 0.45, 0.9, 1, '#b8603a', 1.2],
  hdpe: ['Recycled HDPE', 0.3, 0.9, 0.45, '#4d6b5a', 0.7],
  wood: ['Timber slat', 0.35, 0.9, 0.13, '#a2764a', 1.1],
  gfrc: ['White GFRC', 0.75, 0.9, 1.2, '#e8e4da', 1],
  bronze: ['Dark bronze aluminum', 0.2, 0.3, 160, '#4a3a2e', 1.1],
};
export const MATERIAL_KEYS = Object.keys(MATERIALS) as MaterialKey[];

export type Azimuth = 0 | 45 | 90 | 135 | 180 | 225 | 270 | 315;
/** Facade orientations. Legacy `AZ`. */
export const ORIENTATIONS: Record<number, string> = {
  0: 'North',
  45: 'North-east',
  90: 'East',
  135: 'South-east',
  180: 'South',
  225: 'South-west',
  270: 'West',
  315: 'North-west',
};
export const ORIENTATION_KEYS: Azimuth[] = [0, 45, 90, 135, 180, 225, 270, 315];

/** Design days [label, day of year]. Legacy `MON`. */
export const DESIGN_DAYS: readonly (readonly [string, number])[] = [
  ['Mar 21', 80],
  ['Jun 21', 172],
  ['Sep 23', 266],
  ['Dec 21', 355],
];

/** SNI 6389 Jakarta solar factor table by azimuth. Legacy `SNI`. */
export const SNI_SF: Record<number, number> = {
  0: 130,
  45: 113,
  90: 112,
  135: 97,
  180: 97,
  225: 176,
  270: 243,
  315: 211,
};

export type FacadeType = 'perf' | 'kin' | 'dsf' | 'bipv' | 'origami' | 'green' | 'eggcrate' | 'etfe';
export const FACADE_TYPES: FacadeType[] = ['perf', 'kin', 'dsf', 'bipv', 'origami', 'green', 'eggcrate', 'etfe'];
export type NewTypology = Exclude<FacadeType, 'perf' | 'kin'>;
export const NEW_TYPOLOGIES: NewTypology[] = ['dsf', 'bipv', 'origami', 'green', 'eggcrate', 'etfe'];

/** Full names used in tables and the physics. Legacy `TY` (v2). */
export const TYPOLOGY_NAMES: Record<NewTypology, string> = {
  dsf: 'Double-Skin Facade',
  bipv: 'BIPV (building-integrated PV)',
  origami: 'Parametric Origami',
  green: 'Living Green Facade',
  eggcrate: 'Egg-Crate Brise-Soleil',
  etfe: 'ETFE Pneumatic Cushion',
};

/** Short names. Legacy `TYN` (v5). */
export const FACADE_TYPE_NAMES: Record<FacadeType, string> = {
  perf: 'Perforated panel',
  kin: 'Kinetic louvers',
  dsf: 'Double-Skin Facade',
  bipv: 'BIPV solar',
  origami: 'Parametric Origami',
  green: 'Living Green Facade',
  eggcrate: 'Egg-Crate Brise-Soleil',
  etfe: 'ETFE Cushions',
};

/** Quick-setup cards. Legacy `TYC` (emoji removed per the design spec). */
export const FACADE_TYPE_CARDS: readonly (readonly [FacadeType, string, string])[] = [
  ['perf', 'Perforated panel', 'Screen with openings'],
  ['kin', 'Kinetic louvers', 'Blades follow the sun'],
  ['dsf', 'Double skin', 'Glass + vented cavity'],
  ['bipv', 'Solar BIPV', 'Makes electricity'],
  ['origami', 'Origami', 'Folded sun petals'],
  ['green', 'Green wall', 'Cools, holds rain'],
  ['eggcrate', 'Egg-crate', 'Deep shading cells'],
  ['etfe', 'ETFE cushions', 'Light, inflated'],
];

/** One-line descriptions. Legacy `DESC` (v3). */
export const FACADE_TYPE_DESC: Record<FacadeType, string> = {
  perf: 'Perforated screen: motif-based openings with image matching.',
  kin: 'Kinetic louvers that rotate with the sun.',
  dsf: 'Outer glass skin + ventilated cavity; stack airflow cools the inner glass.',
  bipv: 'Solar modules as cladding: generates power and shades.',
  origami: 'Folded pyramid petals that block sun from several directions.',
  green: 'Planted wall: shade, evapotranspiration cooling, rain retention.',
  eggcrate: 'Deep cells shade from above and from the sides; chamfers act as light shelves.',
  etfe: 'Lightweight inflated membrane cushions with fritted layers.',
};

export type GlazingKey = 'legacy' | 'sc' | 'dc' | 'dt' | 'dle' | 'tle' | 'cus';
export interface Glazing {
  n: string;
  U: number;
  S: number;
  V: number;
  m: number;
  c: number;
}
/** Glazing library. Legacy `GL` (v3). */
export const GLAZING: Record<GlazingKey, Glazing> = {
  legacy: { n: 'Model default (U 5.8 · SC 0.64)', U: 5.8, S: 0.64 * 0.87, V: 0.7, m: 30, c: 0 },
  sc: { n: 'Single Clear · U 5.8', U: 5.8, S: 0.82, V: 0.88, m: 15, c: 0 },
  dc: { n: 'Double Clear · U 2.8', U: 2.8, S: 0.7, V: 0.78, m: 30, c: 55 },
  dt: { n: 'Double Tinted · U 2.8', U: 2.8, S: 0.48, V: 0.5, m: 30, c: 65 },
  dle: { n: 'Double Low-E · U 1.6', U: 1.6, S: 0.4, V: 0.7, m: 30, c: 85 },
  tle: { n: 'Triple Low-E · U 0.9', U: 0.9, S: 0.27, V: 0.55, m: 45, c: 130 },
  cus: { n: 'Custom (U, SHGC, VLT)', U: 0, S: 0, V: 0, m: 30, c: 70 },
};
export const GLAZING_KEYS = Object.keys(GLAZING) as GlazingKey[];

export type GoalKey = 'cool' | 'bal' | 'day' | 'en' | 'cost';
export const GOALS: readonly (readonly [GoalKey, string])[] = [
  ['cool', 'Cooling (original behaviour)'],
  ['bal', 'Balanced (cooling + daylight + glare)'],
  ['day', 'Daylight & low glare'],
  ['en', 'Lowest energy use (incl. solar)'],
  ['cost', 'Lowest cost'],
];

/** Shapes offered in the outline dialog (grid units, 0.5 m each... see dialog). Legacy `SHP`. */
export const OUTLINE_SHAPES: Record<'rect' | 'trap' | 'L' | 'pent', readonly (readonly [number, number])[]> = {
  rect: [
    [0, 0],
    [20, 0],
    [20, 14],
    [0, 14],
  ],
  trap: [
    [4, 0],
    [24, 0],
    [28, 16],
    [0, 16],
  ],
  L: [
    [0, 0],
    [12, 0],
    [12, 10],
    [24, 10],
    [24, 20],
    [0, 20],
  ],
  pent: [
    [10, 0],
    [22, 8],
    [18, 20],
    [2, 20],
    [0, 8],
  ],
};
