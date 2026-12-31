import { directionOf } from '../lib/languages';
import type { Message } from '../useChat';

interface Props {
  message: Message;
  onRetry?: () => void;
}

const written = (language: string) => ({ lang: language, dir: directionOf(language) });

/** One message: the writer's words above, the reader's below. */
export function Bubble({ message, onRetry }: Props) {
  const { isFirst, from, to, text, state, translation } = message;
  return (
    <li className="bubble" data-side={isFirst ? 'first' : 'second'} data-state={state}>
      <p {...written(from)}>{text}</p>
      <div className="read">
        {translation ? (
          <p {...written(to)}>{translation}</p>
        ) : state === 'stopped' ? (
          <p>
            Not translated.{' '}
            <button type="button" className="link" onClick={onRetry}>
              Translate
            </button>
          </p>
        ) : (
          <p>{state === 'waiting' ? 'Waiting' : 'Translating'}</p>
        )}
      </div>
    </li>
  );
}
