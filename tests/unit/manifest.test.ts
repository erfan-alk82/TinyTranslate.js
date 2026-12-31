import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { clearModelCache, downloadModel, getDownloadSize, listLanguages } from '../../src/index.js';
import { DEFAULT_MANIFEST } from '../../src/models/default-manifest.js';
import {
  assetsOf,
  loadManifest,
  parseManifest,
  resolveAsset,
  resolvePair,
} from '../../src/models/manifest.js';
import { createFakeCaches, makeManifest } from '../helpers.js';

const { manifest, bodies } = makeManifest();
const [english] = manifest.languages;
const manifestUrl = 'https://models.test/manifest.json';

beforeEach(() => {
  vi.stubGlobal('caches', createFakeCaches());
  vi.stubGlobal('fetch', async (url: string) =>
    url === manifestUrl ? Response.json(manifest) : new Response(bodies.get(url)),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('parseManifest', () => {
  test('returns the known fields only', () => {
    const extra = { ...manifest, tracker: 'https://evil.test', mirrors: ['https://b.test/'] };
    expect(parseManifest(extra)).toEqual({ ...manifest, mirrors: ['https://b.test/'] });
  });

  const withAsset = (change: object) => ({ ...manifest, core: { ...manifest.core, ...change } });
  test.each([
    ['no object', []],
    ['another schema', { ...manifest, schemaVersion: 2 }],
    ['another engine', { ...manifest, engineAbi: 2 }],
    ['no languages', { ...manifest, languages: [] }],
    ['a language without a code', { ...manifest, languages: [{ ...english, code: '' }] }],
    ['bad locales', { ...manifest, languages: [{ ...english, locales: [1] }] }],
    ['a language without files', { ...manifest, languages: [{ code: 'en' }] }],
    ['bad mirrors', { ...manifest, mirrors: 'https://b.test/' }],
    ['no URL', withAsset({ url: '' })],
    ['no size', withAsset({ bytes: 1.5 })],
    ['an enormous file', withAsset({ bytes: 2 ** 40 })],
    ['a bad digest', withAsset({ sha256: 'x' })],
    ['unknown compression', withAsset({ compression: 'br' })],
  ])('rejects %s', (_, value) => {
    expect(() => parseManifest(value)).toThrow(
      expect.objectContaining({ code: 'MODEL_INCOMPATIBLE' }),
    );
  });
});

describe('resolveAsset', () => {
  const asset = { ...manifest.core, url: 'core.gz' };
  const base = { ...manifest, baseUrl: 'https://a.test/x/', mirrors: ['https://b.test/y/'] };

  test('resolves relative URLs against every host', () => {
    expect(resolveAsset({ ...asset, mirrors: ['https://c.test/z.gz'] }, base)).toMatchObject({
      url: 'https://a.test/x/core.gz',
      mirrors: ['https://b.test/y/core.gz', 'https://c.test/z.gz'],
    });
  });

  test('does not look for an absolute URL on other hosts', () => {
    const absolute = { ...asset, url: 'https://c.test/core.gz' };
    expect(resolveAsset(absolute, base).mirrors).toEqual([]);
  });

  test('allows plain HTTP only on this computer', () => {
    const at = (baseUrl: string) => resolveAsset(asset, { ...manifest, baseUrl });
    expect(at('http://localhost:80/').url).toBe('http://localhost/core.gz');
    expect(() => at('http://a.test/')).toThrow(/HTTPS/);
    expect(() => at('nonsense')).toThrow(/bad URL/);
  });
});

describe('resolvePair', () => {
  const codes = (from: string, to: string) => {
    const pair = resolvePair(manifest, { from, to });
    return [pair.from, pair.to];
  };

  test.each([
    ['en', 'fa', ['en', 'fa']],
    ['EN', 'fa_ir', ['en', 'fa-IR']],
    ['fa', 'en-gb', ['fa', 'en-GB']],
    ['fa', 'en-US', ['fa', 'en']],
    ['en', 'zh', ['en', 'zh']],
    ['en', 'zh-Hant-MO', ['en', 'zh-Hant']],
  ])('finds %s → %s', (from, to, expected) => {
    expect(codes(from, to)).toEqual(expected);
  });

  test('picks the files for each side', () => {
    const urls = assetsOf(resolvePair(manifest, { from: 'fa', to: 'en' })).map(({ url }) => url);
    expect(urls.map((url) => url.split('/').at(-1))).toEqual([
      'core',
      'fa',
      'fa_in',
      'en',
      'en_out',
    ]);
  });

  test.each([
    ['xx', 'en', /No model/],
    ['', 'en', /required/],
    ['en', undefined as never, /required/],
    ['en', 'en-GB', /same language/],
  ])('rejects %s → %s', (from, to, message) => {
    expect(() => codes(from, to)).toThrow(message);
  });
});

describe('loadManifest', () => {
  test('resolves files against its own address', async () => {
    expect((await loadManifest(manifestUrl)).baseUrl).toBe('https://models.test/');
  });

  test('reports failures', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    await expect(loadManifest(manifestUrl)).rejects.toMatchObject({
      code: 'MODEL_DOWNLOAD_FAILED',
    });
    await expect(loadManifest('relative.json')).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    const signal = AbortSignal.abort();
    vi.stubGlobal('fetch', async () => Promise.reject(signal.reason));
    await expect(loadManifest(manifestUrl, signal)).rejects.toMatchObject({ code: 'ABORTED' });
  });
});

describe('downloads ahead of use', () => {
  const pair = { from: 'en', to: 'fa', manifestUrl };

  test('downloads a direction, reports progress and remembers it', async () => {
    const onProgress = vi.fn();
    const before = await getDownloadSize(pair);
    expect(before.remaining).toBe(before.total);
    await downloadModel({ ...pair, onProgress });
    expect(onProgress).toHaveBeenLastCalledWith({
      phase: 'download',
      loaded: before.total,
      total: before.total,
    });
    expect(await getDownloadSize(pair)).toEqual({ total: before.total, remaining: 0 });

    const back = await getDownloadSize({ ...pair, from: 'fa', to: 'en' });
    expect(back.remaining).toBeGreaterThan(0);
    expect(back.remaining).toBeLessThan(back.total);
    const both = await getDownloadSize({ ...pair, bothWays: true });
    expect(both).toEqual({ total: before.total + back.remaining, remaining: back.remaining });

    const languages = await listLanguages({ manifestUrl });
    expect(languages.slice(0, 2)).toEqual([
      { code: 'en', locales: ['en-GB'], canTranslateFrom: true, canTranslateTo: false },
      { code: 'fa', locales: ['fa-IR'], canTranslateFrom: false, canTranslateTo: true },
    ]);
    await clearModelCache();
    expect((await getDownloadSize(pair)).remaining).toBe(before.total);
  });

  test('can be aborted', async () => {
    await expect(downloadModel({ ...pair, signal: AbortSignal.abort() })).rejects.toMatchObject({
      code: 'ABORTED',
    });
  });
});

describe('the built-in manifest', () => {
  test('is valid and has 82 languages with distinct files', async () => {
    expect(parseManifest(DEFAULT_MANIFEST).languages).toHaveLength(82);
    const files = DEFAULT_MANIFEST.languages.flatMap(({ vocabulary, source, target }) => [
      vocabulary.sha256,
      source.sha256,
      target.sha256,
    ]);
    expect(new Set(files).size).toBe(files.length);
    expect(await listLanguages()).toHaveLength(82);
  });

  test('pins every host to one commit, except the last resort for the core', () => {
    const { core, baseUrl, mirrors, upstreamCommit } = DEFAULT_MANIFEST;
    for (const url of [baseUrl!, ...mirrors!, core.url]) expect(url).toContain(upstreamCommit);
  });
});
