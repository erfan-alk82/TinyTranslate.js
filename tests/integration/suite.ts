import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, test } from 'vitest';
import type { Style } from '../../src/types.js';
import { createEngine } from '../../src/wasm/engine.js';
import type { Engine, Translator } from '../../src/wasm/engine.js';

/** Set by `npm run wasm:build -- --test` to test binaries that are not vendored yet. */
const wasmDirectory = process.env.TINYTRANSLATE_WASM_DIR ?? 'vendor/tinytranslate';
const readModel = async (name: string) =>
  new Uint8Array(gunzipSync(await readFile(path.resolve('.cache/models', `${name}.ttpack.gz`))));

/** The real engine with the real English and Persian models. */
export function describeEngine(build: 'simd' | 'relaxed-simd') {
  describe(`engine, ${build} build`, () => {
    let engine: Engine;
    let toPersian: Translator;
    let toEnglish: Translator;

    const loadPair = async (from: string, to: string) =>
      engine.createTranslator({
        sourceVocabulary: await readModel(from),
        source: await readModel(`${from}_in`),
        targetVocabulary: await readModel(to),
        target: await readModel(`${to}_out`),
      });
    const run = (translator: Translator, text: string, style: Style = {}, locale = 'fa') => [
      ...translator.translate(text, locale, style),
    ];
    const result = (...args: Parameters<typeof run>) => run(...args).at(-1);

    beforeAll(async () => {
      const wasm = await readFile(path.join(wasmDirectory, `tinytranslate-${build}.wasm`));
      engine = await createEngine(wasm, await readModel('core'));
      toPersian = await loadPair('en', 'fa');
      toEnglish = await loadPair('fa', 'en');
    });

    test('translates English to Persian, word by word', () => {
      const steps = run(toPersian, 'The weather is lovely today, and we have lunch by the river.');
      expect(steps.length).toBeGreaterThan(5);
      expect(steps.at(-1)).toMatch(/امروز.*ناهار.*رودخانه/);
    });

    test('translates Persian to English', () => {
      expect(result(toEnglish, 'می‌خواهم فردا به تهران بروم.')).toMatch(/tomorrow/i);
      expect(result(toEnglish, 'می‌خواهم فردا به تهران بروم.')).toContain('Tehran');
    });

    test.each(['fast', 'balanced', 'best'] as const)('works with quality "%s"', (quality) => {
      expect(result(toEnglish, 'سلام دنیا', { quality })).toMatch(/hello/i);
    });

    test('keeps formatting, links and escaped characters', () => {
      const html =
        'Read <b>the manual</b> at <a href="https://example.com/?a=1&amp;b=2">this page</a>, not &lt;script&gt;.';
      const translated = result(toPersian, html, { format: 'html' });
      expect(translated).toMatch(/<b>[^<]+<\/b>/);
      expect(translated).toMatch(/<a href="https:\/\/example\.com\/\?a=1&amp;b=2">[^<]+<\/a>/);
      expect(translated).toContain('&lt;script&gt;');
    });

    test('keeps lines and placeholders', () => {
      const translated = result(toPersian, 'Hello, {name}!\n\nGoodbye.');
      expect(translated).toMatch(/\{name\}.*\n\n./s);
    });

    test('respects formality', () => {
      const text = 'Are you ready? I will help you.';
      expect(result(toPersian, text, { formality: 'informal' })).not.toBe(
        result(toPersian, text, { formality: 'formal' }),
      );
    });

    test('respects regional variants', () => {
      const text = 'رنگ مورد علاقه من خاکستری است.';
      expect(result(toEnglish, text, {}, 'en')).toMatch(/favorite color/i);
      expect(result(toEnglish, text, {}, 'en-GB')).toMatch(/favourite colour/i);
    });

    test('can stop halfway and start again', () => {
      for (const partial of toPersian.translate('One. Two. Three.', 'fa', {})) {
        expect(partial).not.toBe('');
        break;
      }
      expect(result(toPersian, 'Hello')).toMatch(/سلام/);
    });

    test('frees translators, so that memory does not grow', async () => {
      for (let i = 0; i < 6; i++) (await loadPair('en', 'fa')).free();
      expect(result(toPersian, 'Hello')).toMatch(/سلام/);
    });

    test('rejects a damaged model', async () => {
      const wasm = await readFile(path.join(wasmDirectory, `tinytranslate-${build}.wasm`));
      await expect(createEngine(wasm, new Uint8Array(100))).rejects.toMatchObject({
        code: 'MODEL_INCOMPATIBLE',
      });
      await expect(createEngine(new Uint8Array(4), new Uint8Array(1))).rejects.toMatchObject({
        code: 'UNSUPPORTED_BROWSER',
      });
    });
  });
}
