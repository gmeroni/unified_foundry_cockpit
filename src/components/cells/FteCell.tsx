import { useEffect, useState, type KeyboardEvent } from 'react';
import './cells.css';

export interface FteCellProps {
  value: number;
  onCommit: (n: number) => void;
  disabled?: boolean;
}

/** Parse to a valid >= 0 float, or null if invalid. */
function parseFte(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  // optional decimal, no sign
  if (!/^\d*\.?\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || Number.isNaN(n)) return null;
  if (n < 0) return null;
  return n;
}

export function FteCell({ value, onCommit, disabled = false }: FteCellProps) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    const parsed = parseFte(draft);
    if (parsed === null) {
      setDraft(String(value));
      return;
    }
    if (parsed !== value) onCommit(parsed);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
      (e.target as HTMLInputElement).blur();
    } else if (e.key === 'Escape') {
      setDraft(String(value));
      (e.target as HTMLInputElement).blur();
    }
  };

  const invalid = draft.trim() !== '' && parseFte(draft) === null;

  return (
    <input
      type="text"
      inputMode="decimal"
      className={'cell-input' + (invalid ? ' cell-input--invalid' : '')}
      value={draft}
      disabled={disabled}
      aria-invalid={invalid || undefined}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
    />
  );
}

export default FteCell;
