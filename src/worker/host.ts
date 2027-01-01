import { TinyTranslateError, serializeError, throwIfAborted } from '../errors.js';
import { loadAll, loadAsset } from '../models/download.js';
import type { ResolvedAsset, ResolvedPair } from '../models/manifest.js';
import type { Progress } from '../types.js';
import { createEngine } from '../wasm/engine.js';
import type { Engine, Translator } from '../wasm/engine.js';
import { PROTOCOL_VERSION } from './protocol.js';
import type { Command, WorkerEvent } from './protocol.js';

/** Directions kept in memory, about 25 MB each: enough for a conversation between two languages. */
const MAX_TRANSLATORS = 2;
/** Work between two checks for cancellation. */
const SLICE_MS = 100;

type Job = Exclude<Command, { type: 'CANCEL' }>;
type JobOf<T extends Job['type']> = Extract<Job, { type: T }>;

/** Lets queued messages, such as CANCEL, arrive between pieces of synchronous work. */
const yieldToMessages = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Regional variants share their files, so they share a translator. */
const keyOf = ({ source, target }: ResolvedPair): string => `${source.sha256} ${target.sha256}`;

/**
 * The worker's side of the protocol. Jobs run strictly one after another; CANCEL alone acts at once, by
 * aborting the job it names.
 */
export class TranslationHost {
  readonly #post: (event: WorkerEvent) => void;
  readonly #cancelled = new Map<number, AbortController>();
  /** Least recently used first. */
  readonly #translators = new Map<string, Translator>();
  #queue: Promise<void> = Promise.resolve();
  #engine: Engine | undefined;
  #cache = true;
  #sameOriginCredentials = false;

  constructor(post: (event: WorkerEvent) => void) {
    this.#post = post;
  }

  /** Accepts a command. The promise resolves when it has been processed. */
  handle(command: Command): Promise<void> {
    if (command.type === 'CANCEL') {
      this.#cancelled.get(command.id)?.abort();
      return this.#queue;
    }
    const controller = new AbortController();
    this.#cancelled.set(command.id, controller);
    this.#queue = this.#queue.then(async () => {
      try {
        throwIfAborted(controller.signal);
        await this.#run(command, controller.signal);
      } catch (error) {
        this.#post({ type: 'ERROR', id: command.id, error: serializeError(error) });
      } finally {
        this.#cancelled.delete(command.id);
      }
    });
    return this.#queue;
  }

  async #run(job: Job, signal: AbortSignal): Promise<void> {
    if (job.type === 'INIT') return this.#init(job, signal);
    if (!this.#engine) throw new TinyTranslateError('WORKER_FAILED', 'The engine has not started');
    if (job.type === 'TRANSLATE') return this.#translate(job, signal);
    await this.#prepare(this.#engine, job.id, job.pair, signal);
    this.#post({ type: 'LOADED', id: job.id });
  }

  async #init({ id, protocol, config }: JobOf<'INIT'>, signal: AbortSignal): Promise<void> {
    if (protocol !== PROTOCOL_VERSION) {
      throw new TinyTranslateError(
        'WORKER_FAILED',
        `The worker script speaks protocol ${PROTOCOL_VERSION}, the page ${protocol}`,
      );
    }
    const { pair, cache, wasm, runtime } = config;
    this.#cache = cache;
    this.#sameOriginCredentials = config.sameOriginCredentials ?? false;
    const [core, ...files] = await this.#load(id, [pair.core, ...filesOf(pair)], signal);
    this.#progress(id, { phase: 'initialize', loaded: 0, total: 2 });
    this.#engine = await createEngine(wasm, core!);
    this.#progress(id, { phase: 'initialize', loaded: 1, total: 2 });
    this.#keep(this.#engine, pair, files);
    this.#progress(id, { phase: 'initialize', loaded: 2, total: 2 });
    this.#post({ type: 'READY', id, info: { engineVersion: this.#engine.version, runtime } });
  }

  async #translate(job: JobOf<'TRANSLATE'>, signal: AbortSignal): Promise<void> {
    const { id, pair, text, style, partials } = job;
    const translator = await this.#prepare(this.#engine!, id, pair, signal);
    let latest = '';
    let sliceStart = performance.now();
    for (const partial of translator.translate(text, pair.to, style)) {
      if (partials && partial !== latest) this.#post({ type: 'PARTIAL', id, text: partial });
      latest = partial;
      if (performance.now() - sliceStart < SLICE_MS) continue;
      await yieldToMessages();
      throwIfAborted(signal);
      sliceStart = performance.now();
    }
    this.#post({ type: 'RESULT', id, text: latest });
  }

  /** Returns the translator for a direction, and loads it first if needed. */
  async #prepare(
    engine: Engine,
    id: number,
    pair: ResolvedPair,
    signal: AbortSignal,
  ): Promise<Translator> {
    const key = keyOf(pair);
    const existing = this.#translators.get(key);
    if (!existing) return this.#keep(engine, pair, await this.#load(id, filesOf(pair), signal));
    this.#translators.delete(key);
    this.#translators.set(key, existing);
    return existing;
  }

  #keep(engine: Engine, pair: ResolvedPair, files: Uint8Array[]): Translator {
    // First make room, so that the engine can use the same memory again.
    for (const [key, unused] of this.#translators) {
      if (this.#translators.size < MAX_TRANSLATORS) break;
      this.#translators.delete(key);
      unused.free();
    }
    const [sourceVocabulary, source, targetVocabulary, target] = files as [
      Uint8Array,
      Uint8Array,
      Uint8Array,
      Uint8Array,
    ];
    const translator = engine.createTranslator({
      sourceVocabulary,
      source,
      targetVocabulary,
      target,
    });
    this.#translators.set(keyOf(pair), translator);
    return translator;
  }

  async #load(id: number, assets: ResolvedAsset[], signal: AbortSignal): Promise<Uint8Array[]> {
    const files = await loadAll(
      assets,
      {
        signal,
        onProgress: (loaded, total) => this.#progress(id, { phase: 'download', loaded, total }),
      },
      (asset, transfer) =>
        loadAsset(asset, {
          cache: this.#cache,
          sameOriginCredentials: this.#sameOriginCredentials,
          ...transfer,
        }),
    );
    throwIfAborted(signal);
    return files.map(({ bytes }) => bytes);
  }

  #progress(id: number, progress: Progress): void {
    this.#post({ type: 'PROGRESS', id, progress });
  }
}

const filesOf = (pair: ResolvedPair): ResolvedAsset[] => [
  pair.sourceVocabulary,
  pair.source,
  pair.targetVocabulary,
  pair.target,
];
