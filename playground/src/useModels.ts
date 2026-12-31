import { useCallback, useEffect, useRef, useState } from 'react';
import {
  TinyTranslateError,
  downloadModel,
  getDownloadSize,
  listLanguages,
} from 'tinytranslate.js';
import type { DownloadSize, LanguageInfo, Progress } from 'tinytranslate.js';
import { MODEL_SOURCE } from './config';

export interface Pair {
  first: string;
  second: string;
}

/** What is on this device, and getting the rest ahead of use. `loaded` changes when something was loaded. */
export function useModels({ first, second }: Pair, loaded: unknown) {
  const [languages, setLanguages] = useState<readonly LanguageInfo[]>([]);
  const [size, setSize] = useState<DownloadSize>();
  const [progress, setProgress] = useState<Progress>();
  const [error, setError] = useState<TinyTranslateError>();
  const download = useRef<AbortController>(undefined);

  const refresh = useCallback(async () => {
    const pair = { from: first, to: second, bothWays: true, ...MODEL_SOURCE };
    // The sizes are a courtesy: a failure here shows up again, with advice, when something is translated.
    await Promise.all([
      listLanguages(MODEL_SOURCE).then(setLanguages),
      getDownloadSize(pair).then(setSize),
    ]).catch((cause: unknown) => console.error(cause));
  }, [first, second]);
  useEffect(() => void refresh(), [refresh, loaded]);
  useEffect(() => () => download.current?.abort(), [first, second]);

  const start = async () => {
    const controller = new AbortController();
    download.current = controller;
    setError(undefined);
    setProgress({ phase: 'download', loaded: 0, total: 0 });
    try {
      await downloadModel({
        from: first,
        to: second,
        bothWays: true,
        signal: controller.signal,
        onProgress: setProgress,
        ...MODEL_SOURCE,
      });
    } catch (cause) {
      if (!(cause instanceof TinyTranslateError)) throw cause;
      if (cause.code !== 'ABORTED') setError(cause);
    } finally {
      setProgress(undefined);
      await refresh();
    }
  };
  const entryOf = (code: string) =>
    languages.find((entry) => entry.code === code || entry.locales.includes(code));
  /** Whether both languages are saved for the first direction. The shared core is not counted. */
  const canTranslate = Boolean(entryOf(first)?.canTranslateFrom && entryOf(second)?.canTranslateTo);
  return {
    canTranslate,
    languages,
    size,
    progress,
    error,
    refresh,
    start,
    stop: () => download.current?.abort(),
  };
}
export type Models = ReturnType<typeof useModels>;
