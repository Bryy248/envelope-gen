// #013 iOS: records what `render/elevation2d.ts` draws on a Canvas 2D context as a list of plain ops, so the iOS app
// can replay the same elevation with SwiftUI `Canvas` (vector, sharp at every zoom). The drawing code is not changed:
// it gets a stand-in canvas. Bitmaps made with putImageData (photo masks, layer fields) travel as RGBA; patterns
// (material tiles) become their mean colour.

/** [r, g, b, a] with r, g, b 0–255 and a 0–1. */
export type Rgba = [number, number, number, number];
export type Paint =
  | Rgba
  | { radial: number[]; stops: [number, Rgba][] }
  | { linear: number[]; stops: [number, Rgba][] };
export type Op = [string, ...unknown[]];
/** A canvas drawn into another one: its own ops, or pixels (base64 RGBA, row by row). */
export type Source = { w: number; h: number; ops?: Op[]; rgba?: string };
export interface Recording {
  w: number;
  h: number;
  ops: Op[];
  sources: Source[];
}

const NAMED: Record<string, Rgba> = {
  transparent: [0, 0, 0, 0],
  black: [0, 0, 0, 1],
  white: [255, 255, 255, 1],
  red: [255, 0, 0, 1],
};

function hsl(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12,
    a = s * Math.min(l, 1 - l),
    f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

/** CSS colour → Rgba. Covers the forms the drawing code uses (hex, rgb/rgba, hsl/hsla, a few names). */
export function parseColor(css: string): Rgba {
  const c = css.trim().toLowerCase();
  if (NAMED[c]) return NAMED[c];
  if (c[0] === '#') {
    let h = c.slice(1);
    if (h.length <= 4) h = [...h].map((x) => x + x).join('');
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length >= 8 ? n(6) / 255 : 1];
  }
  const m = /^(rgba?|hsla?)\(([^)]*)\)$/.exec(c);
  if (!m) return [128, 128, 128, 1];
  const p = m[2].split(/[\s,/]+/).filter(Boolean),
    num = (s: string, scale: number) => (s.endsWith('%') ? (parseFloat(s) / 100) * scale : parseFloat(s)),
    alpha = p[3] != null ? num(p[3], 1) : 1;
  if (m[1].startsWith('rgb'))
    return [num(p[0], 255), num(p[1], 255), num(p[2], 255), alpha].map((v, i) => (i < 3 ? Math.round(v) : v)) as Rgba;
  const [r, g, b] = hsl(parseFloat(p[0]), num(p[1], 1), num(p[2], 1));
  return [r, g, b, alpha];
}

const b64 = (d: Uint8ClampedArray): string => {
  let s = '';
  for (let i = 0; i < d.length; i += 0x8000) s += String.fromCharCode(...d.subarray(i, i + 0x8000));
  return btoa(s);
};

class Gradient {
  stops: [number, Rgba][] = [];
  constructor(
    readonly kind: 'radial' | 'linear',
    readonly args: number[],
  ) {}
  addColorStop(o: number, c: string) {
    this.stops.push([o, parseColor(c)]);
  }
}

class Pattern {
  constructor(readonly color: Rgba) {}
  setTransform() {}
}

/** The stand-in for HTMLCanvasElement + CanvasRenderingContext2D. */
export class RecCanvas {
  width = 300;
  height = 150;
  style: Record<string, string> = {};
  ops: Op[] = [];
  pixels: Uint8ClampedArray | null = null;
  private ctx: RecContext | null = null;
  getContext(): RecContext {
    return (this.ctx ??= new RecContext(this));
  }
}

const paint = (v: unknown): Paint =>
  v instanceof Gradient
    ? v.kind === 'radial'
      ? { radial: v.args, stops: v.stops }
      : { linear: v.args, stops: v.stops }
    : v instanceof Pattern
      ? v.color
      : typeof v === 'string'
        ? parseColor(v)
        : [128, 128, 128, 1];

class RecContext {
  private st = { fill: '#000' as unknown, stroke: '#000' as unknown, lw: 1, ga: 1, font: '10px sans-serif' };
  private stack: (typeof this.st)[] = [];
  textAlign = 'start';
  textBaseline = 'alphabetic';
  lineJoin = 'miter';
  lineCap = 'butt';
  imageSmoothingEnabled = true;
  constructor(readonly canvas: RecCanvas) {}
  private op(...o: Op) {
    this.canvas.ops.push(o);
  }

  // state that is recorded when it changes
  get fillStyle() {
    return this.st.fill as string;
  }
  set fillStyle(v: unknown) {
    this.st.fill = v;
    this.op('fs', paint(v));
  }
  get strokeStyle() {
    return this.st.stroke as string;
  }
  set strokeStyle(v: unknown) {
    this.st.stroke = v;
    this.op('ss', paint(v));
  }
  get lineWidth() {
    return this.st.lw;
  }
  set lineWidth(v: number) {
    this.st.lw = v;
    this.op('lw', v);
  }
  get globalAlpha() {
    return this.st.ga;
  }
  set globalAlpha(v: number) {
    this.st.ga = v;
    this.op('ga', v);
  }
  get font() {
    return this.st.font;
  }
  set font(v: string) {
    this.st.font = v;
    this.op('font', v);
  }
  setLineDash(d: number[]) {
    this.op('ld', [...d]);
  }

  save() {
    this.stack.push({ ...this.st });
    this.op('save');
  }
  restore() {
    const s = this.stack.pop();
    if (s) this.st = s;
    this.op('restore');
  }
  translate(x: number, y: number) {
    this.op('t', x, y);
  }
  rotate(a: number) {
    this.op('ro', a);
  }
  scale(x: number, y: number) {
    this.op('sc', x, y);
  }
  transform(a: number, b: number, c: number, d: number, e: number, f: number) {
    this.op('tf', a, b, c, d, e, f);
  }
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number) {
    this.op('stf', a, b, c, d, e, f);
  }

  beginPath() {
    this.op('bp');
  }
  closePath() {
    this.op('cp');
  }
  moveTo(x: number, y: number) {
    this.op('m', x, y);
  }
  lineTo(x: number, y: number) {
    this.op('l', x, y);
  }
  quadraticCurveTo(cx: number, cy: number, x: number, y: number) {
    this.op('q', cx, cy, x, y);
  }
  bezierCurveTo(a: number, b: number, c: number, d: number, x: number, y: number) {
    this.op('bz', a, b, c, d, x, y);
  }
  rect(x: number, y: number, w: number, h: number) {
    this.op('r', x, y, w, h);
  }
  roundRect(x: number, y: number, w: number, h: number, r: number | number[] = 0) {
    this.op('rr', x, y, w, h, Array.isArray(r) ? (r[0] ?? 0) : r);
  }
  arc(x: number, y: number, r: number, a0: number, a1: number, ccw = false) {
    this.op('a', x, y, r, a0, a1, ccw);
  }
  ellipse(x: number, y: number, rx: number, ry: number, rot: number, a0: number, a1: number, ccw = false) {
    this.op('e', x, y, rx, ry, rot, a0, a1, ccw);
  }

  fill(rule?: string) {
    this.op('f', rule === 'evenodd');
  }
  stroke() {
    this.op('s', this.lineJoin);
  }
  clip(rule?: string) {
    this.op('clip', rule === 'evenodd');
  }
  fillRect(x: number, y: number, w: number, h: number) {
    this.op('fr', x, y, w, h);
  }
  strokeRect(x: number, y: number, w: number, h: number) {
    this.op('sr', x, y, w, h);
  }
  clearRect(x: number, y: number, w: number, h: number) {
    this.op('cr', x, y, w, h);
  }
  fillText(t: string, x: number, y: number) {
    this.op('ft', String(t), x, y, this.textAlign, this.textBaseline);
  }
  strokeText(t: string, x: number, y: number) {
    this.op('st', String(t), x, y, this.textAlign, this.textBaseline);
  }
  measureText(t: string) {
    return { width: String(t).length * parseFloat(this.st.font) * 0.55 };
  }

  createRadialGradient(...a: number[]) {
    return new Gradient('radial', a);
  }
  createLinearGradient(...a: number[]) {
    return new Gradient('linear', a);
  }
  /** Patterns (material tiles) become their mean colour. */
  createPattern(src: RecCanvas) {
    const d = src.pixels;
    if (!d || !d.length) return new Pattern([128, 128, 128, 1]);
    const sum = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k];
    const n = d.length / 4;
    return new Pattern([Math.round(sum[0] / n), Math.round(sum[1] / n), Math.round(sum[2] / n), 1]);
  }
  createImageData(w: number, h: number) {
    return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
  }
  putImageData(img: { width: number; height: number; data: Uint8ClampedArray }) {
    this.canvas.pixels = img.data;
    this.canvas.width = img.width;
    this.canvas.height = img.height;
  }
  drawImage(src: RecCanvas, ...a: number[]) {
    const [sx, sy, sw, sh, dx, dy, dw, dh] =
      a.length === 8
        ? a
        : a.length === 4
          ? [0, 0, src.width, src.height, ...a]
          : [0, 0, src.width, src.height, a[0], a[1], src.width, src.height];
    this.op('img', src, sx, sy, sw, sh, dx, dy, dw, dh, this.imageSmoothingEnabled);
  }
}

/**
 * Run `draw` with `document.createElement('canvas')` and `window.devicePixelRatio` stood in (the worker has no DOM),
 * then flatten the ops: nested canvases become entries of `sources` referenced by index.
 */
export function record(cv: RecCanvas, draw: () => void): Recording {
  const g = globalThis as unknown as Record<string, unknown>;
  const had = { document: g.document, window: g.window, DOMMatrix: g.DOMMatrix };
  g.document = { createElement: () => new RecCanvas() };
  g.window = { devicePixelRatio: 1 };
  // only handed to Pattern.setTransform, which ignores it
  g.DOMMatrix ??= class {
    scale() {
      return this;
    }
  };
  try {
    draw();
  } finally {
    Object.assign(g, had);
  }
  const sources: Source[] = [],
    index = new Map<RecCanvas, number>();
  const flat = (ops: Op[]): Op[] =>
    ops.map((o) => {
      if (o[0] !== 'img') return o;
      const src = o[1] as RecCanvas;
      let i = index.get(src);
      if (i == null) {
        i = sources.length;
        index.set(src, i);
        sources.push({ w: src.width, h: src.height });
        sources[i] = src.pixels
          ? { w: src.width, h: src.height, rgba: b64(src.pixels) }
          : { w: src.width, h: src.height, ops: flat(src.ops) };
      }
      return ['img', i, ...o.slice(2)];
    });
  return { w: cv.width, h: cv.height, ops: flat(cv.ops), sources };
}
