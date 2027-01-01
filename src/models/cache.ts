import type { ModelAsset } from './manifest.js';

const CACHE_NAME = 'tinytranslate-js-models-v1';
/** Entries are keyed by content, so moving a model to another host does not download it again. */
const KEY_PREFIX = 'https://tinytranslate-js.invalid/';

type Digest = Pick<ModelAsset, 'sha256'>;

const keyOf = ({ sha256 }: Digest): string => KEY_PREFIX + sha256;
const partKeyOf = ({ sha256 }: Digest, index: number): string =>
  `${KEY_PREFIX}parts/${sha256}/${index}`;

/** Cache Storage is missing outside secure contexts and throws in some private modes. */
async function openCache(): Promise<Cache | undefined> {
  try {
    return await globalThis.caches?.open(CACHE_NAME);
  } catch {
    return undefined;
  }
}

async function read(key: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const cache = await openCache();
  try {
    const response = await cache?.match(key);
    return response && new Uint8Array(await response.arrayBuffer());
  } catch {
    return undefined;
  }
}

/** Returns false when the browser has no room or no cache. */
async function write(key: string, bytes: Uint8Array<ArrayBuffer>): Promise<boolean> {
  const cache = await openCache();
  if (!cache) return false;
  try {
    const headers = { 'content-length': String(bytes.length) };
    await cache.put(key, new Response(bytes, { headers }));
    return true;
  } catch {
    return false;
  }
}

export const readCached = (asset: Digest) => read(keyOf(asset));

/** Stores verified bytes. Returns false when the browser has no room; the model still works. */
export const writeCached = (asset: Digest, bytes: Uint8Array<ArrayBuffer>) =>
  write(keyOf(asset), bytes);

export async function removeCached(asset: Digest): Promise<void> {
  const cache = await openCache();
  await cache?.delete(keyOf(asset));
}

/** Pieces of an unfinished download. They are not verified: only the whole file can be. */
export const readPart = (asset: Digest, index: number) => read(partKeyOf(asset, index));

export const writePart = (asset: Digest, index: number, bytes: Uint8Array<ArrayBuffer>) =>
  write(partKeyOf(asset, index), bytes);

export async function removeParts(asset: Digest, count: number): Promise<void> {
  const cache = await openCache();
  await Promise.all(
    Array.from({ length: count }, (_, index) => cache?.delete(partKeyOf(asset, index))),
  );
}

/** Digests of the cached files. */
export async function cachedDigests(): Promise<ReadonlySet<string>> {
  const cache = await openCache();
  const requests = (await cache?.keys()) ?? [];
  return new Set(requests.map(({ url }) => url.slice(KEY_PREFIX.length)));
}

/** Deletes every cached model, and what unfinished downloads left. Returns whether there was a cache. */
export async function clearModelCache(): Promise<boolean> {
  try {
    return (await globalThis.caches?.delete(CACHE_NAME)) ?? false;
  } catch {
    // The browser forbids storage here, so nothing was stored either.
    return false;
  }
}

/** Inspect payload sizes without loading model weights into memory. */
export async function modelEntries() {
  const cache = await openCache();
  if (!cache) return [];
  const entries = [];
  for (const { url } of await cache.keys()) {
    if (!url.startsWith(KEY_PREFIX)) continue;
    const match = /^(?:parts\/([a-f0-9]{64})\/\d+|([a-f0-9]{64}))$/.exec(
      url.slice(KEY_PREFIX.length),
    );
    if (!match) continue;
    const response = await cache.match(url);
    if (!response) continue;
    const length = response.headers.get('content-length');
    const bytes = length === null ? (await response.blob()).size : Number(length);
    entries.push({
      sha256: match[1] ?? match[2]!,
      partial: !!match[1],
      bytes,
      remove: () => cache.delete(url),
    });
  }
  return entries;
}
