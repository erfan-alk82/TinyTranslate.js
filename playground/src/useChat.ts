import { useRef, useState } from 'react';
import type { Style } from 'tinytranslate.js';
import type { UseTinyTranslate } from 'tinytranslate.js/react';

export interface Message {
  id: number;
  isFirst: boolean;
  from: string;
  to: string;
  text: string;
  state: 'waiting' | 'translating' | 'done' | 'stopped';
  translation: string;
  seconds?: number;
}
type Draft = Pick<Message, 'isFirst' | 'from' | 'to' | 'text'>;

/** A conversation. Messages are translated one after another, in the order they were sent. */
export function useChat(engine: UseTinyTranslate) {
  const [messages, setMessages] = useState<readonly Message[]>([]);
  const nextId = useRef(1);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const stopped = useRef(new Set<number>());

  const change = (id: number, update: Partial<Message>) =>
    setMessages((all) => all.map((entry) => (entry.id === id ? { ...entry, ...update } : entry)));

  const translate = ({ id, text, from, to }: Message, style: Style) => {
    stopped.current.delete(id);
    queue.current = queue.current.then(async () => {
      if (stopped.current.has(id)) return;
      change(id, { state: 'translating' });
      const start = performance.now();
      const onPartial = (translation: string) => change(id, { translation });
      const result = await engine.translate(text, { from, to, ...style, onPartial });
      change(
        id,
        result
          ? {
              state: 'done',
              translation: result.text,
              seconds: (performance.now() - start) / 1_000,
            }
          : { state: 'stopped', translation: '' },
      );
    });
  };

  const send = (draft: Draft, style: Style) => {
    const message: Message = {
      ...draft,
      id: nextId.current++,
      state: 'waiting',
      translation: '',
    };
    setMessages((all) => [...all, message]);
    translate(message, style);
  };

  const retry = (message: Message, style: Style) => {
    change(message.id, { state: 'waiting' });
    translate(message, style);
  };

  /** Stops the translation that runs, and those that wait for it. */
  const stop = () => {
    for (const { id, state } of messages) {
      if (state !== 'waiting') continue;
      stopped.current.add(id);
      change(id, { state: 'stopped' });
    }
    void engine.cancel();
  };

  const clear = () => {
    stop();
    setMessages([]);
  };

  const isBusy = messages.some(({ state }) => state === 'waiting' || state === 'translating');
  return { messages, isBusy, send, retry, stop, clear };
}
export type Chat = ReturnType<typeof useChat>;
