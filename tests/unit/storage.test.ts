import { afterEach, expect, test, vi } from 'vitest';
import { writeCached, writePart } from '../../src/models/cache.js';
import { listModelCache, removeLanguage } from '../../src/models/storage.js';
import { listLanguages } from '../../src/models/list.js';
import { createFakeCaches, makeManifest } from '../helpers.js';

afterEach(() => vi.unstubAllGlobals());
test('removing a locale preserves shared weights and counts unfinished bytes once', async () => {
  const { manifest, files, core } = makeManifest();
  const options = { manifestUrl: 'https://models.test/manifest' };
  manifest.languages[1]!.vocabulary = files.en.vocabulary.asset;
  vi.stubGlobal('caches', createFakeCaches());
  vi.stubGlobal('fetch', async () => Response.json(manifest));
  for (const { asset, body } of [
    core,
    ...Object.values(files.en),
    files.fa.source,
    ...Object.values(files['zh-Hans']),
  ])
    await writeCached(asset, body);
  await writePart(files.fa.target.asset, 0, new Uint8Array(3));
  const rows = await listModelCache(options);
  expect(rows.filter((row) => row.core)).toHaveLength(1);
  expect(rows.find((row) => row.partial)?.bytes).toBe(3);
  expect(rows.find((row) => row.languages.length === 2)?.languages).toEqual(['en', 'fa']);
  expect(await removeLanguage('fa-IR', options)).toBe(files.fa.source.body.length + 3);
  expect(await removeLanguage('fa', options)).toBe(0);
  expect((await listModelCache(options)).some((row) => row.partial)).toBe(false);
  expect(
    (await listLanguages(options))
      .filter((row) => row.canTranslateFrom && row.canTranslateTo)
      .map((row) => row.code),
  ).toEqual(['en', 'zh-Hans']);
});
