import { cachedDigests } from './cache.js';
import { loadManifest } from './manifest.js';
import type { ModelAsset } from './manifest.js';

export interface LanguageInfo {
  code: string;
  /** Other tags for the same language, including the variants that `to` respects. */
  locales: readonly string[];
  /** Whether everything except the shared core is on this device to translate from this language. */
  canTranslateFrom: boolean;
  /** The same for translating to this language. */
  canTranslateTo: boolean;
}

export interface ListLanguagesOptions {
  manifestUrl?: string;
}

/** The languages of a manifest. Every one of them can be translated to every other. */
export async function listLanguages({ manifestUrl }: ListLanguagesOptions = {}): Promise<
  LanguageInfo[]
> {
  const [manifest, digests] = await Promise.all([loadManifest(manifestUrl), cachedDigests()]);
  const areCached = (...assets: ModelAsset[]) => assets.every(({ sha256 }) => digests.has(sha256));
  return manifest.languages.map(({ code, locales, vocabulary, source, target }) => ({
    code,
    locales,
    canTranslateFrom: areCached(vocabulary, source),
    canTranslateTo: areCached(vocabulary, target),
  }));
}
