import { TinyTranslateError, throwIfAborted, toTinyTranslateError } from '../errors.js';
import { cachedDigests, readCached, removeCached, writeCached } from './cache.js';
import { fetchBytes, forgetParts, integrityError } from './fetch.js';
import type { FetchOptions } from './fetch.js';
import type { ResolvedAsset } from './manifest.js';

type ProgressListener = (loaded: number, total: number) => void;

export interface LoadedAsset {
  /** Decompressed content. */
  bytes: Uint8Array<ArrayBuffer>;
  fromCache: boolean;
}

async function digest(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new TinyTranslateError(
      'UNSUPPORTED_BROWSER',
      'Verifying models needs a secure context (HTTPS or localhost)',
    );
  }
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function decompress(
  bytes: Uint8Array<ArrayBuffer>,
  { compression }: ResolvedAsset,
): Promise<Uint8Array<ArrayBuffer>> {
  if (compression === 'none') return bytes;
  if (typeof DecompressionStream !== 'function') {
    throw new TinyTranslateError('UNSUPPORTED_BROWSER', 'This browser has no DecompressionStream');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Downloads until the digest is right: again from the start if pieces did not fit, then from other hosts. */
async function fetchVerified(
  asset: ResolvedAsset,
  options: FetchOptions,
): Promise<Uint8Array<ArrayBuffer>> {
  let urls: readonly string[] = [asset.url, ...asset.mirrors];
  let mayContinue = true;
  for (;;) {
    const { bytes, url, isWhole } = await fetchBytes(asset, urls, mayContinue, options);
    const isRight = (await digest(bytes)) === asset.sha256;
    if (options.cache) await forgetParts(asset);
    if (isRight) return bytes;
    if (isWhole) urls = urls.filter((candidate) => candidate !== url);
    else mayContinue = false;
    if (!urls.length) throw integrityError(asset, 'its SHA-256 digest differs');
  }
}

/** Runs `load` while no other tab loads the same file. */
async function withLock<T>(
  { sha256 }: ResolvedAsset,
  { cache, signal }: FetchOptions,
  load: () => Promise<T>,
): Promise<T> {
  throwIfAborted(signal);
  const locks = cache ? globalThis.navigator?.locks : undefined;
  if (!locks) return load();
  try {
    return await locks.request(`tinytranslate-js:${sha256}`, signal ? { signal } : {}, load);
  } catch (error) {
    throwIfAborted(signal);
    throw toTinyTranslateError(error, 'MODEL_DOWNLOAD_FAILED');
  }
}

/** Loads one file from the cache or the network, verified. */
export function loadAsset(asset: ResolvedAsset, options: FetchOptions): Promise<LoadedAsset> {
  return withLock(asset, options, async () => {
    const cached = options.cache ? await readCached(asset) : undefined;
    if (cached) {
      if ((await digest(cached)) === asset.sha256) {
        options.onBytes?.(asset.bytes);
        return { bytes: await decompress(cached, asset), fromCache: true };
      }
      await removeCached(asset);
    }
    const bytes = await fetchVerified(asset, options);
    // Without room in the cache the model still runs from memory.
    if (options.cache) await writeCached(asset, bytes);
    return { bytes: await decompress(bytes, asset), fromCache: false };
  });
}

/** Makes sure a file is in the cache, without unpacking it. */
export function storeAsset(
  asset: ResolvedAsset,
  options: Omit<FetchOptions, 'cache'>,
): Promise<void> {
  const cached = { ...options, cache: true };
  return withLock(asset, cached, async () => {
    if ((await cachedDigests()).has(asset.sha256)) return options.onBytes?.(asset.bytes);
    if (!(await writeCached(asset, await fetchVerified(asset, cached)))) {
      throw new TinyTranslateError(
        'MODEL_DOWNLOAD_FAILED',
        'The browser has no room to keep the model, or does not allow it',
      );
    }
  });
}

interface Transfer {
  signal: AbortSignal;
  onBytes: (received: number) => void;
}

/**
 * Runs `load` for several files at once and reports their progress as one. The first failure stops the
 * others, and nothing is reported after the promise has settled.
 */
export async function loadAll<T>(
  assets: readonly ResolvedAsset[],
  { signal, onProgress }: { signal?: AbortSignal | undefined; onProgress: ProgressListener },
  load: (asset: ResolvedAsset, transfer: Transfer) => Promise<T>,
): Promise<T[]> {
  throwIfAborted(signal);
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const total = assets.reduce((sum, { bytes }) => sum + bytes, 0);
  const received = new Array<number>(assets.length).fill(0);
  const loads = assets.map((asset, index) =>
    load(asset, {
      signal: controller.signal,
      onBytes: (bytes) => {
        if (controller.signal.aborted) return;
        received[index] = bytes;
        onProgress(
          received.reduce((sum, value) => sum + value, 0),
          total,
        );
      },
    }),
  );
  try {
    return await Promise.all(loads);
  } catch (error) {
    abort();
    await Promise.allSettled(loads);
    throw error;
  } finally {
    signal?.removeEventListener('abort', abort);
  }
}
