import type { Progress } from 'tinytranslate.js';
import { formatMegabytes } from '../format';

interface Props {
  progress: Progress | undefined;
  onStop: () => void;
}

/** What is being prepared. Nothing is shown for models that come from this device in a moment. */
export function ProgressLine({ progress, onStop }: Props) {
  if (!progress) return null;
  const { phase, loaded, total } = progress;
  const isDownload = phase === 'download' && (loaded < total || !total);
  const title = isDownload ? 'Downloading the languages' : 'Starting the translator';
  return (
    <div className="step">
      <div>
        <p role="status">{title}</p>
        {isDownload && total > 0 && (
          <span>
            {formatMegabytes(loaded)} of {formatMegabytes(total)}
          </span>
        )}
        <button type="button" className="link" onClick={onStop}>
          Stop
        </button>
      </div>
      <progress aria-label={title} {...(isDownload && total && { value: loaded, max: total })} />
      {isDownload && (
        <p className="quiet-text">Only the first time. If it is interrupted, it continues later.</p>
      )}
    </div>
  );
}
