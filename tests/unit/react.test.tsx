// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { TinyTranslateError } from '../../src/errors.js';
import { useTinyTranslate } from '../../src/react/index.js';
import type { HookOptions } from '../../src/react/index.js';
import type { LoadOptions, Options, TranslateOptions, Translation } from '../../src/types.js';

const mocks = vi.hoisted(() => ({ createTinyTranslate: vi.fn() }));
vi.mock('../../src/translator.js', () => mocks);

/** MOCK translator: each translation waits until the test answers it. */
function fakeTranslator() {
  const calls: {
    text: string;
    options: TranslateOptions;
    finish: (text: string) => void;
    fail: (error: Error) => void;
  }[] = [];
  return {
    info: { engineVersion: 3, runtime: 'simd' as const },
    calls,
    translate: vi.fn(
      (text: string, options: TranslateOptions) =>
        new Promise<Translation>((resolve, reject) => {
          const { from = '', to = '' } = options;
          calls.push({
            text,
            options,
            finish: (result) => resolve({ text: result, from, to }),
            fail: reject,
          });
        }),
    ),
    load: vi.fn<(options?: LoadOptions) => Promise<void>>(async () => undefined),
    dispose: vi.fn(async () => undefined),
  };
}
let fake = fakeTranslator();

const render = (initialProps: HookOptions = { from: 'en', to: 'fa' }) =>
  renderHook((props: HookOptions) => useTinyTranslate(props), {
    initialProps,
    wrapper: StrictMode,
  });
const settle = () => act(async () => undefined);

beforeEach(() => {
  fake = fakeTranslator();
  mocks.createTinyTranslate.mockImplementation(async () => fake);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('useTinyTranslate', () => {
  test('does nothing until asked, then starts once', async () => {
    const { result } = render();
    expect(result.current.status).toBe('idle');
    expect(mocks.createTinyTranslate).not.toHaveBeenCalled();
    await act(() => Promise.all([result.current.load(), result.current.load()]));
    expect(result.current.status).toBe('ready');
    expect(mocks.createTinyTranslate).toHaveBeenCalledOnce();
    expect(result.current.info).toEqual({ engineVersion: 3, runtime: 'simd' });
  });

  test('shows a translation as it is written', async () => {
    const { result } = render();
    let done: Promise<Translation | undefined>;
    act(() => void (done = result.current.translate('Hello', { formality: 'formal' })));
    expect(result.current.status).toBe('loading');
    await settle();
    const [call] = fake.calls;
    expect(call!.options).toMatchObject({ from: 'en', to: 'fa', formality: 'formal' });
    act(() => call!.options.onPartial!('سل'));
    expect(result.current).toMatchObject({ status: 'translating', text: 'سل' });
    act(() => call!.finish('سلام'));
    expect(await act(() => done)).toEqual({ text: 'سلام', from: 'en', to: 'fa' });
    expect(result.current).toMatchObject({
      status: 'ready',
      text: 'سلام',
      translation: { text: 'سلام' },
    });
  });

  test('a new text replaces the one before, whose text stays until the next begins', async () => {
    const { result } = render();
    await act(() => result.current.load());
    const onPartial = vi.fn();
    act(() => void result.current.translate('a', { onPartial }));
    await settle();
    act(() => fake.calls[0]!.options.onPartial!('A'));
    let first: unknown = 'pending';
    act(() => void result.current.translate('ab').then((value) => (first = value)));
    await settle();
    expect(fake.calls[0]!.options.signal!.aborted).toBe(true);
    act(() => fake.calls[0]!.options.onPartial!('late'));
    expect(onPartial).toHaveBeenCalledExactlyOnceWith('A');
    expect(result.current.text).toBe('A');
    await act(async () => fake.calls[0]!.finish('late'));
    expect(result.current.text).toBe('A');
    await act(async () => fake.calls[1]!.finish('AB'));
    expect(result.current.text).toBe('AB');
    expect(first).toEqual({ text: 'AB', from: 'en', to: 'fa' });
  });

  test('changing the languages keeps the translator; changing the source ends it', async () => {
    const { result, rerender } = render();
    await act(() => result.current.load());
    rerender({ from: 'fa', to: 'en' });
    expect(result.current.status).toBe('ready');
    await act(() => result.current.load());
    expect(fake.load).toHaveBeenLastCalledWith(expect.objectContaining({ from: 'fa', to: 'en' }));
    expect(mocks.createTinyTranslate).toHaveBeenCalledOnce();
    rerender({ from: 'fa', to: 'en', manifestUrl: '/m.json' });
    await settle();
    expect(fake.dispose).toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
  });

  test('typing does not restart the loading of another language, but cancel stops it', async () => {
    const { result } = render();
    await act(() => result.current.load());
    fake.load.mockClear();
    let finish: () => void = () => undefined;
    const signals: AbortSignal[] = [];
    fake.load.mockImplementation(async (options) => {
      signals.push(options!.signal!);
      await new Promise<void>((resolve, reject) => {
        finish = resolve;
        options!.signal!.addEventListener('abort', () => reject(new Error('stopped')));
      });
    });
    act(() => void result.current.translate('a', { to: 'de' }));
    await settle();
    act(() => void result.current.translate('ab', { to: 'de' }));
    await settle();
    expect(fake.load).toHaveBeenCalledOnce();
    expect(fake.calls).toHaveLength(0);
    await act(async () => finish());
    expect(fake.calls.map(({ text }) => text)).toEqual(['ab']);
    act(() => void result.current.translate('a', { to: 'fr' }));
    await settle();
    await act(() => result.current.cancel());
    expect(signals.map(({ aborted }) => aborted)).toEqual([false, true]);
    expect(result.current).toMatchObject({ status: 'ready', error: undefined });
  });

  test('starts with the languages of the first call', async () => {
    const { result } = render({ from: 'en', to: 'en' });
    act(() => void result.current.translate('a', { to: 'de' }));
    await settle();
    expect(mocks.createTinyTranslate.mock.calls[0]![0]).toMatchObject({ from: 'en', to: 'de' });
  });

  test('shows downloads', async () => {
    let options: Options | undefined;
    let start: (value: typeof fake) => void = () => undefined;
    mocks.createTinyTranslate.mockImplementation((given: Options) => {
      options = given;
      return new Promise((resolve) => (start = resolve));
    });
    const { result } = render();
    act(() => void result.current.load());
    const progress = { phase: 'download' as const, loaded: 1, total: 2 };
    act(() => options!.onProgress!(progress));
    expect(result.current).toMatchObject({ status: 'loading', progress });
    await act(async () => start(fake));
    expect(result.current).toMatchObject({ status: 'ready', progress: undefined });
  });

  test('cancel while starting stops the download, and a later call starts again', async () => {
    mocks.createTinyTranslate.mockImplementationOnce(
      ({ signal }: Options) =>
        new Promise((_, reject) =>
          signal!.addEventListener('abort', () =>
            reject(new TinyTranslateError('ABORTED', 'aborted')),
          ),
        ),
    );
    const { result } = render();
    act(() => void result.current.translate('a'));
    await act(() => result.current.cancel());
    expect(result.current).toMatchObject({ status: 'idle', error: undefined });
    await act(() => result.current.load());
    expect(result.current.status).toBe('ready');
  });

  test('cancel while translating keeps the translator', async () => {
    const { result } = render();
    await act(() => result.current.cancel());
    await act(() => result.current.load());
    act(() => void result.current.translate('a'));
    await settle();
    await act(() => result.current.cancel());
    expect(result.current.status).toBe('ready');
    expect(fake.calls[0]!.options.signal!.aborted).toBe(true);
    expect(fake.dispose).not.toHaveBeenCalled();
  });

  test('errors become state, and a crash needs a new translator', async () => {
    const { result } = render();
    await act(() => result.current.load());
    act(() => void result.current.translate('a'));
    await settle();
    await act(async () => fake.calls[0]!.fail(new TinyTranslateError('TEXT_TOO_LONG', 'x')));
    expect(result.current).toMatchObject({ status: 'ready', error: { code: 'TEXT_TOO_LONG' } });
    act(() => void result.current.translate('b'));
    expect(result.current.error).toBeUndefined();
    await settle();
    await act(async () => fake.calls[1]!.fail(new Error('trap')));
    expect(result.current).toMatchObject({
      status: 'error',
      error: { code: 'WORKER_FAILED' },
      info: undefined,
    });
    expect(fake.dispose).toHaveBeenCalled();
    expect(await act(() => result.current.load())).toBe(true);
    expect(mocks.createTinyTranslate).toHaveBeenCalledTimes(2);
  });

  test('a failed start is reported and can be repeated', async () => {
    mocks.createTinyTranslate.mockRejectedValueOnce(
      new TinyTranslateError('MODEL_DOWNLOAD_FAILED', 'offline'),
    );
    const { result } = render();
    expect(await act(() => result.current.load())).toBe(false);
    expect(result.current).toMatchObject({
      status: 'error',
      error: { code: 'MODEL_DOWNLOAD_FAILED' },
    });
    expect(await act(() => result.current.load())).toBe(true);
  });

  test('unmounting releases the translator, also one that starts later', async () => {
    let start: (value: typeof fake) => void = () => undefined;
    mocks.createTinyTranslate.mockImplementation(() => new Promise((resolve) => (start = resolve)));
    const { result, unmount } = render();
    act(() => void result.current.load());
    unmount();
    await act(async () => start(fake));
    expect(fake.dispose).toHaveBeenCalledOnce();
    expect(await result.current.translate('a')).toBeUndefined();
  });
});
