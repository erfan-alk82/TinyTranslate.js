/** Lifecycle of the translator as reported by the React hook. */
export type Status = 'idle' | 'loading' | 'ready' | 'translating' | 'error';

export interface Progress {
  phase: 'download' | 'initialize';
  /** Bytes for `download`, steps for `initialize`. */
  loaded: number;
  total: number;
}

/** A direction of translation. Codes are BCP 47 tags such as `en`, `fa` or `pt-PT`. */
export interface LanguagePair {
  from: string;
  /** A regional or script variant is respected: `en-GB`, `zh-Hant` or `sr-Latn`, for example. */
  to: string;
}

export interface Limits {
  /** Longest accepted text, in UTF-16 units. Default: 50,000. */
  maxCharacters?: number;
}

/** Where the files come from. The defaults need no configuration. */
export interface SourceOptions {
  /** Include cookies only on same-origin model file requests. Default: false. */
  sameOriginCredentials?: boolean;
  /** A self-hosted manifest. Relative model URLs resolve against it. */
  manifestUrl?: string;
  signal?: AbortSignal;
  onProgress?: (progress: Progress) => void;
}

export interface Options extends LanguagePair, SourceOptions {
  /** A self-hosted engine binary, used instead of the embedded one. */
  wasmUrl?: string;
  /** A self-hosted `assets/worker.js`, for a Content Security Policy without `blob:`. */
  workerUrl?: string;
  /** Keep models in Cache Storage for offline reuse. Default: true. */
  cache?: boolean;
  limits?: Limits;
}

/** How to translate. Languages differ in which of the hints they can express. */
export interface Style {
  /**
   * `html` keeps formatting such as `<b>`, `<a href>`, `<code>` and `<tg-spoiler>` in place and leaves
   * character references alone. The result is as trustworthy as the input: sanitize it. Default: `text`.
   */
  format?: 'text' | 'html';
  /** `best` compares the most alternatives, `fast` none. Default: `best`. */
  quality?: 'fast' | 'balanced' | 'best';
  formality?: 'formal' | 'informal';
  /** Gender of "I". */
  speaker?: 'female' | 'male';
  /** Gender of "you", or several people. */
  addressee?: 'female' | 'male' | 'plural';
}

export interface TranslateOptions extends Partial<LanguagePair>, Style {
  /** The translation so far. Each call replaces the previous one, and earlier words may still change. */
  onPartial?: (text: string) => void;
  /** Reports downloads, when the languages are not loaded yet. */
  onProgress?: (progress: Progress) => void;
  signal?: AbortSignal;
}

export interface LoadOptions extends Partial<LanguagePair> {
  onProgress?: (progress: Progress) => void;
  signal?: AbortSignal;
}

export interface Translation extends LanguagePair {
  text: string;
}

export interface EngineInfo {
  engineVersion: number;
  runtime: 'simd' | 'relaxed-simd' | 'custom';
}

export interface TinyTranslate {
  readonly info: EngineInfo;
  /** Translates one text. Several calls may be made at once; they run one after another. */
  translate(text: string, options?: TranslateOptions): Promise<Translation>;
  /** Prepares another pair of languages, so that its first translation starts at once. */
  load(options?: LoadOptions): Promise<void>;
  /** Terminates the worker and frees its memory. Safe to call more than once. */
  dispose(): Promise<void>;
}
