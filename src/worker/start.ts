import { withScriptUrl } from '../assets.js';
import workerSource from '../generated/worker-source.js';
import { WorkerClient, createWorker } from './client.js';

/** Starts a worker from the embedded script, or from a self-hosted copy of it. */
export const createWorkerClient = (workerUrl: string | undefined): Promise<WorkerClient> =>
  withScriptUrl(workerUrl, workerSource, (url) => new WorkerClient(createWorker(url)));
