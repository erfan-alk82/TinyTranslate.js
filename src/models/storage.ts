import { modelEntries } from './cache.js';
import { findLanguage, loadManifest } from './manifest.js';
import type { LanguageEntry } from './manifest.js';
import type { ListLanguagesOptions } from './list.js';

const files = ({ vocabulary, source, target }: LanguageEntry) =>
  [vocabulary, source, target].map((file) => file.sha256);

/** One row per stored file or unfinished part, even when multiple languages use it. */
export async function listModelCache({ manifestUrl }: ListLanguagesOptions = {}) {
  const manifest = await loadManifest(manifestUrl);
  return (await modelEntries()).map(({ sha256, partial, bytes }) => ({
    sha256,
    partial,
    bytes,
    core: sha256 === manifest.core.sha256,
    languages: manifest.languages
      .filter((entry) => files(entry).includes(sha256))
      .map((entry) => entry.code),
  }));
}

/** Remove only files exclusive to this language in the selected manifest. */
export async function removeLanguage(
  language: string,
  { manifestUrl }: ListLanguagesOptions = {},
): Promise<number> {
  const manifest = await loadManifest(manifestUrl);
  const { entry } = findLanguage(manifest, language);
  const exclusive = new Set(files(entry));
  exclusive.delete(manifest.core.sha256);
  for (const other of manifest.languages) {
    if (other !== entry) for (const digest of files(other)) exclusive.delete(digest);
  }
  let freed = 0;
  for (const item of await modelEntries()) {
    if (exclusive.has(item.sha256) && (await item.remove())) freed += item.bytes;
  }
  return freed;
}
