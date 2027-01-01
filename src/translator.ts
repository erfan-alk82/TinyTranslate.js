import { loadWasm } from './assets.js';
import { assertSupported } from './capabilities.js';
import { TinyTranslateError, throwIfAborted, toTinyTranslateError } from './errors.js';
import { loadManifest, resolvePair } from './models/manifest.js';
import type { ModelManifest, ResolvedPair } from './models/manifest.js';
import { prepareText } from './text.js';
import type {
  EngineInfo,
  LanguagePair,
  LoadOptions,
  Options,
  Style,
  TinyTranslate,
  TranslateOptions,
  Translation,
} from './types.js';
import type { WorkerClient } from './worker/client.js';
import { createWorkerClient } from './worker/start.js';

const DEFAULT_MAX_CHARACTERS = 50_000;

/** The accepted values of each hint, to report a misspelled one. */
const STYLE_VALUES: { readonly [K in keyof Style]-?: readonly Style[K][] } = {
  format: ['text', 'html'],
  quality: ['fast', 'balanced', 'best'],
  formality: ['formal', 'informal'],
  speaker: ['female', 'male'],
  addressee: ['female', 'male', 'plural'],
};

/** Takes the known hints from the options and checks them. */
function parseStyle(options: Style): Style {
  const names = Object.keys(STYLE_VALUES) as (keyof Style)[];
  const given = names.filter((name) => options[name] !== undefined);
  for (const name of given) {
    const accepted: readonly unknown[] = STYLE_VALUES[name];
    if (!accepted.includes(options[name])) {
      throw new TinyTranslateError(
        'INVALID_ARGUMENT',
        `${name} must be one of ${accepted.join(', ')}`,
      );
    }
  }
  return Object.fromEntries(given.map((name) => [name, options[name]]));
}

class WorkerTranslator implements TinyTranslate {
  readonly info: EngineInfo;
  readonly #client: WorkerClient;
  readonly #manifest: ModelManifest;
  readonly #defaults: LanguagePair;
  readonly #maxCharacters: number;

  constructor(client: WorkerClient, info: EngineInfo, manifest: ModelManifest, options: Options) {
    this.#client = client;
    this.info = info;
    this.#manifest = manifest;
    this.#defaults = { from: options.from, to: options.to };
    this.#maxCharacters = options.limits?.maxCharacters ?? DEFAULT_MAX_CHARACTERS;
  }

  async translate(text: string, options: TranslateOptions = {}): Promise<Translation> {
    const { onPartial, onProgress, signal } = options;
    throwIfAborted(signal);
    if (typeof text !== 'string') {
      throw new TinyTranslateError('INVALID_ARGUMENT', 'The text must be a string');
    }
    if (text.length > this.#maxCharacters) {
      throw new TinyTranslateError(
        'TEXT_TOO_LONG',
        `The text has ${text.length} characters; the limit is ${this.#maxCharacters}`,
      );
    }
    const style = parseStyle(options);
    const pair = this.#resolve(options);
    const { before, body, after } = prepareText(text);
    const { from, to } = pair;
    if (!body) return { text, from, to };
    const translated = await this.#client.translate(pair, body, style, {
      onPartial: onPartial && ((partial) => onPartial(before + partial)),
      onProgress,
      signal,
    });
    return { text: before + translated + after, from, to };
  }

  async load(options: LoadOptions = {}): Promise<void> {
    const { onProgress, signal } = options;
    await this.#client.load(this.#resolve(options), { onProgress, signal });
  }

  async dispose(): Promise<void> {
    this.#client.terminate(new TinyTranslateError('DISPOSED', 'This translator was disposed'));
  }

  #resolve({ from = this.#defaults.from, to = this.#defaults.to }: Partial<LanguagePair>) {
    return resolvePair(this.#manifest, { from, to });
  }
}

/** Downloads (or reuses) the files for one direction and starts a translator in its own worker. */
export async function createTinyTranslate(options: Options): Promise<TinyTranslate> {
  const { signal, onProgress, cache = true } = options;
  throwIfAborted(signal);
  assertSupported();
  const loadPair = async (): Promise<[ModelManifest, ResolvedPair]> => {
    const manifest = await loadManifest(options.manifestUrl, signal);
    return [manifest, resolvePair(manifest, options)];
  };
  const [[manifest, pair], { wasm, runtime }] = await Promise.all([loadPair(), loadWasm(options)]);
  throwIfAborted(signal);

  const client = await createWorkerClient(options.workerUrl);
  try {
    const info = await client.init(
      { pair, cache, wasm, runtime, sameOriginCredentials: options.sameOriginCredentials ?? false },
      { onProgress, signal },
    );
    return new WorkerTranslator(client, info, manifest, options);
  } catch (error) {
    const typed = toTinyTranslateError(error, 'WORKER_FAILED');
    client.terminate(typed);
    throw typed;
  }
}
