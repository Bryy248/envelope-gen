// Browser-safe golden-test helpers (no Node APIs): scenario replay, serialisation, deep diff.
import { createCtx, type Ctx } from '../../src/core/context';
import { PRESETS, switchFacadeType, defaultParams } from '../../src/core/data/defaults';
import { CITIES, type FacadeType } from '../../src/core/data/tables';
import { computeDesign } from '../../src/core/evaluate';
import type { DesignParams } from '../../src/core/types';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export interface Scenario {
  id: string;
  preset: number | null;
  type: FacadeType;
  city: number;
  az: number;
  extra?: Partial<DesignParams>;
}

/** A context that has done the legacy page-load run (defaults, Jakarta) and the recorder's S snapshot. */
export function freshLoadedCtx(seed?: () => number): { ctx: Ctx; S0: DesignParams } {
  const ctx = createCtx(defaultParams(), seed ?? Math.random);
  computeDesign(ctx);
  const S0 = { ...ctx.S, epw: null, img: null, imgPend: null };
  return { ctx, S0: clone(S0) };
}

/** Mirror of the recorder's `__apply`. */
export function applyScenario(ctx: Ctx, S0: DesignParams, sc: Scenario): void {
  const S = ctx.S;
  for (const k of Object.keys(S)) delete (S as unknown as Record<string, unknown>)[k];
  Object.assign(S, clone(S0));
  S.split = false;
  S.view = 'geo';
  ctx.osm.boxes = [];
  ctx.osm.src = '';
  if (sc.preset != null) Object.assign(S, { ftype: 'perf' }, clone(PRESETS[sc.preset][1]));
  switchFacadeType(S, sc.type);
  S.lat = CITIES[sc.city][1];
  S.lon = CITIES[sc.city][2];
  S.epw = null;
  S.az = sc.az;
  if (sc.extra) Object.assign(S, clone(sc.extra));
}

/** S as the recorder snapshots it. */
export const snapS = (S: DesignParams): unknown =>
  JSON.parse(
    JSON.stringify(S, (k, v) =>
      k === 'epw'
        ? v
          ? { name: (v as { name: string }).name }
          : null
        : k === 'img' || k === 'imgPend'
          ? v
            ? '[img]'
            : null
          : v,
    ),
  );

/** Serialize like the recorder (`__ser`). */
export function ser(v: unknown, depth = 0): unknown {
  if (depth > 6) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : String(v);
  if (typeof v === 'function' || v === undefined) return undefined;
  if (v === null || typeof v !== 'object') return v;
  if (ArrayBuffer.isView(v))
    return Array.from(v as unknown as ArrayLike<number>, (x) => (Number.isFinite(x) ? x : String(x)));
  if (Array.isArray(v))
    return v.map((x) => {
      const s = ser(x, depth + 1);
      return s === undefined ? null : s;
    });
  const o: Record<string, unknown> = {};
  for (const k of Object.keys(v as object)) {
    const s = ser((v as Record<string, unknown>)[k], depth + 1);
    if (s !== undefined) o[k] = s;
  }
  return o;
}

/** Deep compare with relative tolerance; returns a list of differences (empty = equal). */
export function diff(a: unknown, b: unknown, tol = 1e-9, path = '', out: string[] = [], max = 12): string[] {
  if (out.length >= max) return out;
  if (typeof a === 'number' && typeof b === 'number') {
    if (tol === 0) {
      if (!Object.is(a, b) && !(a === 0 && b === 0)) out.push(`${path}: ${a} vs ${b}`);
      return out;
    }
    const d = Math.abs(a - b),
      s = Math.max(Math.abs(a), Math.abs(b));
    if (d > tol * Math.max(s, 1e-3) && d > 1e-12) out.push(`${path}: ${a} vs ${b}`);
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      out.push(`${path}: length ${a.length} vs ${b.length}`);
      return out;
    }
    a.forEach((x, i) => diff(x, b[i], tol, `${path}[${i}]`, out, max));
    return out;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a).sort(),
      kb = Object.keys(b).sort();
    const all = new Set([...ka, ...kb]);
    for (const k of all) {
      if (!(k in (a as object))) out.push(`${path}.${k}: missing in actual`);
      else if (!(k in (b as object))) out.push(`${path}.${k}: extra in actual`);
      else diff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], tol, `${path}.${k}`, out, max);
      if (out.length >= max) break;
    }
    return out;
  }
  if (a !== b) out.push(`${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
  return out;
}
