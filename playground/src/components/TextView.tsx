import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { Style } from 'tinytranslate.js';
import type { UseTinyTranslate } from 'tinytranslate.js/react';
import { RichText } from '../lib/RichText';
import { directionOf, languageName } from '../lib/languages';
import type { Pair } from '../useModels';
import { Choice, PEOPLE, QUALITIES, READERS, TONES } from './Choice';
import { CopyButton } from './CopyButton';

/** Translation begins this long after the last key press. */
const TYPING_PAUSE_MS = 450;
const SAMPLE =
  'The museum is <b>closed on Mondays</b>. Book your visit on <a href="https://example.com">our website</a>.';

interface Props {
  engine: UseTinyTranslate;
  pair: Pair;
  /** The files are on this device, so typing may start the translator without asking. */
  isSaved: boolean;
  isDisabled: boolean;
  /** The switch between the views. */
  modes: ReactNode;
}

export function TextView({ engine, pair, isSaved, isDisabled, modes }: Props) {
  const [text, setText] = useState('');
  const [style, setStyle] = useState<Style>({ quality: 'best' });
  const { first: from, second: to } = pair;
  const { translate, cancel } = engine;
  const [output, setOutput] = useState('');
  const run = useCallback(
    () => translate(text, { from, to, ...style, onPartial: setOutput }),
    [translate, text, from, to, style],
  );
  const isHtml = style.format === 'html';

  useEffect(() => {
    if (!text.trim()) return void cancel();
    if (!isSaved || isDisabled) return;
    const timer = setTimeout(() => void run(), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text, isSaved, isDisabled, run, cancel]);

  const set = (change: Partial<Style>) => setStyle({ ...style, ...change });
  return (
    <div className="text-view">
      {modes}
      <div className="panes">
        <div className="pane" data-side="first">
          <textarea
            aria-label={`Text in ${languageName(from)}`}
            placeholder={`Write or paste ${languageName(from)}`}
            lang={from}
            dir={text && !isHtml ? directionOf(from) : 'ltr'}
            value={text}
            disabled={isDisabled}
            onChange={({ target }) => {
              setText(target.value);
              if (!target.value.trim()) setOutput('');
            }}
          />
          <div className="pane-bar">
            {!text && (
              <button
                type="button"
                disabled={isDisabled}
                onClick={() => {
                  setText(SAMPLE);
                  set({ format: 'html' });
                }}
              >
                Try a formatted text
              </button>
            )}
            {text && !isSaved && (
              <button
                type="button"
                className="strong"
                disabled={isDisabled || engine.status === 'loading'}
                onClick={() => void run()}
              >
                Download and translate
              </button>
            )}
          </div>
        </div>
        <div className="pane" data-side="second">
          <div
            className="output"
            lang={to}
            dir={output ? directionOf(to) : 'ltr'}
            aria-live="polite"
          >
            {output ? (
              isHtml ? (
                <RichText html={output} />
              ) : (
                output
              )
            ) : (
              <span className="quiet-text">The translation appears here.</span>
            )}
          </div>
          <div className="pane-bar">
            {engine.translation && output && (
              <CopyButton text={output} label={isHtml ? 'Copy HTML' : 'Copy'} />
            )}
          </div>
        </div>
      </div>
      <div className="choices">
        <label className="check">
          <input
            type="checkbox"
            checked={isHtml}
            onChange={({ target }) => set({ format: target.checked ? 'html' : 'text' })}
          />
          <span>Text has HTML formatting</span>
        </label>
        <Choice
          label="Tone"
          value={style.formality}
          options={TONES}
          onChange={(formality) => set({ formality })}
        />
        <Choice
          label="Written by"
          value={style.speaker}
          options={PEOPLE}
          onChange={(speaker) => set({ speaker })}
        />
        <Choice
          label="Written to"
          value={style.addressee}
          options={READERS}
          onChange={(addressee) => set({ addressee })}
        />
        <Choice
          label="Quality"
          value={style.quality}
          options={QUALITIES}
          onChange={(quality) => set({ quality })}
        />
      </div>
    </div>
  );
}
