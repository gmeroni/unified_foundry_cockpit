'use client';

// /timelines/[boardId]: the board frame (design.md §3.3). It owns what the two
// panes share and nothing they own: the board store (via BoardProvider), the view
// preferences, the row model (built ONCE and passed to both panes so their rows
// align by construction), the one 2D scroller, the splitter, the header, toolbar,
// selection bar, item drawer, shortcuts, the board-level banners and the print
// header (BoardPrintHeader, RQ-0013: shown only on paper, describing these prefs).
//
// THE PANES ARE A FLEX ROW, NOT A GRID (RQ-0011). A sticky grid item is held inside
// its own grid area, and the table's column was exactly the table's width, so the
// sticky table pane had no room to stick: the board's sideways scroll slid it left
// while its sticky ID and Name cells stayed put and the other columns ran under them.
// In a flex row the whole row is the sticky containing block and the pane pins. The
// scroller carries `data-layout` because its horizontal overflow depends on it: Split
// and Gantt hide the native bar on fine pointers and each pane has its own (timelines.css,
// GanttHScroll.tsx).
//
// THE STORE POLLS ITSELF. BoardProvider mounts `useBoardSync`; this frame does not
// call it again (two pollers would double every request).
//
// PREFS ARE READ ONCE FROM THE URL. `useViewPrefs` takes the page's search params
// to let a shared link's filter win over the stored one. Passing the live params
// would rebuild the prefs cell whenever this frame rewrites the URL, and a character
// typed in the meantime would be replaced by the older URL's value; so the initial
// params are captured once, and the URL is a one-way mirror afterwards (debounced,
// `router.replace`, never `push`).
//
// VIEW IS THE URL'S WHEN IT HAS ONE (`?view=`), else the stored preference.
//
// `?from=portfolio` IS THE WAY BACK, read on every render (homeModel.ts): the
// header's back link, the missing and failed states, the deleted banner and the
// post-delete redirect all return to that Home tab. The filter mirror keeps any
// param it does not own, so a filter rewrite never drops it.
//
// THE COLUMNS MENU IS MOUNTED HERE, ONCE (RQ-0007). The toolbar's Columns button,
// the board "⋯" menu's "Columns…" and the table header's corner icon all open the
// same menu, so it is reachable without scrolling the split pane sideways. A
// choice is a personal view, sent nowhere: it is saved to this board's prefs and,
// as the person's last choice, to UserPrefs for boards they have not set up yet.
// Gantt-only shows Name alone, so neither entry point shows there.
//
// EDIT RIGHTS ARE DERIVED, LIVE. `canEdit` is the store's access level AND the board
// being neither archived nor deleted nor gone, so a permission downgrade or someone
// else's archive removes every edit affordance at once with no state to clear.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { Banner, Button, ConfirmDialog } from '@/components/ui';
import { announce } from '@/lib/announce';
import {
  BoardProvider,
  filterToSearchParams,
  useBoard,
  useBoardApi,
  useTimelinesEvents,
  useUserPrefs,
  useViewPrefs,
  useWorkspace,
} from '@/features/timelines/state';
import { COLUMNS_VERSION } from '@/features/timelines/state';
import type { ViewMode, ViewPrefs } from '@/features/timelines/state';
import { TL_KEY_CONTACT_ROLES } from '@/domain/timelines';
import type { TlQuotation } from '@/domain/timelines';
import { plural } from '../ui/toastModel';
import { CommercialStrip } from '../commercial/CommercialStrip';
import { GanttPane } from '../gantt/GanttPane';
import type { GanttApi } from '../gantt/ganttApi';
import { useTimelinesAccess } from '../hooks/accessContext';
import { useBoardShortcuts } from '../hooks/useBoardShortcuts';
import { useElementWidth } from '../hooks/useElementWidth';
import { useJsonGet } from '../hooks/useJsonGet';
import { useViewportWidth } from '../hooks/useViewportWidth';
import { ItemDrawer } from '../panel/ItemDrawer';
import { refocusAfterDowngrade } from './downgradeFocus';
import { linkRowHover } from './rowHover';
import { useColumnsMenu } from '../table/useColumnsMenu';
import { TablePane } from '../table/TablePane';
import { ShortcutsDialog } from '../ui/ShortcutsDialog';
import { Splitter } from '../ui/Splitter';
import {
  SPLIT_FLOOR,
  effectiveSplit,
  panelSplit,
  splitBasis,
  splitCeiling,
  splitDefault,
} from '../ui/splitterModel';
import { TimeMachinePanel, type TimeMachinePanelHandle } from '../time-machine/TimeMachinePanel';
import { canExpand, isPanelOpen, panelQuery } from '../time-machine/panelModel';
import { useTlToasts } from '../ui/toastContext';
import { homeBackLabel, homeHref, parseHomeOrigin } from '../home/homeModel';
import { BoardDuplicateDialog } from './BoardDuplicateDialog';
import { BoardHeader } from './BoardHeader';
import { BoardPrintHeader } from './BoardPrintHeader';
import { BoardLoadError, BoardMissing, BoardSkeleton } from './BoardStates';
import { BoardSettingsDialog } from './BoardSettingsDialog';
import { BoardToolbar } from './BoardToolbar';
import type { ToolbarHandle } from './BoardToolbar';
import { newItemTarget } from './boardLogic';
import { boardClaim } from './claim';
import { toggleAllGroups } from './levels';
import { QuotationDialog } from './QuotationDialog';
import { SelectionBar } from './SelectionBar';
import { FindBar } from './FindBar';
import { FindContext, NO_FIND } from './findContext';
import { useFind } from './useFind';
import { useRowModel } from './useRowModel';
import { useRowWindow } from './useRowWindow';

type Dialog = 'settings' | 'duplicate' | 'delete' | 'quotation' | 'shortcuts' | null;

function validView(v: string | null): ViewMode | null {
  return v === 'split' || v === 'table' || v === 'gantt' ? v : null;
}

export function BoardFrame({ boardId }: { boardId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const origin = parseHomeOrigin(search);
  const ctxAccess = useTimelinesAccess();
  const api = useBoardApi();
  const toasts = useTlToasts();

  const status = useBoard((s) => s.status);
  const failure = useBoard((s) => s.failure);
  const board = useBoard((s) => s.board);
  const storeAccess = useBoard((s) => s.access);
  const tree = useBoard((s) => s.tree);
  const derived = useBoard((s) => s.derived);
  const today = useBoard((s) => s.today);
  const links = useBoard((s) => s.links);
  const baselines = useBoard((s) => s.baselines);
  const selection = useBoard((s) => s.selection);
  const people = useWorkspace((s) => s.people);
  const timeZone = useWorkspace((s) => s.settings.timezone);

  const access = status === 'ready' ? storeAccess : ctxAccess;
  const isWriter = access.level === 'write';
  const [goneEvent, setGoneEvent] = useState<{ archived: boolean } | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const archived =
    board?.archivedAt != null && board.deletedAt == null && !(goneEvent && !goneEvent.archived);
  const deleted = board?.deletedAt != null || (goneEvent !== null && !goneEvent.archived);
  const canEdit = isWriter && status === 'ready' && !archived && !deleted && goneEvent === null;
  const canLinkQuotation = canEdit && access.cockpit;

  const [initialParams] = useState(() => new URLSearchParams(search.toString()));
  const { prefs, update } = useViewPrefs(access.sub, boardId, { urlParams: initialParams });
  const { prefs: userPrefs, update: updateUserPrefs } = useUserPrefs(access.sub);
  const dateFormat = userPrefs.dateFormat;

  const urlView = validView(search.get('view'));
  const view: ViewMode = urlView ?? prefs.view;

  const urlTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (urlTimer.current !== null) window.clearTimeout(urlTimer.current);
    },
    [],
  );
  const replaceUrl = useCallback(
    (mutate: (p: URLSearchParams) => URLSearchParams) => {
      const next = mutate(new URLSearchParams(window.location.search)).toString();
      router.replace(next === '' ? pathname : `${pathname}?${next}`, { scroll: false });
    },
    [router, pathname],
  );
  const setPrefs = useCallback(
    (patch: Partial<ViewPrefs>) => {
      update(patch);
      if (patch.filter !== undefined) {
        const filter = patch.filter;
        if (urlTimer.current !== null) window.clearTimeout(urlTimer.current);
        urlTimer.current = window.setTimeout(() => {
          replaceUrl((p) => filterToSearchParams(filter, p));
        }, 400);
      }
    },
    [update, replaceUrl],
  );
  const onViewChange = useCallback(
    (next: ViewMode) => {
      update({ view: next });
      replaceUrl((p) => {
        p.set('view', next);
        return p;
      });
    },
    [update, replaceUrl],
  );

  const model = useRowModel(prefs, canEdit);

  const columnLayout = useMemo(
    () => ({ hidden: prefs.hiddenColumns, order: prefs.columnOrder }),
    [prefs.hiddenColumns, prefs.columnOrder],
  );
  const columns = useColumnsMenu({
    layout: columnLayout,
    columnWidths: prefs.columnWidths,
    cockpit: access.cockpit,
    onChange: ({ hidden, order }) => {
      update({ hiddenColumns: hidden, columnOrder: order });
      updateUserPrefs({ lastColumns: { hidden, order, version: COLUMNS_VERSION } });
    },
    onResetWidths: () => update({ columnWidths: {} }),
  });

  // -- events ---------------------------------------------------------------
  useTimelinesEvents((e) => {
    if (e.kind === 'board-gone') setGoneEvent({ archived: e.archived });
    else if (e.kind === 'signed-out') setSignedOut(true);
    else if (e.kind === 'saved') setSignedOut(false);
  });
  useEffect(() => {
    toasts.setRetry(() => void api.getState().reload());
    return () => toasts.setRetry(null);
  }, [toasts, api]);

  // -- page title and announcements ------------------------------------------
  useEffect(() => {
    if (board) document.title = `${board.name} \u00b7 Project Planning \u00b7 Unified Foundry`;
  }, [board]);
  useEffect(() => {
    if (status === 'ready') announce('Board loaded');
  }, [status]);

  // -- store follows prefs ----------------------------------------------------
  useEffect(() => {
    if (status === 'ready') api.getState().setShowCritical(prefs.showCritical);
  }, [status, prefs.showCritical, api]);
  useEffect(() => {
    if (status !== 'ready') return;
    const id = prefs.baselineId;
    if (id !== null && !baselines.some((b) => b.id === id)) {
      update({ baselineId: null });
      void api.getState().showBaseline(null);
    } else {
      void api.getState().showBaseline(id);
    }
  }, [status, prefs.baselineId, baselines, api, update]);

  // Filter results are announced when the filter or the board changes.
  const shownRows = useMemo(() => model.entries.filter((e) => e.kind === 'row').length, [model]);
  const totalRows = tree.order.length;
  useEffect(() => {
    if (status === 'ready' && model.filterActive)
      announce(`${shownRows} of ${totalRows} rows shown.`);
  }, [status, model.filterActive, shownRows, totalRows]);

  // -- layout -----------------------------------------------------------------
  const viewportWidth = useViewportWidth();
  const scroller = useRef<HTMLDivElement>(null);
  const [scrollerEl, setScrollerEl] = useState<HTMLDivElement | null>(null);
  const [measureScroller, scrollerWidth] = useElementWidth<HTMLDivElement>(1200);
  const scrollerRef = useCallback(
    (el: HTMLDivElement | null) => {
      scroller.current = el;
      setScrollerEl(el);
      measureScroller(el);
    },
    [measureScroller],
  );
  // Row hover lights the row in both panes (delegated; rowHover.ts).
  // The scroller mounts after the loading state, so this keys on the element.
  useEffect(() => (scrollerEl ? linkRowHover(scrollerEl) : undefined), [scrollerEl]);
  // A downgrade removes edit controls at once; one of them may have had focus.
  const wasEditing = useRef(canEdit);
  useEffect(() => {
    const was = wasEditing.current;
    wasEditing.current = canEdit;
    if (was && !canEdit && scroller.current) {
      refocusAfterDowngrade(scroller.current, api.getState().focusedId);
    }
  }, [canEdit, api]);
  // Large boards render only the entries near the viewport (rowWindow.ts says why).
  const dragging = useBoard((s) => s.dragging);
  const rowWindow = useRowWindow(scrollerEl, model, dragging);
  const apiRef = useRef<GanttApi | null>(null);

  // In-app find: searches every row (not the DOM), so the row window and collapsed
  // groups do not hide matches from it (findModel.ts).
  const workingDays = board?.workingDays ?? 31;
  const rowsInput = useMemo(
    () => ({
      tree,
      derived,
      people,
      today,
      workingDays,
      filter: prefs.filter,
      collapsed: new Set<string>(),
      sort: prefs.sort,
      canEdit,
    }),
    [tree, derived, people, today, workingDays, prefs.filter, prefs.sort, canEdit],
  );
  const find = useFind({
    rowsInput,
    people,
    tree,
    collapsed: prefs.collapsed,
    setCollapsed: (collapsed) => setPrefs({ collapsed }),
    model,
    scroller: scrollerEl,
  });
  const findMarks = useMemo(
    () => (find.open ? { needle: find.query.trim(), currentId: find.currentId } : NO_FIND),
    [find.open, find.query, find.currentId],
  );
  const toolbarRef = useRef<ToolbarHandle>(null);

  // The time machine panel sits beside the scroller. While it is open the split rules read
  // the board's own width, and the table pane yields (a dragged width comes back on close).
  const panelOpen = isPanelOpen(search);
  const [measureBody, bodyWidth] = useElementWidth<HTMLDivElement>(1200);
  const panelRef = useRef<TimeMachinePanelHandle>(null);
  const expandable = canExpand(bodyWidth);
  const panelExpanded = userPrefs.timeMachineExpanded && expandable;
  const basis = splitBasis(viewportWidth, scrollerWidth, panelOpen);
  const ceiling = panelOpen ? splitDefault(basis) : splitCeiling(viewportWidth);
  const split = panelOpen
    ? panelSplit(prefs.splitWidth, basis)
    : effectiveSplit(prefs.splitWidth, viewportWidth);
  const unset = prefs.splitWidth === null;
  const tableWidth =
    view === 'gantt'
      ? Math.min(Math.max(unset ? 280 : split, 200), ceiling)
      : view === 'table'
        ? Math.max(split, scrollerWidth)
        : split;
  const splitMin = view === 'gantt' ? 200 : SPLIT_FLOOR;
  const splitReset = view === 'gantt' ? 280 : splitDefault(basis);
  const preview = useBoard((s) => s.preview);
  const toggleTimeMachine = () =>
    replaceUrl((p) => new URLSearchParams(panelQuery(p, !isPanelOpen(p))));

  // -- dialogs and drawer -------------------------------------------------------
  const [dialog, setDialog] = useState<Dialog>(null);
  const [openRow, setOpenRow] = useState<string | null>(null);
  // No toast behind the modal drawer (design.md §6.1): they queue until it closes.
  const drawerOpen = openRow !== null;
  useEffect(() => {
    toasts.setHeld(drawerOpen);
    return () => toasts.setHeld(false);
  }, [toasts, drawerOpen]);

  const quotes = useJsonGet<TlQuotation[]>(
    access.cockpit && isWriter ? '/api/timelines/quotations?q=' : null,
  );
  const linkNames = useMemo(
    () => (quotes.data ? new Map(quotes.data.map((q) => [q.id, q.name])) : null),
    [quotes.data],
  );
  const linkIds = useMemo(() => links.map((l) => l.projectId), [links]);

  // -- commands ----------------------------------------------------------------
  const addItem = () => {
    const s = api.getState();
    const target = newItemTarget(s.tree, s.focusedId);
    const id = s.addRow({ parentId: target.parentId, level: target.level });
    if (id) s.focus(id);
  };

  const unlink = (projectId: string) => {
    const r = api.getState().unlinkQuotation(projectId);
    if (!r.ok) return toasts.push({ key: 'unlink-failed', tone: 'info', message: r.reason });
    toasts.push({
      key: 'unlinked',
      tone: 'info',
      message: `Unlinked ${linkNames?.get(projectId) ?? 'the quotation'}.`,
      action: { label: 'Undo', run: () => api.getState().undo() },
    });
  };

  const selectedIds = useMemo(() => [...selection], [selection]);
  const copyShortcut = async () => {
    const r = await api.getState().copy(selectedIds);
    if (r.ok)
      toasts.push({
        key: 'copied',
        tone: 'info',
        message: `Copied ${plural(selectedIds.length, 'row')}.`,
      });
  };

  useBoardShortcuts(
    {
      undo: () => api.getState().undo(),
      redo: () => api.getState().redo(),
      copy: () => void copyShortcut(),
      cut: () => void api.getState().cut(selectedIds),
      paste: () => void api.getState().paste(api.getState().focusedId),
      duplicate: () => {
        const r = api.getState().duplicateRows(selectedIds);
        if (r.ok) {
          toasts.push({
            key: 'duplicated',
            tone: 'info',
            message: `Duplicated ${plural(selectedIds.length, 'row')}.`,
            action: { label: 'Undo', run: () => api.getState().undo() },
          });
        }
      },
      delete: () => void api.getState().deleteRows(selectedIds),
      'collapse-all': () => setPrefs({ collapsed: toggleAllGroups(tree, prefs.collapsed) }),
      'gantt-only': () => onViewChange(view === 'gantt' ? 'split' : 'gantt'),
      search: () => toolbarRef.current?.focusSearch(),
      find: find.show,
      help: () => setDialog('shortcuts'),
    },
    { hasSelection: selection.size > 0, canEdit },
  );

  // -- non-ready states ---------------------------------------------------------
  if (status === 'loading') return <BoardSkeleton />;
  if (status === 'missing') return <BoardMissing origin={origin} />;
  if (status === 'error' || board === null) {
    return (
      <BoardLoadError
        failure={failure}
        boardName={board?.name ?? null}
        origin={origin}
        onRetry={() => void api.getState().load()}
      />
    );
  }

  const claim = boardClaim({ tree, derived, today, dateFormat });
  const contacts = TL_KEY_CONTACT_ROLES.map(({ field, label }) => {
    const id = board[field];
    return { label, person: id === null ? null : (people.get(id) ?? null) };
  });
  const showStrip = access.cockpit && links.length > 0;
  const showLinkButton = canLinkQuotation && links.length === 0;
  const goneBySomeoneElse = goneEvent !== null;

  return (
    <div className="tl-board">
      <BoardPrintHeader
        boardName={board.name}
        prefs={prefs}
        view={view}
        tree={tree}
        people={people}
        cockpit={access.cockpit}
        dateFormat={dateFormat}
        timeZone={timeZone}
      />
      <BoardHeader
        boardId={boardId}
        origin={origin}
        claim={claim}
        contacts={contacts}
        canEdit={canEdit}
        archived={archived || deleted}
        isWriter={isWriter}
        signedOut={signedOut}
        canLinkQuotation={canLinkQuotation}
        showLinkButton={showLinkButton}
        onRetry={() => void api.getState().reload()}
        onSettings={() => setDialog('settings')}
        onDuplicate={() => setDialog('duplicate')}
        onTimeMachine={toggleTimeMachine}
        onArchive={() => {
          const r = api.getState().archiveBoard();
          if (r.ok) {
            toasts.push({
              key: 'archived',
              tone: 'info',
              message: `Archived \u201c${board.name}\u201d.`,
              action: { label: 'Restore', run: () => void api.getState().restoreBoard() },
            });
          } else toasts.push({ key: 'archive-failed', tone: 'info', message: r.reason });
        }}
        onRestore={() => void api.getState().restoreBoard()}
        onDelete={() => setDialog('delete')}
        onShortcuts={() => setDialog('shortcuts')}
        onLinkQuotation={() => setDialog('quotation')}
        onColumns={view === 'gantt' ? undefined : columns.open}
      />

      {deleted ? (
        <Banner
          type="critical"
          title="This board was deleted by someone else."
          detail="It stays in the trash for 30 days; your saved changes are in it."
          action={
            <Button size="sm" variant="secondary" onClick={() => router.push(homeHref(origin))}>
              {homeBackLabel(origin).long}
            </Button>
          }
        />
      ) : archived ? (
        <Banner
          type="caution"
          title={
            goneBySomeoneElse
              ? 'This board was archived by someone else.'
              : 'This board is archived.'
          }
          detail="It is read-only until it is restored."
          action={
            isWriter ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void api.getState().restoreBoard()}
              >
                Restore board
              </Button>
            ) : undefined
          }
        />
      ) : null}

      {showStrip ? <CommercialStrip boardId={boardId} canLink={canLinkQuotation} /> : null}

      <BoardToolbar
        handleRef={toolbarRef}
        prefs={prefs}
        view={view}
        setPrefs={setPrefs}
        onViewChange={onViewChange}
        canEdit={canEdit}
        tree={tree}
        today={today}
        dateFormat={dateFormat}
        workingDays={board.workingDays}
        apiRef={apiRef}
        baselines={baselines}
        onNewItem={addItem}
        onColumns={columns.open}
        columnsMenuOpen={columns.isOpen}
        onShowShortcuts={() => setDialog('shortcuts')}
        timeMachine={{
          open: panelOpen,
          onToggle: toggleTimeMachine,
          preview:
            preview === null
              ? null
              : { when: preview.when, onClear: () => panelRef.current?.clearPick() },
        }}
        onBaselineSaved={(name, id) =>
          toasts.push({
            key: 'baseline-saved',
            tone: 'success',
            message: `Saved baseline \u201c${name}\u201d.`,
            action: id
              ? {
                  label: 'Show',
                  run: () => {
                    setPrefs({ baselineId: id });
                  },
                }
              : undefined,
          })
        }
      />

      {find.open ? <FindBar find={find} /> : null}

      <FindContext.Provider value={findMarks}>
        <div className="tl-board__body" ref={measureBody} data-panel={panelOpen ? '' : undefined}>
          <div className="tl-board__scroller" ref={scrollerRef} data-layout={view}>
            <div
              className="tl-board__panes"
              data-layout={view}
              style={{ '--tl-split-w': `${tableWidth}px` } as CSSProperties}
            >
              <TablePane
                model={model}
                rowWindow={rowWindow}
                prefs={prefs}
                setPrefs={setPrefs}
                layout={view}
                width={tableWidth}
                canEdit={canEdit}
                boardName={board.name}
                onOpenItem={setOpenRow}
                onOpenColumns={columns.open}
                columnsMenuOpen={columns.isOpen}
              />
              {view !== 'table' ? (
                <>
                  <Splitter
                    value={tableWidth}
                    min={splitMin}
                    max={ceiling}
                    fallback={splitReset}
                    onChange={(w) => setPrefs({ splitWidth: w })}
                  />
                  <GanttPane
                    model={model}
                    rowWindow={rowWindow}
                    prefs={prefs}
                    setPrefs={setPrefs}
                    canEdit={canEdit}
                    scroller={scroller}
                    tableWidth={tableWidth}
                    viewWidth={scrollerWidth}
                    onOpenItem={setOpenRow}
                    apiRef={apiRef}
                  />
                </>
              ) : null}
            </div>
          </div>
          {panelOpen ? (
            <TimeMachinePanel
              boardId={boardId}
              view={view}
              expanded={panelExpanded}
              canExpand={expandable}
              onExpandedChange={(timeMachineExpanded) => updateUserPrefs({ timeMachineExpanded })}
              onClose={toggleTimeMachine}
              handleRef={panelRef}
            />
          ) : null}
        </div>
      </FindContext.Provider>

      {columns.menu}

      {/* The bar belongs to the board, which is inert under the modal drawer. */}
      {selection.size > 0 && !drawerOpen ? (
        <SelectionBar ids={selectedIds} canEdit={canEdit} />
      ) : null}

      <ItemDrawer rowId={openRow} onClose={() => setOpenRow(null)} canEdit={canEdit} />

      <ShortcutsDialog open={dialog === 'shortcuts'} onClose={() => setDialog(null)} />
      {dialog === 'settings' ? (
        <BoardSettingsDialog
          board={board}
          canLinkQuotation={canLinkQuotation}
          linkNames={linkNames}
          linkIds={linkIds}
          onUnlink={unlink}
          onLinkQuotation={() => setDialog('quotation')}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === 'quotation' ? (
        <QuotationDialog linkedIds={linkIds} onClose={() => setDialog(null)} />
      ) : null}
      {dialog === 'duplicate' ? (
        <BoardDuplicateDialog boardId={boardId} name={board.name} onClose={() => setDialog(null)} />
      ) : null}
      <ConfirmDialog
        open={dialog === 'delete'}
        danger
        title={`Delete \u201c${board.name}\u201d?`}
        message={`It holds ${plural(tree.order.length, 'row')}. Deleted boards stay in the trash for 30 days, then they are gone for good.`}
        confirmLabel="Delete board"
        cancelLabel="Keep board"
        onCancel={() => setDialog(null)}
        onConfirm={() => {
          setDialog(null);
          const r = api.getState().deleteBoard();
          if (r.ok) router.push(homeHref(origin));
          else toasts.push({ key: 'delete-failed', tone: 'info', message: r.reason });
        }}
      />
    </div>
  );
}

export function BoardPage({ boardId }: { boardId: string }) {
  return (
    <BoardProvider key={boardId} boardId={boardId}>
      <BoardFrame boardId={boardId} />
    </BoardProvider>
  );
}
