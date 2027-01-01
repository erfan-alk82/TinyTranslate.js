import { throwIfAborted } from '../errors.js';
import type { LanguagePair, SourceOptions } from '../types.js';
import { cachedDigests } from './cache.js';
import { loadAll, storeAsset } from './download.js';
import { assetsOf, loadManifest, resolvePair } from './manifest.js';
import type { ModelManifest, ResolvedAsset } from './manifest.js';

export interface DownloadOptions extends LanguagePair, SourceOptions {
  /** Include the opposite direction, which shares three of its five files. Default: false. */
  bothWays?: boolean;
}

export interface DownloadSize {
  /** Bytes of all files. */
  total: number;
  /** Bytes that are not on this device yet. */
  remaining: number;
}

function assetsFor(
  manifest: ModelManifest,
  { from, to, bothWays = false }: LanguagePair & { bothWays?: boolean },
): ResolvedAsset[] {
  const there = assetsOf(resolvePair(manifest, { from, to }));
  const back = bothWays ? assetsOf(resolvePair(manifest, { from: to, to: from })) : [];
  return [...new Map([...there, ...back].map((asset) => [asset.sha256, asset])).values()];
}

/** Downloads the files and keeps them for offline use, without starting the translator. */
export async function downloadModel({
  onProgress,
  sameOriginCredentials,
  signal,
  manifestUrl,
  ...request
}: DownloadOptions): Promise<void> {
  throwIfAborted(signal);
  const assets = assetsFor(await loadManifest(manifestUrl, signal), request);
  await loadAll(
    assets,
    {
      signal,
      onProgress: (loaded, total) => onProgress?.({ phase: 'download', loaded, total }),
    },
    (asset, transfer) => storeAsset(asset, { ...transfer, sameOriginCredentials }),
  );
}

/** Tells how much there is to download, before doing it. */
export async function getDownloadSize({
  manifestUrl,
  signal,
  ...request
}: Omit<DownloadOptions, 'onProgress'>): Promise<DownloadSize> {
  const [manifest, digests] = await Promise.all([
    loadManifest(manifestUrl, signal),
    cachedDigests(),
  ]);
  const assets = assetsFor(manifest, request);
  const sum = (files: typeof assets) => files.reduce((bytes, file) => bytes + file.bytes, 0);
  return {
    total: sum(assets),
    remaining: sum(assets.filter(({ sha256 }) => !digests.has(sha256))),
  };
}
