// v2 Ground truth (spec v2 §5): the existing physics, opened up. Every step of the instant model is re-derived with the
// same expressions in the same order as calcBase / hourlyRun, the calc() stages are replayed, and the result is checked
// against the real model. Nothing here feeds back into the model; it only explains it.
import { dgpWienold } from './physics/wienold';
import { clamp, R } from '../lib/math';
import { accBlock, accCapex, hasComponents } from './components';
import { createCtx, type Ctx } from './context';
import { ctxBlock, solarFactor } from './climate/irradiance';
import { synthHours } from './climate/sun';
import { MATERIALS, MOTIFS } from './data/tables';
import { area } from './geometry/basics';
import { aggregate, applyGlazing, dgpOf, reecon, structOf } from './physics/building';
import { calc } from './physics/calc';
import { comfortOf, uhiOf } from './physics/comfort';
import { applyDaylightGrid, dgp2 } from './physics/daylight';
import { hourlyRun } from './physics/hourly';
import { kinAnnual, kinHour } from './physics/kinetic';
import { calcBase, massingFactors, matShare } from './physics/ottv';
import { applyTypology } from './physics/typology';
import { windField } from './physics/wind';
import type { BlockFn, Build, DesignParams, Metrics, SunHour } from './types';

export type InputSource = 'design' | 'table' | 'climate' | 'geometry' | 'step' | 'constant';
export interface TraceInput {
  name: string;
  value: number;
  unit: string;
  src: InputSource;
  /** id of the step that produced it (src 'step') */
  ref?: string;
}
export interface TraceStep {
  id: string;
  group: string;
  label: string;
  sym: string;
  /** formula with symbols */
  formula: string;
  /** formula with the input values filled in */
  subst: string;
  value: number;
  unit: string;
  inputs: TraceInput[];
  /** recomputed from the inputs as displayed (4 significant digits) agrees with the value */
  check: boolean;
}
export interface StageDiff {
  stage: string;
  fn: string;
  changed: { key: string; before: number; after: number }[];
}
export interface FinalCheck {
  key: string;
  trace: number;
  model: number;
  match: boolean;
}
export interface HourDetail {
  index: number;
  month: number;
  day: number;
  hour: number;
  values: { name: string; value: number; unit: string; note?: string }[];
}
export interface HourlyTrace {
  occH: number;
  ec: number;
  ec0: number;
  kW: number;
  kW0: number;
  sDA: number;
  ASE: number;
  months: { m: number; hours: number; occH: number; ec: number; ec0: number; peak: number }[];
  hour: HourDetail | null;
  match: boolean;
}
export interface GroundTruth {
  steps: TraceStep[];
  stages: StageDiff[];
  final: FinalCheck[];
  env360: boolean;
  hourly: HourlyTrace | null;
}

export const GROUPS = [
  'Shading',
  'Cooling (OTTV)',
  'Energy',
  'Daylight',
  'Direct sun (ASE)',
  'Wind',
  'Cost & payback',
] as const;

const sig = (v: number) => (Number.isFinite(v) ? +v.toPrecision(4) : v);
const fmt = (v: number) => {
  if (!Number.isFinite(v)) return String(v);
  const a = Math.abs(v);
  return a !== 0 && (a < 1e-3 || a >= 1e6) ? v.toExponential(3) : String(+v.toPrecision(5));
};

class Recorder {
  steps: TraceStep[] = [];
  private byId = new Map<string, TraceStep>();
  /**
   * Record a step. `fn` receives the input values in order and must be the model's own expression.
   * `inputs` entries: [name, value or step id, unit, source].
   */
  add(
    id: string,
    group: string,
    label: string,
    sym: string,
    formula: string,
    unit: string,
    inputs: [string, number | string, string, InputSource][],
    fn: (...v: number[]) => number,
  ): number {
    const ins: TraceInput[] = inputs.map(([name, v, u, src]) => {
      if (typeof v === 'string') {
        const s = this.byId.get(v);
        if (!s) throw new Error('trace: unknown step ' + v);
        return { name, value: s.value, unit: s.unit, src: 'step', ref: v };
      }
      return { name, value: v, unit: u, src };
    });
    const vals = ins.map((i) => i.value),
      value = fn(...vals),
      approx = fn(...vals.map(sig)),
      check = Number.isFinite(value)
        ? Math.abs(approx - value) <= Math.max(1e-6, Math.abs(value) * 0.01)
        : approx === value || Number.isNaN(approx);
    let subst = formula;
    ins.forEach((i) => (subst = subst.split('{' + i.name + '}').join(fmt(i.value))));
    const st: TraceStep = {
      id,
      group,
      label,
      sym,
      formula: formula.replace(/\{([^}]+)\}/g, '$1'),
      subst,
      value,
      unit,
      inputs: ins,
      check,
    };
    this.steps.push(st);
    this.byId.set(id, st);
    return value;
  }
}

/** Re-derive calcBase step by step (same expressions, same order). Returns the recorder and the key results. */
function explainBase(
  ctx: Ctx,
  Bq: Build,
  sf0: number,
  lat: number,
  blkG: BlockFn | null | undefined,
): { rec: Recorder; out: Record<string, number> } {
  const S = ctx.S,
    t = new Recorder(),
    MF = massingFactors(S),
    mk = MOTIFS[S.motif],
    mt = MATERIALS[S.mat],
    mt2 = MATERIALS[S.mat2 === 'none' ? S.mat : S.mat2],
    ms = matShare(S, ctx.B);
  const G = GROUPS;
  // --- shading
  const sf = t.add(
    'sf',
    G[0],
    'Solar factor after self-shading',
    'SF',
    '{SF₀} · (1 − {selfShade})',
    'W/m²',
    [
      ['SF₀', sf0, 'W/m²', 'climate'],
      ['selfShade', MF.selfShade, '', 'geometry'],
    ],
    (a, b) => a * (1 - b),
  );
  const A = t.add('A', G[0], 'Facade area', 'A', '{A}', 'm²', [['A', area(S), 'm²', 'geometry']], (a) => a);
  const wwr = t.add(
    'wwr',
    G[0],
    'Window-to-wall ratio',
    'WWR',
    '{WWR%} / 100',
    '',
    [['WWR%', S.wwr, '%', 'design']],
    (a) => a / 100,
  );
  const al = t.add(
    'al',
    G[0],
    'Screen albedo (material mix)',
    'α',
    '{f1} · {alb} / 100 + {f2} · {alb2}',
    '',
    [
      ['f1', ms.f1, '', 'geometry'],
      ['alb', S.alb, '%', 'design'],
      ['f2', ms.f2, '', 'geometry'],
      ['alb2', mt2[1], '', 'table'],
    ],
    (f1, a, f2, a2) => f1 * (a / 100) + f2 * a2,
  );
  const e = t.add(
    'e',
    G[0],
    'Emissivity (material mix)',
    'ε',
    '{f1} · {ε1} + {f2} · {ε2}',
    '',
    [
      ['f1', ms.f1, '', 'geometry'],
      ['ε1', mt[2], '', 'table'],
      ['f2', ms.f2, '', 'geometry'],
      ['ε2', mt2[2], '', 'table'],
    ],
    (f1, a, f2, b) => f1 * a + f2 * b,
  );
  const k = t.add(
    'k',
    G[0],
    'Conductivity (material mix)',
    'k',
    '{f1} · {k1} + {f2} · {k2}',
    'W/mK',
    [
      ['f1', ms.f1, '', 'geometry'],
      ['k1', mt[3], 'W/mK', 'table'],
      ['f2', ms.f2, '', 'geometry'],
      ['k2', mt2[3], 'W/mK', 'table'],
    ],
    (f1, a, f2, b) => f1 * a + f2 * b,
  );
  const cf = ms.f1 * mt[5] + ms.f2 * mt2[5];
  const nf = Math.max(1, Math.round(S.h / 3.2));
  const dn = t.add(
    'dn',
    G[0],
    'Depth factor of the screen',
    'dₙ',
    '0.75 + 0.5 · min({depth} / 60, 1)',
    '',
    [['depth', S.depth, 'cm', 'design']],
    (d) => 0.75 + 0.5 * Math.min(d / 60, 1),
  );
  const af = S.motif === 'folded' || S.motif === 'kinetic' ? 1 + 0.4 * Math.sin(S.angle * R) : 1;
  const KA = Bq.kin ? kinAnnual(ctx, Bq, blkG, lat) : null;
  const b0 = Bq.kin
    ? t.add(
        'b0',
        G[0],
        'Screen block (kinetic blades, annual)',
        'b₀',
        'clamp({blockK}, 0, 0.95)',
        '',
        [['blockK', KA!.block, '', 'geometry']],
        (b) => clamp(b, 0, 0.95),
      )
    : t.add(
        'b0',
        G[0],
        'Screen block (panels)',
        'b₀',
        'clamp((1 − {open}) · {motifF} · {dₙ} · {angleF}, 0, 0.95)',
        '',
        [
          ['open', Bq.oavg, '', 'geometry'],
          ['motifF', mk[1], '', 'table'],
          ['dₙ', 'dn', '', 'step'],
          ['angleF', af, '', 'design'],
        ],
        (o, m, d, a) => clamp((1 - o) * m * d * a, 0, 0.95),
      );
  const az0 = S.az * R;
  const bf = t.add(
    'bf',
    G[0],
    'Vertical fin block',
    'b_f',
    '{fin} > 0 ? clamp(0.9 · {finD} / 100 / {fin} · (0.5 + 0.5 · |sin {az}|), 0, 0.6) : 0',
    '',
    [
      ['fin', S.fin, 'm', 'design'],
      ['finD', S.finD, 'cm', 'design'],
      ['az', az0, 'rad', 'design'],
    ],
    (fin, finD, a) => (fin > 0 ? clamp(((0.9 * finD) / 100 / fin) * (0.5 + 0.5 * Math.abs(Math.sin(a))), 0, 0.6) : 0),
  );
  const bo = t.add(
    'bo',
    G[0],
    'Overhang block',
    'b_o',
    '{oh} > 0 ? clamp({oh} / 160 · (0.5 + 0.5 · |cos {az}|), 0, 0.6) : 0',
    '',
    [
      ['oh', S.oh, 'cm', 'design'],
      ['az', az0, 'rad', 'design'],
    ],
    (oh, a) => (oh > 0 ? clamp((oh / 160) * (0.5 + 0.5 * Math.abs(Math.cos(a))), 0, 0.6) : 0),
  );
  const bp = t.add(
    'bp',
    G[0],
    'Planter block',
    'b_p',
    'clamp({pl} / 100 · 0.3, 0, 0.25)',
    '',
    [['pl', S.pl, 'cm', 'design']],
    (pl) => clamp((pl / 100) * 0.3, 0, 0.25),
  );
  const acc = t.add(
    'acc',
    G[0],
    'Facade components block (v2)',
    'b_c',
    '{accBlock}',
    '',
    [['accBlock', accBlock(S), '', 'design']],
    (a) => a,
  );
  const block = t.add(
    'block',
    G[0],
    'Total shading block',
    'block',
    'min(0.97, 1 − (1 − {b₀}) · (1 − {b_f}) · (1 − {b_o}) · (1 − {b_p}) · (1 − {b_c}))',
    '',
    [
      ['b₀', 'b0', '', 'step'],
      ['b_f', 'bf', '', 'step'],
      ['b_o', 'bo', '', 'step'],
      ['b_p', 'bp', '', 'step'],
      ['b_c', 'acc', '', 'step'],
    ],
    (a, b, c, d, x) => Math.min(0.97, 1 - (1 - a) * (1 - b) * (1 - c) * (1 - d) * (1 - x)),
  );
  // --- cooling (OTTV)
  const Fin = t.add(
    'Fin',
    G[1],
    'Inward-flowing fraction of absorbed heat',
    'F_in',
    '0.2 · (0.5 + 0.5 · {ε}) · (1 + 0.08 · log₁₀({k} + 1))',
    '',
    [
      ['ε', 'e', '', 'step'],
      ['k', 'k', 'W/mK', 'step'],
    ],
    (ee, kk) => 0.2 * (0.5 + 0.5 * ee) * (1 + 0.08 * Math.log10(kk + 1)),
  );
  const tr = t.add(
    'tr',
    G[1],
    'Solar transmission through the screen',
    'τ',
    '1 − {block} + {block} · (1 − {α}) · {F_in} + {block} · {α} · 0.05',
    '',
    [
      ['block', 'block', '', 'step'],
      ['α', 'al', '', 'step'],
      ['F_in', 'Fin', '', 'step'],
    ],
    (b, a, f) => 1 - b + b * (1 - a) * f + b * a * 0.05,
  );
  const ott = (sc: number, bl: number) => 0.7 * 2.2 * (1 - wwr) * 15 * (1 - 0.4 * bl) + 5.8 * wwr * 5 + sc * wwr * sf;
  const base = t.add(
    'base',
    G[1],
    'OTTV of bare glazing (no screen)',
    'OTTV₀',
    '0.7 · 2.2 · (1 − {WWR}) · 15 + 5.8 · {WWR} · 5 + 0.64 · {WWR} · {SF}',
    'W/m²',
    [
      ['WWR', 'wwr', '', 'step'],
      ['SF', 'sf', 'W/m²', 'step'],
    ],
    () => ott(0.64, 0),
  );
  const sc = t.add(
    'sc',
    G[1],
    'Shading coefficient with the screen',
    'SC',
    '0.64 · {τ}',
    '',
    [['τ', 'tr', '', 'step']],
    (x) => 0.64 * x,
  );
  const o = t.add(
    'ottv',
    G[1],
    'OTTV (wall conduction + glass conduction + solar gain)',
    'OTTV',
    '0.7 · 2.2 · (1 − {WWR}) · 15 · (1 − 0.4 · {block}) + 5.8 · {WWR} · 5 + {SC} · {WWR} · {SF}',
    'W/m²',
    [
      ['WWR', 'wwr', '', 'step'],
      ['block', 'block', '', 'step'],
      ['SC', 'sc', '', 'step'],
      ['SF', 'sf', 'W/m²', 'step'],
    ],
    (w, b, s, f) => 0.7 * 2.2 * (1 - w) * 15 * (1 - 0.4 * b) + 5.8 * w * 5 + s * w * f,
  );
  // --- energy
  const kW = t.add(
    'kW',
    G[2],
    'Peak cooling load',
    'kW',
    '{OTTV} · {A} / 1000 · 1.15',
    'kW',
    [
      ['OTTV', 'ottv', 'W/m²', 'step'],
      ['A', 'A', 'm²', 'step'],
    ],
    (x, a) => ((x * a) / 1000) * 1.15,
  );
  const kW0 = ((base * A) / 1000) * 1.15;
  const fl = t.add(
    'fl',
    G[2],
    'Equivalent full-load hours',
    'h_fl',
    'clamp(3200 − 40 · |{lat}|, 1400, 3200)',
    'h',
    [['lat', lat, '°', 'design']],
    (l) => clamp(3200 - 40 * Math.abs(l), 1400, 3200),
  );
  const ec = t.add(
    'ec',
    G[2],
    'Annual cooling electricity',
    'E',
    '{kW} · {h_fl} / 3.2 (COP)',
    'kWh',
    [
      ['kW', 'kW', 'kW', 'step'],
      ['h_fl', 'fl', 'h', 'step'],
    ],
    (x, f) => (x * f) / 3.2,
  );
  const ec0 = (kW0 * fl) / 3.2;
  t.add(
    'ec0',
    G[2],
    'Annual cooling electricity, bare glazing',
    'E₀',
    '{OTTV₀} · {A} / 1000 · 1.15 · {h_fl} / 3.2',
    'kWh',
    [
      ['OTTV₀', 'base', 'W/m²', 'step'],
      ['A', 'A', 'm²', 'step'],
      ['h_fl', 'fl', 'h', 'step'],
    ],
    (b, a, f) => (((b * a) / 1000) * 1.15 * f) / 3.2,
  );
  // --- daylight
  const wh = wwr * 3.2,
    sill = (3.2 - wh) / 2,
    head = sill + wh;
  const Lc = t.add(
    'Lc',
    G[3],
    'Daylight decay length',
    'L_c',
    '2.2 · max(0.3, {head} − 0.76)',
    'm',
    [['head', head, 'm', 'geometry']],
    (hd) => 2.2 * Math.max(0.3, hd - 0.76),
  );
  const Dpf = (bl: number) => 28 * 0.7 * (1 - bl + bl * al * 0.3) * wwr * 0.8 * (1 + 0.3 * bl * al);
  t.add(
    'Dpf',
    G[3],
    'Daylight factor at the window',
    'DF₀',
    '28 · 0.7 · (1 − {block} + {block} · {α} · 0.3) · {WWR} · 0.8 · (1 + 0.3 · {block} · {α})',
    '%',
    [
      ['block', 'block', '', 'step'],
      ['α', 'al', '', 'step'],
      ['WWR', 'wwr', '', 'step'],
    ],
    (b, a, w) => 28 * 0.7 * (1 - b + b * a * 0.3) * w * 0.8 * (1 + 0.3 * b * a),
  );
  const dft = t.add(
    'dft',
    G[3],
    'Daylight factor needed for 300 lx',
    'DF*',
    '30000 / {E50}',
    '%',
    [['E50', S.epw ? S.epw.E50 : 20000, 'lx', 'climate']],
    (x) => 30000 / x,
  );
  const sda = (bl: number) => {
    let n = 0;
    for (let q = 0; q < 40; q++) if (Dpf(bl) * Math.exp(((-(q + 0.5) / 40) * S.fd) / Lc) >= dft) n++;
    return (n / 40) * 100;
  };
  const sDA = t.add(
    'sDA',
    G[3],
    'Spatial daylight autonomy (40 points across the room)',
    'sDA',
    'share of x with {DF₀} · e^(−x/{L_c}) ≥ {DF*}, x over depth {fd}',
    '%',
    [
      ['DF₀', 'Dpf', '%', 'step'],
      ['L_c', 'Lc', 'm', 'step'],
      ['DF*', 'dft', '%', 'step'],
      ['fd', S.fd, 'm', 'design'],
    ],
    (d0, lc, df, fd) => {
      let n = 0;
      for (let q = 0; q < 40; q++) if (d0 * Math.exp(((-(q + 0.5) / 40) * fd) / lc) >= df) n++;
      return (n / 40) * 100;
    },
  );
  const sDA0 = sda(0);
  // --- direct sun
  t.add(
    'ASE',
    G[4],
    'Annual sunlight exposure',
    'ASE',
    'clamp(100 · (1 − {block})^1.5 · {WWR} · {SF} / 130 · 1.1, 0, 100)',
    '%',
    [
      ['block', 'block', '', 'step'],
      ['WWR', 'wwr', '', 'step'],
      ['SF', 'sf', 'W/m²', 'step'],
    ],
    (b, w, f) => clamp(((100 * Math.pow(1 - b, 1.5) * w * f) / 130) * 1.1, 0, 100),
  );
  // --- wind
  const rr = (S.wd - S.az) * R,
    cs = Math.cos(rr);
  const Cp = t.add(
    'Cp',
    G[5],
    'Pressure coefficient (wind angle to the facade)',
    'Cp',
    'cos(θ) ≥ 0 ? 0.8 · cos(θ) : 0.35 · cos(θ), θ = ({wd} − {az}) °',
    '',
    [
      ['wd', S.wd, '°', 'design'],
      ['az', S.az, '°', 'design'],
    ],
    (wd, az) => {
      const c = Math.cos((wd - az) * R);
      return c >= 0 ? 0.8 * c : 0.35 * c;
    },
  );
  const v = t.add(
    'v',
    G[5],
    'Wind speed at mid-height (power law)',
    'v',
    '{ws} · (clamp({h} / 2, 3, 100) / 10)^0.25',
    'm/s',
    [
      ['ws', S.ws, 'm/s', 'design'],
      ['h', S.h, 'm', 'design'],
    ],
    (ws, h) => ws * Math.pow(clamp(h / 2, 3, 100) / 10, 0.25),
  );
  const load = t.add(
    'load',
    G[5],
    'Wind load on the screen',
    'q',
    '0.5 · 1.2 · {v}² / 1000 · |{Cp}| · (0.5 + 0.5 · (1 − {open})) · (1 − {windMit})',
    'kPa',
    [
      ['v', 'v', 'm/s', 'step'],
      ['Cp', 'Cp', '', 'step'],
      ['open', Bq.oavg, '', 'geometry'],
      ['windMit', MF.windMit, '', 'geometry'],
    ],
    (vv, cp, oa, wm) => ((0.5 * 1.2 * vv * vv) / 1000) * Math.abs(cp) * (0.5 + 0.5 * (1 - oa)) * (1 - wm),
  );
  void cs;
  // --- cost (base model; stages below add glazing, structure and economics)
  const nB = Bq.kin ? Bq.cells.filter((q) => !q.out).length : 0;
  const screen = Bq.kin
    ? Bq.cells.reduce((s, q) => s + (q.out ? 0 : q.kw! * q.fill! * q.ch * q.cw), 0) * S.thick * 11 * 2.2 * cf
    : t.add(
        'capScreen',
        G[6],
        'Screen cost',
        'C_s',
        '{A} · (1 − {open}) · {thick} · 11 · {motifCost} · {matCost}',
        'US$',
        [
          ['A', 'A', 'm²', 'step'],
          ['open', Bq.oavg, '', 'geometry'],
          ['thick', S.thick, 'mm', 'design'],
          ['motifCost', mk[2], '', 'table'],
          ['matCost', cf, '', 'table'],
        ],
        (a, op, th, m, c) => a * (1 - op) * th * 11 * m * c,
      );
  const capex = {
    screen,
    fab: Bq.kin ? 0 : ((A * S.depth) / 100) * 45 * mk[2],
    act: nB * S.kactc,
    fin: S.fin > 0 ? (((S.w / S.fin) * S.h * S.finD) / 100) * 55 : 0,
    oh: S.oh > 0 ? ((S.w * nf * S.oh) / 100) * 70 : 0,
    pl: S.pl > 0 ? ((S.w * nf * S.pl) / 100) * 120 : 0,
  };
  const capexTot = t.add(
    'capex',
    G[6],
    'Capital cost (screen + fabrication + actuators + fins + overhangs + planters)',
    'C',
    '{screen} + {fab} + {act} + {fin} + {oh} + {pl}',
    'US$',
    [
      ['screen', capex.screen, 'US$', 'step'],
      ['fab', capex.fab, 'US$', 'design'],
      ['act', capex.act, 'US$', 'design'],
      ['fin', capex.fin, 'US$', 'design'],
      ['oh', capex.oh, 'US$', 'design'],
      ['pl', capex.pl, 'US$', 'design'],
    ],
    (a, b, c, d, x, y) => [a, b, c, d, x, y].reduce((s, z) => s + z, 0),
  );
  void sDA0;
  void ec0;
  // steps recorded for display only (their values flow on through the recorder)
  void [e, k, dn, b0, bf, bo, bp, acc, Fin, tr, sc];
  return { rec: t, out: { ottv: o, base, block, sDA, load, kW, ec, cost: capexTot, sf, Cp, v } };
}

const numericKeys = (r: Metrics): string[] =>
  Object.keys(r).filter((key) => typeof (r as unknown as Record<string, unknown>)[key] === 'number');
function snap(r: Metrics): Record<string, number> {
  const o: Record<string, number> = {};
  for (const key of numericKeys(r)) o[key] = (r as unknown as Record<string, number>)[key];
  if (r.capex) o['capex total'] = Object.values(r.capex).reduce((s: number, v) => s + (v as number), 0);
  return o;
}
function diff(stage: string, fn: string, a: Record<string, number>, b: Record<string, number>): StageDiff {
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  return {
    stage,
    fn,
    changed: keys
      .filter((key) => !(Object.is(a[key], b[key]) || (a[key] === undefined && b[key] === undefined)))
      .map((key) => ({ key, before: a[key] ?? NaN, after: b[key] ?? NaN })),
  };
}

/** Explain the current design. `hour` picks the hourly step to break down (index into the year). */
export function groundTruth(ctx: Ctx, hour: number | null = null): GroundTruth {
  // work on a copy so caches and lastCalc of the live context stay untouched
  const c = createCtx({ ...ctx.S, ov: { ...ctx.S.ov } }, ctx.rng);
  c.osm = ctx.osm;
  c.xt = ctx.xt;
  c.SUN = ctx.SUN;
  c.KSTRIDE = ctx.KSTRIDE;
  const S = c.S;
  const Bq = ctx.B!;
  c.B = Bq;
  const blk = ctxBlock(c),
    sf0 = solarFactor(c, blk),
    lat = S.lat;
  const { rec, out } = explainBase(c, Bq, sf0, lat, blk);
  // replay the calc() chain (single orientation) and record what each stage changes
  const stages: StageDiff[] = [];
  const r = calcBase(c, Bq, sf0, lat, blk);
  let prev = snap(r);
  const step = (stage: string, fn: string, f: () => void) => {
    f();
    const now = snap(r);
    stages.push(diff(stage, fn, prev, now));
    prev = now;
  };
  stages.push({
    stage: 'Base model',
    fn: 'calcBase',
    changed: Object.entries(prev).map(([key, after]) => ({ key, before: NaN, after })),
  });
  step('Glazing', 'applyGlazing', () => applyGlazing(S, r));
  step('Daylight grid', 'applyDaylightGrid', () => applyDaylightGrid(S, r));
  let rt = r;
  step('Facade typology', 'applyTypology', () => {
    rt = applyTypology(c, r, blk, lat);
    Object.assign(r, rt);
  });
  step('Structure and economics', 'structOf + reecon', () => {
    const st = structOf(S, Bq, r, 1);
    r.str = st;
    r.capex = { ...r.capex, frame: st.capex };
    if (hasComponents(S)) {
      const a = accCapex(S);
      if (a > 0) r.capex = { ...r.capex, acc: a };
    }
    reecon(S, r, 1);
    r.dgp = dgpOf(r, Bq);
    r.n = 1;
  });
  step('Glare, comfort, heat island and wind field', 'dgp2 + comfortOf + uhiOf + windField', () => {
    r.dgp = dgp2(S, r, Bq);
    if (S.dgpMode === 'wienold') r.dgp = dgpWienold(c, r, Bq);
    r.comfort = comfortOf(S, r, false);
    r.comfortBare = comfortOf(S, r, true);
    r.uhi = uhiOf(S, r, Bq);
    const f = windField(c, r.Cp == null ? 0.5 : r.Cp, Bq && Bq.oavg != null ? Bq.oavg : 0.4);
    r.wpk = f.peak;
    r.wkpa = (0.5 * 1.2 * Math.pow(r.v || S.ws * 1.5, 2) * Math.abs(f.peak)) / 1000;
  });
  void aggregate;
  // the real model, for the final check
  const c2 = createCtx({ ...ctx.S, ov: { ...ctx.S.ov } }, ctx.rng);
  c2.osm = ctx.osm;
  c2.xt = ctx.xt;
  c2.SUN = ctx.SUN;
  c2.KSTRIDE = ctx.KSTRIDE;
  c2.B = Bq;
  const base = calcBase(c2, Bq, sf0, lat, blk),
    model = S.env360 ? null : calc(c2, Bq, sf0, lat, blk);
  const final: FinalCheck[] = [];
  // with the hourly model on, calcBase swaps in the simulated energy, sDA and ASE; the instant steps above explain the rest
  const keys = S.hourly
    ? (['ottv', 'base', 'block', 'load', 'sf', 'Cp', 'v'] as const)
    : (['ottv', 'base', 'block', 'sDA', 'load', 'kW', 'ec', 'sf', 'Cp', 'v'] as const);
  for (const key of keys)
    final.push({
      key: 'base ' + key,
      trace: out[key],
      model: (base as unknown as Record<string, number>)[key],
      match: Object.is(out[key], (base as unknown as Record<string, number>)[key]),
    });
  final.push({ key: 'base cost', trace: out.cost, model: base.cost, match: Object.is(out.cost, base.cost) });
  if (model)
    for (const key of ['ottv', 'sDA', 'ASE', 'kWh', 'cost', 'pay', 'npv', 'load', 'dgp'] as const) {
      const a = (r as unknown as Record<string, number>)[key],
        b = (model as unknown as Record<string, number>)[key];
      final.push({ key, trace: a, model: b, match: Object.is(a, b) });
    }
  return {
    steps: rec.steps,
    stages,
    final,
    env360: !!S.env360,
    hourly: S.hourly ? explainHourly(S, out.block, blk, Bq, hour) : null,
  };
}

const MONTH_START = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 365];
const monthOf = (doy0: number) => {
  let m = 0;
  while (m < 11 && doy0 >= MONTH_START[m + 1]) m++;
  return m;
};

/** Replay hourlyRun with monthly totals and one hour broken down; checks the totals against hourlyRun. */
export function explainHourly(
  S: DesignParams,
  block0In: number,
  blk: BlockFn | null | undefined,
  Bk: Build | null,
  pick: number | null,
): HourlyTrace {
  const block0 = block0In;
  const A = area(S),
    wwr = S.wwr / 100,
    mt = MATERIALS[S.mat],
    al = S.alb / 100,
    Uw = 2.2,
    Uf = 5.8,
    SC0 = 0.64,
    Ua = 0.7 * Uw * (1 - wwr) * A + Uf * wwr * A,
    Hs: SunHour[] = S.epw ? S.epw.d : synthHours(S.lat),
    Lc = 2.2 * Math.max(0.3, ((S.wwr / 100) * 3.2) / 2 - 0.76 + ((3.2 - (S.wwr / 100) * 3.2) / 2) * 0);
  const KL = Bk && Bk.kin ? Bk : null,
    Fin = 0.2 * (0.5 + 0.5 * mt[2]) * (1 + 0.08 * Math.log10(mt[3] + 1)),
    tr = 1 - block0 + block0 * (1 - al) * Fin + block0 * al * 0.05,
    sc = SC0 * tr;
  const b1 = ((0.9 * S.finD) / 100 / Math.max(S.fin, 0.1)) * (0.5 + 0.5 * Math.abs(Math.sin(S.az * R))),
    bo1 = (S.oh / 160) * (0.5 + 0.5 * Math.abs(Math.cos(S.az * R))),
    bAdd0 =
      S.fin > 0 || S.oh > 0 ? 1 - (1 - clamp(S.fin > 0 ? b1 : 0, 0, 0.6)) * (1 - clamp(S.oh > 0 ? bo1 : 0, 0, 0.6)) : 0,
    acc = accBlock(S),
    bAdd = acc > 0 ? 1 - (1 - bAdd0) * (1 - acc) : bAdd0;
  let ec = 0,
    ec0 = 0,
    kWmax = 0,
    kWmax0 = 0,
    occH = 0;
  const sumDA = new Array<number>(40).fill(0),
    sumASE = new Array<number>(40).fill(0);
  const months = Array.from({ length: 12 }, (_v, m) => ({ m: m + 1, hours: 0, occH: 0, ec: 0, ec0: 0, peak: 0 }));
  let detail: HourDetail | null = null;
  Hs.forEach((r, i) => {
    const doy0 = Math.floor(i / 24) % 365,
      mo = months[monthOf(doy0)];
    const want = pick === i;
    if (r.al <= 0) {
      if (want)
        detail = {
          index: i,
          month: mo.m,
          day: doy0 - MONTH_START[mo.m - 1] + 1,
          hour: i % 24,
          values: [{ name: 'Sun below the horizon', value: (r.al * 180) / Math.PI, unit: '°', note: 'hour skipped' }],
        };
      return;
    }
    mo.hours++;
    const blocked = blk && blk(r),
      beam = blocked ? 0 : Math.max(0, Math.cos(r.al) * Math.cos(r.az - S.az * R)) * r.dni,
      Ivert = beam + 0.5 * r.dhi + 0.1 * r.ghi,
      ta = r.ta != null ? r.ta : 28;
    const KH = KL ? kinHour(S, r, blk, KL) : null,
      Qs =
        (KL
          ? SC0 * (beam * (1 - KH!.fb) + (0.5 * r.dhi + 0.1 * r.ghi) * (1 - KH!.fd)) * wwr * A
          : Ivert * sc * wwr * A) *
        (1 - bAdd),
      Qs0 = Ivert * SC0 * wwr * A,
      Qcond = Ua * (ta - S.tset),
      hh = r.h != null ? r.h : 0,
      occFlag = hh >= S.occS && hh < S.occE;
    const load = Math.max(0, Qcond + Qs),
      load0 = Math.max(0, Qcond + Qs0);
    kWmax = Math.max(kWmax, load / 1000);
    kWmax0 = Math.max(kWmax0, load0 / 1000);
    mo.peak = Math.max(mo.peak, load / 1000);
    let COP = NaN,
      daylit = 0,
      aseHit = false;
    if (occFlag) {
      COP = clamp(3.4 - 0.02 * Math.max(0, ta - 30), 2.2, 3.6);
      ec += load / COP;
      ec0 += load0 / COP;
      mo.ec += load / COP / 1000;
      mo.ec0 += load0 / COP / 1000;
      mo.occH++;
      occH++;
      const bk = KL ? KH!.fd : block0,
        Dp = 28 * 0.7 * (1 - bk * (1 - bAdd) + bk * al * 0.3) * wwr * 0.8;
      for (let q = 0; q < 40; q++) {
        const x = ((q + 0.5) / 40) * S.fd,
          DF = Dp * Math.exp(-x / Math.max(Lc, 0.3));
        if (DF >= 1.5) {
          sumDA[q]++;
          daylit++;
        }
      }
      const Idir = blocked ? 0 : Math.max(0, Math.cos(r.al) * Math.cos(r.az - S.az * R)) * r.dni,
        luxDir = Idir * (KL ? 1 - KH!.fb : 1 - block0) * 110;
      if (luxDir >= 1000) {
        for (let q = 0; q < 40; q++) if (q < 8) sumASE[q]++;
        aseHit = true;
      }
    }
    if (want)
      detail = {
        index: i,
        month: mo.m,
        day: doy0 - MONTH_START[mo.m - 1] + 1,
        hour: hh,
        values: [
          { name: 'Sun altitude', value: (r.al * 180) / Math.PI, unit: '°' },
          { name: 'Sun azimuth', value: (r.az * 180) / Math.PI, unit: '°' },
          { name: 'Direct sun blocked by context', value: blocked ? 1 : 0, unit: '', note: blocked ? 'yes' : 'no' },
          { name: 'Beam on the facade (DNI · cos θ)', value: beam, unit: 'W/m²' },
          { name: 'Irradiance on the facade (beam + ½ diffuse + 0.1 · global)', value: Ivert, unit: 'W/m²' },
          { name: 'Air temperature', value: ta, unit: '°C' },
          { name: 'Solar gain through the glass Qs', value: Qs, unit: 'W' },
          { name: 'Conduction Qcond = UA · (Ta − Tset)', value: Qcond, unit: 'W' },
          { name: 'Cooling load max(0, Qcond + Qs)', value: load, unit: 'W' },
          { name: 'Occupied', value: occFlag ? 1 : 0, unit: '', note: occFlag ? 'yes' : 'no' },
          { name: 'COP', value: COP, unit: '' },
          { name: 'Room points daylit (DF ≥ 1.5 %)', value: daylit, unit: 'of 40' },
          {
            name: 'Counts towards ASE (≥ 1000 lx direct)',
            value: aseHit ? 1 : 0,
            unit: '',
            note: aseHit ? 'yes' : 'no',
          },
        ],
      };
  });
  const sDA = (sumDA.filter((x) => x >= 0.5 * occH).length / 40) * 100,
    ASE = (sumASE.filter((x) => x > 250).length / 40) * 100;
  const ref = hourlyRun(S, block0, blk, Bk);
  const res = { occH, ec: ec / 1000, ec0: ec0 / 1000, kW: kWmax, kW0: kWmax0, sDA, ASE };
  const match = (Object.keys(res) as (keyof typeof res)[]).every((key) => Object.is(res[key], ref[key]));
  return { ...res, months, hour: detail, match };
}

/** Rows for CSV / JSON export. */
export function groundTruthRows(g: GroundTruth): Record<string, string | number | boolean>[] {
  return g.steps.map((s) => ({
    group: s.group,
    step: s.label,
    symbol: s.sym,
    formula: s.formula,
    with_values: s.subst,
    value: s.value,
    unit: s.unit,
    inputs: s.inputs.map((i) => `${i.name}=${fmt(i.value)}${i.unit ? ' ' + i.unit : ''} (${i.src})`).join('; '),
    check: s.check,
  }));
}

export const groundTruthCsv = (g: GroundTruth): string => {
  const rows = groundTruthRows(g),
    head = Object.keys(rows[0] ?? { group: '' }),
    q = (x: unknown) => '"' + String(x).replace(/"/g, '""') + '"';
  return [head.join(','), ...rows.map((r) => head.map((h) => q(r[h])).join(','))].join('\n');
};
