'use client';

import { useState } from 'react';
import { useTinyTranslate } from 'tinytranslate.js/react';

/** Translates while you type. Works in any React 18+ app. */
export function Translator({ from = 'en', to = 'fa' }: { from?: string; to?: string }) {
  const [text, setText] = useState('');
  const translator = useTinyTranslate({ from, to });
  const { status, progress } = translator;
  const isReady = translator.info !== undefined;

  return (
    <section>
      <textarea
        aria-label="Text"
        dir="auto"
        value={text}
        onChange={({ target }) => {
          setText(target.value);
          // Each call replaces the one before.
          if (isReady) void translator.translate(target.value);
        }}
      />
      {!isReady && (
        <button disabled={status === 'loading'} onClick={() => void translator.translate(text)}>
          Download and translate
        </button>
      )}
      {progress?.phase === 'download' && <progress value={progress.loaded} max={progress.total} />}
      <p dir="auto" aria-live="polite">
        {translator.text}
      </p>
      {translator.error && <p role="alert">{translator.error.message}</p>}
    </section>
  );
}
