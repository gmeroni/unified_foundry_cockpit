'use client';

/**
 * The status cell's trigger and its popover menu (design.md section 5.5 item 3).
 *
 * A LEAF picks a status. A CONTAINER picks an override: "Auto · {status}" first
 * (clears the override), a separator, then the four. Rows are `menuitemradio`,
 * driven by arrows, Home/End, first-letter typeahead, Enter/Space; Esc closes
 * (handled by Popup) and returns focus to the trigger. A reader gets the badge
 * as plain text: no button, no chevron.
 */

import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { TL_STATUSES, TL_STATUS_LABEL } from '@/domain/timelines';
import type { TlStatus } from '@/domain/timelines';
import { Popup } from './Popup';
import { StatusBadge, StatusIcon } from './StatusBadge';

export interface StatusMenuProps {
  status: TlStatus;
  auto: TlStatus | null;
  override: TlStatus | null;
  leaf: boolean;
  onPick(p: { status?: TlStatus; statusOverride?: TlStatus | null }): void;
  label: string;
  disabled?: boolean;
  late?: boolean;
  /** Open on mount (the grid opens the editor on Enter). */
  defaultOpen?: boolean;
  onClosed?(): void;
}

interface Choice {
  key: string;
  text: string;
  status: TlStatus;
  checked: boolean;
  pick: () => void;
}

export function StatusMenu({
  status,
  auto,
  override,
  leaf,
  onPick,
  label,
  disabled = false,
  late = false,
  defaultOpen = false,
  onClosed,
}: StatusMenuProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const menuId = useId();

  if (disabled) {
    return <StatusBadge status={status} late={late} auto={!leaf && override === null} />;
  }

  const close = (): void => {
    setOpen(false);
    onClosed?.();
  };

  const choices: Choice[] = [];
  if (!leaf && auto) {
    choices.push({
      key: 'auto',
      text: `Auto · ${TL_STATUS_LABEL[auto]}`,
      status: auto,
      checked: override === null,
      pick: () => onPick({ statusOverride: null }),
    });
  }
  for (const s of TL_STATUSES) {
    choices.push({
      key: s,
      text: TL_STATUS_LABEL[s],
      status: s,
      checked: leaf ? s === status : override === s,
      pick: () => onPick(leaf ? { status: s } : { statusOverride: s }),
    });
  }

  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        className="tl-cell-button focus-ring-inset"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`${label}: ${TL_STATUS_LABEL[status]}`}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            e.stopPropagation();
            setOpen(true);
          }
        }}
      >
        <StatusBadge status={status} late={late} auto={!leaf && override === null} />
        <svg
          className="tl-cell-button__chev"
          width="12"
          height="12"
          viewBox="0 0 16 16"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d="M3.5 6L8 10.5 12.5 6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {open && anchor ? (
        <Popup
          anchor={anchor}
          onClose={close}
          role="menu"
          label={label}
          id={menuId}
          className="tl-menu"
        >
          <MenuRows
            choices={choices}
            onChoose={(c) => {
              c.pick();
              close();
            }}
          />
        </Popup>
      ) : null}
    </>
  );
}

function MenuRows({ choices, onChoose }: { choices: Choice[]; onChoose(c: Choice): void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const initial = Math.max(
    0,
    choices.findIndex((c) => c.checked),
  );
  const [active, setActive] = useState(initial);

  // Opening focuses the checked row. Not `autoFocus`: that runs at commit, before the
  // popup's layout effect shows the popover, and a hidden element cannot take focus.
  useEffect(() => {
    refs.current[initial]?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on open only
  }, []);

  const focusAt = (i: number): void => {
    const n = choices.length;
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
        focusAt(choices.length - 1);
        return;
      case 'Tab':
        e.preventDefault();
        return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const ch = e.key.toLowerCase();
      const start = active + 1;
      for (let k = 0; k < choices.length; k += 1) {
        const i = (start + k) % choices.length;
        if (
          choices[i].text
            .replace(/^Auto · /, '')
            .toLowerCase()
            .startsWith(ch)
        ) {
          focusAt(i);
          return;
        }
      }
    }
  };

  return (
    // The row buttons are the interactive elements; this wrapper only routes keys.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div className="tl-menu__list" onKeyDown={onKeyDown}>
      {choices.map((c, i) => (
        <div key={c.key} role="none">
          {c.key !== 'auto' && i > 0 && choices[0].key === 'auto' && i === 1 ? (
            <div role="separator" className="tl-menu__sep" />
          ) : null}
          <button
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="menuitemradio"
            aria-checked={c.checked}
            tabIndex={i === active ? 0 : -1}
            className="tl-menu__item focus-ring-inset"
            onClick={() => onChoose(c)}
          >
            <span className={`tl-bar tl-bar--${c.status} tl-menu__swatch`} aria-hidden="true" />
            <StatusIcon status={c.status} />
            <span className="tl-menu__text">{c.text}</span>
          </button>
        </div>
      ))}
    </div>
  );
}
