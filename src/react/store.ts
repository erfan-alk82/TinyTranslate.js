import { createTinyTranslate } from '../translator.js';
import { TinyTranslateError, abortable, toTinyTranslateError } from '../errors.js';
import type {
  EngineInfo,
  LanguagePair,
  Options,
  Progress,
  Status,
  Style,
  TinyTranslate,
  Translation,
} from '../types.js';

export type HookOptions = Omit<Options, 'signal' | 'onProgress'>;
export interface Request extends Partial<LanguagePair>, Style {
  /** Called with the translation so far, for pages that show the results of several calls. */
  onPartial?: (text: string) => void;
}

export interface Snapshot {
  status: Status;
  /** Download or start-up progress, while either runs. */
  progress: Progress | undefined;
  /** The translation so far. The previous one stays until the first words of the next arrive. */
  text: string;
  /** Set when a translation is complete. */
  translation: Translation | undefined;
  error: TinyTranslateError | undefined;
  /** Set while a translator is running. */
  info: EngineInfo | undefined;
}

const IDLE: Snapshot = {
  status: 'idle',
  progress: undefined,
  text: '',
  translation: undefined,
  error: undefined,
  info: undefined,
};

/**
 * The hook's state machine, independent of React. A new operation replaces the one before it, whose late
 * results are ignored. The translator itself is shared by all operations and outlives them.
 */
export class TranslationStore {
  #snapshot: Snapshot = IDLE;
  readonly #listeners = new Set<() => void>();
  #translator: Promise<TinyTranslate> | undefined;
  #isStarted = false;
  /** Aborts starting the translator. */
  #startup = new AbortController();
  #operation = new AbortController();
  /** The direction that is being loaded. It outlives the operation that asked first. */
  #loading: { key: string; promise: Promise<void>; controller: AbortController } | undefined;
  #isAttached = true;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly getSnapshot = (): Snapshot => this.#snapshot;

  /** Called when the component mounts, also when StrictMode mounts it again. */
  attach(): void {
    this.#isAttached = true;
  }

  /** Called on unmount. Later calls do nothing: nobody would release their translator. */
  detach(): void {
    this.#isAttached = false;
    void this.reset();
  }

  /** Gets the languages ready. Returns whether they are; failures are in `error`. */
  async load(options: HookOptions): Promise<boolean> {
    const isReady = await this.#run('loading', options, async (_, signal) => {
      this.#update(signal, { status: 'ready', progress: undefined });
      return true;
    });
    return isReady ?? false;
  }

  translate(
    options: HookOptions,
    text: string,
    request: Request = {},
  ): Promise<Translation | undefined> {
    const { from = options.from, to = options.to } = request;
    return this.#run('translating', { ...options, from, to }, async (translator, signal) => {
      const translation = await translator.translate(text, {
        ...request,
        from,
        to,
        signal,
        onPartial: (partial) => {
          if (signal.aborted) return;
          this.#update(signal, { status: 'translating', progress: undefined, text: partial });
          request.onPartial?.(partial);
        },
      });
      this.#update(signal, {
        status: 'ready',
        progress: undefined,
        text: translation.text,
        translation,
      });
      return translation;
    });
  }

  /** Drops the current operation. A started translator stays. */
  async cancel(): Promise<void> {
    if (this.#snapshot.status !== 'loading' && this.#snapshot.status !== 'translating') return;
    this.#operation.abort();
    this.#stopLoading();
    if (!this.#isStarted) this.#stop();
    this.#set({
      ...this.#snapshot,
      status: this.#isStarted ? 'ready' : 'idle',
      progress: undefined,
    });
  }

  /** Drops everything, including the translator and the results. */
  async reset(): Promise<void> {
    this.#operation.abort();
    this.#stop();
    this.#set(IDLE);
  }

  /** Begins an operation in place of the current one and turns its failure into state. */
  async #run<T>(
    status: Status,
    options: HookOptions,
    run: (translator: TinyTranslate, signal: AbortSignal) => Promise<T>,
  ): Promise<T | undefined> {
    if (!this.#isAttached) return undefined;
    this.#operation.abort();
    this.#operation = new AbortController();
    const { signal } = this.#operation;
    this.#set({
      ...this.#snapshot,
      status: this.#isStarted ? status : 'loading',
      progress: this.#isStarted ? undefined : this.#snapshot.progress,
      translation: undefined,
      error: undefined,
    });
    try {
      const translator = await abortable(this.#start(options), signal);
      this.#update(signal, { status, progress: undefined, info: translator.info });
      await abortable(this.#prepare(translator, options), signal);
      this.#update(signal, { status, progress: undefined });
      const result = await run(translator, signal);
      return signal.aborted ? undefined : result;
    } catch (error) {
      this.#fail(signal, error);
      return undefined;
    }
  }

  /** Starts the translator once, whoever asks first. */
  #start(options: HookOptions): Promise<TinyTranslate> {
    if (this.#translator) return this.#translator;
    const { signal } = this.#startup;
    const translator = createTinyTranslate({
      ...options,
      signal,
      onProgress: (progress) => {
        if (!signal.aborted) this.#reportTo(this.#operation.signal)(progress);
      },
    });
    this.#translator = translator;
    translator.then(
      () => {
        if (!signal.aborted) this.#isStarted = true;
      },
      () => {
        // The next call tries again.
        if (this.#translator === translator) this.#translator = undefined;
      },
    );
    return translator;
  }

  /** Loads a direction, or joins its loading: each key press while it runs must not start it again. */
  #prepare(translator: TinyTranslate, { from, to }: LanguagePair): Promise<void> {
    const key = `${from} ${to}`;
    if (this.#loading?.key === key) return this.#loading.promise;
    this.#stopLoading();
    const controller = new AbortController();
    const { signal } = controller;
    const onProgress = (progress: Progress) => {
      if (!signal.aborted) this.#reportTo(this.#operation.signal)(progress);
    };
    const promise = translator.load({ from, to, signal, onProgress }).finally(() => {
      if (this.#loading?.controller === controller) this.#loading = undefined;
    });
    this.#loading = { key, promise, controller };
    return promise;
  }

  #stopLoading(): void {
    this.#loading?.controller.abort();
    this.#loading = undefined;
  }

  #stop(): void {
    this.#stopLoading();
    this.#startup.abort();
    this.#startup = new AbortController();
    this.#isStarted = false;
    const translator = this.#translator;
    this.#translator = undefined;
    // A failed start has nothing to release, and its error was reported.
    translator?.then(
      (started) => started.dispose(),
      () => undefined,
    );
  }

  readonly #reportTo = (signal: AbortSignal) => (progress: Progress) =>
    this.#update(signal, { status: 'loading', progress });

  #fail(signal: AbortSignal, cause: unknown): void {
    if (signal.aborted) return;
    const error = toTinyTranslateError(cause, 'WORKER_FAILED');
    if (!error.recoverable) this.#stop();
    this.#update(signal, {
      status: this.#isStarted ? 'ready' : 'error',
      progress: undefined,
      error,
      info: this.#isStarted ? this.#snapshot.info : undefined,
    });
  }

  #update(signal: AbortSignal, change: Partial<Snapshot>): void {
    if (!signal.aborted) this.#set({ ...this.#snapshot, ...change });
  }

  #set(snapshot: Snapshot): void {
    this.#snapshot = snapshot;
    for (const listener of this.#listeners) listener();
  }
}
