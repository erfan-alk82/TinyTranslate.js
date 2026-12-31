import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Style } from 'tinytranslate.js';
import example from '../example.json';
import type { Chat, Message } from '../useChat';
import type { Pair } from '../useModels';
import { Bubble } from './Bubble';
import { Choice, TONES } from './Choice';
import { Composer } from './Composer';

const EXAMPLE: readonly Message[] = example.map((entry, id) => ({
  ...entry,
  id,
  from: entry.isFirst ? 'en' : 'fa',
  to: entry.isFirst ? 'fa' : 'en',
  state: 'done',
}));

interface Props {
  chat: Chat;
  pair: Pair;
  isDisabled: boolean;
  /** The switch between the views. */
  modes: ReactNode;
}

export function ChatView({ chat, pair, isDisabled, modes }: Props) {
  const [formality, setFormality] = useState<Style['formality']>();
  const [people, setPeople] = useState<Record<'first' | 'second', Style['speaker']>>({
    first: undefined,
    second: undefined,
  });
  const end = useRef<HTMLLIElement>(null);
  const { messages } = chat;
  useEffect(() => {
    if (messages.length) end.current?.scrollIntoView({ block: 'nearest' });
  }, [messages]);

  const styleFor = (isFirst: boolean): Style => {
    const [speaker, addressee] = isFirst
      ? [people.first, people.second]
      : [people.second, people.first];
    return {
      ...(formality && { formality }),
      ...(speaker && { speaker }),
      ...(addressee && { addressee }),
    };
  };
  const composer = (side: 'first' | 'second') => {
    const isFirst = side === 'first';
    const [from, to] = isFirst ? [pair.first, pair.second] : [pair.second, pair.first];
    return (
      <Composer
        language={from}
        isFirst={isFirst}
        isDisabled={isDisabled}
        person={people[side]}
        onPerson={(person) => setPeople({ ...people, [side]: person })}
        onSend={(text) => chat.send({ isFirst, from, to, text }, styleFor(isFirst))}
      />
    );
  };

  return (
    <>
      <div className="chat-bar">
        {modes}
        {messages.length > 0 && (
          <button type="button" className="link" onClick={chat.clear}>
            Clear the chat
          </button>
        )}
        <Choice label="Tone" value={formality} options={TONES} onChange={setFormality} />
      </div>
      {!messages.length && (
        <p className="example-note quiet-text">
          An example, translated earlier by the same translator.
        </p>
      )}
      <ol className="chat" aria-label={messages.length ? 'Chat' : 'Example chat'}>
        {(messages.length ? messages : EXAMPLE).map((message) => (
          <Bubble
            key={message.id}
            message={message}
            onRetry={() => chat.retry(message, styleFor(message.isFirst))}
          />
        ))}
        <li ref={end} aria-hidden="true" />
      </ol>
      <p className="visually-hidden" role="status">
        {messages.findLast(({ state }) => state === 'done')?.translation}
      </p>
      <div className="composers">
        {composer('first')}
        {composer('second')}
      </div>
    </>
  );
}
