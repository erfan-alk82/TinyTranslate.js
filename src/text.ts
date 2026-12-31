export interface PreparedText {
  before: string;
  /** What the engine gets; empty when there is nothing to translate. */
  body: string;
  after: string;
}

/**
 * Sets the outer white space aside, because the engine drops it, and removes what the models do not know:
 * a tab makes them produce nonsense.
 */
export function prepareText(text: string): PreparedText {
  const start = text.length - text.trimStart().length;
  const end = Math.max(start, text.trimEnd().length);
  return {
    before: text.slice(0, start),
    body: text.slice(start, end).replaceAll('\t', ' '),
    after: text.slice(end),
  };
}
