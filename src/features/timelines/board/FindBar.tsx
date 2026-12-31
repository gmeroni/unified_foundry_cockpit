'use client';

/**
 * The in-app find bar (useFind.ts has the state, findModel.ts the rules).
 *
 * A search landmark between the toolbar and the board. It is NOT the toolbar's
 * search: that one filters (rows leave the board); this one only moves a current
 * match through the rows, and its placeholder and title say so.
 *
 * KEYS, in the field: Enter next, Shift+Enter previous (wrapping), Esc close.
 * Ctrl+F in the field is left to the browser (resolveShortcut ignores typing
 * targets), which is the way to the native find. Esc on a bar button closes too.
 *
 * THE COUNT is visible text ("3 of 17") for everyone; the polite announcement
 * ("3 of 17 matches") is made by useFind after a pause in typing, through the
 * app's one live region (lib/announce.ts), so each key does not interrupt.
 */

import { useEffect } from 'react';
import type { KeyboardEvent } from 'react';
import { CloseIcon, ChevronIcon } from '@/components/ui';
import type { FindState } from './useFind';

export function FindBar({ find }: { find: FindState }) {
  const { query, matches, cursor, inputRef } = find;

  // Opening puts the caret in the field, with the last query selected.
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [inputRef]);

  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      find.close();
    } else if (e.key === 'Enter' && e.target === inputRef.current) {
      e.preventDefault();
      find.step(e.shiftKey ? -1 : 1);
    }
  };

  const none = query.trim() !== '' && matches.length === 0;
  const count =
    query.trim() === ''
      ? ''
      : none
        ? 'No matches'
        : cursor >= 0
          ? `${cursor + 1} of ${matches.length}`
          : `${matches.length} found`;

  return (
    // The landmark's keys are the bar's own; the field and buttons are the stops.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div className="tl-find" role="search" aria-label="Find in board" onKeyDown={onKeyDown}>
      <input
        ref={inputRef}
        type="search"
        className="tl-find__input"
        aria-label="Find in board"
        placeholder="Find in board…"
        title="Find in board: highlights matches and hides nothing. Ctrl+F again for the browser's find."
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="next"
        value={query}
        onChange={(e) => find.setQuery(e.target.value)}
      />
      <span className="tl-find__count" aria-hidden="true" data-none={none || undefined}>
        {count}
      </span>
      <button
        type="button"
        className="ui-btn ui-btn--ghost ui-btn--icon tl-iconbtn"
        aria-label="Previous match"
        title="Previous match (Shift+Enter)"
        disabled={matches.length === 0}
        onClick={() => find.step(-1)}
      >
        <ChevronIcon dir="up" />
      </button>
      <button
        type="button"
        className="ui-btn ui-btn--ghost ui-btn--icon tl-iconbtn"
        aria-label="Next match"
        title="Next match (Enter)"
        disabled={matches.length === 0}
        onClick={() => find.step(1)}
      >
        <ChevronIcon dir="down" />
      </button>
      <button
        type="button"
        className="ui-btn ui-btn--ghost ui-btn--icon tl-iconbtn"
        aria-label="Close find"
        title="Close (Esc)"
        onClick={find.close}
      >
        <CloseIcon />
      </button>
    </div>
  );
}
