import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { Translation } from '../types.js';
import { TranslationStore } from './store.js';
import type { HookOptions, Request, Snapshot } from './store.js';

/** Runs before the effects of child components, which may already call `load`. */
const useEarlyEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Methods never reject: failures appear in `error`. */
export interface UseTinyTranslate extends Snapshot {
  /** Downloads and prepares the current languages. Resolves to whether they are ready. */
  load(): Promise<boolean>;
  /**
   * Translates, after loading if needed. A new call replaces the one before, which then resolves to
   * undefined, so it can be called on every key press.
   */
  translate(text: string, request?: Request): Promise<Translation | undefined>;
  /** Drops the current operation. A started translator stays. */
  cancel(): Promise<void>;
  /** Drops the translator and all results. */
  reset(): Promise<void>;
}

/**
 * Local translation as React state. Nothing is downloaded until `load` or `translate` is called. `from` and
 * `to` may change at any time and apply to the next call; changing another option resets to `idle`.
 */
export function useTinyTranslate(options: HookOptions): UseTinyTranslate {
  const [store] = useState(() => new TranslationStore());
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  const latest = useRef(options);
  useEarlyEffect(() => {
    latest.current = options;
  });

  const { manifestUrl, wasmUrl, workerUrl, cache, limits } = options;
  const maxCharacters = limits?.maxCharacters;
  useEarlyEffect(() => {
    store.attach();
    return () => store.detach();
  }, [store, manifestUrl, wasmUrl, workerUrl, cache, maxCharacters]);

  const load = useCallback(() => store.load(latest.current), [store]);
  const translate = useCallback(
    (text: string, request?: Request) => store.translate(latest.current, text, request),
    [store],
  );
  const cancel = useCallback(() => store.cancel(), [store]);
  const reset = useCallback(() => store.reset(), [store]);

  return useMemo(
    () => ({ ...snapshot, load, translate, cancel, reset }),
    [snapshot, load, translate, cancel, reset],
  );
}
