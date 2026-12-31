import { useMemo, useState } from 'react';
import { clearModelCache, getCapabilities } from 'tinytranslate.js';
import { useTinyTranslate } from 'tinytranslate.js/react';
import { ChatView } from './components/ChatView';
import { CodePanel } from './components/CodePanel';
import { Header } from './components/Header';
import { LanguageBar } from './components/LanguageBar';
import { ProgressLine } from './components/ProgressLine';
import { Privacy, SavedLanguages, Technical } from './components/SideNotes';
import { TextView } from './components/TextView';
import { MODEL_SOURCE } from './config';
import { baseOf, findPreferred, toOptions } from './lib/languages';
import { describeProblem } from './lib/problems';
import { readPreferences, savePreferences } from './lib/storage';
import { useChat } from './useChat';
import { useModels } from './useModels';
import type { Pair } from './useModels';

type Mode = 'chat' | 'text';
const MODES: Record<Mode, string> = { chat: 'Chat', text: 'Longer text' };

/** The chosen languages: those of the last visit, or the browser's, once the list has arrived. */
function usePair() {
  const [{ first, second }] = useState(readPreferences);
  const [pair, setPair] = useState<Pair>({ first: first ?? 'en', second: second ?? 'fa' });
  return { pair, setPair, isRemembered: first !== undefined };
}

export function App() {
  const isSupported = useMemo(() => getCapabilities().supported, []);
  const [mode, setMode] = useState<Mode>('chat');
  const { pair, setPair, isRemembered } = usePair();
  const engine = useTinyTranslate({ from: pair.first, to: pair.second, ...MODEL_SOURCE });
  const chat = useChat(engine);
  const models = useModels(pair, `${engine.info?.runtime} ${engine.translation?.from}`);
  const options = useMemo(() => toOptions(models.languages), [models.languages]);

  // The language list arrives a moment after the page.
  const [isChecked, setIsChecked] = useState(false);
  if (options.length && !isChecked) {
    setIsChecked(true);
    const isKnown = [pair.first, pair.second].every((code) => options.some((o) => o.code === code));
    if (!isRemembered || !isKnown) {
      const [first, second] = findPreferred(options);
      setPair({ first, second });
    }
  }

  const choosePair = (next: Pair) => {
    // A language cannot be translated to itself, so choosing the other side's language swaps the two.
    const isSame = baseOf(next.first) === baseOf(next.second);
    const chosen = isSame ? { first: pair.second, second: pair.first } : next;
    setPair(chosen);
    savePreferences(chosen);
  };
  const chooseMode = (next: Mode) => {
    if (chat.isBusy) chat.stop();
    else void engine.cancel();
    setMode(next);
  };

  const error = engine.error ?? models.error;
  const isDownloading = models.progress !== undefined;
  const modes = (
    <div className="modes" role="group" aria-label="What to translate">
      {(Object.keys(MODES) as Mode[]).map((name) => (
        <button
          key={name}
          type="button"
          aria-pressed={mode === name}
          onClick={() => chooseMode(name)}
        >
          {MODES[name]}
        </button>
      ))}
    </div>
  );
  return (
    <div className="page">
      <Header />
      <main>
        <h1>
          <span>You write in your language.</span> <span>They read it in theirs.</span>
        </h1>
        <p className="intro">
          A chat between two languages, translated in this browser. No message is sent anywhere.
        </p>
        <section className="stage" aria-label="Translator">
          <LanguageBar
            pair={pair}
            options={options}
            models={models}
            isReady={engine.info !== undefined}
            isBusy={chat.isBusy || isDownloading}
            isSupported={isSupported}
            onPair={choosePair}
          />
          {!isSupported && (
            <p className="problem" role="alert">
              This browser cannot run the translator. It needs WebAssembly SIMD, Web Workers and a
              secure page (HTTPS). Current versions of Chrome, Edge, Firefox and Safari have them.
            </p>
          )}
          {error && (
            <p className="problem" role="alert">
              {describeProblem(error)} <code>{error.code}</code>
            </p>
          )}
          <ProgressLine
            progress={models.progress ?? engine.progress}
            onStop={
              isDownloading ? models.stop : chat.isBusy ? chat.stop : () => void engine.cancel()
            }
          />
          {mode === 'chat' ? (
            <ChatView {...{ chat, pair, modes }} isDisabled={!isSupported || isDownloading} />
          ) : (
            <TextView
              key={`${pair.first} ${pair.second}`}
              {...{ engine, pair, modes }}
              isSaved={
                models.canTranslate && (engine.info !== undefined || !models.size?.remaining)
              }
              isDisabled={!isSupported || isDownloading}
            />
          )}
        </section>
        <div className="below">
          <CodePanel pair={pair} />
          <div className="notes">
            <Privacy />
            <SavedLanguages
              languages={models.languages}
              isDisabled={chat.isBusy || isDownloading}
              onDelete={() => void clearModelCache().then(models.refresh)}
            />
            <Technical
              engine={engine}
              message={chat.messages.findLast(({ seconds }) => seconds !== undefined)}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
