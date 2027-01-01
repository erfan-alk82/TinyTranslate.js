import { TinyTranslateError } from '../errors.js';
import type { LanguagePair } from '../types.js';
import { DEFAULT_MANIFEST } from './default-manifest.js';

/** Version of the engine's API and model format this package was built for. */
export const ENGINE_ABI = 3;

const SCHEMA_VERSION = 1;
const MAX_ASSET_BYTES = 256 * 1024 * 1024;

export interface ModelAsset {
  /** Absolute, or relative to the manifest's `baseUrl`. */
  url: string;
  /** More absolute URLs of the same file, tried in order when `url` fails. */
  mirrors?: readonly string[];
  /** Size and digest of the file as served, before decompression. */
  bytes: number;
  sha256: string;
  compression: 'gzip' | 'none';
}

/** The three files of a language. Translating from it needs the first two, to it the first and last. */
export interface LanguageEntry {
  code: string;
  /** Other tags for the same files. */
  locales: readonly string[];
  vocabulary: ModelAsset;
  source: ModelAsset;
  target: ModelAsset;
}

export interface ModelManifest {
  schemaVersion: number;
  engineAbi: number;
  upstreamCommit?: string;
  license: string;
  /** Prefix of relative asset URLs. Default: the manifest's own location. */
  baseUrl?: string;
  /** Other prefixes with the same files, tried in order when `baseUrl` fails. */
  mirrors?: readonly string[];
  /** The part of the model that all languages share. */
  core: ModelAsset;
  languages: readonly LanguageEntry[];
}

/** An asset with absolute URLs, ready to download. */
export type ResolvedAsset = Required<ModelAsset>;

/** One direction of translation and its files. */
export interface ResolvedPair extends LanguagePair {
  core: ResolvedAsset;
  sourceVocabulary: ResolvedAsset;
  source: ResolvedAsset;
  targetVocabulary: ResolvedAsset;
  target: ResolvedAsset;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string' && item !== '');

const invalid = (detail: string): TinyTranslateError =>
  new TinyTranslateError('MODEL_INCOMPATIBLE', `Invalid model manifest: ${detail}`);

function parseMirrors(value: unknown, name: string): { mirrors?: string[] } {
  if (value === undefined) return {};
  if (!isStrings(value)) throw invalid(`${name}mirrors`);
  return { mirrors: value };
}

function parseAsset(value: unknown, name: string): ModelAsset {
  if (!isRecord(value)) throw invalid(`${name} is missing`);
  const { url, bytes, sha256, compression, mirrors } = value;
  if (typeof url !== 'string' || !url) throw invalid(`${name}.url`);
  if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes <= 0) {
    throw invalid(`${name}.bytes`);
  }
  if (bytes > MAX_ASSET_BYTES) throw invalid(`${name} is larger than ${MAX_ASSET_BYTES} bytes`);
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) throw invalid(`${name}.sha256`);
  if (compression !== 'gzip' && compression !== 'none') throw invalid(`${name}.compression`);
  return { url, bytes, sha256, compression, ...parseMirrors(mirrors, `${name}.`) };
}

function parseLanguage(value: unknown, index: number): LanguageEntry {
  const name = `languages[${index}]`;
  if (!isRecord(value) || typeof value.code !== 'string' || !value.code) {
    throw invalid(`${name}.code`);
  }
  const { code, locales = [] } = value;
  if (!isStrings(locales)) throw invalid(`${name}.locales`);
  return {
    code,
    locales,
    vocabulary: parseAsset(value.vocabulary, `${name}.vocabulary`),
    source: parseAsset(value.source, `${name}.source`),
    target: parseAsset(value.target, `${name}.target`),
  };
}

/** Checks untrusted JSON and returns only the known fields. */
export function parseManifest(value: unknown): ModelManifest {
  if (!isRecord(value)) throw invalid('not an object');
  if (value.schemaVersion !== SCHEMA_VERSION) {
    throw invalid(`schemaVersion must be ${SCHEMA_VERSION}`);
  }
  if (value.engineAbi !== ENGINE_ABI) {
    throw new TinyTranslateError(
      'MODEL_INCOMPATIBLE',
      `The manifest is for engine version ${String(value.engineAbi)}; this package has ${ENGINE_ABI}`,
    );
  }
  if (!Array.isArray(value.languages) || !value.languages.length) throw invalid('languages');
  return {
    schemaVersion: SCHEMA_VERSION,
    engineAbi: ENGINE_ABI,
    license: typeof value.license === 'string' ? value.license : 'unknown',
    ...(typeof value.baseUrl === 'string' && { baseUrl: value.baseUrl }),
    ...parseMirrors(value.mirrors, ''),
    core: parseAsset(value.core, 'core'),
    languages: value.languages.map(parseLanguage),
  };
}

function toAbsolute(url: string, base?: string): string {
  let absolute: URL;
  try {
    absolute = new URL(url, base);
  } catch {
    throw invalid(`bad URL ${url}`);
  }
  const { protocol, hostname, href } = absolute;
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  if (protocol !== 'https:' && !(protocol === 'http:' && isLocal)) {
    throw invalid(`${href} must use HTTPS`);
  }
  return href;
}

export function resolveAsset(asset: ModelAsset, manifest: ModelManifest): ResolvedAsset {
  const isRelative = !/^[a-z][a-z\d+.-]*:/i.test(asset.url);
  const bases = isRelative ? (manifest.mirrors ?? []) : [];
  return {
    ...asset,
    url: toAbsolute(asset.url, manifest.baseUrl),
    mirrors: [
      ...bases.map((base) => toAbsolute(asset.url, base)),
      ...(asset.mirrors ?? []).map((url) => toAbsolute(url)),
    ],
  };
}

/** Loads the manifest at `url`, or returns the built-in one. */
export async function loadManifest(url?: string, signal?: AbortSignal): Promise<ModelManifest> {
  if (url === undefined) return DEFAULT_MANIFEST;
  let href: string;
  try {
    href = new URL(url, globalThis.location?.href).href;
  } catch (cause) {
    throw new TinyTranslateError('INVALID_ARGUMENT', `Invalid manifest URL: ${url}`, { cause });
  }
  let body: unknown;
  try {
    const response = await fetch(href, { signal: signal ?? null });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    body = await response.json();
  } catch (cause) {
    if (signal?.aborted) {
      throw new TinyTranslateError('ABORTED', 'The operation was aborted', { cause });
    }
    throw new TinyTranslateError('MODEL_DOWNLOAD_FAILED', `Could not load the manifest ${href}`, {
      cause,
    });
  }
  const manifest = parseManifest(body);
  return { ...manifest, baseUrl: toAbsolute(manifest.baseUrl ?? '.', href) };
}

const normalize = (tag: string): string => tag.trim().replaceAll('_', '-').toLowerCase();

/**
 * Finds a language by its code, by one of its locales, or by the start of an unknown tag: `fr-SN` finds
 * `fr`. Returns the manifest's own spelling.
 */
export function findLanguage({ languages }: ModelManifest, wanted: unknown) {
  if (typeof wanted !== 'string' || !wanted.trim()) {
    throw new TinyTranslateError(
      'INVALID_ARGUMENT',
      'A language is required, for example "en" or "fa"',
    );
  }
  for (let tag = normalize(wanted); tag; tag = tag.slice(0, Math.max(0, tag.lastIndexOf('-')))) {
    const byCode = languages.find(({ code }) => normalize(code) === tag);
    if (byCode) return { entry: byCode, code: byCode.code };
    for (const entry of languages) {
      const locale = entry.locales.find((candidate) => normalize(candidate) === tag);
      if (locale) return { entry, code: locale };
    }
  }
  throw new TinyTranslateError('INVALID_ARGUMENT', `No model knows the language "${wanted}"`);
}

/** Picks the files for a direction of translation. */
export function resolvePair(manifest: ModelManifest, { from, to }: LanguagePair): ResolvedPair {
  const source = findLanguage(manifest, from);
  const target = findLanguage(manifest, to);
  if (source.entry === target.entry) {
    throw new TinyTranslateError(
      'INVALID_ARGUMENT',
      `"${from}" and "${to}" are the same language: there is nothing to translate`,
    );
  }
  const resolve = (asset: ModelAsset) => resolveAsset(asset, manifest);
  return {
    from: source.code,
    to: target.code,
    core: resolve(manifest.core),
    sourceVocabulary: resolve(source.entry.vocabulary),
    source: resolve(source.entry.source),
    targetVocabulary: resolve(target.entry.vocabulary),
    target: resolve(target.entry.target),
  };
}

export const assetsOf = (pair: ResolvedPair): ResolvedAsset[] => [
  pair.core,
  pair.sourceVocabulary,
  pair.source,
  pair.targetVocabulary,
  pair.target,
];
