import type { LanguageInfo } from 'tinytranslate.js';

/** Regional and script variants that the engine writes differently from the plain language. */
const VARIANTS = [
  'ar-AE',
  'ar-EG',
  'ar-LEV',
  'de-AT',
  'de-CH',
  'en-AU',
  'en-CA',
  'en-GB',
  'es-AR',
  'es-ES',
  'fr-CA',
  'pt-PT',
  'sr-Latn',
  'uz-Cyrl',
  'zh-HK',
  'zh-TW',
];
/** Tags whose name in the browser is missing or unclear. */
const NAMES: Record<string, string> = {
  ar: 'Arabic (Standard)',
  'ar-AE': 'Arabic (Gulf)',
  'ar-EG': 'Arabic (Egypt)',
  'ar-LEV': 'Arabic (Levant)',
  zh: 'Chinese (Simplified)',
  'zh-HK': 'Chinese (Traditional, Hong Kong)',
  'zh-TW': 'Chinese (Traditional, Taiwan)',
};
const RIGHT_TO_LEFT = new Set(['ar', 'fa', 'he', 'ps', 'ur', 'yi']);

export const baseOf = (code: string): string => code.toLowerCase().split('-')[0]!;

function nameIn(locale: string, code: string): string | undefined {
  try {
    return new Intl.DisplayNames([locale], { type: 'language', fallback: 'none' }).of(code);
  } catch {
    return undefined;
  }
}

export const languageName = (code: string): string => NAMES[code] ?? nameIn('en', code) ?? code;

/** The English name, then the name its speakers use, so that both can find it. */
function languageLabel(code: string): string {
  const name = languageName(code);
  const own = NAMES[code] ? undefined : nameIn(code, code);
  return own && own.toLowerCase() !== name.toLowerCase() ? `${name} (${own})` : name;
}

export const directionOf = (code: string): 'rtl' | 'ltr' =>
  RIGHT_TO_LEFT.has(baseOf(code)) ? 'rtl' : 'ltr';

export interface LanguageOption {
  code: string;
  label: string;
}

export function toOptions(languages: readonly LanguageInfo[]): LanguageOption[] {
  return languages
    .flatMap(({ code, locales }) => [
      code,
      ...VARIANTS.filter((tag) => baseOf(tag) === code && locales.includes(tag)),
    ])
    .map((code) => ({ code, label: languageLabel(code) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** The browser's first two languages that the models know, or English and Persian. */
export function findPreferred(options: readonly LanguageOption[]): [string, string] {
  const known = navigator.languages
    .map(
      (tag) =>
        options.find(({ code }) => code === tag) ??
        options.find(({ code }) => code === baseOf(tag)),
    )
    .flatMap((option) => (option ? [option.code] : []));
  const first = known[0] ?? 'en';
  const others = [...known, 'en', 'fa'];
  return [first, others.find((code) => baseOf(code) !== baseOf(first))!];
}
