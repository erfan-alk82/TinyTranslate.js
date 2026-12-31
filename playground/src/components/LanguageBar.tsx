import { formatMegabytes } from '../format';
import type { LanguageOption } from '../lib/languages';
import type { Models, Pair } from '../useModels';

interface Props {
  pair: Pair;
  options: readonly LanguageOption[];
  models: Models;
  isReady: boolean;
  isBusy: boolean;
  isSupported: boolean;
  onPair: (pair: Pair) => void;
}

export function LanguageBar(props: Props) {
  const { pair, options, models, isReady, isBusy, isSupported, onPair } = props;
  const isDisabled = isBusy || !isSupported;
  const select = (side: keyof Pair, label: string) => (
    <label className={side}>
      <span>{label}</span>
      <select
        value={pair[side]}
        disabled={isDisabled}
        onChange={({ target }) => onPair({ ...pair, [side]: target.value })}
      >
        {(options.length ? options : [{ code: pair[side], label: pair[side] }]).map(
          ({ code, label: name }) => (
            <option key={code} value={code}>
              {name}
            </option>
          ),
        )}
      </select>
    </label>
  );
  return (
    <div className="language-bar">
      {select('first', 'You write')}
      <button
        type="button"
        disabled={isDisabled}
        onClick={() => onPair({ first: pair.second, second: pair.first })}
      >
        Swap
      </button>
      {select('second', 'They write')}
      <ModelStatus {...{ models, isReady, isDisabled }} />
    </div>
  );
}

function ModelStatus({
  models: { size, progress, start },
  isReady,
  isDisabled,
}: Pick<Props, 'models' | 'isReady'> & { isDisabled: boolean }) {
  if (progress || !size) return null;
  if (!size.remaining) {
    return <p className="quiet-text">{isReady ? 'Ready, also offline' : 'Saved on this device'}</p>;
  }
  return (
    <p className="quiet-text">
      Needs {formatMegabytes(size.remaining)}, once.{' '}
      {!isDisabled && (
        <button type="button" className="link" onClick={() => void start()}>
          Download now
        </button>
      )}
    </p>
  );
}
