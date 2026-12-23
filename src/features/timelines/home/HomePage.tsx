'use client';

// /timelines: the board list and the portfolio (design.md §3.2).
//
// THE HEADLINE IS THE CLAIM. "54 items are overdue across 9 boards" is the h1; the
// note beneath it counts boards, items and what falls due in two weeks. The tabs
// are a SegSwitch bound to `?view=` with router.replace, so a reload or a shared
// link keeps the tab.
//
// WRITES GO THROUGH useBoardList, which posts and re-reads. Archive says what it
// did with a Restore action in the toast; delete asks first (the board stays in the
// trash for 30 days, copy from §11.7). Reorder is the row menu's Move up and Move
// down.

import { useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button, ConfirmDialog, SearchField, SegSwitch } from '@/components/ui';
import type { TlBoardSummary, TlQuotation } from '@/domain/timelines';
import { useUserPrefs, useWorkspace } from '@/features/timelines/state';
import { useTimelinesAccess } from '../hooks/accessContext';
import { useJsonGet } from '../hooks/useJsonGet';
import { PortfolioView } from '../portfolio/PortfolioView';
import { useTlToasts } from '../ui/toastContext';
import { plural } from '../ui/toastModel';
import { BoardNameDialog } from './BoardNameDialog';
import { BoardTable } from './BoardTable';
import { archivedCount, filterBoards, homeHeadline, movePositions, sortBoards } from './homeModel';
import type { HomeSort, HomeSortKey } from './homeModel';
import { boardHref } from './homeModel';
import { useBoardList } from './useBoardList';
import type { MutationResult } from './useBoardList';

type Dialog =
  | { kind: 'new' }
  | { kind: 'rename'; board: TlBoardSummary }
  | { kind: 'duplicate'; board: TlBoardSummary }
  | { kind: 'delete'; board: TlBoardSummary };

export function HomePage() {
  const router = useRouter();
  const search = useSearchParams();
  const access = useTimelinesAccess();
  const canWrite = access.level === 'write';
  const { prefs } = useUserPrefs(access.sub);
  const toasts = useTlToasts();
  const people = useWorkspace((s) => s.people);
  const list = useBoardList();
  const { status, failure } = list.resource;

  const view = search.get('view') === 'portfolio' ? 'portfolio' : 'list';
  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [sort, setSort] = useState<HomeSort | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [scope, setScope] = useState<'groups' | 'items'>('items');

  // Quotation names exist only for cockpit writers: the picker endpoint is theirs.
  const quotations = useJsonGet<TlQuotation[]>(
    access.cockpit && canWrite ? '/api/timelines/quotations?q=' : null,
  );
  const quotationNames = useMemo(
    () => (quotations.data ? new Map(quotations.data.map((q) => [q.id, q.name])) : null),
    [quotations.data],
  );

  const leadName = (id: string | null): string => (id ? (people.get(id)?.name ?? '') : '');
  const headline = homeHeadline(list.boards);
  const shared = useMemo(() => sortBoards(list.boards, null, () => ''), [list.boards]);
  const shown = useMemo(
    () => sortBoards(filterBoards(list.boards, { query, showArchived }), sort, leadName),
    // leadName closes over `people`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [list.boards, query, showArchived, sort, people],
  );
  const archived = archivedCount(list.boards);
  const reorderOff =
    sort !== null
      ? 'Turn off sorting to move boards.'
      : query.trim() !== ''
        ? 'Clear the search to move boards.'
        : null;

  const setView = (next: string) => {
    router.replace(next === 'portfolio' ? '/timelines?view=portfolio' : '/timelines', {
      scroll: false,
    });
  };

  const fail = (r: MutationResult<unknown>): boolean => {
    if (r.ok) return false;
    toasts.push({ key: `home:${r.message}`, tone: 'error', message: r.message });
    return true;
  };

  const closeDialog = () => {
    setDialog(null);
    setDialogError(null);
    setBusy(false);
  };

  const onSort = (key: HomeSortKey) =>
    setSort((s) =>
      s?.key !== key
        ? { key, direction: 'asc' }
        : s.direction === 'asc'
          ? { key, direction: 'desc' }
          : null,
    );

  const submitName = async (name: string) => {
    if (!dialog || dialog.kind === 'delete') return;
    setBusy(true);
    setDialogError(null);
    if (dialog.kind === 'rename') {
      const r = await list.rename(dialog.board, name);
      if (r.ok) return closeDialog();
      setBusy(false);
      return setDialogError(r.message);
    }
    const from =
      dialog.kind === 'duplicate'
        ? { boardId: dialog.board.id, withRows: scope === 'items' }
        : undefined;
    const r = await list.create(name, from);
    if (!r.ok) {
      setBusy(false);
      return setDialogError(r.message);
    }
    closeDialog();
    if (dialog.kind === 'duplicate') {
      toasts.push({
        key: 'home:duplicated',
        tone: 'success',
        message: `Duplicated \u201c${dialog.board.name}\u201d.`,
      });
    } else {
      router.push(boardHref(r.value.id, view));
    }
  };

  const archive = async (b: TlBoardSummary) => {
    const r = await list.archive(b);
    if (fail(r)) return;
    toasts.push({
      key: 'home:archived',
      tone: 'info',
      message: `Archived \u201c${b.name}\u201d.`,
      action: {
        label: 'Restore',
        run: () => {
          void list.restore(b).then(fail);
        },
      },
    });
  };

  const restore = async (b: TlBoardSummary) => {
    fail(await list.restore(b));
  };

  const move = async (b: TlBoardSummary, dir: 'up' | 'down') => {
    for (const u of movePositions(shared, b.id, dir)) {
      if (fail(await list.setPosition(u.boardId, u.rev, u.from, u.to))) return;
    }
  };

  const confirmDelete = async () => {
    if (dialog?.kind !== 'delete') return;
    const b = dialog.board;
    closeDialog();
    if (fail(await list.remove(b))) return;
    toasts.push({ key: 'home:deleted', tone: 'info', message: `Deleted \u201c${b.name}\u201d.` });
  };

  const state =
    status === 'error' && list.boards.length === 0
      ? 'error'
      : status === 'loading' || status === 'idle'
        ? 'loading'
        : 'ready';
  const loadedLabel =
    state === 'loading'
      ? 'Loading boards'
      : state === 'ready'
        ? `${plural(list.boards.length, 'board')} loaded`
        : '';

  return (
    <div className="tl-home">
      <header className="tl-home__head">
        <h1 className="tl-home__h1">{state === 'ready' ? headline.title : 'Boards'}</h1>
        {state === 'ready' && headline.note ? (
          <p className="tl-home__note">{headline.note}</p>
        ) : null}
      </header>

      <div className="tl-home__tools">
        <SegSwitch
          label="Boards view"
          options={[
            { value: 'list', label: 'List' },
            { value: 'portfolio', label: 'Portfolio' },
          ]}
          value={view}
          onChange={setView}
          panelId="tl-home-panel"
        />
        {view === 'list' ? (
          <>
            <div className="tl-home__search">
              <SearchField
                aria-label="Find a board"
                placeholder="Find a board…"
                autoComplete="off"
                spellCheck={false}
                size="sm"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <label className="tl-home__archived">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
              />
              Show archived ({archived})
            </label>
            {canWrite ? (
              <Button className="tl-home__new" onClick={() => setDialog({ kind: 'new' })}>
                New project plan
              </Button>
            ) : null}
          </>
        ) : null}
      </div>

      <div id="tl-home-panel" role="tabpanel">
        {view === 'portfolio' ? (
          <PortfolioView />
        ) : (
          <>
            <p className="tl-sr" role="status">
              {loadedLabel}
            </p>
            <BoardTable
              state={state}
              errorMessage={failure?.message}
              onRetry={list.resource.reload}
              boards={shown}
              orderIds={shared.map((b) => b.id)}
              people={people}
              dateFormat={prefs.dateFormat}
              canWrite={canWrite}
              showQuotations={access.cockpit}
              quotationNames={quotationNames}
              sort={sort}
              reorderOff={reorderOff}
              query={query}
              onSort={onSort}
              onClearQuery={() => setQuery('')}
              onNew={() => setDialog({ kind: 'new' })}
              onOpen={(b) => router.push(boardHref(b.id, view))}
              onExport={(b) => {
                window.location.assign(
                  `/api/timelines/boards/${encodeURIComponent(b.id)}/export?format=csv`,
                );
              }}
              onRename={(b) => setDialog({ kind: 'rename', board: b })}
              onDuplicate={(b) => {
                setScope('items');
                setDialog({ kind: 'duplicate', board: b });
              }}
              onMove={(b, dir) => void move(b, dir)}
              onArchive={(b) => void archive(b)}
              onRestore={(b) => void restore(b)}
              onDelete={(b) => setDialog({ kind: 'delete', board: b })}
            />
          </>
        )}
      </div>

      {dialog?.kind === 'new' ? (
        <BoardNameDialog
          title="New project plan"
          initial=""
          submitLabel="Create project plan"
          busy={busy}
          error={dialogError}
          onSubmit={(n) => void submitName(n)}
          onClose={closeDialog}
        />
      ) : null}
      {dialog?.kind === 'rename' ? (
        <BoardNameDialog
          title="Rename board"
          initial={dialog.board.name}
          submitLabel="Rename"
          busy={busy}
          error={dialogError}
          onSubmit={(n) => void submitName(n)}
          onClose={closeDialog}
        />
      ) : null}
      {dialog?.kind === 'duplicate' ? (
        <BoardNameDialog
          title={`Duplicate \u201c${dialog.board.name}\u201d`}
          initial={`${dialog.board.name} (copy)`}
          submitLabel="Duplicate board"
          busy={busy}
          error={dialogError}
          onSubmit={(n) => void submitName(n)}
          onClose={closeDialog}
        >
          <fieldset className="tl-form__group">
            <legend className="tl-form__legend">Copy</legend>
            <label className="tl-form__radio">
              <input
                type="radio"
                name="scope"
                checked={scope === 'groups'}
                onChange={() => setScope('groups')}
              />
              Groups only
            </label>
            <label className="tl-form__radio">
              <input
                type="radio"
                name="scope"
                checked={scope === 'items'}
                onChange={() => setScope('items')}
              />
              Groups and items
            </label>
            <p className="tl-form__help">
              New ids, internal dependencies remapped, no baselines or ADO ids.
            </p>
          </fieldset>
        </BoardNameDialog>
      ) : null}
      <ConfirmDialog
        open={dialog?.kind === 'delete'}
        danger
        title={dialog?.kind === 'delete' ? `Delete \u201c${dialog.board.name}\u201d?` : ''}
        message={
          dialog?.kind === 'delete'
            ? `It holds ${plural(dialog.board.leafCount, 'row')}. Deleted boards stay in the trash for 30 days, then they are gone for good.`
            : ''
        }
        confirmLabel="Delete board"
        cancelLabel="Keep board"
        onConfirm={() => void confirmDelete()}
        onCancel={closeDialog}
      />
    </div>
  );
}
