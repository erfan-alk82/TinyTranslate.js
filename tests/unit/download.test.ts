import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cachedDigests, clearModelCache } from '../../src/models/cache.js';
import { loadAll, loadAsset, storeAsset } from '../../src/models/download.js';
import { PART_BYTES } from '../../src/models/fetch.js';
import { createFakeCaches, makeAsset, sha256 } from '../helpers.js';

const { asset, body } = makeAsset('model', 'model weights');
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const failure = (code: string) => expect.objectContaining({ code });
let fakeCaches = createFakeCaches();

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;
function serve(handler: Handler) {
  const fetch = vi.fn(async (url: string, init: RequestInit) => handler(url, init));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}
const rangeOf = (init: RequestInit) => new Headers(init.headers).get('range');

/** Grants one lock at a time, whatever its name. Node.js has the real API only from version 24. */
const createFakeLocks = () => {
  let last: Promise<unknown> = Promise.resolve();
  return {
    request: (_name: string, _options: LockOptions, callback: () => Promise<unknown>) => {
      const result = last.then(callback);
      last = result.catch(() => undefined);
      return result;
    },
  };
};

/** Runs `work` while the clock jumps over every pause between attempts. */
async function withoutWaiting<T>(work: Promise<T>): Promise<PromiseSettledResult<T>> {
  const settled = Promise.allSettled([work]);
  let isDone = false;
  void settled.then(() => (isDone = true));
  while (!isDone) await vi.advanceTimersByTimeAsync(1_000);
  return (await settled)[0];
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  fakeCaches = createFakeCaches();
  vi.stubGlobal('caches', fakeCaches);
  vi.stubGlobal('navigator', {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('loadAsset', () => {
  test('downloads, verifies and decompresses, then reuses the cache', async () => {
    const fetch = serve(() => new Response(body));
    const onBytes = vi.fn();
    const first = await loadAsset(asset, { cache: true, onBytes });
    const second = await loadAsset(asset, { cache: true });
    expect(text(first.bytes)).toBe('model weights');
    expect(first.fromCache).toBe(false);
    expect(onBytes).toHaveBeenLastCalledWith(asset.bytes);
    expect(text(second.bytes)).toBe('model weights');
    expect(second.fromCache).toBe(true);
    expect(fetch).toHaveBeenCalledOnce();
  });

  test('shares one download between simultaneous loads', async () => {
    vi.stubGlobal('navigator', { locks: createFakeLocks() });
    const fetch = serve(() => new Response(body));
    await Promise.all([loadAsset(asset, { cache: true }), loadAsset(asset, { cache: true })]);
    expect(fetch).toHaveBeenCalledOnce();
  });

  test('replaces a corrupt cache entry', async () => {
    const fetch = serve(() => new Response(body));
    await loadAsset(asset, { cache: true });
    for (const store of fakeCaches.stores.values()) {
      for (const key of store.keys()) store.set(key, new Uint8Array([1, 2, 3]));
    }
    const { bytes, fromCache } = await loadAsset(asset, { cache: true });
    expect(text(bytes)).toBe('model weights');
    expect(fromCache).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('does not touch the cache when told not to', async () => {
    serve(() => new Response(body));
    await loadAsset(asset, { cache: false });
    expect(fakeCaches.stores.size).toBe(0);
  });

  test('continues in memory when storage is full or forbidden', async () => {
    serve(() => new Response(body));
    const full = async () => Promise.reject(new DOMException('full', 'QuotaExceededError'));
    vi.stubGlobal('caches', { open: async () => ({ match: full, put: full }) });
    expect((await loadAsset(asset, { cache: true })).fromCache).toBe(false);
    vi.stubGlobal('caches', { open: full });
    expect((await loadAsset(asset, { cache: true })).fromCache).toBe(false);
  });

  test.each([
    ['altered bytes', () => new Uint8Array(body).fill(1, -8)],
    ['a truncated file', () => body.slice(0, -1)],
    ['a larger file', () => new Uint8Array([...body, 0])],
  ])('rejects %s and caches nothing', async (_, bytes) => {
    serve(() => new Response(bytes()));
    const result = await withoutWaiting(loadAsset(asset, { cache: true }));
    expect(result).toMatchObject({ reason: failure('MODEL_INTEGRITY_FAILED') });
    expect(await cachedDigests()).toEqual(new Set());
  });

  test('explains missing browser features', async () => {
    serve(() => new Response(body));
    vi.stubGlobal('DecompressionStream', undefined);
    await expect(loadAsset(asset, { cache: false })).rejects.toEqual(
      failure('UNSUPPORTED_BROWSER'),
    );
    vi.stubGlobal('crypto', {});
    await expect(loadAsset(asset, { cache: false })).rejects.toThrow(/secure context/);
  });
});

describe('a bad connection', () => {
  const large = makeAsset(
    'large',
    Uint8Array.from({ length: 2 * PART_BYTES + 1_000 }, (_, i) => (i * 31) % 251),
  );
  /** Sends bytes and then breaks off. */
  const broken = (bytes: Uint8Array<ArrayBuffer>, status = 200) =>
    new Response(
      new ReadableStream({
        start: (controller) => controller.enqueue(bytes),
        pull: (controller) => controller.error(new TypeError('connection lost')),
      }),
      { status },
    );
  const rest = (init: RequestInit) => {
    const from = Number(/^bytes=(\d+)-$/.exec(rangeOf(init) ?? '')?.[1] ?? 0);
    return new Response(large.body.slice(from), { status: from ? 206 : 200 });
  };

  test('continues where the connection broke', async () => {
    let requests = 0;
    const fetch = serve((_, init) =>
      requests++ ? rest(init) : broken(large.body.slice(0, 5_000_000)),
    );
    const result = await withoutWaiting(loadAsset(large.asset, { cache: false }));
    expect(result.status).toBe('fulfilled');
    expect(fetch.mock.calls.map(([, init]) => rangeOf(init))).toEqual([null, 'bytes=5000000-']);
  });

  test('continues after a reload, from the pieces kept, and then removes them', async () => {
    const controller = new AbortController();
    serve(() => broken(large.body.slice(0, 5_000_000)));
    const first = loadAsset(large.asset, {
      cache: true,
      signal: controller.signal,
      onBytes: () => queueMicrotask(() => controller.abort()),
    });
    expect(await withoutWaiting(first)).toMatchObject({ reason: failure('ABORTED') });

    const fetch = serve((_, init) => rest(init));
    const onBytes = vi.fn();
    const { bytes } = await loadAsset(large.asset, { cache: true, onBytes });
    expect(sha256(bytes)).toBe(large.asset.sha256);
    expect(onBytes.mock.calls[0]).toEqual([PART_BYTES]);
    expect(rangeOf(fetch.mock.calls[0]![1])).toBe(`bytes=${PART_BYTES}-`);
    const [store] = fakeCaches.stores.values();
    expect(store!.size).toBe(1);
  });

  test('starts again when the pieces do not fit together', async () => {
    let requests = 0;
    const fetch = serve((_, init) => {
      if (requests++ === 0) return broken(new Uint8Array(5_000_000).fill(7));
      return rest(init);
    });
    const result = await withoutWaiting(loadAsset(large.asset, { cache: true }));
    if (result.status === 'rejected') throw result.reason;
    expect(sha256(result.value.bytes)).toBe(large.asset.sha256);
    expect(fetch.mock.calls.map(([, init]) => rangeOf(init))).toEqual([
      null,
      'bytes=5000000-',
      null,
    ]);
  });

  test('accepts a host that cannot continue a file', async () => {
    let requests = 0;
    serve(() => (requests++ ? new Response(large.body) : broken(large.body.slice(0, 5_000_000))));
    const result = await withoutWaiting(loadAsset(large.asset, { cache: false }));
    expect(result.status).toBe('fulfilled');
  });

  test('asks for the whole file when the browser may not ask for a part', async () => {
    let requests = 0;
    const fetch = serve((_, init) => {
      if (requests++ === 0) return broken(large.body.slice(0, 5_000_000));
      if (rangeOf(init)) throw new TypeError('blocked by CORS');
      return new Response(large.body);
    });
    const result = await withoutWaiting(loadAsset(large.asset, { cache: false }));
    expect(result.status).toBe('fulfilled');
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  test('tries again after a temporary error, but not forever', async () => {
    let requests = 0;
    serve(() => (requests++ < 2 ? new Response('', { status: 503 }) : new Response(body)));
    expect((await withoutWaiting(loadAsset(asset, { cache: false }))).status).toBe('fulfilled');

    const fetch = serve(() => new Response('', { status: 503 }));
    const result = await withoutWaiting(loadAsset(asset, { cache: false }));
    expect(result).toMatchObject({ reason: failure('MODEL_DOWNLOAD_FAILED') });
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  test('does not ask again for a missing file, or while offline', async () => {
    const missing = serve(() => new Response('', { status: 404 }));
    await expect(loadAsset(asset, { cache: false })).rejects.toThrow(/HTTP 404/);
    expect(missing).toHaveBeenCalledOnce();

    vi.stubGlobal('navigator', { onLine: false });
    const offline = serve(() => Promise.reject(new TypeError('Failed to fetch')));
    await expect(loadAsset(asset, { cache: false })).rejects.toEqual(
      failure('MODEL_DOWNLOAD_FAILED'),
    );
    expect(offline).toHaveBeenCalledOnce();
  });

  test('gives up a connection that stalls', async () => {
    serve(
      (_, { signal }) =>
        new Promise((_resolve, reject) =>
          signal!.addEventListener('abort', () => reject(new Error('stalled'))),
        ),
    );
    const result = await withoutWaiting(loadAsset(asset, { cache: false }));
    expect(result).toMatchObject({ reason: failure('MODEL_DOWNLOAD_FAILED') });
  });

  test.each([true, false])('stops when aborted (cache: %s)', async (cache) => {
    const controller = new AbortController();
    serve(
      (_, { signal }) =>
        new Promise((_resolve, reject) => {
          signal!.addEventListener('abort', () => reject(new Error('stopped')));
          controller.abort();
        }),
    );
    const options = { cache, signal: controller.signal };
    await expect(loadAsset(asset, options)).rejects.toEqual(failure('ABORTED'));
    await expect(loadAsset(asset, options)).rejects.toEqual(failure('ABORTED'));
  });
});

describe('mirrors', () => {
  const mirrored = { ...asset, mirrors: ['https://mirror.test/model'] };

  test.each([
    ['has no such file', () => new Response('', { status: 403 })],
    ['cannot be reached', () => Promise.reject(new TypeError('blocked'))],
    ['has another file', () => new Response(new Uint8Array(asset.bytes))],
  ])('are used when the first host %s', async (_, answer) => {
    const fetch = serve((url) => (url === asset.url ? answer() : new Response(body)));
    const result = await withoutWaiting(loadAsset(mirrored, { cache: true }));
    expect(result.status).toBe('fulfilled');
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([asset.url, mirrored.mirrors[0]]);
  });

  test('are all tried, however many there are', async () => {
    const mirrors = Array.from({ length: 5 }, (_, i) => `https://m${i}.test/model`);
    serve((url) => (url === mirrors[4] ? new Response(body) : new Response('', { status: 404 })));
    expect((await loadAsset({ ...asset, mirrors }, { cache: false })).fromCache).toBe(false);
  });

  test('fail with the integrity error when no host has the right file', async () => {
    serve(() => new Response(new Uint8Array(asset.bytes)));
    await expect(loadAsset(mirrored, { cache: true })).rejects.toEqual(
      failure('MODEL_INTEGRITY_FAILED'),
    );
  });
});

describe('loadAll', () => {
  test('stops the other files after a failure and then reports nothing more', async () => {
    const other = makeAsset('other', 'other').asset;
    let progress: (bytes: number) => void = () => undefined;
    let wasStopped = false;
    const onProgress = vi.fn();
    const loading = loadAll([asset, other], { onProgress }, async ({ url }, transfer) => {
      if (url === asset.url) throw new Error('first');
      progress = transfer.onBytes;
      progress(1);
      await new Promise((_, reject) =>
        transfer.signal.addEventListener('abort', () => {
          wasStopped = true;
          reject(new Error('second'));
        }),
      );
    });
    await expect(loading).rejects.toThrow('first');
    progress(2);
    expect(wasStopped).toBe(true);
    expect(onProgress).toHaveBeenCalledExactlyOnceWith(1, asset.bytes + other.bytes);
  });
});

describe('storeAsset', () => {
  test('keeps a file and downloads it only once', async () => {
    const fetch = serve(() => new Response(body));
    const onBytes = vi.fn();
    await storeAsset(asset, {});
    await storeAsset(asset, { onBytes });
    expect(fetch).toHaveBeenCalledOnce();
    expect(onBytes).toHaveBeenCalledWith(asset.bytes);
    expect(await cachedDigests()).toEqual(new Set([asset.sha256]));
    expect(await clearModelCache()).toBe(true);
    expect(await cachedDigests()).toEqual(new Set());
  });

  test('fails when the browser cannot keep the file', async () => {
    serve(() => new Response(body));
    vi.stubGlobal('caches', undefined);
    await expect(storeAsset(asset, {})).rejects.toThrow(/no room/);
    expect(await clearModelCache()).toBe(false);
  });
});

test('model cookies require opt-in and are limited to the same origin', async () => {
  const fetch = serve(() => new Response(body));
  await loadAsset(asset, { cache: false });
  await loadAsset(asset, { cache: false, sameOriginCredentials: true });
  expect(fetch.mock.calls.map(([, init]) => init.credentials)).toEqual(['omit', 'same-origin']);
});
