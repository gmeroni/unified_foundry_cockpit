'use client';

// "Count <tag> under" -- the keyboard path of the Mapping view. A box of names
// with a type-to-filter field, opened from a tag row (Enter, "c" or Connect...).
// Type to narrow, Down moves into the list, Up and Down move through it, Enter
// picks, Esc closes. Picking does not save: it opens the confirm bar, with focus
// on Save, exactly as dropping the tag on a name does.
//
// NOT THE NATIVE POPOVER. A popover would be the better element, and jsdom has
// no showPopover(), so the view's own tests could not open it. This is a plain
// fixed-position dialog that closes on Esc and on a press outside it; the view
// puts focus back on the tag's row when it closes.
//
// THE LIST IS THE NAMES BY NAME, then "Not project work" under a rule, the order
// of the Links form's choices (`ruleTargets`). The tag's current target says
// "current" instead of a quotation count, and picking it changes nothing.

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { NOT_PROJECT_WORK, matchesFind, type MapTag, type NameBand } from './mappingModel';

export interface MappingMenuProps {
  tag: MapTag;
  /** Viewport coordinates of the menu's top-left corner. */
  at: { top: number; left: number };
  bands: NameBand[];
  onPick: (target: string | null) => void;
  onClose: () => void;
}

const WIDTH = 300;

export function MappingMenu({ tag, at, bands, onPick, onClose }: MappingMenuProps) {
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    input.current?.focus({ preventScroll: true });
  }, []);

  // A press outside closes it, EXCEPT a press on the tag's own row: its
  // Connect… button toggles the menu on the click that follows (MappingView's
  // `connect`), and closing here first would make that click reopen it.
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!root.current || !(e.target instanceof Element)) return;
      if (root.current.contains(e.target)) return;
      const row = e.target.closest<HTMLElement>('[data-tagrow]');
      if (row && row.dataset.tagrow === tag.key) return;
      onClose();
    };
    document.addEventListener('pointerdown', down);
    return () => document.removeEventListener('pointerdown', down);
  }, [onClose, tag.key]);

  const names = [...bands].sort((a, b) => a.name.localeCompare(b.name));
  const shown = names.filter((b) => matchesFind(b.name, query));
  const showAside = matchesFind(NOT_PROJECT_WORK, query);
  const items = () => [...(root.current?.querySelectorAll<HTMLButtonElement>('[data-pick]') ?? [])];

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      (list[i + 1] ?? list[0])?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (i <= 0) input.current?.focus();
      else list[i - 1].focus();
    } else if (e.key === 'Enter' && document.activeElement === input.current && list[0]) {
      e.preventDefault();
      list[0].click();
    }
  };

  const left = Math.max(12, Math.min(at.left, (globalThis.innerWidth ?? 1280) - WIDTH - 12));

  return (
    // The key handler is the dialog's own; every control inside it is a real button or input.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      ref={root}
      className="mp-menu"
      role="dialog"
      aria-label="Connect to a project name"
      style={{ top: at.top, left, width: WIDTH }}
      onKeyDown={onKey}
    >
      <p className="mp-menu__h">
        Count <b>“{tag.tag}”</b> under
      </p>
      <input
        ref={input}
        type="search"
        className="mp-menu__q"
        placeholder="Find a project name"
        aria-label="Find a project name"
        autoComplete="off"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles */}
      <ul className="mp-menu__l" role="list">
        {shown.map((b) => (
          <li key={b.key}>
            <button type="button" data-pick="" onClick={() => onPick(b.name)}>
              {b.name}
              <small>
                {tag.target === b.name
                  ? 'current'
                  : `${b.quotations.length} ${b.quotations.length === 1 ? 'quotation' : 'quotations'}`}
              </small>
            </button>
          </li>
        ))}
        {showAside ? (
          <li className="mp-menu__sep">
            <button type="button" data-pick="" onClick={() => onPick(null)}>
              {NOT_PROJECT_WORK}
              <small>{tag.target === NOT_PROJECT_WORK ? 'current' : 'set aside'}</small>
            </button>
          </li>
        ) : null}
      </ul>
    </div>
  );
}
