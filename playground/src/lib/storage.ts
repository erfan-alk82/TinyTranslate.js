export interface Preferences {
  first?: string;
  second?: string;
  theme?: 'light' | 'dark';
}

const KEY = 'tinytranslate-playground';

/** Storage can be blocked; the page then simply forgets. */
export function readPreferences(): Preferences {
  try {
    const { first, second, theme } = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Preferences;
    return {
      ...(typeof first === 'string' && typeof second === 'string' && { first, second }),
      ...((theme === 'light' || theme === 'dark') && { theme }),
    };
  } catch {
    return {};
  }
}

export function savePreferences(change: Preferences): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readPreferences(), ...change }));
  } catch {
    // Not remembered, which changes nothing else.
  }
}
