'use client';

// The bulk-action bar that appears when rows are selected (design.md §3.3):
// "{N} selected", Copy, and for writers Cut, Duplicate, Delete, Owner, Co-owner,
// Status, Add tag and Shift dates, then a close button.
//
// IN THE TOP LAYER (`popover="manual"`), centred at the bottom of the viewport so a
// drawer or the scroller's clip never covers it; where the Popover API is absent it
// is a fixed box. Each bulk action is ONE store command and so one undo step.
// Readers see "{N} selected", Copy and the close button only.
//
// ADD TAG ADDS. It runs `addTags`, which keeps each row's own tags and appends the
// new ones (deduplicated, case-insensitively); `bulkSet` would overwrite them.
// Removing a tag from many rows is not here.

import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CloseIcon, CopyIcon, TrashIcon } from '@/components/ui';
import { TL_STATUSES, TL_STATUS_LABEL } from '@/domain/timelines';
import type { TlPerson, TlStatus } from '@/domain/timelines';
import { useBoardApi, useWorkspace } from '@/features/timelines/state';
import { useTlToasts } from '../ui/toastContext';
import { plural } from '../ui/toastModel';
import { shiftMessage, shiftRequest } from './boardLogic';
import { ToolPopover } from './ToolPopover';

export interface SelectionBarProps {
  ids: readonly string[];
  canEdit: boolean;
}

function PickList({ children, label }: { children: ReactNode; label: string }) {
  return (
    <ul className="tl-picklist" aria-label={label}>
      {children}
    </ul>
  );
}

function PeopleList({
  people,
  label,
  onPick,
}: {
  people: readonly TlPerson[];
  label: string;
  onPick(id: string | null): void;
}) {
  return (
    <PickList label={label}>
      <li>
        <button type="button" className="tl-picklist__item" onClick={() => onPick(null)}>
          {label === 'Owner' ? 'No owner' : 'No co-owner'}
        </button>
      </li>
      {people.map((p) => (
        <li key={p.id}>
          <button type="button" className="tl-picklist__item" onClick={() => onPick(p.id)}>
            {p.name}
          </button>
        </li>
      ))}
    </PickList>
  );
}

function ShiftForm({ count, onShift }: { count: number; onShift(days: number): void }) {
  const [amount, setAmount] = useState('1');
  const [direction, setDirection] = useState<'later' | 'earlier'>('later');
  const days = shiftRequest(Number(amount), direction);
  return (
    <form
      className="tl-shift"
      onSubmit={(e) => {
        e.preventDefault();
        if (days !== null) onShift(days);
      }}
    >
      <p className="tl-shift__lead">Shift {plural(count, 'row')} by</p>
      <div className="tl-shift__amount">
        <input
          type="number"
          min={1}
          max={365}
          step={1}
          className="ui-field ui-field--sm"
          aria-label="Working days"
          autoComplete="off"
          inputMode="numeric"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <span>working days</span>
      </div>
      <div role="radiogroup" aria-label="Direction" className="tl-shift__dir">
        <label>
          <input
            type="radio"
            name="dir"
            checked={direction === 'later'}
            onChange={() => setDirection('later')}
          />
          Later
        </label>
        <label>
          <input
            type="radio"
            name="dir"
            checked={direction === 'earlier'}
            onChange={() => setDirection('earlier')}
          />
          Earlier
        </label>
      </div>
      <button type="submit" className="ui-btn ui-btn--primary ui-btn--sm" disabled={days === null}>
        Shift dates
      </button>
    </form>
  );
}

function TagForm({ count, onAdd }: { count: number; onAdd(tags: string[]): void }) {
  const [text, setText] = useState('');
  const tags = text
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t !== '');
  return (
    <form
      className="tl-shift"
      onSubmit={(e) => {
        e.preventDefault();
        if (tags.length > 0) onAdd(tags);
      }}
    >
      <p className="tl-shift__lead">Add to {plural(count, 'row')}, keeping their tags</p>
      <input
        type="text"
        className="ui-field ui-field--sm ui-field--block"
        aria-label="Tags, separated by commas"
        placeholder="Tags, separated by commas"
        autoComplete="off"
        spellCheck={false}
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button
        type="submit"
        className="ui-btn ui-btn--primary ui-btn--sm"
        disabled={tags.length === 0}
      >
        Add tag
      </button>
    </form>
  );
}

export function SelectionBar({ ids, canEdit }: SelectionBarProps) {
  const api = useBoardApi();
  const toasts = useTlToasts();
  const peopleMap = useWorkspace((s) => s.people);
  const ref = useRef<HTMLDivElement>(null);
  const people = [...peopleMap.values()]
    .filter((p) => p.active)
    .sort((a, b) => a.name.localeCompare(b.name));

  useLayoutEffect(() => {
    const el = ref.current;
    if (el && typeof el.showPopover === 'function' && !el.matches(':popover-open')) {
      try {
        el.showPopover();
      } catch {
        // Not connected yet; the fixed box still shows.
      }
    }
  }, []);

  const s = () => api.getState();
  const fail = (r: { ok: boolean; reason?: string }) => {
    if (!r.ok && r.reason)
      toasts.push({ key: `bulk:${r.reason}`, tone: 'info', message: r.reason });
  };

  const copy = async () => {
    const r = await s().copy(ids);
    if (r.ok)
      toasts.push({ key: 'copied', tone: 'info', message: `Copied ${plural(ids.length, 'row')}.` });
    else fail(r);
  };

  return (
    <div ref={ref} popover="manual" className="tl-selbar" role="region" aria-label="Selection">
      <span className="tl-selbar__count" aria-live="polite">
        {ids.length} selected
      </span>
      <span className="tl-selbar__seam" aria-hidden="true" />
      <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => void copy()}>
        <CopyIcon />
        Copy
      </button>
      {canEdit ? (
        <>
          <button
            type="button"
            className="ui-btn ui-btn--ghost ui-btn--sm"
            onClick={() =>
              void s()
                .cut(ids)
                .then((r) => fail(r))
            }
          >
            Cut
          </button>
          <button
            type="button"
            className="ui-btn ui-btn--ghost ui-btn--sm"
            onClick={() => {
              const r = s().duplicateRows(ids);
              if (r.ok) {
                toasts.push({
                  key: 'duplicated',
                  tone: 'info',
                  message: `Duplicated ${plural(ids.length, 'row')}.`,
                  action: { label: 'Undo', run: () => s().undo() },
                });
              } else fail(r);
            }}
          >
            Duplicate
          </button>
          <button
            type="button"
            className="ui-btn ui-btn--ghost ui-btn--sm"
            onClick={() => fail(s().deleteRows(ids))}
          >
            <TrashIcon />
            Delete
          </button>
          <span className="tl-selbar__seam" aria-hidden="true" />
          <ToolPopover
            label="Owner"
            trigger="Owner"
            triggerClassName="ui-btn ui-btn--ghost ui-btn--sm"
            placement="above"
            width={240}
          >
            {(close) => (
              <PeopleList
                people={people}
                label="Owner"
                onPick={(id) => {
                  fail(s().bulkSet(ids, { ownerId: id }));
                  close();
                }}
              />
            )}
          </ToolPopover>
          <ToolPopover
            label="Co-owner"
            trigger="Co-owner"
            triggerClassName="ui-btn ui-btn--ghost ui-btn--sm"
            placement="above"
            width={240}
          >
            {(close) => (
              <PeopleList
                people={people}
                label="Co-owner"
                onPick={(id) => {
                  fail(s().bulkSet(ids, { coOwnerId: id }));
                  close();
                }}
              />
            )}
          </ToolPopover>
          <ToolPopover
            label="Status"
            trigger="Status"
            triggerClassName="ui-btn ui-btn--ghost ui-btn--sm"
            placement="above"
            width={200}
          >
            {(close) => (
              <PickList label="Status">
                {TL_STATUSES.map((st: TlStatus) => (
                  <li key={st}>
                    <button
                      type="button"
                      className="tl-picklist__item"
                      onClick={() => {
                        fail(s().bulkSet(ids, { status: st }));
                        close();
                      }}
                    >
                      {TL_STATUS_LABEL[st]}
                    </button>
                  </li>
                ))}
              </PickList>
            )}
          </ToolPopover>
          <ToolPopover
            label="Add tag"
            trigger="Add tag"
            triggerClassName="ui-btn ui-btn--ghost ui-btn--sm"
            placement="above"
            width={260}
          >
            {(close) => (
              <TagForm
                count={ids.length}
                onAdd={(tags) => {
                  const r = s().addTags(ids, tags);
                  close();
                  if (r.ok) {
                    toasts.push({
                      key: 'tagged',
                      tone: 'info',
                      message: `Tagged ${plural(ids.length, 'row')} ${tags.map((t) => `\u201c${t}\u201d`).join(', ')}.`,
                      action: { label: 'Undo', run: () => s().undo() },
                    });
                  } else fail(r);
                }}
              />
            )}
          </ToolPopover>
          <ToolPopover
            label="Shift dates"
            trigger="Shift dates"
            triggerClassName="ui-btn ui-btn--ghost ui-btn--sm"
            placement="above"
            width={260}
          >
            {(close) => (
              <ShiftForm
                count={ids.length}
                onShift={(days) => {
                  const r = s().shiftDates(ids, days);
                  close();
                  if (r.ok) {
                    toasts.push({
                      key: 'shifted',
                      tone: 'info',
                      message: shiftMessage(ids.length, days),
                      action: { label: 'Undo', run: () => s().undo() },
                    });
                  } else fail(r);
                }}
              />
            )}
          </ToolPopover>
        </>
      ) : null}
      <span className="tl-selbar__seam" aria-hidden="true" />
      <button
        type="button"
        className="ui-btn ui-btn--ghost ui-btn--icon tl-iconbtn"
        aria-label="Clear selection"
        title="Clear selection"
        onClick={() => s().clearSelection()}
      >
        <CloseIcon />
      </button>
    </div>
  );
}
