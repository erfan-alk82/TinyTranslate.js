import { TinyTranslateError, aborted, toTinyTranslateError } from '../errors.js';
import type { ResolvedPair } from '../models/manifest.js';
import type { EngineInfo, Progress, Style } from '../types.js';
import { PROTOCOL_VERSION } from './protocol.js';
import type { Command, InitConfig, WorkerEvent } from './protocol.js';

interface JobHandlers {
  onEvent: (event: WorkerEvent) => void;
  onFailure: (error: TinyTranslateError) => void;
}

export interface RequestOptions {
  onProgress?: ((progress: Progress) => void) | undefined;
  onPartial?: ((text: string) => void) | undefined;
  signal?: AbortSignal | undefined;
}

/** The page's side of the protocol. Events of finished or cancelled jobs are ignored. */
export class WorkerClient {
  readonly #worker: Worker;
  readonly #jobs = new Map<number, JobHandlers>();
  #nextId = 1;
  #failure: TinyTranslateError | undefined;

  constructor(worker: Worker) {
    this.#worker = worker;
    worker.onmessage = ({ data }: MessageEvent<WorkerEvent>) => this.#receive(data);
    worker.onerror = (event) => {
      event.preventDefault?.();
      this.terminate(
        new TinyTranslateError('WORKER_FAILED', event.message || 'The worker could not start'),
      );
    };
    worker.onmessageerror = () =>
      this.terminate(
        new TinyTranslateError('WORKER_FAILED', 'The worker sent an unreadable message'),
      );
  }

  init(config: InitConfig, options: RequestOptions = {}): Promise<EngineInfo> {
    return this.#request(
      (id) => ({ type: 'INIT', id, protocol: PROTOCOL_VERSION, config }),
      [config.wasm],
      (event) => (event.type === 'READY' ? event.info : undefined),
      options,
    );
  }

  async load(pair: ResolvedPair, options: RequestOptions = {}): Promise<void> {
    await this.#request(
      (id) => ({ type: 'LOAD', id, pair }),
      [],
      (event) => (event.type === 'LOADED' ? true : undefined),
      options,
    );
  }

  translate(
    pair: ResolvedPair,
    text: string,
    style: Style,
    options: RequestOptions = {},
  ): Promise<string> {
    const partials = options.onPartial !== undefined;
    return this.#request(
      (id) => ({ type: 'TRANSLATE', id, pair, text, style, partials }),
      [],
      (event) => (event.type === 'RESULT' ? event.text : undefined),
      options,
    );
  }

  /** Stops the worker. Jobs in progress, and all later ones, fail with `reason`. */
  terminate(reason: TinyTranslateError): void {
    if (this.#failure) return;
    this.#failure = reason;
    this.#worker.onmessage = this.#worker.onerror = this.#worker.onmessageerror = null;
    this.#worker.terminate();
    const jobs = [...this.#jobs.values()];
    this.#jobs.clear();
    for (const job of jobs) job.onFailure(reason);
  }

  #request<T>(
    command: (id: number) => Command,
    transfer: Transferable[],
    read: (event: WorkerEvent) => T | undefined,
    { onProgress, onPartial, signal }: RequestOptions,
  ): Promise<T> {
    if (this.#failure) return Promise.reject(this.#failure);
    if (signal?.aborted) return Promise.reject(aborted());
    const id = this.#nextId++;
    return new Promise<T>((resolve, reject) => {
      // The caller gets control back at once; the worker drops the job at its next check.
      const abort = () => {
        this.#jobs.delete(id);
        this.#send({ type: 'CANCEL', id });
        reject(aborted());
      };
      const finish = () => {
        this.#jobs.delete(id);
        signal?.removeEventListener('abort', abort);
      };
      signal?.addEventListener('abort', abort, { once: true });
      this.#jobs.set(id, {
        onEvent: (event) => {
          if (event.type === 'PROGRESS') return onProgress?.(event.progress);
          if (event.type === 'PARTIAL') return onPartial?.(event.text);
          const value = read(event);
          if (value === undefined) return;
          finish();
          resolve(value);
        },
        onFailure: (error) => {
          finish();
          reject(error);
        },
      });
      this.#send(command(id), transfer);
    });
  }

  #send(command: Command, transfer: Transferable[] = []): void {
    if (!this.#failure) this.#worker.postMessage(command, transfer);
  }

  #receive(event: WorkerEvent): void {
    if (event.type !== 'ERROR') {
      this.#jobs.get(event.id)?.onEvent(event);
      return;
    }
    const error = new TinyTranslateError(event.error.code, event.error.message);
    // A crash inside WebAssembly leaves the engine in an unknown state.
    if (error.code === 'WORKER_FAILED') return this.terminate(error);
    this.#jobs.get(event.id)?.onFailure(error);
  }
}

export function createWorker(url: string): Worker {
  if (typeof Worker !== 'function') {
    throw new TinyTranslateError('UNSUPPORTED_BROWSER', 'This environment has no Web Workers');
  }
  try {
    return new Worker(url, { name: 'tinytranslate' });
  } catch (cause) {
    throw toTinyTranslateError(cause, 'WORKER_FAILED');
  }
}
