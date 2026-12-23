// Slider definitions (legacy `SL(...)` calls): key, label, min, max, step, unit.
import type { SliderDef } from '../../components/ui';

const d = (k: SliderDef['k'], label: string, min: number, max: number, step: number, unit: string): SliderDef => ({
  k,
  label,
  min,
  max,
  step,
  unit,
});

export const GEOMETRY = [
  d('w', 'Facade width', 6, 40, 1, ' m'),
  d('h', 'Facade height', 4, 40, 1, ' m'),
  d('wwr', 'Window-to-wall ratio', 10, 90, 1, ' %'),
];
export const MOTIF = [
  d('open', 'Open area ratio', 10, 80, 1, ' %'),
  d('depth', 'Extrusion depth', 0, 80, 1, ' cm'),
  d('angle', 'Sun-tracking angle', 0, 75, 1, '°'),
  d('thick', 'Material thickness', 1, 10, 0.5, ' mm'),
  d('mod', 'Base module size', 0.4, 1.5, 0.05, ' m'),
];
export const VARIATION = [
  d('sz', 'Size variation (big ↔ small)', 0, 100, 1, ' %'),
  d('asp', 'Aspect (tall ↔ wide)', 40, 250, 5, ' %'),
  d('gv', 'Grid rhythm (long ↔ short)', 0, 100, 1, ' %'),
  d('cl', 'Organic clustering', 0, 100, 1, ' %'),
  d('gstr', 'Gradient strength', 0, 100, 1, ' %'),
  d('aes', 'Aesthetic weight in optimize', 0, 100, 5, ' %'),
  d('imgw', 'Image-match weight in optimize', 0, 100, 5, ' %'),
];
export const ALBEDO = [d('alb', 'Albedo (solar reflectance)', 5, 90, 1, ' %')];
export const SPLIT = [d('msplit', 'Split position', 0, 100, 1, ' %')];
export const MASSING = [
  d('bow', 'Bow (Z bulge)', -100, 100, 5, ' cm'),
  d('taper', 'Taper (X, top vs bottom)', -50, 50, 2, ' %'),
  d('twist', 'Twist / helical (about Y)', -45, 45, 1, '°'),
  d('shear', 'Shear X (top vs bottom)', -30, 30, 1, ' %'),
  d('setback', 'Setback (step-in above a floor)', 0, 50, 2, ' %'),
  d('setbackFloor', 'Setback starts at', 30, 90, 2, ' % height'),
  d('chamfer', 'Corner chamfer', 0, 50, 2, ' %'),
  d('wave', 'Wave (undulation)', 0, 80, 5, ' cm'),
  d('waveFreq', 'Wave frequency', 1, 5, 1, ' cycles'),
];
export const ROOM = [d('fd', 'Floor-plate depth', 4, 14, 0.5, ' m')];
export const HOUR = d('hr', 'Hour (solar time)', 6, 18, 0.5, ' h');
export const WIND = [
  d('wd', 'Wind from (compass°)', 0, 355, 5, '°'),
  d('ws', 'Wind speed at 10 m', 0.5, 15, 0.5, ' m/s'),
];
export const TRANSFORMS = [
  d('rot', 'Random rotation ±', 0, 90, 1, '°'),
  d('rsc', 'Random scale ±', 0, 80, 1, ' %'),
  d('rmv', 'Random move ±', 0, 50, 1, ' %'),
  d('fold', 'Folding angle', 0, 70, 1, '°'),
];
export const ADDONS = [
  d('fin', 'Vertical fin spacing (0 = off)', 0, 6, 0.5, ' m'),
  d('finD', 'Fin depth', 10, 100, 5, ' cm'),
  d('oh', 'Overhang depth per floor (0 = off)', 0, 150, 5, ' cm'),
  d('pl', 'Planter depth per floor (0 = off)', 0, 80, 5, ' cm'),
];
export const KINETIC = [
  d('kc', 'Columns', 4, 60, 1, ''),
  d('kr', 'Rows', 3, 30, 1, ''),
  d('kdepth', 'Blade depth (% of pitch)', 40, 200, 5, ' %'),
  d('kskew', 'Blade skew', -30, 30, 1, '°'),
  d('kround', 'Corner roundness', 0, 100, 5, ' %'),
  d('kaper', 'Blade aperture (motif hole)', 0, 70, 5, ' %'),
  d('kang', 'Global angle (when not adaptive)', 0, 90, 1, '°'),
  d('kdl', 'Daylight priority (adaptive)', 0, 100, 5, ' %'),
  d('kcl', 'Local cluster influence', 0, 100, 5, ' %'),
];
export const CONTEXT = [
  d('c1h', 'Block A height', 0, 80, 1, ' m'),
  d('c1d', 'Block A distance', 3, 80, 1, ' m'),
  d('c1w', 'Block A width', 5, 60, 1, ' m'),
  d('c1x', 'Block A offset x', -40, 40, 1, ' m'),
  d('c2h', 'Block B height', 0, 80, 1, ' m'),
  d('c2d', 'Block B distance', 3, 80, 1, ' m'),
  d('c2w', 'Block B width', 5, 60, 1, ' m'),
  d('c2x', 'Block B offset x', -40, 40, 1, ' m'),
];
export const PERFORMANCE = [
  d('tset', 'Cooling setpoint', 20, 28, 0.5, ' °C'),
  d('occS', 'Occupied from', 0, 23, 1, ' h'),
  d('occE', 'Occupied to', 1, 24, 1, ' h'),
  d('disc', 'Discount rate', 0, 15, 0.5, ' %'),
  d('life', 'Analysis period', 5, 40, 1, ' yr'),
  d('tar', 'Electricity tariff', 0.04, 0.4, 0.01, ' $/kWh'),
  d('emb', 'Embodied carbon factor', 0.1, 2, 0.05, ' kgCO₂/$'),
];
export const TYPOLOGY: Record<string, SliderDef[]> = {
  dsf: [
    d('dsfW', 'Air cavity width', 30, 120, 5, ' cm'),
    d('dsfTop', 'Top damper opening', 0, 100, 5, ' %'),
    d('dsfBot', 'Bottom damper opening', 0, 100, 5, ' %'),
    d('dsfBlind', 'Cavity blind closure', 0, 100, 5, ' %'),
  ],
  bipv: [
    d('bvCov', 'PV coverage ratio', 10, 100, 5, ' %'),
    d('bvTilt', 'Sawtooth tilt angle', 0, 60, 5, '°'),
    d('bvEff', 'Module efficiency', 14, 22, 0.5, ' %'),
  ],
  origami: [d('orOpen', 'Fold opening ratio', 0, 100, 5, ' %'), d('orDepth', 'Pyramid depth', 10, 80, 5, ' cm')],
  green: [
    d('grLAI', 'Leaf Area Index (LAI)', 1, 5, 0.5, ''),
    d('grCan', 'Seasonal canopy density', 20, 100, 5, ' %'),
    d('grIrr', 'Irrigation intensity', 0, 100, 5, ' %'),
  ],
  eggcrate: [
    d('egDepth', 'Cell depth', 20, 100, 5, ' cm'),
    d('egCh', 'Fin chamfer (− cut-off, + light-shelf)', -30, 30, 5, '°'),
    d('egThk', 'Fin thickness', 1, 12, 0.5, ' mm'),
    d('egAttr', 'Attractor cell-size variation', 0, 100, 5, ' %'),
  ],
  etfe: [
    d('etLay', 'Membrane layers', 2, 5, 1, ''),
    d('etFrit', 'Silver / white fritting density', 10, 80, 5, ' %'),
    d('etPa', 'Internal air pressure', 200, 600, 25, ' Pa'),
    d('etMid', 'Variable middle-layer shading', 0, 100, 10, ' %'),
  ],
};
export const GLAZING_CUSTOM = [
  d('gU', 'Custom U-value', 0.5, 6, 0.1, ' W/m²K'),
  d('gSHGC', 'Custom SHGC', 0.1, 0.9, 0.01, ''),
  d('gVLT', 'Custom VLT', 0.1, 0.9, 0.01, ''),
];
export const BAY = [d('bay', 'Mullion spacing (bay width)', 0.9, 3, 0.1, ' m')];
export const COMFORT = [
  d('rh', 'Relative humidity', 30, 80, 5, ' %'),
  d('clo', 'Clothing', 0.3, 1.2, 0.1, ' clo'),
  d('met', 'Metabolic rate', 1, 2, 0.1, ' met'),
  d('toD', 'Outdoor design temperature', 26, 42, 1, ' °C'),
];
export const FACTORS = [
  d('kShade', 'Shading effectiveness ×', 0.5, 1.5, 0.05, ''),
  d('kCost', 'Cost ×', 0.5, 1.5, 0.05, ''),
  d('kPV', 'PV yield ×', 0.5, 1.5, 0.05, ''),
  d('kMass', 'Structure mass ×', 0.5, 1.5, 0.05, ''),
];
export const SEGK = d('segk', 'Segmentation clusters (k-means, k)', 2, 6, 1, '');
