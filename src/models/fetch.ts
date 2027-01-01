import { TinyTranslateError, abortable, throwIfAborted } from '../errors.js';
import { readPart, removeParts, writePart } from './cache.js';
import type { ResolvedAsset } from './manifest.js';

/** A connection that delivers nothing for this long is given up. */
const STALL_TIMEOUT_MS = 30_000;
/** Pauses before trying again. Progress in between starts the list anew. */
const RETRY_DELAYS_MS = [1_000, 3_000, 8_000];
/** Unfinished downloads are kept in pieces of this size, to continue after a reload. */
export const PART_BYTES = 4 * 1024 * 1024;
/** Answers that may be different a moment later. Others mean that this host does not have the file. */
const TRANSIENT_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

export interface FetchOptions {
  sameOriginCredentials?: boolean | undefined;
  /** Keep pieces of an unfinished download. */
  cache: boolean;
  signal?: AbortSignal | undefined;
  /** Bytes received so far. It can fall when a download has to start again. */
  onBytes?: ((received: number) => void) | undefined;
}

/** The host cannot deliver the file, however often it is asked. */
class HostError extends Error {}

export const integrityError = ({ url }: ResolvedAsset, detail: string): TinyTranslateError =>
  new TinyTranslateError(
    'MODEL_INTEGRITY_FAILED',
    `${url} is not the expected file: ${detail}. If you host it yourself, serve .gz files without a Content-Encoding header`,
  );

const wait = (milliseconds: number, signal: AbortSignal | undefined) =>
  abortable(new Promise<void>((resolve) => setTimeout(resolve, milliseconds)), signal);

const partCount = ({ bytes }: ResolvedAsset): number => Math.floor(bytes / PART_BYTES);

export const forgetParts = (asset: ResolvedAsset) => removeParts(asset, partCount(asset));

/** One file on its way into a buffer of the expected size, so a wrong host cannot exhaust memory. */
class Download {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly #asset: ResolvedAsset;
  readonly #options: FetchOptions;
  #received = 0;
  #savedParts = 0;
  #saving: Promise<unknown> = Promise.resolve();
  /** Whether all bytes came in one response. */
  isWhole = true;

  constructor(asset: ResolvedAsset, options: FetchOptions) {
    this.#asset = asset;
    this.#options = options;
    this.bytes = new Uint8Array(asset.bytes);
  }

  get received(): number {
    return this.#received;
  }

  get isComplete(): boolean {
    return this.#received === this.bytes.length;
  }

  /** Takes over the pieces that an earlier, interrupted download left. */
  async restore(): Promise<void> {
    if (!this.#options.cache) return;
    for (let index = 0; index < partCount(this.#asset); index++) {
      const part = await readPart(this.#asset, index);
      if (part?.length !== PART_BYTES) break;
      this.bytes.set(part, index * PART_BYTES);
      this.#savedParts = index + 1;
      this.#received = this.#savedParts * PART_BYTES;
      this.isWhole = false;
    }
    if (this.#received) this.#options.onBytes?.(this.#received);
  }

  /** Continues from `url` where the last attempt ended, or starts again if the host cannot continue. */
  async receiveFrom(url: string, mayContinue: boolean): Promise<void> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    const { signal } = this.#options;
    signal?.addEventListener('abort', abort, { once: true });
    let timer = setTimeout(abort, STALL_TIMEOUT_MS);
    try {
      const from = mayContinue ? this.#received : 0;
      const response = await fetch(url, {
        signal: controller.signal,
        credentials: this.#options.sameOriginCredentials ? 'same-origin' : 'omit',
        ...(from > 0 && { headers: { range: `bytes=${from}-` } }),
      });
      if (!response.ok || !response.body) {
        const { status } = response;
        throw new (TRANSIENT_STATUS.has(status) ? Error : HostError)(`HTTP ${status}`);
      }
      this.#continueAt(response.status === 206 ? from : 0);
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        clearTimeout(timer);
        timer = setTimeout(abort, STALL_TIMEOUT_MS);
        if (this.#received + value.length > this.bytes.length) {
          await reader.cancel();
          const detail = 'it is larger than expected';
          throw new HostError(detail, { cause: integrityError(this.#asset, detail) });
        }
        this.#append(value);
      }
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
    if (this.isComplete) return;
    const detail = `it ended after ${this.#received} bytes`;
    throw new Error(detail, { cause: integrityError(this.#asset, detail) });
  }

  /** Resolves when no piece is being written any more. */
  settle(): Promise<unknown> {
    return this.#saving;
  }

  #continueAt(position: number): void {
    this.isWhole = position === 0;
    this.#received = position;
  }

  #append(chunk: Uint8Array): void {
    this.bytes.set(chunk, this.#received);
    this.#received += chunk.length;
    this.#options.onBytes?.(this.#received);
    if (!this.#options.cache) return;
    while ((this.#savedParts + 1) * PART_BYTES <= this.#received) {
      const index = this.#savedParts++;
      const part = this.bytes.slice(index * PART_BYTES, (index + 1) * PART_BYTES);
      this.#saving = this.#saving.then(() => writePart(this.#asset, index, part));
    }
  }
}

function toDownloadError(url: string, cause: unknown): TinyTranslateError {
  const error = cause instanceof Error ? cause : new Error(String(cause));
  if (error.cause instanceof TinyTranslateError) return error.cause;
  const message = `Could not download ${url}: ${error.message}`;
  return new TinyTranslateError('MODEL_DOWNLOAD_FAILED', message, { cause });
}

const isOffline = () => globalThis.navigator?.onLine === false;

/**
 * Downloads a file from the first of `urls` that delivers it. An interrupted download continues where it
 * stopped, also from another host: the caller checks the digest of the result.
 */
export async function fetchBytes(
  asset: ResolvedAsset,
  urls: readonly string[],
  mayContinue: boolean,
  options: FetchOptions,
): Promise<{ bytes: Uint8Array<ArrayBuffer>; url: string; isWhole: boolean }> {
  const { signal } = options;
  const download = new Download(asset, options);
  if (mayContinue) await download.restore();
  let hosts = [...urls];
  let failures = 0;
  let furthest = download.received;
  let canContinue = mayContinue;
  for (;;) {
    throwIfAborted(signal);
    const url = hosts[0]!;
    const before = download.received;
    try {
      if (!download.isComplete) await download.receiveFrom(url, canContinue);
      await download.settle();
      return { bytes: download.bytes, url, isWhole: download.isWhole };
    } catch (cause) {
      await download.settle();
      throwIfAborted(signal);
      const hasProgress = download.received > furthest;
      furthest = Math.max(furthest, download.received);
      // Some hosts, and browsers that ask them for permission first, refuse to continue a file.
      canContinue = mayContinue && (hasProgress || before === 0 || !canContinue);
      hosts = hosts.slice(1);
      if (cause instanceof HostError) {
        if (!hosts.length) throw toDownloadError(url, cause);
        continue;
      }
      hosts = [...hosts, url];
      failures = hasProgress ? 1 : failures + 1;
      const delay = RETRY_DELAYS_MS[failures - 1];
      const isHopeless = download.received === 0 && isOffline();
      if (delay === undefined || isHopeless) throw toDownloadError(url, cause);
      await wait(delay, signal);
    }
  }
}
