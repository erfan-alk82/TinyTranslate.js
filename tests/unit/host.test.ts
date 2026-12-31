import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { resolvePair } from '../../src/models/manifest.js';
import type { Translator } from '../../src/wasm/engine.js';
import { TranslationHost } from '../../src/worker/host.js';
import { PROTOCOL_VERSION } from '../../src/worker/protocol.js';
import type { WorkerEvent } from '../../src/worker/protocol.js';
import { makeManifest } from '../helpers.js';

// MOCK engine: nothing is translated here. tests/integration uses the real one.
const mocks = vi.hoisted(() => ({ createEngine: vi.fn() }));
vi.mock('../../src/wasm/engine.js', () => mocks);

const { manifest, bodies } = makeManifest();
const pairOf = (from: string, to: string) => resolvePair(manifest, { from, to });
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

async function setup() {
  const translators: { files: string[]; translate: ReturnType<typeof vi.fn>; free: () => void }[] =
    [];
  const steps = { run: (text: string) => [text, `${text}!`, `${text}!`] as Iterable<string> };
  const engine = {
    version: 3,
    createTranslator: vi.fn((files: Record<string, Uint8Array>) => {
      const translator = {
        files: Object.values(files).map(decode),
        translate: vi.fn(function* (text: string) {
          yield* steps.run(text);
        }),
        free: vi.fn(),
      };
      translators.push(translator);
      return translator as unknown as Translator;
    }),
  };
  mocks.createEngine.mockResolvedValue(engine);
  const events: WorkerEvent[] = [];
  const host = new TranslationHost((event) => events.push(event));
  const init = (protocol = PROTOCOL_VERSION) =>
    host.handle({
      type: 'INIT',
      id: 1,
      protocol,
      config: { pair: pairOf('en', 'fa'), cache: false, wasm: new ArrayBuffer(0), runtime: 'simd' },
    });
  const translate = (id: number, text: string, from = 'en', to = 'fa', partials = true) =>
    host.handle({ type: 'TRANSLATE', id, pair: pairOf(from, to), text, style: {}, partials });
  const of = (id: number) => events.filter((event) => event.id === id);
  return { host, events, init, translate, translators, steps, of };
}

beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string) => new Response(bodies.get(url)));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('starting', () => {
  test('loads the core and the languages, with progress', async () => {
    const { init, of, translators } = await setup();
    await init();
    expect(decode(mocks.createEngine.mock.calls[0]![1])).toBe('core');
    expect(translators[0]!.files).toEqual(['en words', 'en in', 'fa words', 'fa out']);
    const events = of(1);
    expect(events.at(-1)).toEqual({
      type: 'READY',
      id: 1,
      info: { engineVersion: 3, runtime: 'simd' },
    });
    const downloads = events.flatMap((event) =>
      event.type === 'PROGRESS' && event.progress.phase === 'download' ? [event.progress] : [],
    );
    expect(downloads.at(-1)!.loaded).toBe(downloads.at(-1)!.total);
  });

  test('refuses a page of another version', async () => {
    const { init, of } = await setup();
    await init(99);
    expect(of(1)).toMatchObject([{ type: 'ERROR', error: { code: 'WORKER_FAILED' } }]);
  });

  test('refuses work before it has started', async () => {
    const { translate, of } = await setup();
    await translate(2, 'hi');
    expect(of(2)).toMatchObject([{ type: 'ERROR', error: { code: 'WORKER_FAILED' } }]);
  });
});

describe('translating', () => {
  test('sends each change once and then the result', async () => {
    const { init, translate, of } = await setup();
    await init();
    await translate(2, 'hi');
    expect(of(2)).toEqual([
      { type: 'PARTIAL', id: 2, text: 'hi' },
      { type: 'PARTIAL', id: 2, text: 'hi!' },
      { type: 'RESULT', id: 2, text: 'hi!' },
    ]);
  });

  test('sends no drafts when nobody listens', async () => {
    const { init, translate, of } = await setup();
    await init();
    await translate(2, 'hi', 'en', 'fa', false);
    expect(of(2)).toEqual([{ type: 'RESULT', id: 2, text: 'hi!' }]);
  });

  test('keeps two directions, and frees the one used longest ago', async () => {
    const { init, translate, translators, host, of } = await setup();
    await init();
    await translate(2, 'a', 'fa', 'en');
    await translate(3, 'b', 'en', 'fa');
    expect(translators).toHaveLength(2);
    await host.handle({ type: 'LOAD', id: 4, pair: pairOf('en', 'zh') });
    expect(of(4).at(-1)).toEqual({ type: 'LOADED', id: 4 });
    expect(translators.map(({ free }) => vi.mocked(free).mock.calls.length)).toEqual([0, 1, 0]);
    await translate(5, 'c', 'en', 'fa');
    expect(translators).toHaveLength(3);
  });

  test('uses one translator for the variants of a language', async () => {
    const { init, translate, translators } = await setup();
    await init();
    await translate(2, 'a', 'fa', 'en');
    await translate(3, 'a', 'fa', 'en-GB');
    expect(translators).toHaveLength(2);
    expect(translators[1]!.translate).toHaveBeenLastCalledWith('a', 'en-GB', {});
  });

  test('reports an error and goes on with the next job', async () => {
    const { init, translate, steps, of } = await setup();
    await init();
    steps.run = () => {
      throw new Error('trap');
    };
    await translate(2, 'a');
    steps.run = (text) => [text];
    await translate(3, 'b');
    expect(of(2)).toMatchObject([{ type: 'ERROR', error: { message: 'trap' } }]);
    expect(of(3).at(-1)).toMatchObject({ type: 'RESULT' });
  });
});

describe('cancelling', () => {
  test('drops a waiting job without doing any work', async () => {
    const { init, translate, host, translators, of } = await setup();
    const work = [init(), translate(2, 'a')];
    void host.handle({ type: 'CANCEL', id: 2 });
    await Promise.all(work);
    expect(of(2)).toMatchObject([{ type: 'ERROR', error: { code: 'ABORTED' } }]);
    expect(translators[0]!.translate).not.toHaveBeenCalled();
  });

  test('stops a running translation between two steps', async () => {
    const { init, translate, host, steps, of } = await setup();
    await init();
    let count = 0;
    steps.run = function* () {
      for (;;) {
        const end = performance.now() + 20;
        while (performance.now() < end);
        yield String(count++);
      }
    };
    const work = translate(2, 'a');
    setTimeout(() => void host.handle({ type: 'CANCEL', id: 2 }), 10);
    await work;
    expect(of(2).at(-1)).toMatchObject({ type: 'ERROR', error: { code: 'ABORTED' } });
    expect(count).toBeLessThan(20);
  });

  test('ignores jobs it does not know', async () => {
    const { host, events } = await setup();
    await host.handle({ type: 'CANCEL', id: 9 });
    expect(events).toEqual([]);
  });
});
