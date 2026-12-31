import type { ErrorCode, TinyTranslateError } from 'tinytranslate.js';

/** What the reader can do about it. */
const ADVICE: Partial<Record<ErrorCode, string>> = {
  UNSUPPORTED_BROWSER:
    'This browser lacks something the translator needs. Try a current version of Chrome, Edge, Firefox or Safari.',
  MODEL_DOWNLOAD_FAILED:
    'The download stopped. Check your connection and try again: it continues where it ended.',
  MODEL_INTEGRITY_FAILED: 'The downloaded file is damaged, so it was not used. Try again.',
  TEXT_TOO_LONG: 'That text is too long. Translate it in parts of up to 50,000 characters.',
  WORKER_FAILED: 'The translator stopped. Try again to start a new one.',
};

export const describeProblem = ({ code, message }: TinyTranslateError): string =>
  ADVICE[code] ?? `${message}.`;
