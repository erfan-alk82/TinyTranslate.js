import { useEffect, useState } from 'react';

interface Props {
  text: string;
  label: string;
  className?: string;
}

export function CopyButton({ text, label, className }: Props) {
  const [outcome, setOutcome] = useState<string>();
  useEffect(() => {
    if (!outcome) return;
    const timer = setTimeout(() => setOutcome(undefined), 2_000);
    return () => clearTimeout(timer);
  }, [outcome]);
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setOutcome('Copied'),
      () => setOutcome('Copying was blocked'),
    );
  return (
    <button type="button" className={className} onClick={() => void copy()}>
      <span aria-live="polite">{outcome ?? label}</span>
    </button>
  );
}
