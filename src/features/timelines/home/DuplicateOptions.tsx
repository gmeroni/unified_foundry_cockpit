'use client';

// The Duplicate dialog's controls (design.md §11.7), shared by the board page and the
// Home list: Groups only or Groups and items, then "Clear on the copy" with dates,
// owners and progress. Controlled; every box starts off, which is the plain copy.

import type { BoardCopyReset } from '@/domain/timelines';
import type { DuplicateChoice } from './duplicateChoice';

const CLEARS: { key: keyof BoardCopyReset; label: string }[] = [
  { key: 'dates', label: 'Clear dates (start and end)' },
  { key: 'owners', label: 'Clear owners and co-owners' },
  { key: 'progress', label: 'Clear progress (status and %)' },
];

export function DuplicateOptions({
  value,
  onChange,
}: {
  value: DuplicateChoice;
  onChange(next: DuplicateChoice): void;
}) {
  return (
    <>
      <fieldset className="tl-form__group">
        <legend className="tl-form__legend">Copy</legend>
        <label className="tl-form__radio">
          <input
            type="radio"
            name="scope"
            checked={value.scope === 'groups'}
            onChange={() => onChange({ ...value, scope: 'groups' })}
          />
          Groups only
        </label>
        <label className="tl-form__radio">
          <input
            type="radio"
            name="scope"
            checked={value.scope === 'items'}
            onChange={() => onChange({ ...value, scope: 'items' })}
          />
          Groups and items
        </label>
        <p className="tl-form__help">
          New ids, internal dependencies remapped, no baselines or ADO ids.
        </p>
      </fieldset>
      <fieldset className="tl-form__group">
        <legend className="tl-form__legend">Clear on the copy</legend>
        {CLEARS.map(({ key, label }) => (
          <label key={key} className="tl-form__check">
            <input
              type="checkbox"
              checked={value.reset[key]}
              onChange={(e) =>
                onChange({ ...value, reset: { ...value.reset, [key]: e.target.checked } })
              }
            />
            {label}
          </label>
        ))}
        <p className="tl-form__help">
          Dependencies are kept. Rows with no dates have no bars; set the first date yourself,
          dependencies never fill blanks.
        </p>
      </fieldset>
    </>
  );
}
