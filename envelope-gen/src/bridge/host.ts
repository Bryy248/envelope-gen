// #013 iOS engine host page: each call runs in its own Web Worker, so Cancel stops exactly that job (the worker is
// terminated, like the web app) and independent jobs use separate cores. Workers are started ahead of time, so a call
// does not wait for the engine to load:
// - jobs (`run`, `precedent`) always get a worker nothing ran in before, because the core keeps module caches (wind field, sun
//   samples) and results must not depend on what ran earlier in the same worker;
// - drawings and data (`elevation`, `model`, `trace`, `defaults`, `quickstart`) reuse warm workers, so switching
//   layers asks for several drawings in a row without reloading the engine each time.
// Swift calls `engine.call(json)` with callAsyncJavaScript and gets the reply as a JSON string; progress goes to the
// `progress` script message handler.
import type { EngineReply, EngineRequest } from './protocol';

declare const WORKER_SOURCE: string;
declare const ENGINE_VERSION: string;

interface Bridge {
  webkit?: { messageHandlers?: { progress?: { postMessage: (m: EngineReply) => void } } };
}

const POOL = 3,
  FRESH = 2;
const workerUrl = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }));
/** started, never used */
const fresh: Worker[] = [];
/** used only for drawings and data */
const warm: Worker[] = [];
const running = new Map<number, { worker: Worker; finish: (r: EngineReply, reuse: boolean) => void }>();
const topUp = () => {
  while (fresh.length < FRESH) fresh.push(new Worker(workerUrl));
};
topUp();

const engine = {
  version: ENGINE_VERSION,
  /** One request as JSON; resolves with the reply as JSON (never rejects). */
  call(json: string): Promise<string> {
    const req = JSON.parse(json) as EngineRequest;
    return new Promise((resolve) => {
      // the precedent op runs a job too, so it also gets a worker nothing ran in
      const job = req.op === 'run' || req.op === 'precedent',
        worker = (job ? undefined : warm.pop()) ?? fresh.pop() ?? new Worker(workerUrl);
      // start the next fresh worker now, while this call runs
      setTimeout(topUp, 0);
      const finish = (r: EngineReply, ok: boolean) => {
        running.delete(req.id);
        worker.onmessage = worker.onerror = null;
        if (ok && !job && warm.length < POOL) warm.push(worker);
        else worker.terminate();
        resolve(JSON.stringify(r));
      };
      worker.onmessage = (e: MessageEvent<EngineReply>) => {
        if (e.data.kind === 'progress') (window as Bridge).webkit?.messageHandlers?.progress?.postMessage(e.data);
        else finish(e.data, true);
      };
      worker.onerror = (e) => {
        e.preventDefault();
        finish({ id: req.id, kind: 'error', message: e.message || 'The engine stopped.' }, false);
      };
      running.set(req.id, { worker, finish });
      worker.postMessage(req);
    });
  },
  /** Stop one job; its worker is terminated and the call resolves with a "cancelled" error. */
  cancel(id: number): void {
    running.get(id)?.finish({ id, kind: 'error', message: 'cancelled' }, false);
  },
};

(window as unknown as { engine: typeof engine }).engine = engine;
