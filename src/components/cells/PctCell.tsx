import { useEffect, useState, type KeyboardEvent } from 'react';
import './cells.css';

export interface PctCellProps {
  value: number;
  onCommit: (n: number) => void;
  disabled?: boolean;
}

/** Parse to a valid 0..100 integer, or null if invalid. */
function parsePct(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  if (!/^\d+$/.test(trimmed)) return null; // integers only, no sign/decimal
  const n = Number(trimmed);
  if (!Number.isFinite(n) || Number.isNaN(n)) return null;
  if (n < 0 || n > 100) return null;
  return n;
}

export function PctCell({ value, onCommit, disabled = false }: PctCellProps) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    const parsed = parsePct(draft);
    if (parsed === null) {
      setDraft(String(value)); // revert invalid edit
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

  const invalid = draft.trim() !== '' && parsePct(draft) === null;

  return (
    <input
      type="text"
      inputMode="numeric"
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

export default PctCell;
