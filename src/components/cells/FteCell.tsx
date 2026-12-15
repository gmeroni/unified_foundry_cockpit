import { announce } from '@/components/announce';
import { parseNumber, toDraftText } from '@/lib/parseNumber';
import { memo, useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';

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
  return Number.isFinite(n) ? toDraftText(n) : '';
}

/** Tight numeric input for FTE-style grid cells: select-all on focus, commits
 * on Enter/blur (clamped to `min`), reverts on Escape. Reads comma or point
 * decimals (src/lib/parseNumber.ts). Enter and Escape keep focus in the cell so
 * DataGrid arrow navigation continues. Unreadable text is NOT committed: the
 * cell reverts and says why via announce (same contract as
 * src/lib/useCommittedDraft.ts). A value below `min`
 * is committed at `min` and announced. */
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
  const [isEditing, setIsEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Re-sync when the value changes underneath us, DURING render rather than in
  // an effect: React re-runs this component before touching the DOM, so the
  // cell never paints the stale draft and there is no second commit.
  //
  // SKIPPED WHILE EDITING, because "the value changes underneath us" includes
  // a remote one: `adoptServerState` (src/state/persistence.ts) calls
  // `replaceAll` asynchronously, off a BroadcastChannel message from another
  // tab or a focus/visibilitychange revalidation, and that can land mid-
  // keystroke. Unguarded, it would silently overwrite what the user is typing.
  //
  // GATED ON UNCOMMITTED TYPING, NOT ON FOCUS. Enter commits and keeps focus
  // in the field now (it used to blur), so a focus gate kept showing the
  // committed draft after a 409 adopted the winner -- the losing tab read its
  // own refused value until the user left the cell. `isEditing` is true only
  // between a keystroke and the commit, revert or blur that settles it.
  const rendered = format(value);
  const [lastRendered, setLastRendered] = useState(rendered);
  if (rendered !== lastRendered && !isEditing) {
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
    setIsEditing(false);
    const parsed = parseNumber(draft);
    if (parsed === null) {
      setDraft(format(value));
      announce(`Not saved: "${draft}" is not a number.`);
      return;
    }
    const clamped = Math.max(min, parsed);
    if (clamped !== parsed) announce(`${format(clamped)} saved: the minimum is ${format(min)}.`);
    setDraft(format(clamped));
    if (clamped !== value) {
      onCommit(clamped);
      setPulse(true);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return; // IME in progress
    const el = e.currentTarget;
    const reselect = () => requestAnimationFrame(() => el.select());
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
      reselect();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setIsEditing(false);
      setDraft(format(value));
      reselect();
    }
  };

  const handleFocus = (e: FocusEvent<HTMLInputElement>) => {
    e.target.select();
  };

  // Blur always commits (see the header comment). `commit` clears `isEditing` first, so
  // means the render that commit's own `setDraft`/`onCommit` triggers is
  // already allowed to re-sync from `value`, if a remote change was waiting.
  const handleBlur = () => {
    commit();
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
      onChange={(e) => {
        setDraft(e.target.value);
        setIsEditing(true);
      }}
      onFocus={handleFocus}
      onBlur={handleBlur}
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
