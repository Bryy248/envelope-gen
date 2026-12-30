// Shared types for the pure core. Property names keep the legacy names so the mapping to the HTML stays traceable.
import type { FacadeType, GlazingKey, GoalKey, MaterialKey, MotifKey } from './data/tables';
import type { FacadeComponent } from './components';

export type Pt = [number, number];
export type Poly = Pt[];

/** Per-panel override from the panel editor or brush. Legacy `S.ov[key]`. */
export interface PanelOverride {
  rot?: number;
  sc?: number;
  dx?: number;
  dy?: number;
  fold?: number;
}

export interface EpwHour {
  m: number;
  h: number;
  ghi: number;
  dni: number;
  dhi: number;
  wd: number;
  ws: number;
  ta: number;
  al: number;
  az: number;
}

/** Parsed .epw weather file. Legacy return of `parseEPW`. */
export interface EpwData {
  name: string;
  lat: number;
  lon: number;
  tz: number;
  d: EpwHour[];
  ghiA: number;
  wdp: number;
  wsm: number;
  E50: number;
}

/** Hourly sample used by the kinetic/irradiance integrators (EPW rows or synthetic). */
export interface SunHour {
  al: number;
  az: number;
  dni: number;
  dhi: number;
  ghi: number;
  ta?: number;
  h?: number;
}

export interface SunPos {
  al: number;
  az: number;
}

/** Image-matching description (output of analyzeMask). */
export interface MaskDesc {
  n: number;
  frac: number;
  medFill: number;
  medConv: number;
  medAspect: number;
  cvArea: number;
  nnCV: number;
  corr: number;
  meanDev: number;
  pitch: number;
  hFrac: number;
  elongMed: number;
  medRad: number;
  medW: number;
  medH: number;
  sdFill: number;
  sdConv: number;
  continuous: boolean;
}

export interface ColorCluster {
  c: number[];
  f: number;
}

/** Loaded image state. Legacy `S.img`. */
export interface ImageState {
  w: number;
  h: number;
  L: Float32Array;
  rgb: Uint8ClampedArray;
  K: Float32Array;
  hi?: { w: number; h: number; rgb: Uint8ClampedArray };
  Wa?: number;
  Ha?: number;
  mask?: Uint8Array;
  desc?: MaskDesc;
  panels?: ColorCluster[];
  panel?: number[];
  panelLab?: number[];
  matRank?: { m: MaterialKey; dE: number }[];
  matRank2?: { m: MaterialKey; dE: number }[] | null;
}

export interface PendingImage {
  w: number;
  h: number;
  L: Float32Array;
  rgb: Uint8ClampedArray;
  /** v2: the same photo at up to 720 px for the shape-based precedent */
  hi?: { w: number; h: number; rgb: Uint8ClampedArray };
}

/** All design parameters. Legacy global `S`. Key order follows the legacy object (JSON export depends on it). */
export interface DesignParams {
  /** v2 composite facade: accessories and facade-type zones (absent = legacy single-type design) */
  components?: FacadeComponent[];
  /** v3 rectangular panel module from market sizes, metres (absent = the legacy square module `mod`) */
  panel?: { w: number; h: number; label?: string };
  /** v3 optional glare model (absent = the ported default DGP) */
  dgpMode?: 'wienold';
  /** v3 per-floor hourly model (needs `hourly`; absent = the lumped single zone) */
  perFloor?: boolean;
  /** v4 where Auto wind comes from (absent = 'year', the legacy prevailing wind) */
  wsrc?: 'year' | 'month' | 'hour';
  /** v4 studio date as day of year (absent = the design day of `mon`) */
  doy?: number;
  /** #011: rain intensity of the studio's rain mode, mm/h (unset = Heavy, 15 mm/h); display only */
  rainI?: number;
  /** v5: per-type variation parameters (spec v5); absent = legacy behaviour */
  vx?: Partial<import('./variation/params').VxParams>;
  // Site
  lat: number;
  lon: number;
  az: number;
  // Geometry
  w: number;
  h: number;
  wwr: number;
  // Facade
  motif: MotifKey;
  open: number;
  depth: number;
  angle: number;
  thick: number;
  mod: number;
  asp: number;
  sz: number;
  gv: number;
  seed: number;
  cl: number;
  polyN: Pt[] | null;
  sfsrc: 'auto' | 'sni';
  epw: EpwData | null;
  // Panel transforms
  rot: number;
  rsc: number;
  rmv: number;
  fold: number;
  ov: Record<string, PanelOverride>;
  sel: string | null;
  // Add-ons
  fin: number;
  finD: number;
  oh: number;
  pl: number;
  // Context blocks
  c1h: number;
  c1d: number;
  c1w: number;
  c1x: number;
  c2h: number;
  c2d: number;
  c2w: number;
  c2x: number;
  // Wind
  wd: number;
  ws: number;
  wauto: boolean;
  // Image
  img: ImageState | null;
  imginv: boolean;
  segk: number;
  hourly: boolean;
  split: boolean;
  aes: number;
  imgw: number;
  imgPend: PendingImage | null;
  // Facade type + kinetic
  ftype: FacadeType;
  kshape: 'motif' | 'rect';
  kc: number;
  kr: number;
  kdepth: number;
  kskew: number;
  kround: number;
  kaper: number;
  kang: number;
  kmode: 'global' | 'cluster';
  kadapt: boolean;
  kdl: number;
  kcl: number;
  kplay: boolean;
  kactc: number;
  // Performance settings
  tset: number;
  disc: number;
  life: number;
  occS: number;
  occE: number;
  tar: number;
  emb: number;
  gdir: 'none' | 'right' | 'left' | 'top' | 'bottom';
  gstr: number;
  // Material
  mat: MaterialKey;
  alb: number;
  mat2: MaterialKey | 'none';
  msplit: number;
  msplitDir: 'v' | 'h';
  // Massing
  bow: number;
  taper: number;
  twist: number;
  shear: number;
  setback: number;
  setbackFloor: number;
  chamfer: number;
  wave: number;
  waveFreq: number;
  fd: number;
  mon: number;
  hr: number;
  view: string;
  // Typology (v2)
  dsfW: number;
  dsfVent: 'box' | 'shaft' | 'multi';
  dsfTop: number;
  dsfBot: number;
  dsfBlind: number;
  bvTech: 'mono' | 'thin' | 'color';
  bvCov: number;
  bvTilt: number;
  bvEff: number;
  orGrid: 'tri' | 'hex' | 'dia';
  orFolds: number;
  orOpen: number;
  orAdapt: boolean;
  orDepth: number;
  grSys: 'mod' | 'trel' | 'hyd';
  grLAI: number;
  grCan: number;
  grIrr: number;
  egDepth: number;
  egCh: number;
  egThk: number;
  egAttr: number;
  etLay: number;
  etFrit: number;
  etPa: number;
  etMid: number;
  // Building (v3)
  glz: GlazingKey;
  gU: number;
  gSHGC: number;
  gVLT: number;
  env360: boolean;
  useOsm: boolean;
  bay: number;
  showFr: boolean;
  // Comfort + calibration (v4)
  rh: number;
  clo: number;
  met: number;
  toD: number;
  kShade: number;
  kCost: number;
  kPV: number;
  kMass: number;
  // Goal (v5)
  goal: GoalKey;
  // Overlays
  showDims: boolean;
  showGrid: boolean;
}

export type NumericParamKey = {
  [K in keyof DesignParams]: DesignParams[K] extends number ? K : never;
}[keyof DesignParams];

/** One cell of the base panel grid. */
export interface Cell {
  i: number;
  j: number;
  o: number;
  x: number;
  y: number;
  cw: number;
  ch: number;
  x0: number;
  x1: number;
  out?: boolean;
  // kinetic-only
  kw?: number;
  ex?: number;
  poly?: Poly;
  fill?: number;
  holeN?: Poly | null;
  jit?: number;
  theta?: number;
  cur?: number;
  /** v5 easing velocity of the blade animation */
  kv?: number;
  open0?: number;
  hv?: number;
  wv?: number;
  /** per-cell layer value cache (legacy `c._x`) */
  _x?: Record<string, number>;
}

export interface AxisSeg {
  s: number;
  l: number;
}

export interface KinArrays {
  n: number;
  o: Float64Array;
  jt: Float64Array;
  kw: Float64Array;
  /** v5 zone index per blade (variation) */
  zi?: Int8Array;
}

/** Result of `build()`: panel geometry. Legacy global `B`. */
export interface Build {
  sh: Poly[];
  cells: Cell[];
  oavg: number;
  rows: Cell[][];
  Y: AxisSeg[];
  r: number;
  c: number;
  kin?: boolean;
  tg?: number;
  _a?: KinArrays;
  _xs?: Record<string, LayerStat>;
}

export interface LayerStat {
  mean: number;
  ok: number;
  mn: number;
  mx: number;
}

/** Sun-blocking predicate built from context blocks / OSM. */
export type BlockFn = (s: SunPos) => boolean;

export type Rng = () => number;

export interface Capex {
  screen: number;
  fab: number;
  act: number;
  fin: number;
  oh: number;
  pl: number;
  fx?: number;
  glz?: number;
  frame?: number;
  [k: string]: number | undefined;
}

export type FxRow = [label: string, value: number, unit: string];

export interface FxResult {
  type: FacadeType;
  name: string;
  rows: FxRow[];
  kg: number;
  ret: number;
  pv: number;
  opex: number;
}

export interface StructResult {
  mull: number;
  trans: number;
  anch: number;
  gapH: number;
  gapV: number;
  dT: number;
  kg: number;
  kPa: number;
  ton: number;
  capex: number;
  opex: number;
  parts: Record<string, number>;
}

export interface SideResult {
  az: number;
  ottv: number;
  ec: number;
  L1: number;
  sDA: number;
  ASE: number;
  net: number;
  load: number;
}

export interface Day2D {
  nx: number;
  ny: number;
  df: Float32Array;
  ase: Float32Array;
  dft: number;
  irc: number;
  sda1: number;
  sda2: number;
}

export interface ComfortResult {
  top: number;
  tg: number;
  mrt: number;
  pmv: number;
  ppd: number;
}

export interface UhiResult {
  rho: number;
  q: number;
  dTs: number;
  dTa: number;
  net: number;
}

export interface AestheticResult {
  D: number;
  PP: number;
  harm: number;
  sD: number;
  sP: number;
  score: number;
}

/** Physics result. Legacy global `M`. Optional fields are added by the later wrappers. */
export interface Metrics {
  ottv: number;
  base: number;
  red: number;
  shgc: number;
  kW: number;
  kW0: number;
  kWh: number;
  ec: number;
  ec0: number;
  L0: number;
  L1: number;
  net: number;
  co2: number;
  pay: number;
  sDA: number;
  sDA0: number;
  ASE: number;
  ASE0: number;
  cost: number;
  capex: Capex;
  eff: number;
  block: number;
  sf: number;
  df: (x: number) => number;
  sill: number;
  head: number;
  wh: number;
  Cp: number;
  v: number;
  vt: number;
  load: number;
  dft: number;
  npv: number;
  irr: number;
  eui: number;
  eui0: number;
  embC: number;
  hourly: boolean;
  /** v3 per-floor hourly detail */
  perFloor?: import('./physics/hourlyFloors').FloorResult[];
  /** v5: per-zone results and the governing safety factor (only with S.vx) */
  zones?: import('./variation/typology').ZoneResult[];
  firm?: import('./variation/typology').FirmSummary;
  /** v5 extra result rows of the perforated / kinetic variation */
  vxRows?: FxRow[];
  /** v5 outdoor-to-indoor noise check (only with S.vx and an outdoor level) */
  acoustic?: import('./variation/acoustic').AcousticResult;
  massWindMit: number;
  massSelfShade: number;
  kin: { theta: number; T: number } | null;
  /** v2: shading block added by accessory components */
  accBlock?: number;
  /** v2: area shares of the facade-type zones when the result is a composite */
  composite?: { parts: { type: FacadeType | 'none'; share: number; zone: string | null }[] };
  // v3 glazing
  gU?: number;
  gS?: number;
  gV?: number;
  // v4 daylight grid
  day2d?: Day2D;
  // v2 typology
  fx?: FxResult | null;
  pv?: number;
  euiNet?: number;
  // v3 building
  env360?: SideResult[];
  str?: StructResult;
  dgp?: number;
  n?: number;
  fa?: number;
  // v4 outer
  comfort?: ComfortResult;
  comfortBare?: ComfortResult;
  uhi?: UhiResult;
  wpk?: number;
  wkpa?: number;
  // run()
  aes?: AestheticResult;
}
