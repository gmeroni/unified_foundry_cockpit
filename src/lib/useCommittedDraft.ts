import { useRef, useState, type KeyboardEvent } from 'react';

/**
 * The "type freely, commit on blur, revert on Escape" input pattern, once.
 *
 * Eleven inputs hand-rolled this and they disagreed: FteCell, ResourceNameCell,
 * MoneyInput, SkillProfilesPanel and the funding-split percentage reverted on
 * Escape; RoleLabelInput, the project-name field, RateConfigPanel,
 * BusinessDaysPanel and SowRegistryPanel did not — in two of them Escape did
 * nothing at all and the half-typed value was committed by the next blur.
 *
 * Enter commits and blurs; Escape reverts and blurs; blur commits. `parse`
 * returning null rejects the draft and restores the last committed value, which
 * is how every numeric field guards itself.
 *
 * @param value    the committed value, owned by the store
 * @param toDraft  render it as editable text
 * @param parse    read the text back, or null to reject it
 * @param onCommit called only when the parsed value differs from `value`
 */
export function useCommittedDraft<T>({
  value,
  toDraft,
  parse,
  onCommit,
}: {
  value: T;
  toDraft: (value: T) => string;
  parse: (draft: string) => T | null;
  onCommit: (next: T) => void;
}) {
  const [draft, setDraft] = useState(() => toDraft(value));
  const [isFocused, setIsFocused] = useState(false);
  const ref = useRef<HTMLInputElement>(null);

  // Re-sync when the value changes underneath us (import, reset, another tab),
  // keyed on the RENDERED form so an unrelated re-render cannot clobber typing.
  //
  // Adjusted during render rather than in an effect: React re-runs this
  // component immediately, before touching the DOM, so the input never paints
  // the stale draft. The effect version painted once, then committed a second
  // render — and it is the pattern react-hooks/set-state-in-effect flags.
  //
  // SKIPPED WHILE FOCUSED. "Another tab" above is `adoptServerState`
  // (src/state/persistence.ts), which calls `replaceAll` asynchronously — off a
  // BroadcastChannel message or a focus/visibilitychange revalidation — and can
  // land in the middle of a keystroke in any of this hook's eleven callers.
  // Unguarded, `value` changes underneath the field the user is actively typing
  // into and the sync above silently overwrites it. The unfocused case still
  // syncs — that is what makes a remote adopt visible at all — so the field
  // catches up the moment it blurs. `isFocused` is its own piece of STATE, set
  // from `inputProps.onFocus`/`onBlur` below, rather than a read of
  // `document.activeElement` / `ref.current` here: react-hooks/refs forbids
  // reading a ref DURING render, because React (not this render) owns when
  // `.current` is current. A focus/blur handler is the render-safe place this
  // file already reads `ref` from (see `onKeyDown`'s `.blur()` calls below).
  const rendered = toDraft(value);
  const [lastRendered, setLastRendered] = useState(rendered);
  if (rendered !== lastRendered && !isFocused) {
    setLastRendered(rendered);
    setDraft(rendered);
  }

  const commit = () => {
    const parsed = parse(draft);
    if (parsed === null) {
      setDraft(rendered); // rejected — put the committed value back
      return;
    }
    if (!Object.is(parsed, value)) onCommit(parsed);
    // Normalise the text to the canonical rendering of what was committed.
    setDraft(toDraft(parsed));
  };

  const revert = () => setDraft(rendered);

  // Blur always commits (see the header comment). Clearing `isFocused` first
  // means the render that a changed commit triggers is already allowed to
  // re-sync from `value`, if a remote change was waiting.
  const handleBlur = () => {
    setIsFocused(false);
    commit();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
      ref.current?.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      revert();
      ref.current?.blur();
    }
  };

  return {
    /** Spread onto the <input>. */
    inputProps: {
      ref,
      value: draft,
      onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
      onFocus: () => setIsFocused(true),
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
