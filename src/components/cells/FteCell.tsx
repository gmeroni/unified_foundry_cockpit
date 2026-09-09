import { memo, useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import './cells.css';

export interface FteCellProps {
  value: number;
  onCommit: (next: number) => void;
  min?: number;
  step?: number;
  readOnly?: boolean;
  ariaLabel?: string;
  placeholder?: string;
}

function format(n: number): string {
  return Number.isFinite(n) ? String(n) : '';
}

/** Tight numeric input for FTE-style grid cells: select-all on focus, commits
 * on Enter/blur (clamped to `min`), reverts on Escape or invalid input. */
function FteCellImpl({
  value,
  onCommit,
  min = 0,
  step,
  readOnly = false,
  ariaLabel,
  placeholder,
}: FteCellProps) {
  const [draft, setDraft] = useState(() => format(value));
  const [pulse, setPulse] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Re-sync when the value changes underneath us, DURING render rather than in
  // an effect: React re-runs this component before touching the DOM, so the
  // cell never paints the stale draft and there is no second commit.
  const rendered = format(value);
  const [lastRendered, setLastRendered] = useState(rendered);
  if (rendered !== lastRendered) {
    setLastRendered(rendered);
    setDraft(rendered);
  }

  // Clear the "just committed" pulse after it plays.
  useEffect(() => {
    if (!pulse) return;
    const t = setTimeout(() => setPulse(false), 340);
    return () => clearTimeout(t);
  }, [pulse]);

  const commit = () => {
    const parsed = Number.parseFloat(draft);
    if (Number.isNaN(parsed)) {
      setDraft(format(value));
      return;
    }
    const clamped = Math.max(min, parsed);
    setDraft(format(clamped));
    if (clamped !== value) {
      onCommit(clamped);
      setPulse(true);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
      inputRef.current?.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setDraft(format(value));
      inputRef.current?.blur();
    }
  };

  const handleFocus = (e: FocusEvent<HTMLInputElement>) => {
    e.target.select();
  };

  if (readOnly) {
    return (
      <span className="cell-fte cell-fte--readonly" aria-label={ariaLabel}>
        {format(value)}
      </span>
    );
  }

  return (
    <input
      ref={inputRef}
      type="text"
      inputMode="decimal"
      className={'cell-fte cell-input' + (pulse ? ' cell-fte--pulse' : '')}
      value={draft}
      step={step}
      aria-label={ariaLabel}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={handleFocus}
      onBlur={commit}
      onKeyDown={handleKeyDown}
    />
  );
}

/**
 * Memoized leaf cell: with a stable `onCommit` identity (see
 * WeeklyCapacityGrid's per-cell commit cache) this lets React skip
 * re-rendering a cell whose value/props didn't change on a grid-wide
 * re-render. Callers that still pass a fresh `onCommit` closure every render
 * (e.g. ProjectEstimateGrid) get no speed-up here, but no incorrect behavior
 * either — the memo comparison just always finds a changed prop and falls
 * through to a normal re-render, same as today.
 */
export const FteCell = memo(FteCellImpl);

export default FteCell;
