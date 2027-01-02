// #013 iOS engine: the job runner behind a plain JSON message protocol. The iOS app runs this in a Web Worker inside a
// hidden WKWebView (JavaScriptCore in-process has no JIT on iOS). Same `runJob` as the web worker, so both apps share
// one calculation engine. Thresholds, savings and the elevation drawing also come from here, so iOS never keeps its
// own copy of a number.
import { createCtx, DEFAULT_TARGETS } from '../core/context';
import { ALL_CITIES } from '../core/data/cities';
import { defaultParams, PRESETS, switchFacadeType } from '../core/data/defaults';
import {
  ALL_MATERIAL_KEYS,
  FACADE_TYPE_NAMES,
  GOALS,
  MATERIAL_INFO,
  MATERIALS,
  NOT_TYPICAL,
  type FacadeType,
  type GoalKey,
  type MaterialKey,
} from '../core/data/tables';
import { computeDesign } from '../core/evaluate';
import { objStr } from '../core/export/formats';
import { FIX, FIX_KEYS } from '../core/fixMetric';
import { luminance } from '../core/image/match';
import type { PixelLabel } from '../core/image/precedent';
import { ASSUMPTIONS } from '../core/physics/ottv';
import { heatCol, runoffCol } from '../core/physics/wind';
import { groundTruth, GROUPS } from '../core/trace';
import type { DesignParams, Metrics } from '../core/types';
import { drawElevation } from '../render/elevation2d';
import { withPalette } from '../render/theme';
import { runJob, type Job, type JobInput } from '../workers/jobs';
import { parseColor, RecCanvas, record } from './recorder';

/** What the Quickstart wizard collects. */
export interface QuickstartInput {
  /** index into ALL_CITIES (the nearest city when an exact site is given) */
  city: number;
  /** exact site, degrees; when given they replace the city's coordinates */
  lat?: number;
  lon?: number;
  /** direction the wall faces, degrees from north (0, 45, … 315) */
  az: number;
  /** wall width and height, m */
  w: number;
  h: number;
  ftype: FacadeType;
  mat: MaterialKey;
  goal: GoalKey;
}

export type EngineRequest =
  | { id: number; op: 'run'; job: Job; input: Partial<JobInput> & Pick<JobInput, 'S'> }
  | { id: number; op: 'defaults' }
  | { id: number; op: 'quickstart'; input: QuickstartInput }
  | {
      id: number;
      op: 'elevation';
      input: { S: DesignParams; width: number; scheme: 'light' | 'dark'; layer?: ElevationLayer };
    }
  | { id: number; op: 'trace'; input: { S: DesignParams } }
  | { id: number; op: 'model'; input: { S: DesignParams } }
  | { id: number; op: 'precedent'; input: PrecedentInput };

/** From a photo: the base design (site and wall), the photo as RGBA bytes in base64 (at most 720 px on the long side,
 * never stored), and the user's label corrections. */
export interface PrecedentInput {
  S: DesignParams;
  photo: { w: number; h: number; rgba: string };
  labels?: Record<number, PixelLabel>;
  floorH?: number;
}

export type EngineReply =
  | { id: number; kind: 'result'; value: unknown }
  | { id: number; kind: 'error'; message: string }
  | { id: number; kind: 'progress'; fraction: number; message?: string };

/**
 * A JSON-safe copy: typed arrays become arrays, functions and undefined are dropped, and non-finite numbers become
 * the strings "Infinity", "-Infinity" and "NaN" (the golden files use the same form; Swift decodes them with
 * `JSONValue.double`).
 */
export function toJson(v: unknown): unknown {
  if (typeof v === 'number') return Number.isFinite(v) ? v : String(v);
  if (v === null || typeof v !== 'object') return typeof v === 'function' ? undefined : v;
  if (ArrayBuffer.isView(v)) return Array.from(v as unknown as ArrayLike<number>, (x) => toJson(x));
  if (Array.isArray(v)) return v.map((x) => toJson(x) ?? null);
  if (v instanceof Set) return [...v].map((x) => toJson(x) ?? null);
  const o: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    const s = toJson(x);
    if (s !== undefined) o[k] = s;
  }
  return o;
}

/** Static data the app needs before any job: default design, presets, cities, facade types, materials and goals. */
export const engineDefaults = () => ({
  params: defaultParams(),
  presets: PRESETS.map(([name, patch]) => ({ name, patch })),
  cities: ALL_CITIES.map(([name, lat, lon, ghi]) => ({ name, lat, lon, ghi })),
  facadeTypes: Object.entries(FACADE_TYPE_NAMES).map(([key, name]) => ({
    key,
    name,
    notTypical: NOT_TYPICAL[key as FacadeType] ?? [],
  })),
  materials: ALL_MATERIAL_KEYS.map((key) => ({ key, name: MATERIALS[key][0], ...MATERIAL_INFO[key] })),
  goals: GOALS.map(([key, name]) => ({ key, name })),
  tariffIdr: ASSUMPTIONS.tariffIdr,
});

/** The Quickstart design: defaults, then the facade type, city, wall and material the user picked. */
export function quickstartParams(q: QuickstartInput): DesignParams {
  const S = defaultParams();
  switchFacadeType(S, q.ftype);
  const c = ALL_CITIES[q.city];
  if (!c) throw new Error(`Unknown city ${q.city}`);
  Object.assign(S, {
    lat: q.lat ?? c[1],
    lon: q.lon ?? c[2],
    epw: null,
    az: q.az,
    w: q.w,
    h: q.h,
    mat: q.mat,
    alb: Math.round(MATERIALS[q.mat][1] * 100),
    goal: q.goal,
  });
  return S;
}

/** The glance metrics with their pass thresholds (`FIX`), and the yearly savings against bare glazing. */
export function summary(M: Metrics) {
  const kwhBare = M.ec0 + M.L0,
    kwh = M.ec + M.L1;
  return {
    metrics: FIX_KEYS.map((key) => {
      const d = FIX[key],
        value = d.value(M);
      return {
        key,
        label: d.label,
        unit: d.unit,
        digits: d.digits,
        lowGood: d.lowGood,
        target: d.target,
        value,
        pass: d.lowGood ? value <= d.target : value >= d.target,
      };
    }),
    savings: {
      kwhBare,
      kwh,
      kwhSaved: kwhBare - kwh,
      idrPerYear: (kwhBare - kwh) * ASSUMPTIONS.tariffIdr,
      tariffIdr: ASSUMPTIONS.tariffIdr,
      paybackYears: M.pay,
      capex: M.cost,
    },
  };
}

/** Layers the iOS app shows on the elevation and the 3D model. */
export type ElevationLayer = 'plain' | 'heat' | 'wind' | 'runoff';

/** Legend of a layer: colour stops low → high and the end labels (the web viewport's `scaleOf`). */
export function layerLegend(layer: ElevationLayer) {
  if (layer === 'plain') return null;
  if (layer === 'runoff') return { stops: [0, 0.5, 1].map((t) => parseColor(runoffCol(t))), lo: 'dry', hi: 'wet' };
  return {
    stops: [0, 0.25, 0.5, 0.75, 1].map((t) => parseColor(heatCol(t))),
    lo: layer === 'heat' ? 'low' : 'suction',
    hi: layer === 'heat' ? 'high' : 'pressure',
  };
}

/** The elevation as replayable ops in the light or dark palette, where the wall sits in the drawing (`view`, for
 * the 3D texture) and the layer legend. */
export function elevation(S: DesignParams, width: number, scheme: 'light' | 'dark', layer: ElevationLayer = 'plain') {
  const ctx = createCtx({ ...S, ov: { ...S.ov } });
  computeDesign(ctx);
  const cv = new RecCanvas();
  let view = { k: 1, ox: 0, oy: 0 };
  const rec = record(cv, () =>
    withPalette(scheme, () => {
      const v = drawElevation(cv as unknown as HTMLCanvasElement, ctx, {
        width,
        kind: layer,
        selection: new Set(),
        selRect: null,
      });
      view = { k: v.k, ox: v.ox, oy: v.oy };
    }),
  );
  return { ...rec, view, wall: { w: ctx.S.w, h: ctx.S.h }, legend: layerLegend(layer) };
}

/** The 3D model: the facade as OBJ (the web export, y up, metres), the wall size, material colour and the sun. */
export function model(S: DesignParams) {
  const ctx = createCtx({ ...S, ov: { ...S.ov } });
  computeDesign(ctx);
  return {
    obj: objStr(ctx),
    w: ctx.S.w,
    h: ctx.S.h,
    depth: ctx.S.depth / 100,
    color: MATERIALS[ctx.S.mat][4],
    sun: { al: ctx.SUN.al, az: ctx.SUN.az },
    az: ctx.S.az,
  };
}

/** "How we calculate": every step of the model with its formula, grouped, and how many final results it reproduces. */
export function trace(S: DesignParams) {
  const ctx = createCtx({ ...S, ov: { ...S.ov } });
  computeDesign(ctx);
  const g = groundTruth(ctx);
  return {
    groups: GROUPS.map((group) => ({
      group,
      steps: g.steps
        .filter((s) => s.group === group)
        .map(({ id, label, sym, formula, subst, value, unit, check }) => ({
          id,
          label,
          sym,
          formula,
          subst,
          value,
          unit,
          check,
        })),
    })),
    results: g.final.length,
    matched: g.final.filter((f) => f.match).length,
    steps: g.steps.length,
    reproduced: g.steps.filter((s) => s.check).length,
  };
}

const fromBase64 = (s: string) => Uint8ClampedArray.from(atob(s), (c) => c.charCodeAt(0));
const toBase64 = (a: Uint8Array) => {
  let s = '';
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000));
  return btoa(s);
};

/** The web's precedent job (`state/precedent.ts` → `precedent` in the worker) on a photo sent from the app. The label map
 * goes back as base64 (one byte per pixel, index into LABELS), like the photo. */
export async function precedent(p: PrecedentInput, progress: (f: number, m?: string) => void) {
  const { w, h } = p.photo,
    rgb = fromBase64(p.photo.rgba);
  if (rgb.length !== w * h * 4) throw new Error('The photo size does not match its pixels.');
  const S: DesignParams = { ...p.S, img: null, imgPend: { w, h, L: luminance(rgb, w, h), rgb, hi: { w, h, rgb } } };
  const out = await runJob(
    { kind: 'precedent', labels: p.labels ?? {}, floorH: p.floorH ?? 3.2 },
    { S, osm: { boxes: [], src: '' }, xt: DEFAULT_TARGETS, seed: null },
    progress,
  );
  if (!out.precedent) throw new Error(out.message || 'Could not read the photo.');
  const { labelMap, ...report } = out.precedent;
  const M = out.result?.M as Metrics | undefined;
  return {
    ...out,
    precedent: { ...report, labelMap: toBase64(labelMap) },
    ...(M && { summary: summary(M) }),
  };
}

/** Handle one request; progress and the final reply go through `post`. Errors become an error reply. */
export async function handle(req: EngineRequest, post: (r: EngineReply) => void): Promise<void> {
  const ok = (value: unknown) => post({ id: req.id, kind: 'result', value: toJson(value) });
  try {
    switch (req.op) {
      case 'defaults':
        return ok(engineDefaults());
      case 'quickstart':
        return ok(quickstartParams(req.input));
      case 'elevation':
        return ok(elevation(req.input.S, req.input.width, req.input.scheme, req.input.layer));
      case 'trace':
        return ok(trace(req.input.S));
      case 'model':
        return ok(model(req.input.S));
      case 'precedent':
        return ok(
          await precedent(req.input, (fraction, message) => post({ id: req.id, kind: 'progress', fraction, message })),
        );
      case 'run': {
        const input: JobInput = {
          S: req.input.S,
          osm: req.input.osm ?? { boxes: [], src: '' },
          xt: req.input.xt ?? DEFAULT_TARGETS,
          seed: req.input.seed ?? null,
        };
        const out = await runJob(req.job, input, (fraction, message) =>
          post({ id: req.id, kind: 'progress', fraction, message }),
        );
        const M = out.result?.M as Metrics | undefined;
        return ok({
          ...out,
          ...(M && { summary: summary(M) }),
          ...(out.compareAll && { compareAll: out.compareAll.map((r) => ({ ...r, summary: summary(r.m) })) }),
        });
      }
    }
  } catch (e) {
    post({ id: req.id, kind: 'error', message: e instanceof Error ? e.message : String(e) });
  }
}
