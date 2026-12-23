// Main-thread side of the engine worker. One job at a time; cancel terminates the worker and starts a fresh one.
import * as Comlink from 'comlink';
import type { EngineWorkerApi } from './engine.worker';
import { runJob, type Job, type JobInput, type JobOutput } from './jobs';

let worker: Worker | null = null;
let api: Comlink.Remote<EngineWorkerApi> | null = null;
let rejectCurrent: ((e: Error) => void) | null = null;

function ensure(): Comlink.Remote<EngineWorkerApi> | null {
  if (typeof Worker === 'undefined') return null;
  if (!api) {
    worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
    api = Comlink.wrap<EngineWorkerApi>(worker);
  }
  return api;
}

export class JobCancelled extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'JobCancelled';
  }
}

/** Run a job in the worker (or inline when workers are unavailable, e.g. in tests). */
export function runInWorker(
  job: Job,
  input: JobInput,
  onProgress: (f: number, m?: string, d?: unknown) => void,
): Promise<JobOutput> {
  const a = ensure();
  if (!a) return runJob(job, input, onProgress);
  return new Promise<JobOutput>((resolve, reject) => {
    rejectCurrent = reject;
    a.run(job, input, Comlink.proxy(onProgress)).then(
      (r) => {
        rejectCurrent = null;
        resolve(r);
      },
      (e: unknown) => {
        rejectCurrent = null;
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

/** Stop the running job immediately. */
export function cancelWorker(): void {
  if (worker) worker.terminate();
  worker = null;
  api = null;
  if (rejectCurrent) rejectCurrent(new JobCancelled());
  rejectCurrent = null;
}
