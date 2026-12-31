'use client';

// The board header (design.md §3.3): row 1 is the back link ("← Boards" or
// "← Portfolio", whichever Home tab the plan was opened from), the board name
// (inline rename for writers), the "Switch board" menu, and on the right the SavePill (or "View only")
// and the "⋯" board menu; row 2 is the claim sentence and, for a writer with
// cockpit access and no quotation links, the "Link a quotation" ghost button,
// then the UF Key Contacts (RQ-0018): Functional, Backend and Frontend, each a
// label with an avatar and name, or "Not set". Read-only here; writers change
// them in Board settings.
//
// RENAME IS AN INPUT WITH THE h1's METRICS, so nothing shifts. Enter commits (an
// IME's composing Enter does not: `isComposing` is checked), Esc restores, blur
// commits. The name is trimmed, an empty one is refused with a sentence and a
// duplicate of another board's name gets " (2)".
//
// THE BOARD LIST FOR THE SWITCHER is one GET of the summaries; it also feeds the
// duplicate-name rule. A failure to load it only empties the switcher.
//
// "COLUMNS…" in the board menu opens the board's one Columns menu (BoardPage),
// anchored to the "⋯" trigger, which the Menu has focused again by the time the
// item's onSelect runs, so focus returns there on close. Absent in Gantt-only.
//
// THE ORIGIN TRAVELS. The back link is a plain link, not a `<nav>` (design.md
// §3.1 allows one landmark), and "Switch board" and Activity pass `?from=` on,
// so the way back survives both (homeModel.ts, `boardHref`).
//
// PRINT AND EXPORT PDF ARE ONE ITEM (RQ-0013): both are the browser print of the
// board with its print header (BoardPrintHeader); "Save as PDF" is a destination
// in that dialog. The item names the file through the title (printBoard.ts).

import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button, ChevronIcon, Menu, MoreIcon } from '@/components/ui';
import type { MenuItem } from '@/components/ui';
import type { TlBoardSummary, TlPerson } from '@/domain/timelines';
import { useBoard, useBoardApi, useWorkspace } from '@/features/timelines/state';
import { activityHref, boardHref, homeBackLabel, homeHref } from '../home/homeModel';
import type { HomeOrigin } from '../home/homeModel';
import { useJsonGet } from '../hooks/useJsonGet';
import { Avatar } from '../ui/Avatar';
import { SavePill } from '../ui/SavePill';
import { useTlToasts } from '../ui/toastContext';
import { LinkIcon } from './boardIcons';
import { uniqueBoardName } from './boardLogic';
import { printWithTitle } from './printBoard';
import { printFileName } from './printModel';

export interface BoardHeaderProps {
  boardId: string;
  /** The Home tab the plan was opened from, for the back link. */
  origin: HomeOrigin;
  claim: string;
  /** The UF Key Contacts in role order; a null person is an empty role. */
  contacts: readonly { label: string; person: TlPerson | null }[];
  canEdit: boolean;
  /** Archived or gone: the board cannot be edited whoever the person is. */
  archived: boolean;
  /** The person holds write access (may restore an archived board). */
  isWriter: boolean;
  signedOut: boolean;
  canLinkQuotation: boolean;
  showLinkButton: boolean;
  onRetry(): void;
  onSettings(): void;
  onDuplicate(): void;
  /** Toggles the time machine panel beside the board. */
  onTimeMachine(): void;
  onArchive(): void;
  onRestore(): void;
  onDelete(): void;
  onShortcuts(): void;
  onLinkQuotation(): void;
  /** Open the Columns menu at this anchor; omitted where the view has no columns (Gantt-only). */
  onColumns?(anchor: HTMLElement | { x: number; y: number }): void;
}

/** "← Boards" or "← Portfolio": one click back to the Home tab the plan came from. */
export function BoardBackLink({ origin }: { origin: HomeOrigin }) {
  const label = homeBackLabel(origin);
  return (
    <Link className="tl-boardhead__back" href={homeHref(origin)} aria-label={label.long}>
      <span aria-hidden="true">{'\u2190'}</span>{' '}
      <span className="tl-boardhead__backword">{label.short}</span>
    </Link>
  );
}

export function BoardHeader(p: BoardHeaderProps) {
  const router = useRouter();
  const api = useBoardApi();
  const toasts = useTlToasts();
  const name = useBoard((s) => s.board?.name ?? '');
  const save = useBoard((s) => s.save);
  const timeZone = useWorkspace((s) => s.settings.timezone);
  const boards = useJsonGet<{ boards: TlBoardSummary[] }>('/api/timelines/boards').data?.boards;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const composing = useRef(false);
  const renameInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) {
      renameInput.current?.focus();
      renameInput.current?.select();
    }
  }, [editing]);

  const start = () => {
    if (!p.canEdit) return;
    setDraft(name);
    setEditing(true);
  };

  const commit = () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (trimmed === name) return;
    if (trimmed === '') {
      toasts.push({ key: 'rename-empty', tone: 'info', message: 'Every board needs a name.' });
      return;
    }
    const others = (boards ?? []).filter((b) => b.id !== p.boardId).map((b) => b.name);
    const r = api.getState().updateBoard({ name: uniqueBoardName(trimmed, others) });
    if (!r.ok) toasts.push({ key: 'rename-failed', tone: 'info', message: r.reason });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !composing.current && !e.nativeEvent.isComposing) {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setEditing(false);
    }
  };

  const switcher: MenuItem[] = (boards ?? [])
    .filter((b) => !b.archived || b.id === p.boardId)
    .sort((a, b) => a.position - b.position)
    .map((b) => ({
      kind: 'toggle' as const,
      id: b.id,
      label: `${b.name} \u00b7 ${b.leafCount}`,
      checked: b.id === p.boardId,
      onSelect: () => {
        if (b.id !== p.boardId) router.push(boardHref(b.id, p.origin));
      },
    }));

  const exportTo = (format: 'csv' | 'json' | 'xlsx') => () => {
    window.location.assign(
      `/api/timelines/boards/${encodeURIComponent(p.boardId)}/export?format=${format}`,
    );
  };

  const menu: MenuItem[] = [];
  if (p.canEdit) {
    menu.push(
      { id: 'rename', label: 'Rename', onSelect: start },
      { id: 'duplicate', label: 'Duplicate\u2026', opensDialog: true, onSelect: p.onDuplicate },
      { id: 'settings', label: 'Board settings', opensDialog: true, onSelect: p.onSettings },
    );
    if (p.canLinkQuotation) {
      menu.push({
        id: 'link',
        label: 'Link a quotation',
        opensDialog: true,
        onSelect: p.onLinkQuotation,
      });
    }
    menu.push({ id: 'sep0', kind: 'separator' });
  }
  menu.push({
    id: 'activity',
    label: 'Activity',
    onSelect: () => router.push(activityHref(p.boardId, p.origin)),
  });
  menu.push({
    id: 'time-machine',
    label: 'Time machine',
    onSelect: () => p.onTimeMachine(),
  });
  const onColumns = p.onColumns;
  if (onColumns) {
    menu.push({
      id: 'columns',
      label: 'Columns\u2026',
      onSelect: () => {
        // The Menu refocuses its trigger before onSelect: anchor to it.
        const el = document.activeElement;
        onColumns(el instanceof HTMLElement && el !== document.body ? el : { x: 24, y: 96 });
      },
    });
  }
  menu.push(
    { id: 'csv', label: 'Export CSV', onSelect: exportTo('csv') },
    { id: 'json', label: 'Export JSON', onSelect: exportTo('json') },
    { id: 'xlsx', label: 'Export Excel (weekly Gantt)', onSelect: exportTo('xlsx') },
    {
      id: 'print',
      label: 'Print / Export PDF\u2026',
      onSelect: () => printWithTitle(printFileName(name, new Date(), timeZone)),
    },
    { id: 'keys', label: 'Keyboard shortcuts', opensDialog: true, onSelect: p.onShortcuts },
  );
  if (p.isWriter) {
    menu.push({ id: 'sep1', kind: 'separator' });
    menu.push(
      p.archived
        ? { id: 'restore', label: 'Restore board', onSelect: p.onRestore }
        : { id: 'archive', label: 'Archive board', onSelect: p.onArchive },
      {
        id: 'delete',
        label: 'Delete board\u2026',
        tone: 'danger',
        opensDialog: true,
        onSelect: p.onDelete,
      },
    );
  }

  return (
    <header className="tl-boardhead">
      <div className="tl-boardhead__row">
        <BoardBackLink origin={p.origin} />
        {editing ? (
          <input
            className="tl-boardhead__rename"
            aria-label="Board name"
            name="board-name"
            autoComplete="off"
            spellCheck={false}
            value={draft}
            ref={renameInput}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
            }}
            onBlur={commit}
          />
        ) : (
          // tabIndex -1: focus lands here when a downgrade removes the focused control.
          <h1 className="tl-boardhead__h1" tabIndex={-1}>
            {p.canEdit ? (
              <button
                type="button"
                className="tl-boardhead__name"
                onClick={start}
                title="Rename this board"
              >
                {name}
              </button>
            ) : (
              name
            )}
          </h1>
        )}
        <Menu
          label="Switch board"
          triggerTitle="Switch board"
          triggerIcon={<ChevronIcon dir="down" />}
          align="start"
          items={switcher}
        />
        <span className="tl-boardhead__spacer" />
        <SavePill save={save} signedOut={p.signedOut} readOnly={!p.canEdit} onRetry={p.onRetry} />
        <Menu
          label="Board menu"
          triggerTitle="Board menu"
          triggerIcon={<MoreIcon />}
          align="end"
          items={menu}
        />
      </div>
      <div className="tl-boardhead__meta">
        <p className="tl-boardhead__claim">
          {p.claim}
          {p.showLinkButton ? (
            <>
              <span aria-hidden="true"> · </span>
              <Button
                variant="ghost"
                size="sm"
                className="tl-boardhead__link"
                onClick={p.onLinkQuotation}
              >
                <LinkIcon />
                Link a quotation
              </Button>
            </>
          ) : null}
        </p>
        <dl className="tl-boardhead__contacts" title="UF Key Contacts">
          {p.contacts.map((c) => (
            <div key={c.label} className="tl-boardhead__contact">
              <dt>{c.label}</dt>
              <dd>
                {c.person ? (
                  <>
                    <Avatar person={c.person} size={20} />
                    <span className="tl-boardhead__contact-name">{c.person.name}</span>
                  </>
                ) : (
                  <span className="tl-boardhead__contact-empty">Not set</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </header>
  );
}
