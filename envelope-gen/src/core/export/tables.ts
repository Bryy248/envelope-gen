// Result tables shared by the Savings page, CSV export and the A/B matrix. Legacy composed `perfRows`, `delta`,
// `capexTable` (rows only), `CMP`.
import { glazingOf } from '../physics/building';
import { FACADE_TYPE_NAMES, GLAZING, MATERIALS, MOTIFS, type FacadeType } from '../data/tables';
import type { DesignParams, Metrics } from '../types';

/** [label, baseline, this design, kind] where kind s = saving (lower better), g = gain, i = info. */
export type PerfRow = [label: string, base: number | '—', value: number, kind: 's' | 'g' | 'i'];

export function perfRows(S: DesignParams, m: Metrics): PerfRow[] {
  const r: PerfRow[] = [
    ['OTTV (W/m²)', m.base, m.ottv, 's'],
    ['Peak cooling load (kW)', m.kW0, m.kW, 's'],
    ['Chiller capacity (TR)', m.kW0 / 3.517, m.kW / 3.517, 's'],
    ['Annual cooling electricity (kWh)', m.ec0, m.ec, 's'],
    ['Annual cooling cost ($)', m.ec0 * 0.12, m.ec * 0.12, 's'],
    ['Annual CO₂ from cooling (kg)', m.ec0 * 0.8, m.ec * 0.8, 's'],
    ['Lighting electricity (kWh)', m.L0, m.L1, 's'],
    ['Net energy: cooling + lighting (kWh)', m.ec0 + m.L0, m.ec + m.L1, 's'],
    ['Net energy cost ($)', (m.ec0 + m.L0) * 0.12, (m.ec + m.L1) * 0.12, 's'],
    ['Annual sunlight exposure, ASE (%)', m.ASE0, m.ASE, 's'],
    ['Spatial daylight autonomy, sDA (%)', m.sDA0, m.sDA, 'g'],
    ['Screen material cost ($)', '—', m.cost, 'i'],
    ['Simple payback (years)', '—', m.pay, 'i'],
    ['EUI – cooling (kWh/m²·yr)', m.eui0, m.eui, 's'],
    ['NPV ($, ' + S.disc + '%, ' + S.life + ' yr)', '—', m.npv, 'i'],
    ['IRR (%)', '—', m.irr, 'i'],
    ['Embodied carbon, screen (kgCO₂)', '—', m.embC, 'i'],
    ['Wind pressure coefficient Cp', '—', m.Cp, 'i'],
    ['Wind speed at facade (m/s)', '—', m.v, 'i'],
    ['Through-screen wind speed (m/s)', '—', m.vt, 'i'],
    ['Wind load on screen (kPa)', '—', m.load, 'i'],
    ['Massing wind-load discount (taper/setback/chamfer/twist)', '—', m.massWindMit * 100, 'i'],
    ['Massing self-shading discount (bow/wave)', '—', m.massSelfShade * 100, 'i'],
  ];
  // v2: typology rows
  if (m.fx) m.fx.rows.forEach((x) => r.push([m.fx!.name + ': ' + x[0] + ' (' + x[2] + ')', '—', +x[1], 'i']));
  // v3: building rows
  if (m.str) {
    const g = glazingOf(S),
      a = (l: string, v: number) => r.push([l, '—', +v, 'i']);
    a('Glazing U-value (W/m²K)', g.U);
    a('Glazing SHGC', g.S);
    a('Glazing VLT', g.V);
    a('DGP (%)', m.dgp!);
    a('EUI net, building zone (kWh/m²·yr)', m.euiNet!);
    a('Mullion length (m)', m.str.mull);
    a('Transom length (m)', m.str.trans);
    a('Anchor brackets (no.)', m.str.anch);
    a('Expansion gap per bay (mm)', m.str.gapH);
    a('Expansion gap per floor (mm)', m.str.gapV);
    a('Dead load (kPa)', m.str.kPa);
    a('Total dead load (ton)', m.str.ton);
  }
  // v4: comfort rows
  if (m.comfort) {
    const a = (l: string, v: number, b?: number) => r.push([l, b == null ? '—' : +b, +v, 'i']);
    a('Operative temperature (°C)', m.comfort.top, m.comfortBare!.top);
    a('PMV', m.comfort.pmv, m.comfortBare!.pmv);
    a('PPD (%)', m.comfort.ppd, m.comfortBare!.ppd);
    a('Reflected solar to street (W/m²)', m.uhi!.q);
    a('Local air warming (°C)', m.uhi!.dTa);
    a('Peak wind pressure (Pa)', m.wkpa! * 1000);
  }
  return r;
}

/** Saving and saving % for a row. Legacy `delta`. */
export const delta = (r: PerfRow): [number | '', number | ''] => {
  if (r[3] === 'i') return ['', ''];
  const b = r[1] as number;
  const d = r[3] === 's' ? b - r[2] : r[2] - b;
  return [d, r[3] === 's' && b ? (d / b) * 100 : ''];
};

/** Capex breakdown rows (label, $) in legacy order, zero rows removed, total last. */
export function capexRows(S: DesignParams, m: Metrics): [string, number][] {
  const c = m.capex;
  const rows: [string, number][] = (
    [
      ['Screen panels', c.screen],
      ['Fabrication / extrusion', c.fab],
      ['Actuators & controls', c.act],
      ['Fins', c.fin],
      ['Overhangs', c.oh],
      ['Planters', c.pl],
    ] as [string, number][]
  ).filter((r) => r[1] > 0);
  if (m.fx && (c.fx || 0) > 0) rows.push([m.fx.name + ' system', c.fx!]);
  if ((c.glz || 0) > 0) rows.push(['Glazing upgrade (' + glazingOf(S).n + ')', c.glz!]);
  if ((c.frame || 0) > 0) rows.push(['Sub-frame, mullions & anchors', c.frame!]);
  return rows;
}

/** A saved library variant. Legacy element of `V`. */
export interface Variant {
  n: number;
  name: string;
  P: DesignParams;
  oavg: number;
  M: Metrics;
  sel: boolean;
}

/** Comparison-matrix rows: [label, formatter, metric key, direction (+1 higher better, −1 lower better)]. */
export type CmpRow = [label: string, f: (v: Variant) => string, key?: keyof Metrics, dir?: number];

const GLN: Record<string, string> = Object.fromEntries(Object.entries(GLAZING).map(([k, v]) => [k, v.n]));

export const CMP: CmpRow[] = [
  ['Motif', (v) => MOTIFS[v.P.motif][0]],
  ['Material', (v) => MATERIALS[v.P.mat][0]],
  ['Open area', (v) => (v.oavg * 100).toFixed(0) + '%'],
  ['OTTV (W/m²)', (v) => v.M.ottv.toFixed(1), 'ottv', -1],
  ['OTTV reduction', (v) => v.M.red.toFixed(1) + '%', 'red', 1],
  ['SHGC', (v) => v.M.shgc.toFixed(2), 'shgc', -1],
  ['Cooling load (kW)', (v) => v.M.kW.toFixed(1), 'kW', -1],
  ['sDA', (v) => v.M.sDA.toFixed(0) + '%', 'sDA', 1],
  ['ASE', (v) => v.M.ASE.toFixed(0) + '%', 'ASE', -1],
  ['Net energy saved (kWh/yr)', (v) => Math.round(v.M.net).toLocaleString('en-US'), 'net', 1],
  ['CO₂ avoided (kg/yr)', (v) => Math.round(v.M.co2).toLocaleString('en-US'), 'co2', 1],
  ['Cost ($)', (v) => Math.round(v.M.cost).toLocaleString('en-US'), 'cost', -1],
  ['Payback (yr)', (v) => v.M.pay.toFixed(1), 'pay', -1],
  ['Wind load (kPa)', (v) => v.M.load.toFixed(2), 'load', -1],
  ['Facade type', (v) => FACADE_TYPE_NAMES[(v.P.ftype || 'perf') as FacadeType] || '—'],
  ['Glazing', (v) => GLN[v.P.glz] || 'Model default'],
  ['Envelope', (v) => (v.P.env360 ? 'Full 360°' : 'Single facade')],
  ['EUI net (kWh/m²·yr)', (v) => (v.M.euiNet != null ? v.M.euiNet.toFixed(1) : '—'), 'euiNet', -1],
  ['DGP (%)', (v) => (v.M.dgp != null ? v.M.dgp.toFixed(0) : '—'), 'dgp', -1],
  ['PPD (%)', (v) => (v.M.comfort ? v.M.comfort.ppd.toFixed(0) : '—')],
  ['Dead load (kPa)', (v) => (v.M.str ? v.M.str.kPa.toFixed(2) : '—')],
  ['Aesthetic score', (v) => (v.M.aes ? v.M.aes.score.toFixed(2) : '—'), undefined, 1],
];

/** Index of the best variant for a row (or −1). Legacy `table()` highlighting. */
export function bestIndex(vs: Variant[], key: keyof Metrics | undefined, dir: number | undefined): number {
  let best = -1;
  if (key && dir && vs.length > 1) {
    let b: number | null = null;
    vs.forEach((v, i) => {
      const x = (v.M[key] as number) * dir;
      if (b === null || x > b) {
        b = x;
        best = i;
      }
    });
  }
  return best;
}
