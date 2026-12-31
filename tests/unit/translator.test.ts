import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createTinyTranslate, getCapabilities } from '../../src/index.js';
import type { Options } from '../../src/index.js';
import type { Command, WorkerEvent } from '../../src/worker/protocol.js';

const info = { engineVersion: 3, runtime: 'simd' as const };

/** MOCK worker: records commands and lets a test answer them. */
class FakeWorker {
  static last: FakeWorker;
  static autoReady = true;
  onmessage: ((event: { data: WorkerEvent }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  commands: Command[] = [];
  terminate = vi.fn();
  constructor(readonly url: string) {
    FakeWorker.last = this;
  }
  postMessage(command: Command) {
    this.commands.push(command);
    if (command.type === 'INIT' && FakeWorker.autoReady) {
      queueMicrotask(() => this.emit({ type: 'READY', id: command.id, info }));
    }
  }
  emit(event: WorkerEvent) {
    this.onmessage?.({ data: event });
  }
  sent<T extends Command['type']>(type: T) {
    return this.commands.filter((c): c is Extract<Command, { type: T }> => c.type === type);
  }
}

const create = (options: Partial<Options> = {}) =>
  createTinyTranslate({ from: 'en', to: 'fa', ...options });
const code = (expected: string) =>
  expect.objectContaining({ name: 'TinyTranslateError', code: expected });

beforeEach(() => {
  FakeWorker.autoReady = true;
  FakeWorker.last = undefined as never;
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:test' }));
});
afterEach(() => vi.unstubAllGlobals());

describe('createTinyTranslate', () => {
  test('starts a worker with the files of the pair', async () => {
    const translator = await create();
    const [init] = FakeWorker.last.sent('INIT');
    expect(init!.config).toMatchObject({ cache: true, pair: { from: 'en', to: 'fa' } });
    expect(init!.config.wasm.byteLength).toBeGreaterThan(100_000);
    expect(translator.info).toEqual(info);
  });

  test('reports progress and uses hosted files', async () => {
    FakeWorker.autoReady = false;
    vi.stubGlobal('fetch', async () => new Response(new Uint8Array([1])));
    const onProgress = vi.fn();
    const creating = create({ onProgress, workerUrl: '/worker.js', wasmUrl: '/engine.wasm' });
    await vi.waitFor(() => expect(FakeWorker.last?.commands).toHaveLength(1));
    const { last } = FakeWorker;
    const progress = { phase: 'download' as const, loaded: 1, total: 2 };
    last.emit({ type: 'PROGRESS', id: 1, progress });
    last.emit({ type: 'READY', id: 1, info });
    await creating;
    expect(last.url).toBe('/worker.js');
    expect(last.sent('INIT')[0]!.config.runtime).toBe('custom');
    expect(onProgress).toHaveBeenCalledWith(progress);
  });

  test('ends the worker when loading fails or is aborted', async () => {
    FakeWorker.autoReady = false;
    const failing = create();
    await vi.waitFor(() => expect(FakeWorker.last?.commands).toHaveLength(1));
    const error = { code: 'MODEL_DOWNLOAD_FAILED' as const, message: 'x' };
    FakeWorker.last.emit({ type: 'ERROR', id: 1, error });
    await expect(failing).rejects.toEqual(code('MODEL_DOWNLOAD_FAILED'));
    expect(FakeWorker.last.terminate).toHaveBeenCalled();

    const controller = new AbortController();
    FakeWorker.last = undefined as never;
    const aborting = create({ signal: controller.signal });
    await vi.waitFor(() => expect(FakeWorker.last?.commands).toHaveLength(1));
    controller.abort();
    await expect(aborting).rejects.toEqual(code('ABORTED'));
    expect(FakeWorker.last.terminate).toHaveBeenCalled();
  });

  test('explains what the browser lacks', async () => {
    vi.stubGlobal('isSecureContext', false);
    await expect(create()).rejects.toThrow(/secure context/);
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('DecompressionStream', undefined);
    await expect(create()).rejects.toThrow(/DecompressionStream/);
    expect(getCapabilities()).toMatchObject({ supported: false, simd: true });
  });

  test('rejects unknown languages before starting anything', async () => {
    await expect(create({ to: 'xx' })).rejects.toEqual(code('INVALID_ARGUMENT'));
    expect(FakeWorker.last).toBeUndefined();
  });

  test('reports a worker that cannot start', async () => {
    FakeWorker.autoReady = false;
    const creating = create();
    await vi.waitFor(() => expect(FakeWorker.last?.commands).toHaveLength(1));
    FakeWorker.last.onerror!({ message: 'blocked by policy' });
    await expect(creating).rejects.toThrow('blocked by policy');
  });
});

describe('translate', () => {
  test('sends the text without its outer white space and puts it back', async () => {
    const translator = await create();
    const onPartial = vi.fn();
    const result = translator.translate('  \nHello\tyou \n', { onPartial, formality: 'formal' });
    const { last } = FakeWorker;
    const [command] = last.sent('TRANSLATE');
    expect(command).toMatchObject({
      text: 'Hello you',
      partials: true,
      style: { formality: 'formal' },
    });
    last.emit({ type: 'PARTIAL', id: command!.id, text: 'س' });
    last.emit({ type: 'RESULT', id: command!.id, text: 'سلام' });
    expect(await result).toEqual({ text: '  \nسلام \n', from: 'en', to: 'fa' });
    expect(onPartial).toHaveBeenCalledExactlyOnceWith('  \nس');
  });

  test('returns empty text as it is', async () => {
    const translator = await create();
    expect((await translator.translate(' \n ')).text).toBe(' \n ');
    expect((await translator.translate('')).text).toBe('');
    expect(FakeWorker.last.sent('TRANSLATE')).toEqual([]);
  });

  test('accepts several calls at once and other languages', async () => {
    const translator = await create();
    const results = [translator.translate('a'), translator.translate('b', { to: 'pt-PT' })];
    const [first, second] = FakeWorker.last.sent('TRANSLATE');
    expect(first!.partials).toBe(false);
    expect(second!.pair.to).toBe('pt-PT');
    FakeWorker.last.emit({ type: 'RESULT', id: second!.id, text: 'B' });
    FakeWorker.last.emit({ type: 'RESULT', id: first!.id, text: 'A' });
    expect((await Promise.all(results)).map(({ text }) => text)).toEqual(['A', 'B']);
  });

  test.each([
    ['another type', 5 as never, {}, 'INVALID_ARGUMENT'],
    ['an unknown hint', 'a', { quality: 'great' as never }, 'INVALID_ARGUMENT'],
    ['an unknown language', 'a', { to: 'xx' }, 'INVALID_ARGUMENT'],
    ['a text that is too long', 'abcdef', {}, 'TEXT_TOO_LONG'],
    ['an aborted signal', 'a', { signal: AbortSignal.abort() }, 'ABORTED'],
  ])('rejects %s', async (_, text, options, expected) => {
    const translator = await create({ limits: { maxCharacters: 5 } });
    await expect(translator.translate(text, options)).rejects.toEqual(code(expected));
  });

  test('gives control back at once when aborted, and stays usable', async () => {
    const translator = await create();
    const controller = new AbortController();
    const aborted = translator.translate('a', { signal: controller.signal });
    controller.abort();
    await expect(aborted).rejects.toEqual(code('ABORTED'));
    const [first] = FakeWorker.last.sent('TRANSLATE');
    expect(FakeWorker.last.sent('CANCEL')).toEqual([{ type: 'CANCEL', id: first!.id }]);
    const next = translator.translate('b');
    FakeWorker.last.emit({ type: 'RESULT', id: first!.id, text: 'late' });
    FakeWorker.last.emit({ type: 'RESULT', id: first!.id + 1, text: 'B' });
    expect((await next).text).toBe('B');
  });

  test('keeps working after a download error, but not after a crash', async () => {
    const translator = await create();
    const fail = (id: number, errorCode: 'MODEL_DOWNLOAD_FAILED' | 'WORKER_FAILED') =>
      FakeWorker.last.emit({ type: 'ERROR', id, error: { code: errorCode, message: 'x' } });
    const first = translator.load({ to: 'de' });
    fail(2, 'MODEL_DOWNLOAD_FAILED');
    await expect(first).rejects.toEqual(code('MODEL_DOWNLOAD_FAILED'));
    const second = translator.load({ to: 'de' });
    FakeWorker.last.emit({ type: 'LOADED', id: 3 });
    await second;
    const third = translator.translate('a');
    fail(4, 'WORKER_FAILED');
    await expect(third).rejects.toEqual(code('WORKER_FAILED'));
    await expect(translator.translate('b')).rejects.toEqual(code('WORKER_FAILED'));
  });

  test('dispose ends the worker and all work', async () => {
    const translator = await create();
    const pending = translator.translate('a');
    await translator.dispose();
    await translator.dispose();
    await expect(pending).rejects.toEqual(code('DISPOSED'));
    await expect(translator.translate('a')).rejects.toEqual(code('DISPOSED'));
    expect(FakeWorker.last.terminate).toHaveBeenCalledOnce();
  });
});
