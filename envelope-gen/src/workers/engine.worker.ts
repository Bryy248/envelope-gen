import * as Comlink from 'comlink';
import { runJob, type Job, type JobInput, type Progress } from './jobs';

const api = {
  run(job: Job, input: JobInput, progress: Progress) {
    return runJob(job, input, progress);
  },
};
export type EngineWorkerApi = typeof api;
Comlink.expose(api);
