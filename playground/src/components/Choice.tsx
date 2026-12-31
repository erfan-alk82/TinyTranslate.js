interface Props<T extends string> {
  label: string;
  value: T | undefined;
  /** The label of each value. '' stands for no choice. */
  options: Record<string, string>;
  onChange: (value: T | undefined) => void;
}

/** A labelled list of hints for the translator, of which none may be chosen. */
export function Choice<T extends string>({ label, value, options, onChange }: Props<T>) {
  return (
    <label className="choice">
      <span>{label}</span>
      <select
        value={value ?? ''}
        onChange={({ target }) => onChange((target.value || undefined) as T | undefined)}
      >
        {Object.entries(options).map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

export const TONES = { '': 'As it fits', formal: 'Formal', informal: 'Informal' };
export const PEOPLE = { '': 'Not said', female: 'A woman', male: 'A man' };
export const READERS = { ...PEOPLE, plural: 'Several people' };
export const QUALITIES = { best: 'Best', balanced: 'Balanced', fast: 'Fastest' };
