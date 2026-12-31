import { useState } from 'react';
import type { Pair } from '../useModels';
import { CopyButton } from './CopyButton';

const INSTALL = 'npm install tinytranslate.js';

const SNIPPETS = {
  JavaScript: ({ first, second }: Pair) => `import { createTinyTranslate } from 'tinytranslate.js';

const translator = await createTinyTranslate({ from: '${first}', to: '${second}' });
const { text } = await translator.translate('…', {
  onPartial: (draft) => console.log(draft),
});`,
  React: ({ first, second }: Pair) => `import { useTinyTranslate } from 'tinytranslate.js/react';

export function Message({ text }: { text: string }) {
  const translator = useTinyTranslate({ from: '${first}', to: '${second}' });
  return (
    <button onClick={() => translator.translate(text)}>
      {translator.text || text}
    </button>
  );
}`,
};
type Snippet = keyof typeof SNIPPETS;

export function CodePanel({ pair }: { pair: Pair }) {
  const [kind, setKind] = useState<Snippet>('JavaScript');
  const code = SNIPPETS[kind](pair);
  return (
    <section aria-labelledby="code" className="code">
      <h2 id="code">Use it in your own page</h2>
      <div className="install">
        <code>{INSTALL}</code>
        <CopyButton text={INSTALL} label="Copy" />
      </div>
      <div className="snippet-bar">
        <div role="group" aria-label="Example for">
          {(Object.keys(SNIPPETS) as Snippet[]).map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={kind === name}
              onClick={() => setKind(name)}
            >
              {name}
            </button>
          ))}
        </div>
        <CopyButton text={code} label="Copy code" />
      </div>
      <pre tabIndex={0} aria-label={`${kind} example`}>
        <code>{code}</code>
      </pre>
    </section>
  );
}
