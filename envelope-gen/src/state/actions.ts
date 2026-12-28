// User actions. Components call these; they update the stores (never compute results themselves).
import { ALL_CITIES } from '../core/data/cities';
import { ifcStr } from '../core/export/ifc';
import { gbxmlStr } from '../core/export/gbxml';
import { siteName } from './site';
import type { Box6 } from '../core/context';
import { parseEPW } from '../core/climate/epw';
import { defaultParams, MASSING_DEFAULTS, PRESETS, switchFacadeType } from '../core/data/defaults';
import {
  FACADE_TYPE_NAMES,
  MATERIALS,
  MOTIFS,
  ORIENTATIONS,
  type FacadeType,
  type NewTypology,
} from '../core/data/tables';
import { TYML } from '../core/ml/doe';
import { csvStr, dxfStr, jsonStr, objStr, panelCsv, pdfStr, svgStr } from '../core/export/formats';
import type { Variant } from '../core/export/tables';
import { zip, type ZipEntry } from '../core/export/zip';
import { applyPoly, hash, hull } from '../core/geometry/basics';
import { luminance, segmentImage } from '../core/image/match';
import { packMetrics, persistableParams, unpackMetrics, type PackedMetrics } from '../core/serialize';
import type { DesignParams, Pt } from '../core/types';
import { clamp, R } from '../lib/math';
import { download, KEYS, loadLibrary, lsGet, lsSet, saveLibrary } from '../lib/storage';
import { pngBlob } from '../render/elevation2d';
import { engine, runJob } from './engine';
import { useDesign, useHistory, useLibrary, useMl, useResult, useUi, type Section, type StartPath } from './stores';

const set = (patch: Partial<DesignParams>) => useDesign.getState().set(patch);
const P = () => useDesign.getState().params;

// ------------------------------------------------------------------ parameter undo (legacy workspace bar)
const snap = (S: DesignParams) => JSON.stringify({ ...S, epw: undefined, img: undefined, imgPend: undefined });
let pre: string | null = null;
export function beginEdit(): void {
  pre = snap(P());
}
export function commitEdit(): void {
  if (pre && pre !== snap(P())) {
    const h = useHistory.getState();
    h.set({ undo: [...h.undo, pre].slice(-40) });
  }
  pre = null;
}
/** Record the current state before a discrete change (selects, buttons). */
export function record(): void {
  const h = useHistory.getState();
  h.set({ undo: [...h.undo, snap(P())].slice(-40) });
}
export function undoParams(): void {
  const h = useHistory.getState();
  const last = h.undo[h.undo.length - 1];
  if (!last) return;
  h.set({ undo: h.undo.slice(0, -1) });
  const cur = P();
  useDesign
    .getState()
    .replace({ ...cur, ...(JSON.parse(last) as DesignParams), epw: cur.epw, img: cur.img, imgPend: cur.imgPend });
}
export function resetParams(): void {
  record();
  const cur = P();
  useDesign.getState().replace({ ...defaultParams(), epw: null, img: null });
  useUi
    .getState()
    .toast('All parameters reset to the starting design. Saved variants are kept. Press Undo to go back.');
  void cur;
}

/** Discrete change with undo. */
export function change(patch: Partial<DesignParams>): void {
  record();
  set(patch);
}

// ------------------------------------------------------------------ panel overrides (brush) undo/redo
export function ovPush(): void {
  const h = useHistory.getState();
  h.set({ ovUndo: [...h.ovUndo, JSON.stringify(P().ov || {})].slice(-50), ovRedo: [] });
}
export function ovUndo(): void {
  const h = useHistory.getState();
  const last = h.ovUndo[h.ovUndo.length - 1];
  if (last == null) return;
  h.set({ ovUndo: h.ovUndo.slice(0, -1), ovRedo: [...h.ovRedo, JSON.stringify(P().ov || {})] });
  set({ ov: JSON.parse(last) });
}
export function ovRedo(): void {
  const h = useHistory.getState();
  const last = h.ovRedo[h.ovRedo.length - 1];
  if (last == null) return;
  h.set({ ovRedo: h.ovRedo.slice(0, -1), ovUndo: [...h.ovUndo, JSON.stringify(P().ov || {})] });
  set({ ov: JSON.parse(last) });
}
/** Brush one panel more open or more solid. Legacy `brushAt`. */
export function brushCell(key: string, mode: 'open' | 'solid', stroke: Set<string>): void {
  if (stroke.has(key)) return;
  stroke.add(key);
  const ov = { ...(P().ov || {}) };
  const o = { ...(ov[key] || {}) },
    cur = o.sc || 100,
    nv = clamp(cur + (mode === 'open' ? 28 : -28), 20, 200);
  if (Math.abs(nv - 100) < 2) delete ov[key];
  else ov[key] = { ...o, sc: nv };
  set({ ov });
}
/** Bulk change of a selection. Legacy `selApply`. */
export function applySelection(mode: 'open' | 'solid' | 'clear'): void {
  const sel = useUi.getState().selection;
  if (!sel.length) return;
  ovPush();
  const ov = { ...(P().ov || {}) };
  sel.forEach((k) => {
    if (mode === 'clear') delete ov[k];
    else {
      const o = { ...(ov[k] || {}) };
      o.sc = clamp((o.sc || 100) + (mode === 'open' ? 40 : -40), 20, 200);
      if (Math.abs(o.sc - 100) < 2) delete ov[k];
      else ov[k] = o;
    }
  });
  set({ ov });
}

// ------------------------------------------------------------------ presets, type, location
export function applyPreset(i: number): void {
  record();
  set({ ftype: 'perf', ...JSON.parse(JSON.stringify(PRESETS[i][1])) });
}
export function setFacadeType(t: FacadeType): void {
  record();
  const S = { ...P() };
  switchFacadeType(S, t);
  useDesign.getState().replace(S);
}
export function setCity(i: number): void {
  record();
  set({ lat: ALL_CITIES[i][1], lon: ALL_CITIES[i][2], epw: null });
}
export function resetMassing(): void {
  record();
  set({ ...MASSING_DEFAULTS });
}
export function setMaterial(m: DesignParams['mat']): void {
  record();
  set({ mat: m, alb: Math.round(MATERIALS[m][1] * 100) });
}

export async function loadEpwFile(file: File): Promise<void> {
  try {
    const epw = parseEPW(await file.text());
    record();
    set({ epw, lat: epw.lat, lon: epw.lon, wauto: true });
    useUi.getState().note('epw', '');
  } catch (e) {
    useUi.getState().note('epw', 'Could not read EPW: ' + (e instanceof Error ? e.message : String(e)));
  }
}

/** Import an .obj silhouette as the facade outline. Legacy `objf` handler. */
export async function importObj(file: File, axis: 'x' | 'y' | 'z'): Promise<void> {
  const V3: number[][] = [];
  (await file.text()).split(/\r?\n/).forEach((l) => {
    if (l.startsWith('v ')) {
      const a = l.trim().split(/\s+/);
      V3.push([+a[1], +a[2], +a[3]]);
    }
  });
  if (V3.length < 3) {
    useUi.getState().note('obj', 'No vertices found in this file.');
    return;
  }
  const pr = V3.map((v) => (axis === 'z' ? [v[0], -v[1]] : axis === 'x' ? [v[2], -v[1]] : [v[0], v[2]]) as Pt),
    H = hull(pr),
    xs = H.map((q) => q[0]),
    w = Math.max(...xs) - Math.min(...xs),
    sc = w < 3 ? 12 / Math.max(w, 0.01) : 1;
  const S = { ...P() };
  if (
    applyPoly(
      S,
      H.map((q) => [q[0] * sc, q[1] * sc] as Pt),
    )
  ) {
    record();
    useDesign.getState().replace(S);
    useUi
      .getState()
      .note('obj', `Imported ${V3.length} vertices; hull outline ${S.w} × ${S.h} m (${H.length} corners).`);
  } else useUi.getState().note('obj', 'Outline too small.');
}

export function applyOutline(pts: Pt[]): boolean {
  const S = { ...P() };
  if (pts.length < 3 || !applyPoly(S, pts)) return false;
  record();
  useDesign.getState().replace(S);
  return true;
}

// ------------------------------------------------------------------ image input
export async function loadImageFile(file: File): Promise<boolean> {
  const url = URL.createObjectURL(file);
  try {
    const im = new Image();
    await new Promise<void>((res, rej) => {
      im.onload = () => res();
      im.onerror = () => rej(new Error('Could not load that image.'));
      im.src = url;
    });
    const m = Math.min(1, 192 / Math.max(im.width, im.height)),
      w = Math.max(1, Math.round(im.width * m)),
      h = Math.max(1, Math.round(im.height * m)),
      c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const x = c.getContext('2d')!;
    x.drawImage(im, 0, 0, w, h);
    const rgb = x.getImageData(0, 0, w, h).data;
    // v2: a larger copy for the shape-based rebuild (the legacy pattern match keeps the 192 px image)
    const mh = Math.min(1, 720 / Math.max(im.width, im.height)),
      hc = document.createElement('canvas');
    hc.width = Math.max(1, Math.round(im.width * mh));
    hc.height = Math.max(1, Math.round(im.height * mh));
    const hx = hc.getContext('2d')!;
    hx.drawImage(im, 0, 0, hc.width, hc.height);
    const hi = { w: hc.width, h: hc.height, rgb: hx.getImageData(0, 0, hc.width, hc.height).data };
    set({ imgPend: { w, h, L: luminance(rgb, w, h), rgb, hi } });
    useUi
      .getState()
      .note(
        'img',
        'Image loaded. Check the zones in the preview, then press Pattern match only or Rebuild from photo to apply it to the facade.',
      );
    return true;
  } catch (e) {
    useUi.getState().note('img', e instanceof Error ? e.message : String(e));
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function generateFromImage(): Promise<void> {
  const S = P();
  const src = S.imgPend || S.img;
  if (!src) return;
  record();
  set({
    img: { w: src.w, h: src.h, L: src.L, rgb: src.rgb, K: segmentImage(src.L, S.segk), hi: src.hi },
    imgPend: null,
  });
  const out = await runJob('Matching the image', { kind: 'matchImage', useBo: useMl.getState().useBo });
  if (out?.message) useUi.getState().note('img', out.message);
}
export async function rematchImage(): Promise<void> {
  if (!P().img) return;
  record();
  const out = await runJob('Matching the image', { kind: 'matchImage', useBo: useMl.getState().useBo });
  if (out?.message) useUi.getState().note('img', out.message);
}
export function clearImage(): void {
  record();
  set({ img: null, imgPend: null });
  useUi.getState().note('img', '');
}

// ------------------------------------------------------------------ OSM context (Overpass, single endpoint with retry)
const OSM_PRESETS: Record<
  'cbd' | 'mid' | 'sub',
  { h: [number, number]; w: [number, number]; gap: [number, number]; d0: number; rows: number; n: string }
> = {
  cbd: { h: [60, 160], w: [22, 38], gap: [8, 14], d0: 14, rows: 3, n: 'Dense CBD' },
  mid: { h: [18, 38], w: [16, 30], gap: [10, 18], d0: 18, rows: 3, n: 'Mid-Rise Urban' },
  sub: { h: [5, 10], w: [10, 16], gap: [14, 24], d0: 30, rows: 2, n: 'Suburban' },
};
export type OsmPreset = keyof typeof OSM_PRESETS;
export const OSM_PRESET_NAMES: readonly (readonly [OsmPreset, string])[] = [
  ['mid', 'Mid-Rise Urban'],
  ['cbd', 'Dense CBD'],
  ['sub', 'Suburban'],
];
/** Synthetic urban context. Legacy `preset`. */
export function osmPreset(name: OsmPreset): { boxes: Box6[]; src: string } {
  const S = P(),
    C = OSM_PRESETS[name],
    bx: Box6[] = [];
  let z = C.d0;
  for (let r = 0; r < C.rows; r++) {
    let x = -110 + hash(S.seed, r, 1, 91) * 20;
    const dep = C.w[1] * 0.8;
    while (x < 110) {
      const w = C.w[0] + hash(S.seed, r, Math.round(x), 92) * (C.w[1] - C.w[0]),
        h = C.h[0] + hash(S.seed, r, Math.round(x), 93) * (C.h[1] - C.h[0]);
      bx.push([x, x + w, -S.h / 2, -S.h / 2 + h, z, z + dep]);
      x += w + C.gap[0] + hash(S.seed, r, Math.round(x), 94) * (C.gap[1] - C.gap[0]);
    }
    z += dep + C.gap[1];
  }
  return { boxes: bx, src: 'preset: ' + C.n };
}
function setContext(o: { boxes: Box6[]; src: string }): void {
  useMl.getState().set({ sur: null });
  useDesign.getState().setOsm(o);
  set({ useOsm: true });
}
export function applyOsmPreset(name: OsmPreset): void {
  setContext(osmPreset(name));
  useUi.getState().note('osm', 'Active: ' + osmPreset(name).src + '.');
}
export function clearOsm(): void {
  useMl.getState().set({ sur: null });
  useDesign.getState().setOsm({ boxes: [], src: '' });
  set({ useOsm: false });
  useUi.getState().note('osm', 'Context cleared.');
}

interface OverpassEl {
  geometry?: { lat: number; lon: number }[];
  tags?: Record<string, string>;
}
async function overpass(q: string, timeoutMs: number): Promise<{ elements?: OverpassEl[] }> {
  const ac = new AbortController(),
    tm = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      body: 'data=' + encodeURIComponent(q),
      signal: ac.signal,
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return (await res.json()) as { elements?: OverpassEl[] };
  } finally {
    clearTimeout(tm);
  }
}
/** Fetch buildings within 220 m. Legacy `fetchOSM`; retries once, then falls back to the chosen preset. */
export async function fetchOsm(fallback: OsmPreset): Promise<void> {
  const S = P(),
    ui = useUi.getState();
  ui.note('osm', 'Fetching buildings from OpenStreetMap (Overpass)…');
  const q = `[out:json][timeout:15];way["building"](around:220,${S.lat},${S.lon});out tags geom 150;`;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const j = await overpass(q, 12000);
      const kE = 111320 * Math.cos(S.lat * R),
        kN = 110540,
        a = S.az * R,
        nx = -Math.cos(a),
        ny = Math.sin(a),
        ox = Math.sin(a),
        oy = Math.cos(a),
        bx: Box6[] = [];
      (j.elements || []).forEach((el) => {
        if (!el.geometry || el.geometry.length < 3) return;
        let x0 = 1e9,
          x1 = -1e9,
          z0 = 1e9,
          z1 = -1e9;
        el.geometry.forEach((p) => {
          const E = (p.lon - S.lon) * kE,
            N = (p.lat - S.lat) * kN,
            xr = E * nx + N * ny,
            zo = E * ox + N * oy;
          x0 = Math.min(x0, xr);
          x1 = Math.max(x1, xr);
          z0 = Math.min(z0, zo);
          z1 = Math.max(z1, zo);
        });
        if (z1 <= 2 || z0 > 250 || x1 < -150 || x0 > 150) return;
        if (z0 < 3 && x0 <= 0 && x1 >= 0) return;
        const t = el.tags || {};
        let h = parseFloat(String(t.height || '').replace(',', '.'));
        if (!(h > 0)) {
          const lv = parseFloat(t['building:levels']);
          h = lv > 0 ? lv * 3.2 + 1 : t.building === 'house' || t.building === 'residential' ? 7 : 10;
        }
        bx.push([x0, x1, -S.h / 2, -S.h / 2 + h, Math.max(z0, 2), z1]);
      });
      if (!bx.length) throw new Error('no buildings returned for this coordinate');
      bx.sort((p, q2) => p[4] - q2[4]);
      const src = 'OpenStreetMap · ' + Math.min(60, bx.length) + ' buildings within 220 m';
      setContext({ boxes: bx.slice(0, 60), src });
      ui.note('osm', 'Active: ' + src + '.');
      return;
    } catch (e) {
      lastErr = e;
      if (e instanceof Error && e.message.startsWith('no buildings')) break;
    }
  }
  setContext(osmPreset(fallback));
  const why =
    lastErr instanceof Error ? (lastErr.name === 'AbortError' ? 'timeout' : lastErr.message) : String(lastErr);
  ui.note(
    'osm',
    `Live OSM not available after 2 tries (${why}). Applied the ${OSM_PRESETS[fallback].n} preset instead.`,
  );
}

// ------------------------------------------------------------------ library (IndexedDB)
interface StoredVariant extends Omit<Variant, 'M'> {
  M: PackedMetrics;
}
export async function initLibrary(): Promise<void> {
  const raw = await loadLibrary<StoredVariant | Variant>();
  const variants = raw.map((v) => {
    const M = v.M as PackedMetrics & { df?: unknown };
    return {
      ...v,
      M: 'dfA' in M ? unpackMetrics(M) : unpackMetrics({ ...(M as object), dfA: 0 } as PackedMetrics),
    } as Variant;
  });
  useLibrary.setState({ variants, loaded: true });
}
async function persist(vs: Variant[]): Promise<void> {
  useLibrary.getState().setVariants(vs);
  const ok = await saveLibrary(vs.map((v) => ({ ...v, P: persistableParams(v.P), M: packMetrics(v.M) })));
  if (!ok)
    useUi.getState().toast('Storage is blocked in this browser. Variants are kept until you close the tab.', 'warn');
}
export async function saveVariant(): Promise<void> {
  const S = P(),
    { B, M } = useResult.getState();
  if (!B || !M) return;
  const vs = useLibrary.getState().variants,
    n = vs.reduce((m, v) => Math.max(m, v.n || 0), 0) + 1;
  await persist([
    ...vs,
    {
      n,
      // v5: a massing-aware design is named by its type and context so it can be reused as a preset
      name: S.vx
        ? `V${n} · ${FACADE_TYPE_NAMES[S.ftype]} · ${S.vx.use ?? 'office'} · ${ORIENTATIONS[S.az] ?? S.az + '°'} · lat ${S.lat.toFixed(0)}°`
        : `V${n} · ${MOTIFS[S.motif][0]} · ${MATERIALS[S.mat][0]}`,
      P: persistableParams(S),
      oavg: B.oavg,
      M: { ...M },
      sel: vs.filter((v) => v.sel).length < 4,
    },
  ]);
  useUi.getState().toast(`Saved V${n}.`, 'good');
}
/** v5 preset: take a saved variant's facade type, its type parameters and variation settings, keep this site. */
export function applyVariationPreset(i: number): void {
  const v = useLibrary.getState().variants[i];
  if (!v || !v.P.vx) return;
  const keys = [
    ...(TYML[v.P.ftype as NewTypology] ?? []).map((k) => k[0]),
    'motif',
    'mat',
    'open',
    'depth',
    'kang',
    'kadapt',
    'kmode',
    'kdepth',
  ];
  const patch: Record<string, unknown> = { ftype: v.P.ftype, vx: { ...v.P.vx } };
  keys.forEach((k) => {
    const val = (v.P as unknown as Record<string, unknown>)[k];
    if (val !== undefined) patch[k] = val;
  });
  change(patch as Partial<DesignParams>);
  useUi.getState().toast(`Applied the variation preset of ${v.name}.`, 'good');
}
export async function removeVariant(i: number): Promise<void> {
  const vs = useLibrary.getState().variants.slice();
  vs.splice(i, 1);
  await persist(vs);
}
export async function toggleCompare(i: number, on: boolean): Promise<void> {
  const vs = useLibrary.getState().variants.map((v) => ({ ...v }));
  vs[i].sel = on;
  const s = vs.filter((v) => v.sel);
  if (s.length > 4) s.find((v) => v !== vs[i])!.sel = false;
  await persist(vs);
}
export function openVariant(i: number): void {
  const v = useLibrary.getState().variants[i],
    cur = P();
  record();
  useDesign.getState().replace({ ...cur, ...v.P, epw: cur.epw, img: null, imgPend: null, wauto: false });
  useUi.getState().set({ section: 'design' });
}
export function exportLibrary(): void {
  const vs = useLibrary.getState().variants;
  download(
    'envelope-gen_library_' + today() + '.json',
    JSON.stringify(
      {
        app: 'envelope-gen',
        version: 1,
        variants: vs.map((v) => ({ ...v, P: persistableParams(v.P), M: packMetrics(v.M) })),
      },
      null,
      1,
    ),
    'application/json',
  );
}
export async function importLibrary(file: File): Promise<void> {
  try {
    const j = JSON.parse(await file.text()) as { variants?: StoredVariant[] } | StoredVariant[];
    const arr = Array.isArray(j) ? j : j.variants || [];
    const cur = useLibrary.getState().variants;
    let n = cur.reduce((m, v) => Math.max(m, v.n || 0), 0);
    const add = arr.map(
      (v) => ({ ...v, n: ++n, sel: false, P: { ...defaultParams(), ...v.P }, M: unpackMetrics(v.M) }) as Variant,
    );
    await persist([...cur, ...add]);
    useUi.getState().toast(`Imported ${add.length} variant${add.length === 1 ? '' : 's'}.`, 'good');
  } catch (e) {
    useUi.getState().toast('Could not import: ' + (e instanceof Error ? e.message : String(e)), 'warn');
  }
}

// ------------------------------------------------------------------ exports
const today = () => new Date().toISOString().slice(0, 10);
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const TYPE_SLUG: Record<FacadeType, string> = {
  perf: 'perforated',
  kin: 'kinetic',
  dsf: 'double-skin',
  bipv: 'bipv',
  origami: 'origami',
  green: 'green-wall',
  eggcrate: 'egg-crate',
  etfe: 'etfe',
};
/** `envelope-gen_<typology>_<city>_<date>` (spec § Ekspor file). */
export function exportBase(): string {
  const S = P();
  return `envelope-gen_${TYPE_SLUG[S.ftype]}_${slug(siteName())}_${today()}`;
}

export type ExportKind =
  | 'png'
  | 'pdf'
  | 'svg'
  | 'json'
  | 'dxf'
  | 'dxfzip'
  | 'obj'
  | 'objzip'
  | 'csv'
  | 'panels'
  | 'ifc'
  | 'gbxml'
  | 'all';
export async function doExport(kind: ExportKind): Promise<void> {
  if (!engine.B || !engine.M) return;
  const nm = exportBase(),
    variants = useLibrary.getState().variants,
    ui = useUi.getState();
  try {
    if (kind === 'png') download(nm + '.png', await pngBlob(engine));
    else if (kind === 'pdf') download(nm + '.pdf', pdfStr(engine), 'application/pdf');
    else if (kind === 'svg') download(nm + '.svg', svgStr(engine), 'image/svg+xml');
    else if (kind === 'json') download(nm + '.json', jsonStr(engine), 'application/json');
    else if (kind === 'dxf') download(nm + '.dxf', dxfStr(engine), 'application/dxf');
    else if (kind === 'dxfzip') download(nm + '-dxf.zip', zip([[nm + '.dxf', dxfStr(engine)]]), 'application/zip');
    else if (kind === 'obj') download(nm + '.obj', objStr(engine), 'text/plain');
    else if (kind === 'objzip') download(nm + '-obj.zip', zip([[nm + '.obj', objStr(engine)]]), 'application/zip');
    else if (kind === 'csv') download(nm + '-performance.csv', csvStr(engine, variants), 'text/csv');
    else if (kind === 'panels') download(nm + '-panels.csv', panelCsv(engine), 'text/csv');
    else if (kind === 'ifc') download(nm + '.ifc', ifcStr(engine, siteName()), 'application/x-step');
    else if (kind === 'gbxml') download(nm + '.gbxml', gbxmlStr(engine, siteName()), 'application/xml');
    else {
      const png = new Uint8Array(await (await pngBlob(engine)).arrayBuffer());
      const files: ZipEntry[] = [
        [nm + '.dxf', dxfStr(engine)],
        [nm + '.obj', objStr(engine)],
        [nm + '.svg', svgStr(engine)],
        [nm + '.pdf', pdfStr(engine)],
        [nm + '.png', png],
        [nm + '-performance.csv', csvStr(engine, variants)],
        [nm + '.json', jsonStr(engine)],
        [nm + '.ifc', ifcStr(engine, siteName())],
        [nm + '.gbxml', gbxmlStr(engine, siteName())],
      ];
      download(nm + '-pack.zip', zip(files), 'application/zip');
    }
    ui.toast('Downloaded ' + nm + ' (' + kind + ').', 'good');
  } catch (e) {
    ui.toast('Export failed: ' + (e instanceof Error ? e.message : String(e)), 'warn');
  }
}

// ------------------------------------------------------------------ navigation / onboarding
export function go(section: Section): void {
  useUi.getState().set({ section, landing: false });
  window.scrollTo({ top: 0 });
}
export function enterStudio(path: StartPath): void {
  const ui = useUi.getState();
  ui.set({ landing: false, path, section: path === 'import' ? 'library' : 'design' });
  if (path === 'manual') ui.setSimple(false);
  else if (path === 'quick' || path === 'site') ui.setSimple(true);
  if (path === 'compare') {
    ui.set({ section: 'compare' });
    void compareAllTypes();
  }
  const msg: Record<StartPath, string> = {
    quick: 'Quickstart. Pick a preset, then press Auto-design.',
    manual: 'Manual control. Every parameter is open.',
    precedent: 'Precedent input. Rebuilding the facade from your photo.',
    compare: 'Compare presets. Auto-designing all 8 facade types.',
    site: 'Site-first. Set location and climate, then design the facade.',
    import: 'Import design. Pick a saved variant from the library.',
  };
  ui.toast(msg[path]);
  window.scrollTo({ top: 0 });
}
export function tourSeen(): boolean {
  return !!lsGet(KEYS.tour);
}
export function markTourSeen(): void {
  lsSet(KEYS.tour, '1');
}

export async function compareAllTypes(): Promise<void> {
  const out = await runJob('Comparing all facade types', { kind: 'compareAll' }, { apply: false });
  if (out?.compareAll)
    useMl
      .getState()
      .set({ compareAll: out.compareAll.map((r) => ({ ...r, m: unpackMetrics(r.m as unknown as PackedMetrics) })) });
}

// ------------------------------------------------------------------ glance fixes (legacy v5 `shade`, `FIX`)
/** More (+1) or less (−1) shading for the active type. */
export function adjustShading(dir: 1 | -1): void {
  const S = { ...P() };
  const st = (k: keyof DesignParams, d: number, lo: number, hi: number) => {
    (S as unknown as Record<string, number>)[k] = clamp(+((S[k] as number) + d * dir).toFixed(2), lo, hi);
  };
  const T = S.ftype;
  if (T === 'dsf') st('dsfBlind', 20, 0, 100);
  else if (T === 'bipv') st('bvCov', 10, 10, 100);
  else if (T === 'origami') st('orOpen', -15, 0, 100);
  else if (T === 'green') {
    st('grLAI', 0.5, 1, 5);
    st('grCan', 10, 20, 100);
  } else if (T === 'eggcrate') st('egDepth', 10, 20, 100);
  else if (T === 'etfe') st('etFrit', 10, 10, 80);
  else if (T === 'kin') st('kdepth', 15, 50, 180);
  else {
    st('open', -8, 15, 70);
    st('depth', 8, 0, 70);
  }
  record();
  useDesign.getState().replace(S);
}

/** Change analysis-layer targets (persisted in `envgen_xt`). */
export function setTargets(xt: import('../core/context').LayerTargets): void {
  useUi.getState().setXt(xt);
  engine.xt = xt;
  if (engine.B) delete engine.B._xs;
  useResult.setState((r) => ({ rev: r.rev + 1 }));
}
