import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import type { ModelManifest, ResolvedAsset } from '../src/models/manifest.js';

export const sha256 = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

/** An asset with the given bytes, and the body a host would send for it. */
export function makeAsset(name: string, content: string | Uint8Array) {
  const isText = typeof content === 'string';
  const body = new Uint8Array(isText ? gzipSync(content) : content);
  const asset: ResolvedAsset = {
    url: `https://models.test/${name}`,
    mirrors: [],
    bytes: body.length,
    sha256: sha256(body),
    compression: isText ? 'gzip' : 'none',
  };
  return { asset, body };
}

const languageFiles = (code: string) => ({
  vocabulary: makeAsset(code, `${code} words`),
  source: makeAsset(`${code}_in`, `${code} in`),
  target: makeAsset(`${code}_out`, `${code} out`),
});

/** A manifest with three languages, and the content behind each of its URLs. */
export function makeManifest() {
  const core = makeAsset('core', 'core');
  const files = {
    en: languageFiles('en'),
    fa: languageFiles('fa'),
    'zh-Hans': languageFiles('zh'),
  };
  const locales = { en: ['en-GB'], fa: ['fa-IR'], 'zh-Hans': ['zh', 'zh-Hant'] };
  const all = [core, ...Object.values(files).flatMap((entry) => Object.values(entry))];
  const bodies = new Map(all.map(({ asset, body }) => [asset.url, body]));
  const manifest: ModelManifest = {
    schemaVersion: 1,
    engineAbi: 3,
    license: 'Apache-2.0',
    core: core.asset,
    languages: Object.entries(files).map(([code, { vocabulary, source, target }]) => ({
      code,
      locales: locales[code as keyof typeof locales],
      vocabulary: vocabulary.asset,
      source: source.asset,
      target: target.asset,
    })),
  };
  return { manifest, bodies, files, core };
}

/** An in-memory Cache Storage with the operations the library uses. */
export function createFakeCaches() {
  const stores = new Map<string, Map<string, Uint8Array<ArrayBuffer>>>();
  const open = async (name: string) => {
    const entries = stores.get(name) ?? new Map<string, Uint8Array<ArrayBuffer>>();
    stores.set(name, entries);
    return {
      match: async (key: string) => {
        const bytes = entries.get(key);
        return bytes && new Response(bytes);
      },
      put: async (key: string, response: Response) => {
        entries.set(key, new Uint8Array(await response.arrayBuffer()));
      },
      delete: async (key: string) => entries.delete(key),
      keys: async () => [...entries.keys()].map((url) => ({ url })),
    };
  };
  return { stores, open, delete: async (name: string) => stores.delete(name) };
}
