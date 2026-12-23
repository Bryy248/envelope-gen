// v2 composite facade (spec v2 §1, model data fasad gabungan): accessory components (fins, louver bands, frames) and
// zones that use another facade type. A design without components is computed exactly as before.
// Facade coordinates follow the Build: x from the left, y down from the top, metres; z out of the facade.
import { clamp, R } from '../lib/math';
import type { Ctx } from './context';
import { createCtx } from './context';
import type { FacadeType } from './data/tables';
import type { DesignParams, Metrics } from './types';

export type ComponentKind = 'screen' | 'fin' | 'louver' | 'frame';
export interface Rect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
export interface FacadeComponent {
  id: string;
  kind: ComponentKind;
  /** zone facade type (kind 'screen') */
  /** 'none': bare glazing and wall with the openings of a photo (params.mask, wall, glass, wwr) */
  type?: FacadeType | 'none';
  region: Rect;
  /**
   * fin: spacing, width, profile ('straight' | 'curved')
   * louver: band0, band1 (fraction of each floor, from its top), pitch, angle (deg)
   * frame: pitchX, pitchY, width
   * screen: overrides of the zone's design parameters
   */
  params: Record<string, number | string>;
  /** display colour from the photo (#rrggbb) */
  color?: string;
  /** projection from the glass line (m) */
  depth: number;
  /** depth was not measured (photo input): shown as "assumed depth" until the user edits it */
  assumedDepth: boolean;
  source: 'image' | 'user';
  hidden?: boolean;
  /** v3: changed by the user or the optimiser after being read from a photo */
  edited?: boolean;
}

/** Default projection by element when a photo cannot tell (decision Dec 23, 2026). */
export const DEFAULT_DEPTH: Record<Exclude<ComponentKind, 'screen'>, number> = { fin: 0.6, louver: 0.3, frame: 0.15 };
export const KIND_LABEL: Record<ComponentKind, string> = {
  screen: 'Facade type zone',
  fin: 'Vertical fins',
  louver: 'Louver band',
  frame: 'Window frame grid',
};

let seq = 0;
export function newComponent(
  kind: ComponentKind,
  S: Pick<DesignParams, 'w' | 'h'>,
  o: Partial<FacadeComponent> = {},
): FacadeComponent {
  const params: FacadeComponent['params'] =
    kind === 'fin'
      ? { spacing: 3, width: 0.3, profile: 'straight' }
      : kind === 'louver'
        ? { band0: 0.55, band1: 0.75, pitch: 0.1, angle: 0 }
        : kind === 'frame'
          ? { pitchX: 1.5, pitchY: 1.6, width: 0.08 }
          : {};
  return {
    id: 'c' + Date.now().toString(36) + (seq++).toString(36),
    kind,
    type: kind === 'screen' ? 'perf' : undefined,
    region: { x0: 0, x1: S.w, y0: 0, y1: S.h },
    params,
    depth: kind === 'screen' ? 0 : DEFAULT_DEPTH[kind],
    assumedDepth: false,
    source: 'user',
    ...o,
  };
}

export const activeComponents = (S: DesignParams): FacadeComponent[] => (S.components ?? []).filter((c) => !c.hidden);
export const hasComponents = (S: DesignParams): boolean => activeComponents(S).length > 0;

/** Region clipped to the facade. */
export const clipRect = (r: Rect, S: Pick<DesignParams, 'w' | 'h'>): Rect => ({
  x0: clamp(Math.min(r.x0, r.x1), 0, S.w),
  x1: clamp(Math.max(r.x0, r.x1), 0, S.w),
  y0: clamp(Math.min(r.y0, r.y1), 0, S.h),
  y1: clamp(Math.max(r.y0, r.y1), 0, S.h),
});
const rectArea = (r: Rect) => Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0);
/** Share of the facade the component covers. */
export const coverage = (c: FacadeComponent, S: DesignParams): number =>
  rectArea(clipRect(c.region, S)) / Math.max(1e-9, S.w * S.h);

const num = (c: FacadeComponent, k: string, d: number) =>
  typeof c.params[k] === 'number' ? (c.params[k] as number) : d;

/** Fin centre lines: explicit positions from a photo (params.xs, metres) or a regular spacing over the region. */
export function finXs(c: FacadeComponent, S: Pick<DesignParams, 'w' | 'h'>): number[] {
  const r = clipRect(c.region, S),
    sp = Math.max(0.2, num(c, 'spacing', 3)),
    w = clamp(num(c, 'width', 0.3), 0.02, sp);
  if (typeof c.params.xs === 'string' && c.params.xs.trim())
    return c.params.xs
      .split(',')
      .map(Number)
      .filter((x) => Number.isFinite(x) && x >= r.x0 && x <= r.x1);
  const out: number[] = [];
  for (let x = r.x0 + w / 2; x <= r.x1 - w / 2 + 1e-6; x += sp) out.push(x);
  return out;
}
export const floorsOf = (S: Pick<DesignParams, 'h'>): number => Math.max(1, Math.round(S.h / 3.2));

/**
 * Extra shading block from accessories, combined like the base model's fins and overhangs:
 * fins act like the vertical-fin term, louvers like the overhang term over their band, frames like a shallow egg-crate.
 */
export function accBlock(S: DesignParams): number {
  let keep = 1;
  const az = S.az * R;
  for (const c of activeComponents(S)) {
    if (c.kind === 'screen') continue;
    const cov = coverage(c, S),
      d = Math.max(0, c.depth);
    let b = 0;
    if (c.kind === 'fin') {
      const sp = Math.max(0.2, num(c, 'spacing', 3));
      b = clamp(
        ((0.9 * d) / sp) * (0.5 + 0.5 * Math.abs(Math.sin(az))) * (c.params.profile === 'curved' ? 1.1 : 1),
        0,
        0.6,
      );
    } else if (c.kind === 'louver') {
      const band = clamp(num(c, 'band1', 0.75) - num(c, 'band0', 0.55), 0, 1),
        p = Math.max(0.02, num(c, 'pitch', 0.1)),
        tilt = 1 + 0.5 * Math.sin(clamp(num(c, 'angle', 0), -80, 80) * R);
      b = band * clamp((d / p) * 0.15 * tilt * (0.5 + 0.5 * Math.abs(Math.cos(az))), 0, 0.9);
    } else if (c.kind === 'frame') {
      const px = Math.max(0.3, num(c, 'pitchX', 1.5)),
        py = Math.max(0.3, num(c, 'pitchY', 1.6));
      b = clamp(0.25 * d * (1 / px + 1 / py), 0, 0.5);
    }
    keep *= 1 - cov * b;
  }
  return 1 - keep;
}

/** Cost of accessories (US$), at the base model's rates for fins (55/m²), overhangs (70/m²) and fabrication (45/m²). */
export function accCapex(S: DesignParams): number {
  let cost = 0;
  const nf = floorsOf(S),
    fh = S.h / nf;
  for (const c of activeComponents(S)) {
    if (c.kind === 'screen') continue;
    const r = clipRect(c.region, S),
      w = r.x1 - r.x0,
      h = r.y1 - r.y0,
      d = Math.max(0, c.depth);
    if (c.kind === 'fin') {
      const n = finXs(c, S).length;
      cost += n * h * (d + num(c, 'width', 0.3)) * 55 * (c.params.profile === 'curved' ? 1.4 : 1);
    } else if (c.kind === 'louver') {
      const band = clamp(num(c, 'band1', 0.75) - num(c, 'band0', 0.55), 0, 1),
        slats = (band * fh) / Math.max(0.02, num(c, 'pitch', 0.1)),
        floors = Math.max(1, Math.round((h / S.h) * nf));
      cost += slats * floors * w * d * 70;
    } else if (c.kind === 'frame') {
      const px = Math.max(0.3, num(c, 'pitchX', 1.5)),
        py = Math.max(0.3, num(c, 'pitchY', 1.6)),
        len = (w / px + 1) * h + (h / py + 1) * w;
      cost += len * (d + num(c, 'width', 0.08)) * 45;
    }
  }
  return cost;
}

// ------------------------------------------------------------------ facade-type zones

/** Disjoint rectangles: each zone (later zones win overlaps) and the rest of the facade (zone = null). */
export function zoneRects(S: DesignParams): { zone: FacadeComponent | null; rects: Rect[] }[] {
  const zones = activeComponents(S).filter((c) => c.kind === 'screen');
  if (!zones.length) return [];
  const xs = new Set([0, S.w]),
    ys = new Set([0, S.h]);
  zones.forEach((z) => {
    const r = clipRect(z.region, S);
    xs.add(r.x0).add(r.x1);
    ys.add(r.y0).add(r.y1);
  });
  const X = [...xs].sort((a, b) => a - b),
    Y = [...ys].sort((a, b) => a - b),
    out = new Map<FacadeComponent | null, Rect[]>();
  for (let j = 0; j < Y.length - 1; j++)
    for (let i = 0; i < X.length - 1; i++) {
      const cx = (X[i] + X[i + 1]) / 2,
        cy = (Y[j] + Y[j + 1]) / 2;
      if (X[i + 1] - X[i] < 1e-6 || Y[j + 1] - Y[j] < 1e-6) continue;
      let owner: FacadeComponent | null = null;
      for (const z of zones) {
        const r = clipRect(z.region, S);
        if (cx > r.x0 && cx < r.x1 && cy > r.y0 && cy < r.y1) owner = z;
      }
      const list = out.get(owner) ?? [];
      // merge with the previous rectangle in the same row
      const last = list[list.length - 1];
      if (last && last.y0 === Y[j] && last.y1 === Y[j + 1] && Math.abs(last.x1 - X[i]) < 1e-9) last.x1 = X[i + 1];
      else list.push({ x0: X[i], x1: X[i + 1], y0: Y[j], y1: Y[j + 1] });
      out.set(owner, list);
    }
  return [...out.entries()].map(([zone, rects]) => ({ zone, rects }));
}

/** Design parameters of a zone: the base design with the zone's type and overrides, without zones. */
export function zoneParams(S: DesignParams, z: FacadeComponent): DesignParams {
  const none = z.type === 'none',
    over = none
      ? { wwr: typeof z.params.wwr === 'number' ? z.params.wwr : S.wwr, depth: 0 }
      : (z.params as Partial<DesignParams>);
  return {
    ...S,
    ...over,
    ftype: z.type === undefined || z.type === 'none' ? (none ? 'perf' : S.ftype) : z.type,
    components: (S.components ?? []).filter((c) => c.kind !== 'screen'),
    ov: { ...S.ov },
  };
}

export const zoneTypeName = (t: FacadeType | 'none', names: Record<FacadeType, string>): string =>
  t === 'none' ? 'Bare glazing (no screen)' : names[t];

/**
 * Run-length encoded grid of small integers: "<cols>x<rows>:<value>.<run>,…" (base 36). For a bare-glazing zone the
 * values index params.palette ("#rrggbb,…"); params.glassSet lists the indices that are glass ("1,3").
 */
export function encodeMask(m: Uint8Array, cols: number, rows: number): string {
  const runs: string[] = [];
  let cur = m[0] ?? 0,
    n = 0;
  for (let i = 0; i < m.length; i++) {
    if (m[i] === cur) n++;
    else {
      runs.push(cur.toString(36) + '.' + n.toString(36));
      cur = m[i];
      n = 1;
    }
  }
  runs.push(cur.toString(36) + '.' + n.toString(36));
  return `${cols}x${rows}:${runs.join(',')}`;
}
export function decodeMask(s: string): { m: Uint8Array; cols: number; rows: number } | null {
  const mt = /^(\d+)x(\d+):(.*)$/.exec(s);
  if (!mt) return null;
  const cols = +mt[1],
    rows = +mt[2],
    m = new Uint8Array(cols * rows);
  let o = 0;
  for (const r of mt[3].split(',')) {
    const [v, n] = r.split('.').map((x) => parseInt(x, 36));
    if (!Number.isFinite(v) || !Number.isFinite(n)) return null;
    m.fill(v, o, Math.min(m.length, o + n));
    o += n;
  }
  return { m, cols, rows };
}
const parseHex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** Palette and glass flags of a bare-glazing zone. */
export function zonePalette(z: FacadeComponent): { colours: number[][]; glass: Set<number> } {
  const pal =
    typeof z.params.palette === 'string' ? z.params.palette.split(',').filter((h) => /^#[0-9a-f]{6}$/i.test(h)) : [];
  const glass = new Set(typeof z.params.glassSet === 'string' ? z.params.glassSet.split(',').map(Number) : [1]);
  return { colours: (pal.length ? pal : ['#c8c2b8', '#4a5a68']).map(parseHex), glass };
}

export interface ZonePart {
  zone: FacadeComponent | null;
  rects: Rect[];
  share: number;
  ctx: Ctx;
}

/**
 * Compute every zone as its own design (the rest of the facade is the base design, already in ctx).
 * `compute` is computeDesign, passed in to avoid an import cycle.
 */
export function zoneParts(ctx: Ctx, compute: (c: Ctx) => Metrics): ZonePart[] {
  const S = ctx.S,
    A = Math.max(1e-9, S.w * S.h);
  return zoneRects(S).map(({ zone, rects }) => {
    const share = rects.reduce((s, r) => s + rectArea(r), 0) / A;
    if (!zone) return { zone, rects, share, ctx };
    const sub = createCtx(zoneParams(S, zone), ctx.rng);
    sub.osm = ctx.osm;
    sub.xt = ctx.xt;
    sub.noScreen = zone.type === 'none';
    compute(sub);
    return { zone, rects, share, ctx: sub };
  });
}

/** Area-weighted blend of numeric metrics (recursing into plain objects); everything else comes from `first`. */
export function blendMetrics(parts: { M: Metrics; w: number }[], first: Metrics): Metrics {
  const blend = (vals: unknown[], ws: number[], base: unknown): unknown => {
    if (typeof base === 'number') {
      if (!vals.every((v) => typeof v === 'number' && Number.isFinite(v))) return base;
      return (vals as number[]).reduce((s, v, i) => s + v * ws[i], 0);
    }
    if (base && typeof base === 'object' && !Array.isArray(base)) {
      const o: Record<string, unknown> = { ...(base as Record<string, unknown>) };
      for (const k of Object.keys(o)) {
        const sub = vals.map((v) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined));
        if (sub.every((v) => v !== undefined)) o[k] = blend(sub, ws, o[k]);
      }
      return o;
    }
    return base;
  };
  const tot = parts.reduce((s, p) => s + p.w, 0) || 1,
    ws = parts.map((p) => p.w / tot);
  return blend(
    parts.map((p) => p.M),
    ws,
    first,
  ) as Metrics;
}

/** Canvas of a bare-glazing zone: the photo's colour clusters at their places (browser only). */
export function maskCanvas(z: FacadeComponent): HTMLCanvasElement | null {
  const d = typeof z.params.mask === 'string' ? decodeMask(z.params.mask) : null;
  if (!d) return null;
  const { colours } = zonePalette(z),
    cv = document.createElement('canvas');
  cv.width = d.cols;
  cv.height = d.rows;
  const g = cv.getContext('2d')!,
    img = g.createImageData(d.cols, d.rows);
  for (let i = 0; i < d.m.length; i++) {
    const c = colours[d.m[i]] ?? colours[0];
    img.data.set([c[0], c[1], c[2], 255], i * 4);
  }
  g.putImageData(img, 0, 0);
  return cv;
}
