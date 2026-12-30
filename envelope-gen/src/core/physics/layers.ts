// Seven per-panel analysis layers + worst-issue map + cross-layer insight. Legacy "ANALYSIS LAYERS" script:
// `blocked`, `selfShade`, `svf`, `sunSamples`, `L`, `XT`, `SEV`, `worstOf`, `insight`, `stat`.
import { clamp, R } from '../../lib/math';
import type { Ctx, LayerTargets, TargetKey } from '../context';
import { contextBoxes } from '../climate/irradiance';
import { designIrr, sunSamples } from '../climate/sun';
import { ORIENTATIONS } from '../data/tables';
import type { Box6 } from '../context';
import type { Cell, DesignParams, LayerStat, SunPos } from '../types';
import { heatCol, heatVal, runoffVal, windVal } from './wind';

export type LayerKey = TargetKey;
export const LAYER_KEYS: LayerKey[] = ['daylight', 'glare', 'sky', 'shadow', 'surface', 'pressure', 'carbon'];

const fin = Number.isFinite;
const oOf = (c: Cell) => (fin(c.o) ? c.o : 0.5);
const zOf = (S: DesignParams, c: Cell) => clamp(S.h - c.y, 0, 500);
const vlt = (ctx: Ctx) => (ctx.M && fin(ctx.M.gV as number) ? (ctx.M.gV as number) : 0.7);
const dirF = (S: DesignParams) => 1 + 0.25 * Math.cos((S.az - (S.lat >= 0 ? 180 : 0)) * R);

/** Does a context building block the ray from this panel towards the sun? Legacy `blocked`. */
export function blocked(S: DesignParams, c: Cell, s: SunPos, bx: Box6[]): boolean {
  if (!bx.length || s.al <= 0) return false;
  const r = s.az - S.az * R,
    dd = [-Math.sin(r) * Math.cos(s.al), Math.sin(s.al), Math.cos(r) * Math.cos(s.al)];
  if (dd[2] <= 1e-6) return false;
  const o = [c.x - S.w / 2, zOf(S, c) - S.h / 2, 0];
  return bx.some((b) => {
    let t0 = 0,
      t1 = 1e9;
    for (let a = 0; a < 3; a++) {
      const lo = b[a * 2] - o[a],
        hi = b[a * 2 + 1] - o[a],
        d = dd[a];
      if (Math.abs(d) < 1e-9) {
        if (0 < lo || 0 > hi) return false;
      } else {
        let u = lo / d,
          v = hi / d;
        if (u > v) {
          const z = u;
          u = v;
          v = z;
        }
        t0 = Math.max(t0, u);
        t1 = Math.min(t1, v);
      }
    }
    return t0 <= t1;
  });
}

/** Does the panel's own overhang or fin shade it? Legacy `selfShade`. */
export function selfShade(S: DesignParams, c: Cell, s: SunPos): boolean {
  const r = s.az - S.az * R,
    cs = Math.cos(r);
  if (cs <= 0.02 || s.al <= 0) return false;
  const nf = Math.max(1, Math.round(S.h / 3.2)),
    fb = S.h / nf;
  if (S.oh > 0 && ((S.oh / 100) * Math.tan(s.al)) / cs > c.y % fb) return true;
  if (S.fin > 0 && S.finD > 0) {
    const u = c.x % S.fin,
      dist = r > 0 ? u : S.fin - u;
    if ((S.finD / 100) * Math.abs(Math.tan(r)) > dist) return true;
  }
  return false;
}

/** Sky view factor proxy. Legacy `svf`. */
export function svf(S: DesignParams, c: Cell): number {
  const base = 0.55 + 0.45 * clamp(zOf(S, c) / Math.max(S.h, 12), 0, 1),
    ox = c.x - S.w / 2,
    oy = zOf(S, c) - S.h / 2;
  let bl = 0;
  contextBoxes(S).forEach((b) => {
    const el = Math.atan2(b[3] - oy, b[4]);
    if (el <= 0) return;
    const w = Math.abs(Math.atan2(b[1] - ox, b[4]) - Math.atan2(b[0] - ox, b[4]));
    bl += (el / (Math.PI / 2)) * (w / Math.PI);
  });
  return base * (1 - Math.min(0.9, bl));
}

const ambient = (S: DesignParams) => 33 - 0.28 * Math.abs(S.lat);
const DENS: Record<string, number> = {
    alu: 2700,
    steel: 7850,
    terra: 2000,
    hdpe: 950,
    wood: 500,
    gfrc: 2100,
    bronze: 2700,
    // #010 market materials
    acp: 1380,
    fcb: 1400,
    hpl: 1350,
    wpc: 1200,
    stone: 2600,
    ceramic: 2300,
  },
  EF: Record<string, number> = {
    alu: 8.2,
    steel: 2.4,
    terra: 0.45,
    hdpe: 1.5,
    wood: 0.4,
    gfrc: 0.9,
    bronze: 8.6,
    // #010 market materials (ICE v3 typical values, estimate)
    acp: 5.5,
    fcb: 1.1,
    hpl: 1.7,
    wpc: 1.6,
    stone: 0.1,
    ceramic: 0.78,
  };
const matKey = (S: DesignParams, c: Cell) =>
  S.mat2 === 'none' ? S.mat : (S.msplitDir === 'h' ? c.x / S.w : c.y / S.h) < S.msplit / 100 ? S.mat : S.mat2;
const sc = (h: number, s: number, l: number) => `hsl(${h},${s}%,${l}%)`,
  mix = (a: number, b: number, v: number) => a + (b - a) * v;

export interface LayerDef {
  n: string;
  u: string;
  lo: string;
  hi: string;
  pal: (v: number) => string;
  raw: (ctx: Ctx, c: Cell) => number;
  norm: (r: number) => number;
  fmt: (r: number) => string;
  info: string;
  conf: string;
}

export const LAYERS: Record<LayerKey, LayerDef> = {
  daylight: {
    n: 'Daylight',
    u: '% DF',
    lo: '0',
    hi: '5+',
    pal: (v) => sc(mix(215, 45, v), mix(55, 85, v), mix(22, 70, v)),
    raw: (ctx, c) => 27 * vlt(ctx) * (ctx.S.wwr / 100) * (0.08 + 0.92 * oOf(c)) * svf(ctx.S, c) * dirF(ctx.S),
    norm: (r) => clamp(r / 5, 0, 1),
    fmt: (r) => r.toFixed(1) + ' %',
    info: 'Daylight factor behind each panel. Open panels, high floors and equator-facing sides let in more light. Good range is 2–6 %.',
    conf: 'Approximate. Check with Radiance before using it for certification.',
  },
  glare: {
    n: 'Glare',
    u: 'DGP',
    lo: '20',
    hi: '55',
    pal: (v) => sc(mix(160, 0, v), 70, mix(55, 45, v)),
    raw: (ctx, c) => {
      const S = ctx.S,
        s = ctx.SUN;
      let I = 0.15 * svf(S, c) * oOf(c);
      if (s.al > 0) {
        const cs = Math.cos(s.az - S.az * R),
          hit = Math.max(0, Math.cos(s.al) * cs);
        if (hit > 0 && !blocked(S, c, s, contextBoxes(S))) {
          const low = 0.55 + 0.45 * (1 - clamp(s.al / (70 * R), 0, 1)),
            sh = selfShade(S, c, s) ? 0.25 : 1;
          I += (oOf(c) * 0.85 + 0.1) * hit * low * sh * (vlt(ctx) / 0.78);
        }
      }
      return 20 + 35 * clamp(I, 0, 1);
    },
    norm: (r) => clamp((r - 20) / 35, 0, 1),
    fmt: (r) => r.toFixed(0) + ' %',
    info: 'Daylight glare probability at the design sun. Below 35 % is imperceptible, above 45 % is intolerable. Tinted glass and deeper shading lower it.',
    conf: 'Approximate. Check with a glare simulation before using it for certification.',
  },
  sky: {
    n: 'Sky view',
    u: 'SVF',
    lo: '0',
    hi: '1',
    pal: (v) => sc(mix(205, 195, v), mix(30, 80, v), mix(24, 68, v)),
    raw: (ctx, c) => svf(ctx.S, c) * (0.4 + 0.6 * oOf(c)),
    norm: (r) => clamp(r, 0, 1),
    fmt: (r) => (r * 100).toFixed(0) + ' %',
    info: 'How much open sky a person behind this panel can see. It drops on lower floors, behind context buildings and behind solid panels.',
    conf: 'Simplified geometric estimate, not a full sky-dome calculation.',
  },
  shadow: {
    n: 'Sun hours',
    u: '% yr',
    lo: '0',
    hi: '100',
    pal: (v) => sc(mix(270, 38, v), mix(55, 90, v), mix(26, 56, v)),
    raw: (ctx, c) => {
      const S = ctx.S;
      const ss = sunSamples(S.lat, S.az);
      if (!ss.length) return 0;
      const bx = contextBoxes(S);
      let lit = 0;
      ss.forEach((s) => {
        if (!blocked(S, c, s, bx) && !selfShade(S, c, s)) lit++;
      });
      return lit / ss.length;
    },
    norm: (r) => clamp(r, 0, 1),
    fmt: (r) => (r * 100).toFixed(0) + ' %',
    info: 'Share of the facade’s possible direct-sun hours that reach each panel over the year, after context buildings, overhangs and fins. Lower means more shaded.',
    conf: 'Sampled estimate (12 months × 7 hours), not a full 8,760-hour run.',
  },
  surface: {
    n: 'Surface temp',
    u: '°C',
    lo: '25',
    hi: '65',
    pal: (v) => heatCol(v),
    raw: (ctx, c) => {
      const S = ctx.S,
        s = ctx.SUN,
        Ta = ambient(S);
      if (s.al <= 0) return Ta;
      const I0 = designIrr(s),
        cs = Math.cos(s.az - S.az * R),
        hit = Math.max(0, Math.cos(s.al) * cs),
        lit = hit > 0 && !blocked(S, c, s, contextBoxes(S)) && !selfShade(S, c, s) ? 1 : 0,
        I = I0.dni * hit * lit + I0.dhi * 0.5 * svf(S, c),
        h = 8 + 3.8 * S.ws * (0.8 + 0.6 * windVal(ctx, c));
      return Ta + ((1 - S.alb / 100) * I * (1 - 0.55 * oOf(c))) / h;
    },
    norm: (r) => clamp((r - 25) / 40, 0, 1),
    fmt: (r) => r.toFixed(0) + ' °C',
    info: 'Estimated panel surface temperature at the design sun and an estimated outdoor air temperature. Dark finishes and still air run hotter. Above 60 °C near the ground is a touch-burn risk.',
    conf: 'Rough estimate. Air temperature is modelled from latitude, not measured. Load an EPW file for a closer figure.',
  },
  pressure: {
    n: 'Wind load',
    u: 'kPa',
    lo: 'suction',
    hi: 'pressure',
    pal: (v) => sc(v < 0.5 ? 215 : 5, 70, 92 - Math.abs(v - 0.5) * 2 * 45),
    raw: (ctx, c) => {
      const V = Math.max(30, ctx.S.ws * 8);
      return (0.6 * V * V * (2 * windVal(ctx, c) - 0.9) * (1 - 0.65 * oOf(c))) / 1000;
    },
    norm: (r) => clamp(0.5 + r / 1.8, 0, 1),
    fmt: (r) => (r > 0 ? '+' : '') + r.toFixed(2) + ' kPa',
    info: 'Net wind load per panel at a design gust (30 m/s or 8× the mean wind, whichever is larger). Red is pressure on the windward side, blue is suction at edges and the leeward side. Open panels carry less.',
    conf: 'Simplified pressure-coefficient model. Have a wind engineer confirm loads for structural design.',
  },
  carbon: {
    n: 'Carbon',
    u: 'kg/m²',
    lo: '0',
    hi: '60+',
    pal: (v) => sc(mix(130, 35, v), mix(40, 50, v), mix(80, 30, v)),
    raw: (ctx, c) => {
      const m = matKey(ctx.S, c);
      return (((EF[m] || 1) * (DENS[m] || 2000) * ctx.S.thick) / 1000) * (1 - oOf(c));
    },
    norm: (r) => clamp(r / 60, 0, 1),
    fmt: (r) => r.toFixed(0) + ' kgCO₂e/m²',
    info: 'Embodied carbon of the screen material per square metre of facade. It scales with material, thickness and how solid the panel is. Timber, terracotta and GFRC sit low, aluminium high.',
    conf: 'Generic literature factors. Replace with project EPDs for reporting.',
  },
};

/** Is a value within its target range? Legacy `L_GOOD`. */
export const layerGood = (xt: LayerTargets, k: LayerKey, r: number): boolean => {
  switch (k) {
    case 'daylight':
      return r >= xt.daylight.min && r <= xt.daylight.max;
    case 'glare':
      return r < xt.glare.max;
    case 'sky':
      return r >= xt.sky.min;
    case 'shadow':
      return r <= xt.shadow.max;
    case 'surface':
      return r <= xt.surface.max;
    case 'pressure':
      return Math.abs(r) <= xt.pressure.max;
    case 'carbon':
      return r <= xt.carbon.max;
  }
};

/** Cached per-cell layer value. Legacy `l.val`. */
export function layerVal(ctx: Ctx, k: LayerKey, c: Cell): number {
  const x = c._x || (c._x = {});
  return k in x ? x[k] : (x[k] = LAYERS[k].raw(ctx, c));
}

/** v3 Wienold mode: glare coloured by DGP category (imperceptible, perceptible, disturbing, intolerable). */
export const GLARE_CATS: readonly [label: string, upTo: number, color: string][] = [
  ['imperceptible', 35, '#2f9e6e'],
  ['perceptible', 40, '#d9a400'],
  ['disturbing', 45, '#e0661b'],
  ['intolerable', 101, '#c53030'],
];
export const glareCatColor = (dgp: number): string => GLARE_CATS.find((g) => dgp < g[1])![2];

export function layerColor(ctx: Ctx, k: LayerKey, c: Cell): string {
  const l = LAYERS[k];
  if (c.out) return l.pal(0);
  if (k === 'glare' && ctx.S.dgpMode === 'wienold') return glareCatColor(layerVal(ctx, k, c));
  return l.pal(l.norm(layerVal(ctx, k, c)));
}

/** Severity of a value outside its target. Legacy `SEV`. */
export function severity(xt: LayerTargets, k: LayerKey, v: number): number {
  switch (k) {
    case 'daylight':
      return v < xt.daylight.min
        ? (xt.daylight.min - v) / xt.daylight.min
        : v > xt.daylight.max
          ? (v - xt.daylight.max) / xt.daylight.max
          : 0;
    case 'glare':
      return v > xt.glare.max ? (v - xt.glare.max) / xt.glare.max : 0;
    case 'sky':
      return v < xt.sky.min ? (xt.sky.min - v) / xt.sky.min : 0;
    case 'shadow':
      return v > xt.shadow.max ? (v - xt.shadow.max) / Math.max(0.05, 1 - xt.shadow.max) : 0;
    case 'surface':
      return v > xt.surface.max ? (v - xt.surface.max) / xt.surface.max : 0;
    case 'pressure':
      return Math.abs(v) > xt.pressure.max ? (Math.abs(v) - xt.pressure.max) / xt.pressure.max : 0;
    case 'carbon':
      return v > xt.carbon.max ? (v - xt.carbon.max) / xt.carbon.max : 0;
  }
}

export const WORST_COLORS: Record<LayerKey, string> = {
  daylight: '#2b6cb0',
  glare: '#c53030',
  sky: '#2c7a7b',
  shadow: '#6b46c1',
  surface: '#dd6b20',
  pressure: '#319795',
  carbon: '#718096',
};
export const OK_COLOR = '#95a3ad';
export const WORST_INFO =
  'Worst issue: each panel coloured by whichever layer is furthest outside its target range there. Grey panels are within range on every layer.';

export function worstOf(ctx: Ctx, c: Cell): LayerKey | null {
  if (c.out) return null;
  let bk: LayerKey | null = null,
    bv = 1e-6;
  LAYER_KEYS.forEach((k) => {
    const s = severity(ctx.xt, k, layerVal(ctx, k, c));
    if (s > bv) {
      bv = s;
      bk = k;
    }
  });
  return bk;
}

/** Area-weighted summary of a layer over the facade, cached per build. Legacy `stat`. */
export function layerStat(ctx: Ctx, k: LayerKey): LayerStat {
  const B = ctx.B!;
  B._xs = B._xs || {};
  if (B._xs[k]) return B._xs[k];
  let A = 0,
    s = 0,
    ok = 0,
    mn = 1e9,
    mx = -1e9;
  B.cells.forEach((c) => {
    if (c.out) return;
    const a = c.cw * c.ch || 1,
      v = layerVal(ctx, k, c);
    A += a;
    s += v * a;
    if (layerGood(ctx.xt, k, v)) ok += a;
    if (v < mn) mn = v;
    if (v > mx) mx = v;
  });
  return (B._xs[k] = A ? { mean: s / A, ok: ok / A, mn, mx } : { mean: 0, ok: 0, mn: 0, mx: 0 });
}

/** Facade-average of the heat / wind / runoff indices (0..100). */
export function baseIndexMean(ctx: Ctx, k: 'heat' | 'wind' | 'runoff'): number {
  const B = ctx.B!;
  const f = k === 'heat' ? heatVal : k === 'wind' ? windVal : runoffVal;
  let A = 0,
    s = 0;
  B.cells.forEach((c) => {
    if (c.out) return;
    const a = c.cw * c.ch || 1;
    A += a;
    s += f(ctx, c) * a;
  });
  return A ? (s / A) * 100 : 0;
}

export interface Insight {
  zone: string | null;
  layers: string[];
  tip: string;
}

/** Which facade quadrant carries the most combined risk. Legacy `insight` (returns data; the UI phrases it). */
export function insight(ctx: Ctx): Insight | null {
  const S = ctx.S,
    B = ctx.B;
  if (!B || !B.cells || !B.cells.length) return null;
  const zones: Record<string, [number, number]> = {
      'upper-left': [0, 0],
      'upper-right': [0, 1],
      'lower-left': [1, 0],
      'lower-right': [1, 1],
    },
    acc: Record<string, { tot: number; n: number; by: Record<string, number> }> = {};
  Object.keys(zones).forEach((z) => (acc[z] = { tot: 0, n: 0, by: {} }));
  const ys = B.cells.map((c) => c.y),
    ymid = (Math.min(...ys) + Math.max(...ys)) / 2;
  B.cells.forEach((c) => {
    if (c.out) return;
    const zr = c.y < ymid ? 0 : 1,
      zc = c.x < S.w / 2 ? 0 : 1,
      z = Object.keys(zones).find((k) => zones[k][0] === zr && zones[k][1] === zc)!,
      a = acc[z];
    LAYER_KEYS.forEach((k) => {
      const s = severity(ctx.xt, k, layerVal(ctx, k, c));
      a.by[k] = (a.by[k] || 0) + s;
      a.tot += s;
    });
    a.n++;
  });
  let bz: string | null = null,
    bv = -1;
  Object.keys(acc).forEach((z) => {
    const a = acc[z],
      m = a.n ? a.tot / a.n : 0;
    if (m > bv) {
      bv = m;
      bz = z;
    }
  });
  if (!bz || bv <= 0.05) return { zone: null, layers: [], tip: '' };
  const a = acc[bz],
    ranked = Object.keys(a.by)
      .sort((x, y) => a.by[y] - a.by[x])
      .slice(0, 2) as LayerKey[];
  const tip: Record<LayerKey, string> = {
    daylight: 'adding openings or clearer glazing there',
    glare: 'adding fins, overhangs or a lower-VLT glass there',
    sky: 'a less solid panel pattern there',
    shadow: 'external shading on that side',
    surface: 'a lighter finish or more ventilation there',
    pressure: 'checking frame and fixing details there',
    carbon: 'a lower-carbon material there',
  };
  return {
    zone: (bz as string).replace('-', ' '),
    layers: ranked.map((k) => LAYERS[k].n),
    tip: tip[ranked[0]] || 'extra shading there',
  };
}

/** Insight sentence (copy per the design spec, no em dash). */
export function insightText(ctx: Ctx): string {
  const S = ctx.S;
  const ins = insight(ctx);
  if (!ins) return '';
  const o = ORIENTATIONS[S.az];
  if (!ins.zone) return `All layers are within target on the ${o}-facing ${S.w}×${S.h} m facade.`;
  return `The ${ins.zone} of this ${o}-facing facade carries the most combined risk, mainly from ${ins.layers.join(' and ')}. Try ${ins.tip}.`;
}
