// Main-thread engine and the actions the UI calls. The engine context mirrors the legacy globals for rendering
// (heat/wind/runoff indices and layers read ctx.M / ctx.B / ctx.SUN).
import { createCtx } from '../core/context';
import { computeDesign, rankCities } from '../core/evaluate';
import { matSimOf } from '../core/image/match';
import { normp } from '../core/ml/bo';
import { ctxSig } from '../core/ml/doe';
import { surPredict } from '../core/ml/surrogate';
import { unpackMetrics } from '../core/serialize';
import type { DesignParams } from '../core/types';
import { JobCancelled, runInWorker } from '../workers/client';
import type { Job, JobOutput } from '../workers/jobs';
import { useDesign, useMl, useResult, useUi } from './stores';

/** The main-thread engine (legacy globals S, B, M, SUN, caches). */
export const engine = createCtx();

let timer: ReturnType<typeof setTimeout> | null = null;
let hourlyToken = 0;
let jobToken = 0;

/** Copy the store params into the engine. epw/img are shared by reference (treated as immutable). */
function syncEngine(): DesignParams {
  const { params, osm } = useDesign.getState();
  engine.S = { ...params, ov: { ...params.ov } };
  engine.osm = osm;
  engine.xt = useUi.getState().xt;
  return params;
}

function publish(): void {
  const S = engine.S;
  const p = useDesign.getState().params;
  // auto-wind writes back into the params (legacy run() mutated S.wd/S.ws)
  if (p.wd !== S.wd || p.ws !== S.ws) useDesign.setState({ params: { ...p, wd: S.wd, ws: S.ws }, source: 'system' });
  useResult.setState((r) => {
    const M = engine.M!;
    const same = r.M && r.M.ottv === M.ottv && r.M.sDA === M.sDA;
    return {
      B: engine.B,
      M,
      SUN: engine.SUN,
      rev: r.rev + 1,
      computing: false,
      fast: null,
      hist: same ? r.hist : [...r.hist, M.ottv].slice(-30),
      prev: same || !r.M ? r.prev : { ottv: r.M.ottv, sDA: r.M.sDA, ASE: r.M.ASE, load: r.M.load, embC: r.M.embC },
    };
  });
  scheduleRank();
}

/** Recompute now (instant model on the main thread; hourly model in the worker). */
export function recomputeNow(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  const params = syncEngine();
  if (params.hourly) {
    const token = ++hourlyToken;
    useResult.setState({ computing: true });
    runInWorker({ kind: 'compute' }, jobInput(), (f) => {
      if (token === hourlyToken && useResult.getState().computing) useUi.getState().set({ job: { label: 'Hourly simulation', progress: f } });
    })
      .then((out) => {
        if (token !== hourlyToken || !out.result) return;
        engine.B = out.result.B;
        engine.M = unpackMetrics(out.result.M);
        engine.SUN = out.result.SUN;
        engine.RUNOFF = null;
        if (out.S) {
          engine.S.wd = out.S.wd;
          engine.S.ws = out.S.ws;
        }
        useUi.getState().set({ job: null });
        publish();
      })
      .catch((e: unknown) => {
        useUi.getState().set({ job: null });
        if (!(e instanceof JobCancelled)) useUi.getState().toast('Hourly simulation failed: ' + String(e), 'warn');
        useResult.setState({ computing: false });
      });
    return;
  }
  computeDesign(engine);
  publish();
}

/** Debounce slider drags (~100 ms); other changes recompute on the next tick. */
export function scheduleRecompute(delay: number): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(recomputeNow, delay);
}

let rankTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleRank(): void {
  if (rankTimer) clearTimeout(rankTimer);
  rankTimer = setTimeout(() => {
    if (!engine.B || !engine.M) return;
    useResult.setState({ ranks: rankCities(engine) });
  }, 250);
}

/** Surrogate fast preview while a slider moves (legacy `fastPreview`). Returns true when it handled the change. */
function tryFastPreview(key: string | null): boolean {
  const ml = useMl.getState();
  if (!ml.fast || !ml.sur || !key || !ml.sur.set.has(key)) return false;
  syncEngine();
  if (ml.sur.ctx !== ctxSig(engine)) return false;
  const p = surPredict(ml.sur, engine.S);
  useResult.setState({ fast: { ottv: [p.ottv.v, p.ottv.e], sDA: [p.sDA.v, p.sDA.e] } });
  return true;
}

let started = false;
/** Wire the store subscription once. */
export function startEngine(): void {
  if (started) return;
  started = true;
  recomputeNow();
  useDesign.subscribe((s, prev) => {
    if (s.params === prev.params || s.source === 'system') {
      if (s.osm !== prev.osm) scheduleRecompute(0);
      return;
    }
    if (s.source === 'slider') {
      if (tryFastPreview(s.sliderKey)) return;
      scheduleRecompute(100);
    } else scheduleRecompute(0);
  });
}

// ------------------------------------------------------------------ jobs
export function jobInput() {
  const { params, osm } = useDesign.getState();
  return { S: params, osm, xt: useUi.getState().xt, seed: useMl.getState().seed };
}

/** Apply a job's new params + result to the stores. */
function applyJobOutput(out: JobOutput): void {
  if (!out.S) return;
  const cur = useDesign.getState().params;
  const next: DesignParams = { ...out.S, epw: cur.epw, img: out.img !== undefined ? out.img : cur.img, imgPend: cur.imgPend };
  if (out.result) {
    engine.S = { ...next, ov: { ...next.ov } };
    engine.B = out.result.B;
    engine.M = unpackMetrics(out.result.M);
    engine.SUN = out.result.SUN;
    engine.RUNOFF = null;
    useDesign.setState({ params: next, source: 'system' });
    publish();
  } else useDesign.getState().replace(next);
}

/** Run a worker job with progress + cancel UI. Resolves to the output, or null when cancelled/failed. */
export async function runJob(label: string, job: Job, opts: { apply?: boolean } = {}): Promise<JobOutput | null> {
  const ui = useUi.getState();
  if (ui.job) return null;
  // Progress arrives on Comlink's proxy channel, which is not ordered with the result: ignore stale updates.
  const token = ++jobToken;
  ui.set({ job: { label, progress: 0 } });
  try {
    const out = await runInWorker(job, jobInput(), (progress, message) => {
      if (token === jobToken && useUi.getState().job) useUi.getState().set({ job: { label, progress, message } });
    });
    if (opts.apply !== false) applyJobOutput(out);
    return out;
  } catch (e) {
    if (e instanceof JobCancelled) useUi.getState().toast(label + ' cancelled.');
    else useUi.getState().toast(label + ' failed: ' + (e instanceof Error ? e.message : String(e)), 'warn');
    return null;
  } finally {
    jobToken++;
    useUi.getState().set({ job: null });
  }
}

/** Material colour similarity for the current image (display only). */
export const imageMaterialMatch = (S: DesignParams): number => matSimOf(S, S.mat);
/** Normalised current params for ML sparklines. */
export const normCurrent = (keys: Parameters<typeof normp>[1]): number[] =>
  normp(useDesign.getState().params as unknown as Record<string, unknown>, keys);
