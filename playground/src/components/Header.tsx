import { useEffect, useState } from 'react';
import { NPM_PAGE, REPOSITORY } from '../config';
import { readPreferences, savePreferences } from '../lib/storage';

type Theme = 'light' | 'dark';

const systemTheme = (): Theme =>
  matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

export function Header() {
  const [theme, setTheme] = useState<Theme>(() => readPreferences().theme ?? systemTheme());
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  const other = theme === 'dark' ? 'light' : 'dark';
  return (
    <header className="header">
      <a className="brand" href="./">
        <img src="./icon.svg" alt="" width="30" height="30" />
        TinyTranslate.js
      </a>
      <nav aria-label="Project">
        <a href={`${REPOSITORY}/blob/main/docs/api.md`}>Docs</a>
        <a href={NPM_PAGE}>npm</a>
        <a href={REPOSITORY}>GitHub</a>
        <button
          type="button"
          className="link"
          onClick={() => {
            setTheme(other);
            savePreferences({ theme: other });
          }}
        >
          Use {other} theme
        </button>
      </nav>
    </header>
  );
}
