import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { Style } from 'tinytranslate.js';
import { directionOf, languageName } from '../lib/languages';
import { Choice, PEOPLE } from './Choice';

interface Props {
  language: string;
  isFirst: boolean;
  isDisabled: boolean;
  /** Who writes here, for languages whose words depend on it. */
  person: Style['speaker'];
  onPerson: (person: Style['speaker']) => void;
  onSend: (text: string) => void;
}

export function Composer({ language, isFirst, isDisabled, person, onPerson, onSend }: Props) {
  const [text, setText] = useState('');
  const send = () => {
    if (!text.trim() || isDisabled) return;
    onSend(text.trim());
    setText('');
  };
  const onKeyDown = (event: KeyboardEvent) => {
    // While an input method composes a word, Enter belongs to it.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    send();
  };
  const name = languageName(language);
  return (
    <form
      className="composer"
      data-side={isFirst ? 'first' : 'second'}
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <textarea
        aria-label={`Message in ${name}`}
        placeholder={`Write in ${name}`}
        lang={language}
        dir={text ? directionOf(language) : 'ltr'}
        rows={2}
        value={text}
        disabled={isDisabled}
        onChange={({ target }) => setText(target.value)}
        onKeyDown={onKeyDown}
      />
      <div>
        <Choice label="Written by" value={person} options={PEOPLE} onChange={onPerson} />
        <button type="submit" disabled={isDisabled || !text.trim()}>
          Send
        </button>
      </div>
    </form>
  );
}
