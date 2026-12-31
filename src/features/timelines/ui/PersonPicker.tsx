'use client';

/**
 * PersonPicker (one person) and PeopleFilter (many), design.md section 6.5.
 *
 * PersonPicker is a trigger button that opens a popup holding a combobox input
 * and a grouped listbox; typing filters on name and full name; the first option
 * clears ("No owner" / "No co-owner"). PeopleFilter lists checkbox rows grouped by
 * area; an area row is tri-state and ticks all its people. Both read people and
 * areas from the workspace store and show the loading and error states the
 * section asks for (two skeleton rows; "People did not load. Retry").
 */

import { useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { TlArea, TlPerson } from '@/domain/timelines';
import { Button } from '@/components/ui';
import { useWorkspace, useWorkspaceApi } from '@/features/timelines/state';
import { Avatar } from './Avatar';
import { areaState, groupPeople, toggleArea } from './personGroups';
import type { PersonGroup } from './personGroups';
import { Popup } from './Popup';

export interface PersonPickerProps {
  value: string | null;
  onChange(id: string | null): void;
  label: string;
  allowEmpty?: boolean;
  disabled?: boolean;
  multiple?: false;
  /** Open on mount (the grid opens the editor on Enter). */
  defaultOpen?: boolean;
  onClosed?(): void;
  /**
   * A person the list leaves out: the co-owner picker passes the owner, who
   * cannot also be their own co-owner (backlog, "Smaller gaps"). The current
   * value still shows on the trigger even if it is this person.
   */
  exclude?: string | null;
}

function emptyLabel(label: string): string {
  if (/contact/i.test(label)) return 'Not set';
  return /co-?owner/i.test(label) ? 'No co-owner' : 'No owner';
}

function Status({ kind }: { kind: 'loading' | 'error' }) {
  const api = useWorkspaceApi();
  if (kind === 'loading') {
    return (
      <div className="tl-picker__skeleton" aria-busy="true">
        <span />
        <span />
      </div>
    );
  }
  return (
    <div className="tl-picker__error">
      <span>People did not load.</span>
      <button
        type="button"
        className="tl-cal__link focus-ring-inset"
        onClick={() => void api.getState().load()}
      >
        Retry
      </button>
    </div>
  );
}

interface Option {
  key: string;
  id: string | null;
  text: string;
  sub: string | null;
  inactive: boolean;
}

export function PersonPicker({
  value,
  onChange,
  label,
  allowEmpty = true,
  disabled = false,
  defaultOpen = false,
  onClosed,
  exclude = null,
}: PersonPickerProps) {
  const people = useWorkspace((s) => s.people);
  const listed = useMemo(
    () =>
      exclude && people.has(exclude)
        ? new Map([...people].filter(([id]) => id !== exclude))
        : people,
    [people, exclude],
  );
  const areas = useWorkspace((s) => s.areas);
  const wsStatus = useWorkspace((s) => s.status);
  const [open, setOpen] = useState(defaultOpen);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const current = value ? (people.get(value) ?? null) : null;
  const none = emptyLabel(label);

  if (disabled) {
    return (
      <span className="tl-person">
        {current ? <Avatar person={current} size={20} /> : null}
        <span className="tl-person__name" title={current?.name}>
          {current ? current.name : none}
        </span>
      </span>
    );
  }

  const close = (): void => {
    setOpen(false);
    onClosed?.();
  };

  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        className="tl-cell-button focus-ring-inset"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${current ? current.name : none}`}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            e.stopPropagation();
            setOpen(true);
          }
        }}
      >
        {current ? <Avatar person={current} size={20} /> : null}
        <span className={'tl-person__name' + (current ? '' : ' is-empty')} title={current?.name}>
          {current ? current.name : none}
        </span>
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
        <Popup anchor={anchor} onClose={close} className="tl-picker" width={280}>
          {wsStatus === 'ready' ? (
            <Listbox
              label={label}
              none={allowEmpty ? none : null}
              value={value}
              onPick={(id) => {
                onChange(id);
                close();
              }}
              people={listed}
              areas={areas}
            />
          ) : (
            <Status kind={wsStatus === 'error' ? 'error' : 'loading'} />
          )}
        </Popup>
      ) : null}
    </>
  );
}

interface ListboxProps {
  label: string;
  none: string | null;
  value: string | null;
  onPick(id: string | null): void;
  people: ReadonlyMap<string, TlPerson>;
  areas: readonly TlArea[];
}

function Listbox({ label, none, value, onPick, people, areas }: ListboxProps) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const keep = useMemo(() => new Set(value ? [value] : []), [value]);
  const groups = useMemo(() => groupPeople(people, areas, q, keep), [people, areas, q, keep]);

  const options: Option[] = [];
  if (none && q.trim() === '')
    options.push({ key: '__none', id: null, text: none, sub: null, inactive: false });
  for (const g of groups) {
    for (const p of g.people) {
      options.push({ key: p.id, id: p.id, text: p.name, sub: p.role, inactive: !p.active });
    }
  }
  const idx = Math.min(active, Math.max(0, options.length - 1));
  const optId = (i: number): string => `${listId}-o${i}`;

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(Math.min(options.length - 1, idx + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(Math.max(0, idx - 1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActive(options.length - 1);
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      const o = options[idx];
      if (o) onPick(o.id);
    }
  };

  const renderOption = (o: Option) => {
    const i = options.indexOf(o);
    const p = o.id ? people.get(o.id) : null;
    return (
      // Keys are handled by the combobox input, which keeps focus; options are pointer targets.
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events
      <li
        key={o.key}
        id={optId(i)}
        role="option"
        aria-selected={o.id === value}
        className={'tl-picker__opt' + (i === idx ? ' is-active' : '')}
        onPointerEnter={() => setActive(i)}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onPick(o.id)}
      >
        {p ? (
          <Avatar person={p} size={24} />
        ) : (
          <span className="tl-picker__none" aria-hidden="true" />
        )}
        <span className="tl-picker__name">
          {o.text}
          {o.inactive ? ' (inactive)' : ''}
        </span>
        {o.sub ? <span className="tl-picker__role">{o.sub}</span> : null}
      </li>
    );
  };

  const noneOption = options[0]?.id === null && none ? options[0] : null;

  return (
    <div className="tl-picker__body">
      <input
        type="text"
        role="combobox"
        className="ui-field ui-field--sm ui-field--block focus-ring-field"
        aria-label={`Search ${label.toLowerCase()}`}
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={options.length > 0 ? optId(idx) : undefined}
        autoComplete="off"
        spellCheck={false}
        data-autofocus=""
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
      />
      <ul id={listId} role="listbox" aria-label={label} className="tl-picker__list">
        {noneOption ? renderOption(noneOption) : null}
        {groups.map((g) => (
          <li key={g.id || 'none'} role="presentation">
            <ul role="group" aria-label={g.name} className="tl-picker__group">
              <li role="presentation" className="tl-picker__heading" aria-hidden="true">
                {g.name}
              </li>
              {g.people.map((p) => renderOption(options.find((o) => o.id === p.id) as Option))}
            </ul>
          </li>
        ))}
        {groups.length === 0 ? (
          <li role="presentation" className="tl-picker__empty">
            No one matches “{q}”
          </li>
        ) : null}
      </ul>
    </div>
  );
}

export interface PeopleFilterProps {
  value: string[];
  onChange(ids: string[]): void;
  label: string;
  /**
   * What the trigger says. 'label' (Portfolio, where the trigger is the only
   * label): "Owner · 2". 'selection' (the board's Filters popover, which already
   * shows the label beside it): "Anyone", the one name, or "3 people"; the
   * label stays in the accessible name.
   */
  trigger?: 'label' | 'selection';
}

function selectionText(value: readonly string[], people: ReadonlyMap<string, TlPerson>): string {
  if (value.length === 0) return 'Anyone';
  if (value.length === 1) return people.get(value[0])?.name ?? '1 person';
  return `${value.length} people`;
}

export function PeopleFilter({ value, onChange, label, trigger = 'label' }: PeopleFilterProps) {
  const people = useWorkspace((s) => s.people);
  const areas = useWorkspace((s) => s.areas);
  const wsStatus = useWorkspace((s) => s.status);
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const selected = useMemo(() => new Set(value), [value]);
  const groups = useMemo(() => groupPeople(people, areas, '', selected), [people, areas, selected]);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const toggle = (id: string): void => {
    onChange(selected.has(id) ? value.filter((v) => v !== id) : [...value, id]);
  };
  const flat: { key: string; node: 'area' | 'person'; group: PersonGroup; id?: string }[] = [];
  for (const g of groups) {
    flat.push({ key: `a:${g.id}`, node: 'area', group: g });
    for (const p of g.people) flat.push({ key: p.id, node: 'person', group: g, id: p.id });
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const i = refs.current.findIndex((r) => r === document.activeElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      refs.current[Math.min(flat.length - 1, i + 1)]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      refs.current[Math.max(0, i - 1)]?.focus();
    }
  };

  return (
    <>
      <Button
        ref={setAnchor}
        variant="secondary"
        size="sm"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={
          trigger === 'selection' ? `${label}: ${selectionText(value, people)}` : undefined
        }
        onClick={() => setOpen((o) => !o)}
      >
        {trigger === 'selection' ? (
          selectionText(value, people)
        ) : (
          <>
            {label}
            {value.length > 0 ? ` · ${value.length}` : ''}
          </>
        )}
      </Button>
      {open && anchor ? (
        <Popup
          anchor={anchor}
          onClose={() => setOpen(false)}
          role="dialog"
          label={label}
          className="tl-picker"
          width={280}
        >
          {wsStatus !== 'ready' ? (
            <Status kind={wsStatus === 'error' ? 'error' : 'loading'} />
          ) : (
            <>
              {/* Rows are buttons; the wrapper only routes arrow keys. */}
              {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
              <div className="tl-picker__list" onKeyDown={onKeyDown}>
                {flat.map((f, i) =>
                  f.node === 'area' ? (
                    <button
                      key={f.key}
                      ref={(el) => {
                        refs.current[i] = el;
                      }}
                      type="button"
                      role="checkbox"
                      aria-checked={areaState(f.group, selected)}
                      className="tl-picker__area focus-ring-inset"
                      data-autofocus={i === 0 ? '' : undefined}
                      onClick={() => onChange(toggleArea(f.group, value))}
                    >
                      <Box state={areaState(f.group, selected)} />
                      <span>{f.group.name}</span>
                    </button>
                  ) : (
                    <button
                      key={f.key}
                      ref={(el) => {
                        refs.current[i] = el;
                      }}
                      type="button"
                      role="checkbox"
                      aria-checked={selected.has(f.id as string)}
                      className="tl-picker__opt tl-picker__opt--check focus-ring-inset"
                      onClick={() => toggle(f.id as string)}
                    >
                      <Box state={selected.has(f.id as string)} />
                      <Avatar person={people.get(f.id as string) ?? null} size={24} />
                      <span className="tl-picker__name">{people.get(f.id as string)?.name}</span>
                    </button>
                  ),
                )}
                {flat.length === 0 ? <div className="tl-picker__empty">No people yet</div> : null}
              </div>
              <div className="tl-picker__foot">
                <button
                  type="button"
                  className="tl-cal__link focus-ring-inset"
                  onClick={() => onChange(groups.flatMap((g) => g.people.map((p) => p.id)))}
                >
                  Select all
                </button>
                <button
                  type="button"
                  className="tl-cal__link focus-ring-inset"
                  onClick={() => onChange([])}
                >
                  Clear
                </button>
              </div>
            </>
          )}
        </Popup>
      ) : null}
    </>
  );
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
