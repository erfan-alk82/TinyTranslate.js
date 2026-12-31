import type { LanguageInfo } from 'tinytranslate.js';
import type { UseTinyTranslate } from 'tinytranslate.js/react';
import { languageName } from '../lib/languages';
import type { Message } from '../useChat';

export function Privacy() {
  return (
    <section aria-labelledby="privacy">
      <h2 id="privacy">What leaves your device</h2>
      <p>
        None of your text. The page downloads the languages from jsDelivr and GitHub, which see an
        ordinary file request with your IP address. There are no analytics. Your chat is gone when
        you close the page; only the languages and theme you chose are remembered in this browser.
      </p>
    </section>
  );
}

interface SavedProps {
  languages: readonly LanguageInfo[];
  isDisabled: boolean;
  onDelete: () => void;
}

export function SavedLanguages({ languages, isDisabled, onDelete }: SavedProps) {
  const saved = languages.filter((entry) => entry.canTranslateFrom || entry.canTranslateTo);
  if (!saved.length) return null;
  return (
    <section aria-labelledby="saved">
      <h2 id="saved">Saved on this device</h2>
      <p>{saved.map(({ code }) => languageName(code)).join(', ')}</p>
      <button type="button" disabled={isDisabled} onClick={onDelete}>
        Delete saved languages
      </button>
    </section>
  );
}

export function Technical({
  engine,
  message,
}: {
  engine: UseTinyTranslate;
  message: Message | undefined;
}) {
  if (!engine.info) return null;
  const { engineVersion, runtime } = engine.info;
  const rows = [
    ['Engine', `version ${engineVersion}, WebAssembly ${runtime}`],
    ...(message?.seconds ? [['Last message', `${message.seconds.toFixed(1)} s`]] : []),
  ];
  return (
    <section aria-labelledby="technical">
      <h2 id="technical">Measurements</h2>
      <dl>
        {rows.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
