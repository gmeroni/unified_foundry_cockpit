'use client';

/**
 * The row menu (design.md section 6.8): opened at a pointer position
 * (right-click), from a trigger ("⋯") or the focused cell (Shift+F10, Menu key).
 * `role="menu"` with real focus on the rows, arrows/Home/End/typeahead, Enter or
 * click to choose, Esc to close and hand focus back (Popup). Rows wear the
 * `.tl-menu` skin; shortcut hints are visible text at the right.
 */

import { useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { Popup } from './Popup';
import type { PopupAnchor } from './Popup';

export type ContextMenuItem =
  | { kind: 'separator'; key: string }
  | {
      kind: 'item';
      key: string;
      label: string;
      hint?: string;
      icon?: ReactNode;
      danger?: boolean;
      disabled?: boolean;
      onSelect(): void;
    };

export interface ContextMenuProps {
  anchor: PopupAnchor;
  items: ContextMenuItem[];
  label: string;
  onClose(): void;
}

export function ContextMenu({ anchor, items, label, onClose }: ContextMenuProps) {
  const actions = items.filter((i) => i.kind === 'item');
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const [active, setActive] = useState(0);

  const focusAt = (i: number): void => {
    const n = actions.length;
    const k = ((i % n) + n) % n;
    setActive(k);
    refs.current[k]?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        focusAt(active + 1);
        return;
      case 'ArrowUp':
        e.preventDefault();
        focusAt(active - 1);
        return;
      case 'Home':
        e.preventDefault();
        focusAt(0);
        return;
      case 'End':
        e.preventDefault();
        focusAt(actions.length - 1);
        return;
      case 'Tab':
        e.preventDefault();
        return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const ch = e.key.toLowerCase();
      for (let k = 1; k <= actions.length; k += 1) {
        const i = (active + k) % actions.length;
        const a = actions[i];
        if (a.kind === 'item' && a.label.toLowerCase().startsWith(ch)) {
          focusAt(i);
          return;
        }
      }
    }
  };

  const indexOfKey = new Map(actions.map((a, k) => [a.key, k]));
  return (
    <Popup
      anchor={anchor}
      onClose={onClose}
      role="menu"
      label={label}
      className="tl-menu tl-menu--context"
    >
      {/* The row buttons are the interactive elements; this wrapper only routes keys. */}
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div className="tl-menu__list" onKeyDown={onKeyDown}>
        {items.map((it) => {
          if (it.kind === 'separator')
            return <div key={it.key} role="separator" className="tl-menu__sep" />;
          const i = indexOfKey.get(it.key) ?? 0;
          return (
            <button
              key={it.key}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="menuitem"
              aria-disabled={it.disabled ? true : undefined}
              tabIndex={i === active ? 0 : -1}
              // eslint-disable-next-line jsx-a11y/no-autofocus
              autoFocus={i === 0}
              className={'tl-menu__item focus-ring-inset' + (it.danger ? ' is-danger' : '')}
              onClick={() => {
                if (it.disabled) return;
                onClose();
                it.onSelect();
              }}
            >
              {it.icon ? <span className="tl-menu__icon">{it.icon}</span> : null}
              <span className="tl-menu__text">{it.label}</span>
              {it.hint ? <kbd className="tl-menu__hint">{it.hint}</kbd> : null}
            </button>
          );
        })}
      </div>
    </Popup>
  );
}
