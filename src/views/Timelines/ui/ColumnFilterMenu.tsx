'use client';

/**
 * The per-column filter popover (design.md section 6.6): a search field when
 * there are more than eight distinct values, a tri-state "Select all", the values
 * with counts, and "Clear filter". Changes apply live through `onChange`.
 */

import { useMemo, useState } from 'react';
import { effectiveSelection, matchesQuery, selectAllState, toggleValue } from './filterMenu';
import type { FilterValue } from './filterMenu';
import { Popup } from './Popup';

export interface ColumnFilterMenuProps {
  anchor: HTMLElement;
  column: string;
  values: FilterValue[];
  selected: string[];
  onChange(next: string[]): void;
  onClose(): void;
}

function Box({ state }: { state: boolean | 'mixed' }) {
  return (
    <span className={'tl-check' + (state ? ' is-on' : '')} aria-hidden="true">
      {state === 'mixed' ? (
        <svg width="12" height="12" viewBox="0 0 16 16">
          <path d="M4 8h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      ) : state ? (
        <svg width="12" height="12" viewBox="0 0 16 16">
          <path
            d="M3.5 8.5l3 3 6-7"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : null}
    </span>
  );
}

export function ColumnFilterMenu({
  anchor,
  column,
  values,
  selected,
  onChange,
  onClose,
}: ColumnFilterMenuProps) {
  const [q, setQ] = useState('');
  const all = useMemo(() => values.map((v) => v.value), [values]);
  const picked = useMemo(() => effectiveSelection(all, selected), [all, selected]);
  const shown = values.filter((v) => matchesQuery(v, q));
  const allState = selectAllState(all, selected);

  return (
    <Popup
      anchor={anchor}
      onClose={onClose}
      role="dialog"
      label={`Filter ${column}`}
      className="tl-colfilter"
      width={280}
    >
      {values.length > 8 ? (
        <div className="tl-colfilter__search">
          <input
            type="search"
            className="ui-field ui-field--sm ui-field--block focus-ring-field"
            aria-label="Search values"
            placeholder="Search values…"
            autoComplete="off"
            spellCheck={false}
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      ) : null}
      <div className="tl-colfilter__list">
        <button
          type="button"
          role="checkbox"
          aria-checked={allState}
          className="tl-picker__opt tl-picker__opt--check focus-ring-inset"
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus={values.length <= 8}
          onClick={() => onChange([])}
        >
          <Box state={allState} />
          <span className="tl-picker__name">Select all</span>
        </button>
        {shown.map((v) => (
          <button
            key={v.value}
            type="button"
            role="checkbox"
            aria-checked={picked.has(v.value)}
            className="tl-picker__opt tl-picker__opt--check focus-ring-inset"
            onClick={() => onChange(toggleValue(all, selected, v.value))}
          >
            <Box state={picked.has(v.value)} />
            <span className="tl-picker__name">{v.text}</span>
            <span className="tl-picker__role">{v.count}</span>
          </button>
        ))}
        {shown.length === 0 ? <div className="tl-picker__empty">No value matches “{q}”</div> : null}
      </div>
      <div className="tl-picker__foot">
        <button
          type="button"
          className="tl-cal__link focus-ring-inset"
          disabled={selected.length === 0}
          onClick={() => onChange([])}
        >
          Clear filter
        </button>
      </div>
    </Popup>
  );
}
