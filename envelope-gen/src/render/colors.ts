// Per-cell colours for every overlay mode, shared by the 2D elevation and the 3D model.
// Legacy `matCol`, `cellCol`, `FV`, `colOf`, `XL[k].col`.
import { clamp, R } from '../lib/math';
import type { Ctx } from '../core/context';
import { MATERIALS } from '../core/data/tables';
import { cellAt, nearCell } from '../core/geometry/typology';
import {
  glareCatColor,
  layerColor,
  LAYERS,
  layerVal,
  OK_COLOR,
  severity,
  WORST_COLORS,
  worstOf,
  type LayerKey,
} from '../core/physics/layers';
import { greenRet, nFl } from '../core/physics/typology';
import { heatCol, heatVal, runoffCol, runoffVal, windVal } from '../core/physics/wind';
import type { Cell } from '../core/types';
import type { OverlayMode } from '../state/view';

export const matCol = (ctx: Ctx, c: { x: number; y: number }): string => {
  const S = ctx.S;
  if (S.mat2 === 'none') return MATERIALS[S.mat][4];
  const t = S.msplit / 100,
    side = S.msplitDir === 'h' ? c.x / S.w : c.y / S.h;
  return side < t ? MATERIALS[S.mat][4] : MATERIALS[S.mat2][4];
};

const LAYER_MODES = new Set<OverlayMode>(['daylight', 'glare', 'sky', 'shadow', 'surface', 'pressure', 'carbon']);

export function cellCol(ctx: Ctx, c: Cell, kind: OverlayMode): string {
  if (kind === 'worst') return c.out ? OK_COLOR : WORST_COLORS[worstOf(ctx, c) as LayerKey] || OK_COLOR;
  if (LAYER_MODES.has(kind)) return layerColor(ctx, kind as LayerKey, c);
  if (kind === 'heat') return heatCol(heatVal(ctx, c));
  if (kind === 'wind') return heatCol(windVal(ctx, c));
  return runoffCol(runoffVal(ctx, c));
}

const rowv = (ctx: Ctx, n: string) => {
  const r = ctx.M && ctx.M.fx && ctx.M.fx.rows.find((x) => x[0].startsWith(n));
  return r ? r[1] : 0;
};
/** Origami opening at the current design sun (v5 `eoNow`). */
export const eoNow = (ctx: Ctx): number => {
  const S = ctx.S,
    SUN = ctx.SUN;
  if (!S.orAdapt) return S.orOpen / 100;
  const inc = SUN && SUN.al > 0 ? Math.max(0, Math.cos(SUN.az - S.az * R)) * Math.cos(SUN.al) : 0;
  return clamp(1 - 0.95 * inc, 0.05, 1);
};

export interface FvElement {
  x?: number;
  y?: number;
  c?: [number, number];
  k?: string;
  d?: number;
  p?: [number, number][];
  sx?: number;
  sy?: number;
}

/** Heat / wind / runoff index of a typology element. Legacy `FV` (v5). Non heat/wind kinds use the runoff branch. */
export function typologyValue(ctx: Ctx, T: string, el: FvElement, kd: OverlayMode): number {
  const S = ctx.S,
    B = ctx.B!;
  const x = el.c ? el.c[0] : el.x!,
    y = el.c ? el.c[1] : el.y!,
    c = nearCell(B, x, y);
  if (!c) return 0.5;
  const H = S.h,
    oa = B.oavg != null ? B.oavg : 0.4,
    k = el.k || '',
    hB = heatVal(ctx, c),
    wB = windVal(ctx, c),
    rB = runoffVal(ctx, c),
    fh = H / nFl(S);
  if (kd === 'heat') {
    switch (T) {
      case 'dsf': {
        if (k === 'dmp') return 0.12 + 0.25 * (1 - S.dsfTop / 100);
        const vent = rowv(ctx, 'Solar heat vented') / 100,
          rise = S.dsfVent === 'multi' ? 1 - y / H : 1 - (y % fh) / fh;
        return clamp(hB * (1 - 0.5 * vent) + 0.35 * rise * (1 - 0.6 * vent), 0, 1);
      }
      case 'bipv':
        return clamp(0.5 + 0.5 * hB - S.bvEff / 100, 0, 1);
      case 'origami':
        return clamp(hB * (1 - 0.55 * (1 - eoNow(ctx))), 0, 1);
      case 'green':
        return clamp(
          hB * (1 - 0.6 * (1 - Math.exp((-0.68 * S.grLAI * S.grCan) / 100))) * (1 - (0.3 * S.grIrr) / 100),
          0,
          1,
        );
      case 'eggcrate':
        return clamp(hB * (1.1 - 0.7 * (el.d || S.egDepth / 100)), 0, 1);
      case 'etfe':
        return clamp(((hB * rowv(ctx, 'Solar transmission')) / 100) * 1.4, 0, 1);
    }
  } else if (kd === 'wind') {
    const p = wB * 2 - 0.9;
    let q = p;
    switch (T) {
      case 'dsf':
        q = k === 'dmp' ? p * 1.2 : (p / Math.max(0.2, 1 - 0.6 * oa)) * 0.95;
        break;
      case 'bipv':
        q = p * (1 + 0.6 * Math.sin(S.bvTilt * R));
        break;
      case 'origami':
        q = p * (1 + (0.5 * S.orDepth) / 100);
        break;
      case 'green':
        q = p * (1 - 0.45 * (1 - Math.exp((-0.68 * S.grLAI * S.grCan) / 100)));
        break;
      case 'eggcrate': {
        const a = S.egDepth / (S.mod * 100);
        q = p * (1 - (0.35 * a) / (a + 1));
        break;
      }
      case 'etfe':
        q = p - (0.175 * (S.etPa - 200)) / 400;
    }
    return clamp((q + 0.9) / 2, 0, 1);
  } else {
    switch (T) {
      case 'dsf':
        return clamp(rB * 0.3 + 0.9 * Math.pow(clamp(y / H, 0, 1), 1.3), 0, 1);
      case 'bipv':
        return clamp(rB * 0.5 + 0.5 * (1 - Math.exp(-S.bvTilt / 25)) * (0.4 + 0.6 * clamp(y / H, 0, 1)), 0, 1);
      case 'origami':
        return clamp(rB * 0.6 + 0.45 * (1 - eoNow(ctx)), 0, 1);
      case 'green':
        return clamp(rB * (1 - greenRet(S) / 100) + 0.05, 0, 1);
      case 'eggcrate': {
        const hz = el.p ? el.p[0][1] === el.p[1][1] : (el.sx || 0) > (el.sy || 0) * 3;
        return clamp(hz ? 0.45 + 0.4 * rB : 0.15 + 0.3 * rB, 0, 1);
      }
      case 'etfe': {
        let fr = 0.5;
        if (el.p && el.p.length > 3) fr = (y - el.p[0][1]) / Math.max(1e-6, el.p[2][1] - el.p[0][1]);
        else {
          const L = clamp(S.mod * 2.5, 1, 2.5),
            h = H / Math.max(1, Math.round(H / L));
          fr = (y % h) / h;
        }
        return clamp(rB * 0.4 + 0.6 * clamp(fr, 0, 1), 0, 1);
      }
    }
  }
  return 0.5;
}
export const typologyColor = (v: number, kd: OverlayMode): string => (kd === 'runoff' ? runoffCol(v) : heatCol(v));

// ------------------------------------------------------------------ #008 layer field
// One colour field per analysis layer, shared by the 2D elevation and the 3D model: the layer value is computed at the
// panel centres (as before) and interpolated bilinearly between them, so the map reads as a gradient instead of flat
// panels. Colours come out as whole-number rgb() because three r128 only parses hsl() with integer percentages and
// leaves any other string white (the cause of the blank 3D layers before #008).

export type LayerScale = 'target' | 'facade';
export type Rgb = [number, number, number];

const hue2 = (p: number, q: number, t: number) => {
  t = ((t % 1) + 1) % 1;
  return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
};

/** Parse a hex, rgb() or hsl() colour (fractional parts allowed) to 0–255 RGB. Unknown strings give mid grey. */
export function rgbOf(css: string): Rgb {
  const s = css.trim();
  if (s[0] === '#') {
    const h = s.length === 4 ? s.slice(1).replace(/./g, '$&$&') : s.slice(1, 7),
      n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const m = /^(rgb|hsl)a?\(([^)]*)\)/i.exec(s);
  if (!m) return [128, 128, 128];
  const v = m[2]
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(parseFloat);
  if (m[1].toLowerCase() === 'rgb') return [Math.round(v[0]), Math.round(v[1]), Math.round(v[2])];
  const h = v[0] / 360,
    sa = v[1] / 100,
    l = v[2] / 100;
  if (!sa) return [Math.round(l * 255), Math.round(l * 255), Math.round(l * 255)];
  const q = l < 0.5 ? l * (1 + sa) : l + sa - l * sa,
    p = 2 * l - q;
  return [hue2(p, q, h + 1 / 3), hue2(p, q, h), hue2(p, q, h - 1 / 3)].map((x) => Math.round(x * 255)) as Rgb;
}
export const rgbCss = (c: Rgb): string => `rgb(${c[0]},${c[1]},${c[2]})`;
/** Any colour of this module as a string three r128 reads correctly. */
export const safeCss = (css: string): string => rgbCss(rgbOf(css));
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as Rgb;

export const isLayerMode = (kind: OverlayMode): boolean => LAYER_MODES.has(kind) || kind === 'worst';

export interface LayerField {
  kind: LayerKey | 'worst';
  /** raw value range over the panels of this facade (layer units) */
  lo: number;
  hi: number;
  /** colour at facade point (x right, y down from the top, metres); null outside the panels */
  at(x: number, y: number): Rgb | null;
  css(x: number, y: number): string | null;
  /** interpolated layer value at a facade point (NaN for the worst-issue map) */
  value(x: number, y: number): number;
}

interface FieldRow {
  y: number;
  xs: number[];
  vs: number[];
}

function sampleRow(r: FieldRow, x: number): number {
  const { xs, vs } = r,
    n = xs.length;
  if (!n) return NaN;
  if (x <= xs[0]) return vs[0];
  if (x >= xs[n - 1]) return vs[n - 1];
  let lo = 0,
    hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  const t = (x - xs[lo]) / Math.max(xs[hi] - xs[lo], 1e-9);
  return vs[lo] + (vs[hi] - vs[lo]) * t;
}

/** Colour field of an analysis layer (or the worst-issue map); null for plain, heat, wind and runoff. */
export function layerField(ctx: Ctx, kind: OverlayMode, scale: LayerScale = 'target'): LayerField | null {
  if (!isLayerMode(kind) || !ctx.B || !ctx.B.rows) return null;
  const B = ctx.B;
  if (kind === 'worst') {
    const ok = rgbOf(OK_COLOR),
      light = rgbOf('#ffffff');
    const at = (x: number, y: number): Rgb | null => {
      const c = nearestIn(B, x, y);
      if (!c) return null;
      const k = worstOf(ctx, c);
      if (!k) return ok;
      // categorical hue, intensity by how far outside the target the panel is
      const sv = clamp(severity(ctx.xt, k, layerVal(ctx, k, c)), 0, 1);
      return mixRgb(mixRgb(rgbOf(WORST_COLORS[k]), light, 0.45), rgbOf(WORST_COLORS[k]), 0.25 + 0.75 * sv);
    };
    return { kind, lo: 0, hi: 1, at, css: (x, y) => cssOrNull(at(x, y)), value: () => NaN };
  }
  const k = kind as LayerKey,
    L = LAYERS[k],
    wienold = k === 'glare' && ctx.S.dgpMode === 'wienold';
  const rows: FieldRow[] = [];
  let lo = Infinity,
    hi = -Infinity;
  B.rows.forEach((row) => {
    const r: FieldRow = { y: 0, xs: [], vs: [] };
    row.forEach((c) => {
      if (c.out) return;
      const v = layerVal(ctx, k, c);
      if (!Number.isFinite(v)) return;
      r.y = c.y;
      r.xs.push(c.x);
      r.vs.push(v);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    });
    if (r.xs.length) rows.push(r);
  });
  rows.sort((a, b) => a.y - b.y);
  if (!rows.length) return null;
  const amp = Math.max(Math.abs(lo), Math.abs(hi), 1e-9);
  const norm = (v: number): number => {
    if (scale === 'target') return L.norm(v);
    // the diverging wind-load palette keeps zero at its neutral midpoint
    if (k === 'pressure') return clamp(0.5 + v / (2 * amp), 0, 1);
    return hi - lo < 1e-9 ? 0.5 : clamp((v - lo) / (hi - lo), 0, 1);
  };
  const value = (x: number, y: number): number => {
    if (y <= rows[0].y) return sampleRow(rows[0], x);
    const n = rows.length;
    if (y >= rows[n - 1].y) return sampleRow(rows[n - 1], x);
    let a = 0,
      b = n - 1;
    while (b - a > 1) {
      const mid = (a + b) >> 1;
      if (rows[mid].y <= y) a = mid;
      else b = mid;
    }
    const t = (y - rows[a].y) / Math.max(rows[b].y - rows[a].y, 1e-9);
    return sampleRow(rows[a], x) * (1 - t) + sampleRow(rows[b], x) * t;
  };
  const at = (x: number, y: number): Rgb | null => {
    const c = nearestIn(B, x, y);
    if (!c) return null;
    const v = value(x, y);
    return rgbOf(wienold ? glareCatColor(v) : L.pal(norm(v)));
  };
  return { kind: k, lo, hi, at, css: (x, y) => cssOrNull(at(x, y)), value };
}

const cssOrNull = (c: Rgb | null) => (c ? rgbCss(c) : null);

/** The panel under a facade point, or null outside the outline / for cut-out panels. */
function nearestIn(B: NonNullable<Ctx['B']>, x: number, y: number): Cell | null {
  const c = cellAt(B, x, y);
  return c && !c.out ? c : null;
}

/** Paint a layer field over the whole facade into a canvas of `nx` × `ny` pixels (background where no panel). */
export function fieldCanvas(
  f: LayerField,
  S: { w: number; h: number },
  nx: number,
  ny: number,
  bg?: string,
): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(nx));
  cv.height = Math.max(1, Math.round(ny));
  const g = cv.getContext('2d')!,
    img = g.createImageData(cv.width, cv.height),
    d = img.data,
    b = bg ? rgbOf(bg) : null;
  for (let j = 0; j < cv.height; j++)
    for (let i = 0; i < cv.width; i++) {
      const c = f.at(((i + 0.5) / cv.width) * S.w, ((j + 0.5) / cv.height) * S.h) ?? b,
        o = (j * cv.width + i) * 4;
      if (!c) continue;
      d[o] = c[0];
      d[o + 1] = c[1];
      d[o + 2] = c[2];
      d[o + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  return cv;
}

/** Legend of the field under `scale`: gradient stops and end labels in layer units. */
export function fieldLegend(f: LayerField, scale: LayerScale): { lo: string; hi: string } | null {
  if (f.kind === 'worst' || scale === 'target') return null;
  const L = LAYERS[f.kind];
  if (f.kind === 'pressure') {
    const a = Math.max(Math.abs(f.lo), Math.abs(f.hi));
    return { lo: L.fmt(-a), hi: L.fmt(a) };
  }
  return { lo: L.fmt(f.lo), hi: L.fmt(f.hi) };
}
