// CFD preview state (spec v2 §4): settings, the streaming worker and the KPIs of the last settled run.
// The solver runs while the 3D Wind or Heat layer is shown, or once on request from Performance.
import { create } from 'zustand';
import { cfdInput, cfdKey, RES_2D, RES_3D, type CfdInput, type CfdMode, type GroundKind } from '../core/cfd/domain';
import type { CfdKpi, CfdSlice } from '../core/cfd/sim';
import type { FlowField } from '../render/colormap';
import { lsJson, lsSet } from '../lib/storage';
import type { CfdMessage, CfdRequest, CfdView } from '../workers/cfd.worker';
import { engine } from './engine';
import { useResult } from './stores';

const PREFS = 'envgen_cfd';

interface CfdPrefs {
  mode: CfdMode;
  res2: number;
  res3: number;
  zs: number;
  ground: GroundKind;
  cvd: boolean;
  particles: boolean;
  streams: boolean;
  /** v4: wind arrows on the analysis plane */
  arrows: boolean;
}
export interface CfdFrame {
  key: string;
  steps: number;
  sps: number;
  residual: number;
  steady: boolean;
  plan: CfdSlice;
  section: CfdSlice | null;
  /** v4: last 3D streamlines of this run (3D volume mode) */
  streams3d: { pos: Float32Array; spd: Float32Array } | null;
  /** v4: last 3D velocity field of this run, for volume particles */
  volume: import('../core/cfd/sim').FlowVolume | null;
  grid: { nx: number; ny: number; nz: number; dx: number; H: number; Hmax: number };
}
interface CfdState extends CfdPrefs {
  /** the 3D viewport shows the Wind or Heat layer */
  overlay: 'wind' | 'heat' | null;
  /** a one-off run requested from Performance */
  requested: boolean;
  paused: boolean;
  field: { wind: FlowField; heat: FlowField };
  section: { axis: 'x' | 'y'; pos: number } | null;
  frame: CfdFrame | null;
  /** KPIs of the last settled run and the key they belong to */
  kpi: CfdKpi | null;
  kpiKey: string;
  restarts: number;
  set: (p: Partial<CfdState>) => void;
}

const prefs = lsJson<Partial<CfdPrefs>>(PREFS, {});

export const useCfd = create<CfdState>((setState) => ({
  mode: prefs.mode === '3d' ? '3d' : '2d',
  res2: RES_2D.includes(prefs.res2 as (typeof RES_2D)[number]) ? prefs.res2! : 128,
  res3: RES_3D.includes(prefs.res3 as (typeof RES_3D)[number]) ? prefs.res3! : 48,
  zs: prefs.zs ?? 1.2,
  ground: prefs.ground ?? 'concrete',
  cvd: !!prefs.cvd,
  particles: prefs.particles ?? true,
  streams: prefs.streams ?? true,
  arrows: prefs.arrows ?? false,
  overlay: null,
  requested: false,
  paused: false,
  field: { wind: 'speed', heat: 'temp' },
  section: null,
  frame: null,
  kpi: null,
  kpiKey: '',
  restarts: 0,
  set: (p) => setState(p),
}));

export function setCfdPrefs(p: Partial<CfdPrefs>): void {
  useCfd.getState().set(p);
  const s = useCfd.getState();
  const keep: CfdPrefs = {
    mode: s.mode,
    res2: s.res2,
    res3: s.res3,
    zs: s.zs,
    ground: s.ground,
    cvd: s.cvd,
    particles: s.particles,
    streams: s.streams,
    arrows: s.arrows,
  };
  lsSet(PREFS, JSON.stringify(keep));
}

/** Solver input for the current design and settings. */
export function currentInput(): CfdInput | null {
  if (!engine.B || !engine.M) return null;
  const s = useCfd.getState();
  return cfdInput(engine, { mode: s.mode, n: s.mode === '3d' ? s.res3 : s.res2, zs: s.zs, ground: s.ground });
}
export const currentKey = (): string => {
  const I = currentInput();
  return I ? cfdKey(I) : '';
};

/** KPIs for the current design, or null when the last settled run was for something else. */
export function validKpi(): CfdKpi | null {
  const s = useCfd.getState();
  return s.kpi && s.kpiKey === currentKey() ? s.kpi : null;
}

let worker: Worker | null = null,
  runningKey = '';

function send(m: CfdRequest): void {
  worker?.postMessage(m);
}

function viewOf(): CfdView {
  const s = useCfd.getState(),
    f = s.overlay === 'heat' ? s.field.heat : s.field.wind;
  let section: CfdView['section'] = null;
  if (s.section && s.frame && s.mode === '3d') {
    const p = s.frame.plan,
      L = p.w * p.dx,
      c = s.section.axis === 'x' ? p.y0 + L / 2 : p.x0 + L / 2;
    section = { axis: s.section.axis, offset: c + (s.section.pos * L) / 2 };
  }
  return { utci: f === 'utci' || s.requested, section };
}

function ensureWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('../workers/cfd.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<CfdMessage>) => {
    const m = e.data,
      s = useCfd.getState();
    if (m.key !== runningKey) return;
    if (m.type === 'restarted') {
      s.set({ restarts: s.restarts + 1 });
      return;
    }
    const frame: CfdFrame = {
      key: m.key,
      steps: m.steps,
      sps: m.sps,
      residual: m.residual,
      steady: m.steady,
      plan: m.plan,
      section: m.section,
      streams3d: m.streams3d ?? (s.frame?.key === m.key ? s.frame.streams3d : null),
      volume: m.volume ?? (s.frame?.key === m.key ? s.frame.volume : null),
      grid: m.grid,
    };
    const patch: Partial<CfdState> = { frame };
    if (m.kpi) {
      patch.kpi = m.kpi;
      patch.kpiKey = m.key;
      patch.requested = false;
    }
    s.set(patch);
  };
  return worker;
}

/** Start, resume or pause the solver to match the current design, layer and settings. */
export function syncCfd(): void {
  const s = useCfd.getState();
  const want = (s.overlay !== null || s.requested) && !s.paused;
  if (!want) {
    send({ type: 'pause' });
    return;
  }
  const I = currentInput();
  if (!I) return;
  const key = cfdKey(I);
  ensureWorker();
  if (key !== runningKey) {
    runningKey = key;
    s.set({ restarts: 0 });
    send({ type: 'start', key, input: I, view: viewOf() });
  } else {
    send({ type: 'view', view: viewOf() });
    send({ type: 'resume' });
  }
}

/** Run once in the background for the Performance KPIs. */
export function requestCfd(): void {
  useCfd.getState().set({ requested: true, paused: false });
  syncCfd();
}

/** Throw away the current solution and start again. */
export function restartCfd(): void {
  runningKey = '';
  useCfd.getState().set({ paused: false, frame: null });
  syncCfd();
}

export function stopCfd(): void {
  worker?.terminate();
  worker = null;
  runningKey = '';
}

let timer: ReturnType<typeof setTimeout> | null = null;
/** Debounced sync after design or settings changes. */
export function scheduleCfd(): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(syncCfd, 300);
}

// follow design results and settings
useResult.subscribe((r, p) => {
  if (r.M !== p.M) scheduleCfd();
});
useCfd.subscribe((s, p) => {
  // pause and resume act at once; everything else is debounced
  if (s.paused !== p.paused) {
    if (timer) clearTimeout(timer);
    syncCfd();
    return;
  }
  if (
    s.overlay !== p.overlay ||
    s.requested !== p.requested ||
    s.mode !== p.mode ||
    s.res2 !== p.res2 ||
    s.res3 !== p.res3 ||
    s.zs !== p.zs ||
    s.ground !== p.ground ||
    s.section !== p.section ||
    s.field !== p.field
  )
    scheduleCfd();
});
