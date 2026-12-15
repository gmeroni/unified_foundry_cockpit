import { useRef, useState, type KeyboardEvent } from 'react';
import { announce } from '@/components/announce';

/**
 * The "type freely, commit on blur, revert on Escape" input pattern, once.
 *
 * Eleven inputs hand-rolled this and they disagreed: FteCell, ResourceNameCell,
 * MoneyInput, SkillProfilesPanel and the funding-split percentage reverted on
 * Escape; RoleLabelInput, the project-name field, RateConfigPanel,
 * BusinessDaysPanel and SowRegistryPanel did not — in two of them Escape did
 * nothing at all and the half-typed value was committed by the next blur.
 *
 * Enter commits; Escape reverts; blur commits. Enter and Escape do NOT blur:
 * focus stays in the field (its text is re-selected) so a keyboard user inside
 * a DataGrid keeps their place and can carry on with the arrow keys. Both are
 * ignored while an IME composition is in progress, where Enter confirms the
 * candidate and Escape cancels it.
 *
 * REJECTION IS NEVER SILENT. `parse` returning null rejects the draft: nothing
 * is committed, the last committed value is restored (callers and their tests
 * rely on this), and the reason is announced through `announce` —
 * `invalidMessage`, or a generic sentence naming the rejected text. Callers
 * that also show the reason in the page (SowRegistryPanel) should set
 * `aria-invalid` themselves. MoneyInput and FteCell follow the same
 * behaviour: revert, then announce.
 *
 * @param value    the committed value, owned by the store
 * @param toDraft  render it as editable text
 * @param parse    read the text back, or null to reject it
 * @param onCommit called only when the parsed value differs from `value`
 * @param invalidMessage why a draft was rejected, announced to screen readers
 */
export function useCommittedDraft<T>({
  value,
  toDraft,
  parse,
  onCommit,
  invalidMessage,
}: {
  value: T;
  toDraft: (value: T) => string;
  parse: (draft: string) => T | null;
  onCommit: (next: T) => void;
  invalidMessage?: string | ((draft: string) => string);
}) {
  const [draft, setDraft] = useState(() => toDraft(value));
  const [isEditing, setIsEditing] = useState(false);
  const ref = useRef<HTMLInputElement>(null);

  // Re-sync when the value changes underneath us (import, reset, another tab),
  // keyed on the RENDERED form so an unrelated re-render cannot clobber typing.
  //
  // Adjusted during render rather than in an effect: React re-runs this
  // component immediately, before touching the DOM, so the input never paints
  // the stale draft. The effect version painted once, then committed a second
  // render — and it is the pattern react-hooks/set-state-in-effect flags.
  //
  // SKIPPED WHILE EDITING. "Another tab" above is `adoptServerState`
  // (src/state/persistence.ts), which calls `replaceAll` asynchronously and
  // can land in the middle of a keystroke in any of this hook's callers;
  // unguarded, the sync would silently overwrite what the user is typing.
  //
  // GATED ON UNCOMMITTED TYPING, NOT ON FOCUS. Enter commits and keeps focus
  // in the field now (it used to blur), so a focus gate kept showing the
  // committed draft after a 409 adopted the winner -- the losing tab read its
  // own refused value until the user left the cell. `isEditing` is true only
  // between a keystroke and the commit, revert or blur that settles it.
  const rendered = toDraft(value);
  const [lastRendered, setLastRendered] = useState(rendered);
  if (rendered !== lastRendered && !isEditing) {
    setLastRendered(rendered);
    setDraft(rendered);
  }

  const commit = () => {
    setIsEditing(false);
    const parsed = parse(draft);
    if (parsed === null) {
      // Rejected: put the committed value back and say why.
      setDraft(rendered);
      const why =
        typeof invalidMessage === 'function'
          ? invalidMessage(draft)
          : (invalidMessage ?? `Not saved: "${draft}" is not a valid value.`);
      announce(why);
      return;
    }
    if (!Object.is(parsed, value)) onCommit(parsed);
    // Normalise the text to the canonical rendering of what was committed.
    setDraft(toDraft(parsed));
  };

  const revert = () => {
    setIsEditing(false);
    setDraft(rendered);
  };

  // Blur always commits (see the header comment). `commit` clears `isEditing` first, so
  // means the render that a changed commit triggers is already allowed to
  // re-sync from `value`, if a remote change was waiting.
  const handleBlur = () => {
    commit();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return; // IME in progress
    const el = e.currentTarget;
    // Select after the commit's re-render has painted, or it is lost.
    const reselect = () => requestAnimationFrame(() => el.select());
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
      reselect();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      revert();
      reselect();
    }
  };

  return {
    /** Spread onto the <input>. */
    inputProps: {
      ref,
      value: draft,
      onChange: (e: { target: { value: string } }) => {
        setDraft(e.target.value);
        setIsEditing(true);
      },
      onBlur: handleBlur,
      onKeyDown,
    },
    draft,
    setDraft,
    commit,
    revert,
    ref,
  };
}
