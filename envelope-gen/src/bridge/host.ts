// #013 iOS engine host page: each call runs in its own Web Worker, so Cancel stops exactly that job (the worker is
// terminated, like the web app) and independent jobs use separate cores. Swift calls `engine.call(json)` with
// callAsyncJavaScript and gets the reply as a JSON string; progress goes to the `progress` script message handler.
import type { EngineReply, EngineRequest } from './protocol';

declare const WORKER_SOURCE: string;
declare const ENGINE_VERSION: string;

interface Bridge {
  webkit?: { messageHandlers?: { progress?: { postMessage: (m: EngineReply) => void } } };
}

const workerUrl = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }));
const running = new Map<number, { worker: Worker; finish: (r: EngineReply) => void }>();

const engine = {
  version: ENGINE_VERSION,
  /** One request as JSON; resolves with the reply as JSON (never rejects). */
  call(json: string): Promise<string> {
    const req = JSON.parse(json) as EngineRequest;
    return new Promise((resolve) => {
      const worker = new Worker(workerUrl);
      const finish = (r: EngineReply) => {
        running.delete(req.id);
        worker.terminate();
        resolve(JSON.stringify(r));
      };
      worker.onmessage = (e: MessageEvent<EngineReply>) => {
        if (e.data.kind === 'progress') (window as Bridge).webkit?.messageHandlers?.progress?.postMessage(e.data);
        else finish(e.data);
      };
      worker.onerror = (e) => {
        e.preventDefault();
        finish({ id: req.id, kind: 'error', message: e.message || 'The engine stopped.' });
      };
      running.set(req.id, { worker, finish });
      worker.postMessage(req);
    });
  },
  /** Stop one job; its call resolves with a "cancelled" error. */
  cancel(id: number): void {
    running.get(id)?.finish({ id, kind: 'error', message: 'cancelled' });
  },
};

(window as unknown as { engine: typeof engine }).engine = engine;
