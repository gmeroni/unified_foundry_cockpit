'use client';

/**
 * The table pane of a board: a `treegrid` over the shared row model.
 *
 * ONE BOX PER ENTRY. The pane renders exactly `model.entries[i]` at exactly
 * `entry.height`, under a sticky 56px header, so it lines up row for row with the
 * Gantt pane (design.md section 3.3). In the split and Gantt layouts the pane is
 * itself sticky at the left of the board's scroller with an opaque ground; in the
 * Table layout the gutter, ID and Name cells are sticky inside the scroller.
 *
 * ROWS ARE FLEX, NOT GRID (the "header/ID/Name drift" fix). A `position: sticky`
 * grid item is constrained to its own grid AREA, which for a one-row grid is the
 * cell itself, so `left: <offset>` on the gutter, ID and Name cells had nowhere to
 * travel and they scrolled away with everything else. A flex row's containing
 * block is the whole row, so the same offsets now pin. Each column's width comes
 * from a `--tl-w-<key>` custom property set here (live while a resize drags), and
 * `--tl-left-name` is built from the same ID width, so the offsets cannot disagree
 * with the cells.
 *
 * SPLIT SCROLLS SIDEWAYS WITHOUT A SCROLLER. The pane must stay `overflow-x: clip`:
 * a nested overflow-x:auto scroller would capture the sticky top of the header and
 * break the shared vertical scroll. So the non-frozen cells (header and body)
 * translate by `--tl-tx`, and the input is a PROXY scrollbar: a thin native
 * overflow-x:auto element pinned at the bottom of the pane whose spacer is as wide
 * as those columns. Its (passive, rAF-throttled) scroll event sets --tl-tx. A
 * non-passive wheel listener on the pane moves the proxy for sideways wheel or
 * Shift+wheel only, and focus entering an off-screen cell moves it to reveal the
 * cell. The proxy is aria-hidden and out of the tab order: keyboard users move by
 * cells.
 *
 * FOCUS IS THE SOURCE OF TRUTH FOR "ACTIVE". The grid keeps one roving stop
 * (tabindex 0). Moving with the keyboard focuses the target element; the pane's
 * focus handler records it (and tells the store, so the Gantt's roving bar
 * follows). Clicking a cell reaches the same path. A store `focusedId` set from
 * elsewhere moves the stop without taking DOM focus.
 *
 * EDITS GO THROUGH COMMANDS. A cell commit calls `updateField`; a refusal is
 * announced and shown on the cell for four seconds, and the editor stays open.
 * Menu and drag refusals go to the toast bus instead. Nothing here builds an op.
 *
 * THE COLUMNS MENU BELONGS TO THE BOARD FRAME (RQ-0007). In split the header's
 * corner icon slides off-screen with the scrolling columns, so BoardPage mounts
 * the one ColumnsMenu and opens it from the toolbar, the board "⋯" menu and this
 * header icon alike; the pane only calls `onOpenColumns`.
 *
 * ROW KEYBOARD COMMANDS STOP AT THE GRID'S OWN KEYS. Copy, cut, paste, duplicate
 * and Delete are board shortcuts (the frame owns them, section 9.3); the row menu
 * offers the same commands for the pointer.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type {
  CSSProperties,
  FocusEvent as ReactFocusEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from 'react';
import { announce } from '@/lib/announce';
import { Button, ConfirmDialog, EmptyState } from '@/components/ui';
import { effectiveStrictness, isFilterActive } from '@/features/timelines/engine';
import type { TlFilter } from '@/features/timelines/engine';
import {
  timelinesEvents,
  useBoard,
  useBoardApi,
  useUserPrefs,
  useWorkspace,
} from '@/features/timelines/state';
import type { ColumnKey, CommandResult, ViewMode, ViewPrefs } from '@/features/timelines/state';
import type { RowEntry, RowModel } from '../board/rowModel';
import { presenceByRow } from '../board/presence';
import { renderPlan, type RowWindow } from '../board/rowWindow';
import { ColumnFilterMenu } from '../ui/ColumnFilterMenu';
import { ContextMenu } from '../ui/ContextMenu';
import type { ContextMenuItem } from '../ui/ContextMenu';
import { DEFAULT_GROUP_COLOUR, GROUP_COLOURS } from '../ui/groupColours';
import type { PopupAnchor } from '../ui/Popup';
import { toggleAllGroups } from './collapse';
import {
  COLUMN_BY_KEY,
  SPLIT_COMPACT,
  autoFitWidth,
  columnWidth,
  GUTTER_W,
  nameOnly,
  revealDelta,
  splitLayout,
  totalWidth,
  visibleColumns,
} from './columns';
import type { FitResult, PredecessorItem } from './columns';
import { CLICK_TO_EDIT, isEditable } from './editable';
import { filterSummary, filterValuesFor } from './filterValues';
import type { EditOutcome, GridCtx, NavCol } from './gridTypes';
import { rowMenuItems } from './rowMenu';
import { TableHeader } from './TableHeader';
import { AddGroupRowView, AddRowView, FooterRowView, RowView } from './TableRow';
import type { RowShared } from './TableRow';
import { useEvent } from './useEvent';
import { useRowDrag } from './useRowDrag';

export interface TablePaneProps {
  model: RowModel;
  prefs: ViewPrefs;
  setPrefs(patch: Partial<ViewPrefs>): void;
  layout: ViewMode;
  width: number;
  canEdit: boolean;
  boardName: string;
  onOpenItem(rowId: string): void;
  /** Open the board's Columns menu at this trigger (BoardPage owns it). */
  onOpenColumns(anchor: HTMLElement): void;
  /** The Columns menu is open, for the header icon's aria-expanded. */
  columnsMenuOpen: boolean;
  /** The entries to render on a large board; null or absent renders all (board/rowWindow.ts). */
  rowWindow?: RowWindow | null;
}

interface NavRow {
  key: string;
  cols: NavCol[];
}

const PRINTABLE_TEXT: ReadonlySet<ColumnKey> = new Set<ColumnKey>([
  'name',
  'start',
  'end',
  'pct',
  'ado',
  'tags',
]);

function report(result: CommandResult): void {
  if (result.ok) return;
  announce(result.reason);
  timelinesEvents.emit({ kind: 'rejected', reason: result.reason });
}

export function TablePane({
  model,
  prefs,
  setPrefs,
  layout,
  width,
  canEdit,
  boardName,
  onOpenItem,
  onOpenColumns,
  columnsMenuOpen,
  rowWindow = null,
}: TablePaneProps) {
  const api = useBoardApi();
  const tree = useBoard((s) => s.tree);
  const storeDerived = useBoard((s) => s.derived);
  const deps = useBoard((s) => s.deps);
  const depMode = useBoard((s) => s.board?.dependencyMode ?? 'none');
  const violated = useBoard((s) => s.violated);
  const presence = useBoard((s) => s.presence);
  const othersByRow = useMemo(() => presenceByRow(presence), [presence]);
  const selection = useBoard((s) => s.selection);
  const focusedId = useBoard((s) => s.focusedId);
  const mask = useBoard((s) => s.board?.workingDays ?? 31);
  const cockpit = useBoard((s) => s.access.cockpit);
  const sub = useBoard((s) => s.access.sub);
  const people = useWorkspace((s) => s.people);
  const adoBaseUrl = useWorkspace((s) => s.settings.adoBaseUrl);
  const iterationPattern = useWorkspace((s) => s.settings.adoIterationPattern);
  const dateFormat = useUserPrefs(sub).prefs.dateFormat;

  const [active, setActive] = useState<{ key: string; col: NavCol } | null>(null);
  const [editing, setEditing] = useState<{
    rowId: string;
    col: ColumnKey;
    initial: string | null;
    /** Opened by a pointer click: the date editor opens with its calendar. */
    pointer: boolean;
  } | null>(null);
  const [errorCell, setErrorCell] = useState<{
    rowId: string;
    col: ColumnKey;
    reason: string;
  } | null>(null);
  const [liveWidths, setLiveWidths] = useState<Partial<Record<ColumnKey, number>>>({});
  const [filterMenu, setFilterMenu] = useState<{ col: ColumnKey; anchor: HTMLElement } | null>(
    null,
  );
  const [rowMenu, setRowMenu] = useState<{
    anchor: PopupAnchor;
    items: ContextMenuItem[];
    label?: string;
  } | null>(null);
  const [confirm, setConfirm] = useState<{ ids: string[]; name: string; count: number } | null>(
    null,
  );
  const [seenFocused, setSeenFocused] = useState<string | null>(focusedId);

  const bodyRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const paneRef = useRef<HTMLDivElement | null>(null);
  const proxyRef = useRef<HTMLDivElement | null>(null);
  // A Map held in state: filled by ref callbacks, never read while rendering.
  const [cellRefs] = useState(() => new Map<string, HTMLElement>());
  const refocus = useRef(false);
  const registerCell = useCallback(
    (key: string, el: HTMLElement | null): void => {
      if (el) cellRefs.set(key, el);
      else cellRefs.delete(key);
    },
    [cellRefs],
  );

  // ---- columns and geometry ------------------------------------------------
  const widths = useMemo(
    () => ({ ...prefs.columnWidths, ...liveWidths }),
    [prefs.columnWidths, liveWidths],
  );
  // Split starts from compact widths; anything the person resized wins.
  const splitWidths = useMemo(() => ({ ...SPLIT_COMPACT, ...widths }), [widths]);
  const shownWidths = layout === 'split' ? splitWidths : widths;
  const wanted = useMemo(
    () => visibleColumns(prefs.hiddenColumns, { cockpit, order: prefs.columnOrder }),
    [prefs.hiddenColumns, prefs.columnOrder, cockpit],
  );
  const split = useMemo(
    () => (layout === 'split' ? splitLayout(wanted, splitWidths, width) : null),
    [layout, wanted, splitWidths, width],
  );
  const fit = useMemo<FitResult>(() => {
    if (layout === 'gantt') return nameOnly(width);
    if (split) return { shown: wanted, hiddenCount: 0, nameWidth: split.nameWidth, total: width };
    return {
      shown: wanted,
      hiddenCount: 0,
      nameWidth: columnWidth('name', widths),
      total: totalWidth(wanted, widths),
    };
  }, [layout, wanted, widths, split, width]);
  const cols = fit.shown;
  const nameGrows = layout === 'gantt' || (split?.fills ?? false);
  const numW = cols.includes('num') ? columnWidth('num', shownWidths) : 0;
  const widthVars: Record<string, string> = {};
  for (const k of cols) {
    widthVars[`--tl-w-${k}`] = `${k === 'name' ? fit.nameWidth : columnWidth(k, shownWidths)}px`;
  }
  const paneStyle = {
    ...widthVars,
    '--tl-name-grow': nameGrows ? 1 : 0,
    '--tl-left-num': `${GUTTER_W}px`,
    '--tl-left-name': `${GUTTER_W + numW}px`,
    width: layout === 'table' ? Math.max(width, fit.total) : width,
  } as CSSProperties;
  const maxTx = split?.maxTx ?? 0;
  const frozenW = split?.frozenW ?? 0;

  // ---- derived lookups -------------------------------------------------------
  const predsOf = useMemo(() => {
    const m = new Map<string, PredecessorItem[]>();
    for (const d of deps.values()) {
      const pred = tree.byId.get(d.predId);
      if (!pred || !tree.byId.has(d.succId)) continue;
      const list = m.get(d.succId) ?? [];
      list.push({
        num: pred.num,
        type: d.type,
        lagDays: d.lagDays,
        violated: violated.has(d.id),
        strict: effectiveStrictness(d, depMode) === 'strict',
      });
      m.set(d.succId, list);
    }
    for (const l of m.values()) l.sort((a, b) => a.num - b.num);
    return m;
  }, [deps, tree, violated, depMode]);
  // The same links keyed the other way: the rows that wait for this one.
  const succsOf = useMemo(() => {
    const m = new Map<string, PredecessorItem[]>();
    for (const d of deps.values()) {
      const succ = tree.byId.get(d.succId);
      if (!succ || !tree.byId.has(d.predId)) continue;
      const list = m.get(d.predId) ?? [];
      list.push({
        num: succ.num,
        type: d.type,
        lagDays: d.lagDays,
        violated: violated.has(d.id),
        strict: effectiveStrictness(d, depMode) === 'strict',
      });
      m.set(d.predId, list);
    }
    for (const l of m.values()) l.sort((a, b) => a.num - b.num);
    return m;
  }, [deps, tree, violated, depMode]);
  const leafCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of tree.order)
      if (r.level === 1) m.set(r.id, tree.isLeaf(r.id) ? 0 : tree.leavesOf(r.id).length);
    return m;
  }, [tree]);
  const tagSuggestions = useMemo(() => {
    const s = new Set<string>();
    for (const r of tree.order) for (const t of r.tags) s.add(t);
    return [...s].sort((a, b) => a.localeCompare(b));
  }, [tree]);

  // ---- split: the proxy scrollbar drives --tl-tx -----------------------------------
  const scrolls = maxTx > 0;
  useEffect(() => {
    const bar = proxyRef.current;
    const pane = paneRef.current;
    if (!scrolls || !bar || !pane) return;
    let raf = 0;
    const sync = (): void => {
      raf = 0;
      pane.style.setProperty('--tl-tx', `${bar.scrollLeft}px`);
    };
    const onScroll = (): void => {
      if (raf === 0) raf = requestAnimationFrame(sync);
    };
    sync();
    bar.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      bar.removeEventListener('scroll', onScroll);
      if (raf !== 0) cancelAnimationFrame(raf);
      pane.style.removeProperty('--tl-tx');
    };
  }, [scrolls]);

  // Sideways wheel (or Shift+wheel) over the pane moves the proxy. Non-passive so it can
  // cancel the browser's own scroll; it only does so for those gestures, so a plain
  // vertical wheel still scrolls the shared scroller untouched.
  useEffect(() => {
    const pane = paneRef.current;
    if (!scrolls || !pane) return;
    const onWheel = (e: WheelEvent): void => {
      const bar = proxyRef.current;
      if (!bar || e.ctrlKey) return;
      if (!(Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey)) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? bar.clientWidth : 1;
      const d = (e.deltaX !== 0 ? e.deltaX : e.deltaY) * unit;
      if (d === 0) return;
      e.preventDefault();
      bar.scrollLeft += d;
    };
    pane.addEventListener('wheel', onWheel, { passive: false });
    return () => pane.removeEventListener('wheel', onWheel);
  }, [scrolls]);

  /** Keyboard focus on a cell the translation hides scrolls the proxy until it shows. */
  const revealCell = (target: HTMLElement): void => {
    const bar = proxyRef.current;
    const pane = paneRef.current;
    if (!scrolls || !bar || !pane) return;
    const cell = target.closest<HTMLElement>('.tl-tcell, .tl-th');
    if (!cell || cell.matches('[class*="--gutter"], [class*="--num"], [class*="--name"]')) return;
    const p = pane.getBoundingClientRect();
    const r = cell.getBoundingClientRect();
    const dx = revealDelta(r.left - p.left, r.right - p.left, frozenW, p.width);
    if (dx !== 0) bar.scrollLeft += dx;
  };

  // ---- navigation model ----------------------------------------------------------
  const navRows = useMemo<NavRow[]>(() => {
    const headerCols: NavCol[] = ['gutter'];
    for (const k of cols) {
      headerCols.push(k);
      if (COLUMN_BY_KEY.get(k)?.filterable) headerCols.push(`${k}#f`);
    }
    const dataCols: NavCol[] = ['gutter', ...cols];
    const out: NavRow[] = [{ key: 'h', cols: headerCols }];
    for (const e of model.entries) {
      if (e.kind === 'row') out.push({ key: e.key, cols: dataCols });
      else if (e.kind === 'add' || e.kind === 'add-group') out.push({ key: e.key, cols: ['name'] });
    }
    return out;
  }, [model, cols]);

  const firstStop = useMemo(() => {
    const r = navRows.find((n) => n.key.startsWith('r:')) ?? navRows[0];
    return { key: r.key, col: (r.cols.includes('name') ? 'name' : r.cols[0]) as NavCol };
  }, [navRows]);

  const activeEff = useMemo(() => {
    if (!active) return firstStop;
    const r = navRows.find((n) => n.key === active.key);
    if (!r) return firstStop;
    return r.cols.includes(active.col)
      ? active
      : { key: r.key, col: r.cols[r.cols.length > 1 ? 1 : 0] };
  }, [active, navRows, firstStop]);

  // A focus set elsewhere (the Gantt's roving bar) moves our stop without taking DOM focus.
  if (focusedId !== seenFocused) {
    setSeenFocused(focusedId);
    if (focusedId !== null && model.indexOf.has(focusedId)) {
      setActive((a) => ({
        key: `r:${focusedId}`,
        col: a && a.col !== 'gutter' && !a.col.endsWith('#f') ? a.col : 'name',
      }));
    }
  }

  // An entry's index by its key, for the pinned rows of a windowed board.
  const indexByKey = useMemo(
    () => new Map(model.entries.map((e, i) => [e.key, i] as const)),
    [model],
  );

  // A stop a large board has not rendered (Home, End, PageDown far past the
  // window) is made active instead: the active row is pinned, so it renders, and
  // the layout effect below focuses it, which scrolls it into view.
  const focusStop = useCallback(
    (key: string, col: NavCol): void => {
      const el = cellRefs.get(`${key}|${col}`);
      if (el) {
        el.focus();
        return;
      }
      if (!indexByKey.has(key)) return;
      setActive({ key, col });
      refocus.current = true;
    },
    [cellRefs, indexByKey],
  );

  useLayoutEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    // Straight to the element: a missing one must not re-arm this effect.
    cellRefs.get(`${activeEff.key}|${activeEff.col}`)?.focus();
  });

  useEffect(() => {
    if (!errorCell) return;
    const t = setTimeout(() => setErrorCell(null), 4000);
    return () => clearTimeout(t);
  }, [errorCell]);

  // Selection counts are announced after a pause so a drag-select says it once.
  const selCount = selection.size;
  const firstSel = useRef(true);
  useEffect(() => {
    if (firstSel.current) {
      firstSel.current = false;
      return;
    }
    const t = setTimeout(
      () => announce(`${selCount} ${selCount === 1 ? 'row' : 'rows'} selected.`),
      500,
    );
    return () => clearTimeout(t);
  }, [selCount]);

  const drag = useRowDrag({
    model,
    tree,
    bodyRef,
    move: (id, t) => api.getState().moveRow(id, t),
    setDragging: (on) => api.getState().setDragging(on),
  });

  // ---- handlers ---------------------------------------------------------------------
  const rowEntry = (rowId: string): RowEntry | null => {
    const i = model.indexOf.get(rowId);
    const e = i === undefined ? undefined : model.entries[i];
    return e && e.kind === 'row' ? e : null;
  };

  const startEdit = (
    rowId: string,
    col: ColumnKey,
    initial: string | null,
    pointer = false,
  ): void => {
    const e = rowEntry(rowId);
    if (!e || !isEditable(col, e, canEdit)) return;
    setErrorCell(null);
    setActive({ key: e.key, col });
    setEditing({ rowId, col, initial, pointer });
  };

  const neighbourCol = (dir: 1 | -1): void => {
    const r = navRows.find((n) => n.key === activeEff.key);
    if (!r) return;
    const i = r.cols.indexOf(activeEff.col) + dir;
    if (i >= 0 && i < r.cols.length) focusStop(r.key, r.cols[i]);
  };

  const endEdit = (outcome: EditOutcome): void => {
    setEditing(null);
    if (outcome === 'blur') return;
    if (outcome === 'next' || outcome === 'prev') {
      neighbourCol(outcome === 'next' ? 1 : -1);
      return;
    }
    refocus.current = true;
  };

  const commit: GridCtx['commit'] = (rowId, col, field, value) => {
    const r = api.getState().updateField(rowId, field, value);
    if (!r.ok) {
      announce(r.reason);
      setErrorCell({ rowId, col, reason: r.reason });
    } else {
      setErrorCell(null);
    }
    return r;
  };

  const targetIds = (rowId: string): string[] => {
    const sel = api.getState().selection;
    return sel.has(rowId) && sel.size > 1 ? [...sel] : [rowId];
  };

  const toggleCollapsed = (rowId: string): void => {
    const set = new Set(prefs.collapsed);
    if (set.has(rowId)) set.delete(rowId);
    else set.add(rowId);
    setPrefs({ collapsed: [...set] });
  };

  const addAndEdit = (input: Parameters<ReturnType<typeof api.getState>['addRow']>[0]): void => {
    const id = api.getState().addRow(input);
    if (!id) return;
    if (input.parentId && prefs.collapsed.includes(input.parentId)) {
      setPrefs({ collapsed: prefs.collapsed.filter((c) => c !== input.parentId) });
    }
    api.getState().focus(id);
    setActive({ key: `r:${id}`, col: 'name' });
    setEditing({ rowId: id, col: 'name', initial: null, pointer: false });
  };

  const deleteIds = (ids: string[]): void => {
    // Focus lands on the next visible row, else the previous one.
    const rowEntries = model.entries.filter((e): e is RowEntry => e.kind === 'row');
    const gone = new Set(ids);
    const at = ids.map((id) => rowEntries.findIndex((r) => r.row.id === id)).filter((i) => i >= 0);
    const next = rowEntries.slice(Math.max(...at) + 1).find((r) => !gone.has(r.row.id));
    const prev = rowEntries
      .slice(0, Math.min(...at))
      .reverse()
      .find((r) => !gone.has(r.row.id));
    const target = next ?? prev ?? null;
    const r = api.getState().deleteRows(ids);
    if (!r.ok) {
      report(r);
      return;
    }
    api.getState().clearSelection();
    if (target) {
      api.getState().focus(target.row.id);
      setActive({ key: target.key, col: 'name' });
      refocus.current = true;
    }
  };

  // Where the last row menu opened: "Change colour…" opens its list there.
  const menuAnchor = useRef<PopupAnchor | null>(null);
  const openMenu = (rowId: string, anchor: PopupAnchor): void => {
    const items = menuItemsFor(rowId);
    menuAnchor.current = anchor;
    if (items) setRowMenu({ anchor, items });
  };

  /**
   * "Change colour…" on a group's row menu (backlog, "Smaller gaps"): the row
   * menu gives way to the eight colours at the same spot, the current one
   * marked, each with its swatch. Picking one is one undoable field edit.
   */
  const openColourMenu = (rowId: string): void => {
    const e = rowEntry(rowId);
    const anchor = menuAnchor.current;
    if (!e || !anchor) return;
    const current = e.row.color ?? DEFAULT_GROUP_COLOUR;
    setRowMenu({
      anchor,
      label: 'Group colour',
      items: GROUP_COLOURS.map(([token, name]) => ({
        kind: 'item',
        key: token,
        label: name,
        hint: token === current ? 'Current' : undefined,
        icon: (
          <span
            className="tl-swatch"
            style={{ '--tl-swatch': `var(--${token})` } as CSSProperties}
          />
        ),
        onSelect: () => {
          if (token !== e.row.color) report(api.getState().updateField(rowId, 'color', token));
        },
      })),
    });
  };

  const menuItemsFor = (rowId: string): ContextMenuItem[] | null => {
    const e = rowEntry(rowId);
    if (!e) return null;
    const row = e.row;
    const ids = targetIds(rowId);
    const s = () => api.getState();
    return rowMenuItems(
      e,
      canEdit,
      {
        open: () => onOpenItem(rowId),
        rename: () => startEdit(rowId, 'name', null),
        changeColour: () => openColourMenu(rowId),
        addBelow: () => addAndEdit({ parentId: row.parentId, level: row.level, afterId: row.id }),
        addInside: () => addAndEdit({ parentId: row.id, level: (row.level + 1) as 2 | 3 }),
        duplicate: () => report(s().duplicateRows(ids)),
        copy: () => void s().copy(ids).then(report),
        cut: () => void s().cut(ids).then(report),
        paste: () => void s().paste(rowId).then(report),
        indent: () => report(s().indent(rowId)),
        outdent: () => report(s().outdent(rowId)),
        moveUp: () => report(s().moveUp(rowId)),
        moveDown: () => report(s().moveDown(rowId)),
        toggleMilestone: () => report(s().updateField(rowId, 'milestone', !row.milestone)),
        collapseAll: () => setPrefs({ collapsed: toggleAllGroups(tree, prefs.collapsed) }),
        remove: () => {
          const n = tree.descendantsOf(rowId).length;
          if (row.level === 1 && n > 0) setConfirm({ ids, name: row.name, count: n });
          else deleteIds(ids);
        },
      },
      { canPaste: true },
    );
  };

  /**
   * Double-click on a resize edge: the column becomes as wide as its widest content.
   * The pane goes into a measuring state (cells shrink-wrap, nothing clips), the cells
   * are read, and the state is cleared in the same task, so nothing paints between.
   * Footer and add rows are left out: their summary text spans columns.
   */
  const fitColumn = (col: ColumnKey): void => {
    const pane = paneRef.current;
    if (!pane) return;
    pane.classList.add('is-measuring');
    let need = 0;
    pane
      .querySelectorAll<HTMLElement>(
        `.tl-th--${col}, .tl-trow:not(.tl-trow--footer, .tl-trow--add, .tl-trow--addgroup) .tl-tcell--${col}`,
      )
      .forEach((el) => {
        need = Math.max(need, el.getBoundingClientRect().width);
      });
    pane.classList.remove('is-measuring');
    if (need === 0) return;
    setLiveWidths({});
    setPrefs({ columnWidths: { ...prefs.columnWidths, [col]: autoFitWidth(col, need) } });
  };

  const onSort = (col: ColumnKey): void => {
    const cur = prefs.sort;
    const label = COLUMN_BY_KEY.get(col)?.label ?? col;
    if (!cur || cur.column !== col) {
      setPrefs({ sort: { column: col, direction: 'asc' } });
      announce(`Sorted by ${label}, ascending.`);
    } else if (cur.direction === 'asc') {
      setPrefs({ sort: { column: col, direction: 'desc' } });
      announce(`Sorted by ${label}, descending.`);
    } else {
      setPrefs({ sort: null });
      announce('Sorting off.');
    }
  };

  const filterNow = prefs.filter;
  const setColumnFilter = (col: ColumnKey, next: string[]): void => {
    const f: TlFilter = { ...filterNow };
    if (col === 'owner') f.owners = next;
    else if (col === 'coOwner') f.coOwners = next;
    else if (col === 'status') f.statuses = next as NonNullable<TlFilter['statuses']>;
    else f.columns = { ...(filterNow.columns ?? {}), [col]: next };
    setPrefs({ filter: f });
  };
  const columnFilterOf = (col: ColumnKey): string[] => {
    if (col === 'owner') return filterNow.owners ?? [];
    if (col === 'coOwner') return filterNow.coOwners ?? [];
    if (col === 'status') return filterNow.statuses ?? [];
    return filterNow.columns?.[col] ?? [];
  };
  const filteredColumns = useMemo(() => {
    const s = new Set<ColumnKey>();
    if ((filterNow.owners?.length ?? 0) > 0) s.add('owner');
    if ((filterNow.coOwners?.length ?? 0) > 0) s.add('coOwner');
    if ((filterNow.statuses?.length ?? 0) > 0) s.add('status');
    for (const [k, v] of Object.entries(filterNow.columns ?? {}))
      if (v.length > 0) s.add(k as ColumnKey);
    return s;
  }, [filterNow]);

  const selectedAll: boolean | 'mixed' =
    selection.size === 0 ? false : selection.size >= tree.order.length ? true : 'mixed';

  // ---- keyboard ------------------------------------------------------------------------
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    const t = e.target;
    if (!(t instanceof HTMLElement) || !t.hasAttribute('data-nav-row')) return;
    const key = t.getAttribute('data-nav-row') as string;
    const col = t.getAttribute('data-nav-col') as NavCol;
    const idx = navRows.findIndex((n) => n.key === key);
    if (idx < 0) return;
    const nav = navRows[idx];
    const isAdd = key.startsWith('a:') || key === 'add-group';
    const rowId = key.startsWith('r:') ? key.slice(2) : null;
    const entry = rowId ? rowEntry(rowId) : null;
    const mod = e.ctrlKey || e.metaKey;

    const vertical = (to: number): void => {
      const n = navRows[Math.max(0, Math.min(navRows.length - 1, to))];
      let c: NavCol = col;
      if (!n.cols.includes(c)) {
        const base = (c.endsWith('#f') ? c.slice(0, -2) : c) as NavCol;
        c = n.cols.includes(base) ? base : n.cols.includes('name') ? 'name' : n.cols[0];
      }
      focusStop(n.key, c);
    };

    if (isAdd && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;

    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        e.preventDefault();
        if (e.altKey && entry && canEdit) {
          const r =
            dir === 1 ? api.getState().moveDown(entry.row.id) : api.getState().moveUp(entry.row.id);
          if (r.ok) {
            announce(`Moved #${entry.row.num}.`);
            refocus.current = true;
          } else report(r);
          return;
        }
        if (e.shiftKey && entry) {
          const to = navRows[idx + dir];
          if (to?.key.startsWith('r:')) {
            api.getState().select(to.key.slice(2), 'range');
            vertical(idx + dir);
          }
          return;
        }
        vertical(idx + dir);
        return;
      }
      case 'ArrowRight':
      case 'ArrowLeft': {
        const dir = e.key === 'ArrowRight' ? 1 : -1;
        e.preventDefault();
        if (e.altKey && e.shiftKey && entry && canEdit) {
          const r =
            dir === 1 ? api.getState().indent(entry.row.id) : api.getState().outdent(entry.row.id);
          if (r.ok) {
            announce(`${dir === 1 ? 'Indented' : 'Outdented'} #${entry.row.num}.`);
            refocus.current = true;
          } else report(r);
          return;
        }
        if (entry && col === 'name' && entry.hasChildren && !model.filterActive) {
          if ((dir === 1 && !entry.expanded) || (dir === -1 && entry.expanded)) {
            toggleCollapsed(entry.row.id);
            return;
          }
        }
        neighbourCol(dir);
        return;
      }
      case 'Home':
      case 'End': {
        e.preventDefault();
        const first = e.key === 'Home';
        if (mod) {
          const n = first ? navRows[0] : navRows[navRows.length - 1];
          focusStop(n.key, first ? n.cols[0] : n.cols[n.cols.length - 1]);
        } else {
          focusStop(key, first ? nav.cols[0] : nav.cols[nav.cols.length - 1]);
        }
        return;
      }
      case 'PageDown':
      case 'PageUp':
        e.preventDefault();
        vertical(idx + (e.key === 'PageDown' ? 10 : -10));
        return;
      case 'Tab': {
        const stops = navRows.flatMap((n) => n.cols.map((c) => ({ key: n.key, col: c })));
        const i = stops.findIndex((s) => s.key === key && s.col === col);
        const next = stops[i + (e.shiftKey ? -1 : 1)];
        if (!next) return;
        e.preventDefault();
        focusStop(next.key, next.col);
        return;
      }
      case 'Enter':
      case 'F2': {
        if (!entry) return;
        e.preventDefault();
        if (col === 'num' || col === 'gutter' || !isEditable(col as ColumnKey, entry, canEdit)) {
          if (e.key === 'Enter') onOpenItem(entry.row.id);
        } else startEdit(entry.row.id, col as ColumnKey, null);
        return;
      }
      case ' ': {
        if (!entry) return;
        e.preventDefault();
        api.getState().select(entry.row.id, e.shiftKey ? 'range' : 'toggle');
        return;
      }
      case 'a':
      case 'A':
        if (mod && key !== 'h') {
          e.preventDefault();
          api.getState().selectAll();
        } else if (entry && !mod && !e.altKey) {
          typeInto(entry, col, e);
        }
        return;
      case 'Escape':
        if (api.getState().selection.size > 0) {
          e.preventDefault();
          api.getState().clearSelection();
        }
        return;
      case 'ContextMenu':
      case 'F10':
        if (e.key === 'F10' && !e.shiftKey) return;
        if (entry) {
          e.preventDefault();
          openMenu(entry.row.id, t);
        }
        return;
      default:
        if (entry && !mod && !e.altKey) typeInto(entry, col, e);
    }
  };

  /** A printable key opens the editor and replaces the value. */
  const typeInto = (entry: RowEntry, col: NavCol, e: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (e.key.length !== 1 || col === 'gutter' || col === 'num' || col.endsWith('#f')) return;
    const c = col as ColumnKey;
    if (!isEditable(c, entry, canEdit)) return;
    e.preventDefault();
    startEdit(entry.row.id, c, PRINTABLE_TEXT.has(c) && !CLICK_TO_EDIT.has(c) ? e.key : null);
  };

  const onFocusIn = (e: ReactFocusEvent<HTMLDivElement>): void => {
    const t = e.target;
    if (!(t instanceof HTMLElement)) return;
    const host = t.closest<HTMLElement>('[data-nav-row]');
    if (!host) return;
    revealCell(host);
    const key = host.getAttribute('data-nav-row') as string;
    const col = host.getAttribute('data-nav-col') as NavCol;
    if (active?.key !== key || active.col !== col) setActive({ key, col });
    if (key.startsWith('r:')) {
      const id = key.slice(2);
      if (api.getState().focusedId !== id) api.getState().focus(id);
    }
  };

  const onCheck = (rowId: string, e: ReactMouseEvent): void =>
    api.getState().select(rowId, e.shiftKey ? 'range' : 'toggle');
  const onCellSelect = (rowId: string, e: ReactMouseEvent): boolean => {
    if (e.shiftKey) {
      api.getState().select(rowId, 'range');
      return true;
    }
    if (e.ctrlKey || e.metaKey) {
      api.getState().select(rowId, 'toggle');
      return true;
    }
    return false;
  };
  const onAddItem = (groupId: string, name: string): void => {
    const id = api.getState().addRow({ parentId: groupId, level: 2, name });
    if (id) announce(`Added #${api.getState().tree.byId.get(id)?.num ?? ''} ${name}.`);
  };
  const adoOwner: GridCtx['adoOwner'] = (id, except) => {
    for (const r of tree.order)
      if (r.adoId === id && r.id !== except) return { num: r.num, name: r.name };
    return null;
  };
  const refuse: GridCtx['refuse'] = (rowId, col, reason) => {
    announce(reason);
    setErrorCell({ rowId, col, reason });
  };

  const stable = {
    startEdit: useEvent(startEdit),
    endEdit: useEvent(endEdit),
    commit: useEvent(commit) as GridCtx['commit'],
    toggleCollapsed: useEvent(toggleCollapsed),
    openRowMenu: useEvent(openMenu),
    onCheck: useEvent(onCheck),
    onCellSelect: useEvent(onCellSelect),
    onAddItem: useEvent(onAddItem),
    onAddGroup: useEvent(() => addAndEdit({ parentId: null, level: 1 })),
    openItem: useEvent(onOpenItem),
    adoOwner: useEvent(adoOwner),
    refuse: useEvent(refuse),
    clearError: useEvent(() => setErrorCell(null)),
  };

  const ctx = useMemo<GridCtx>(
    () => ({
      canEdit,
      dateFormat,
      mask,
      people,
      adoBaseUrl,
      iterationPattern,
      filterText: prefs.filter.text ?? '',
      predsOf,
      succsOf,
      leafCount,
      tagSuggestions,
      compactStatus: layout === 'split',
      colourBy: prefs.colourBy,
      commit: stable.commit,
      refuse: stable.refuse,
      clearError: stable.clearError,
      adoOwner: stable.adoOwner,
      openItem: stable.openItem,
      toggleCollapsed: stable.toggleCollapsed,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the stable handlers never change identity
    [
      canEdit,
      dateFormat,
      mask,
      people,
      adoBaseUrl,
      iterationPattern,
      prefs.filter.text,
      predsOf,
      succsOf,
      leafCount,
      tagSuggestions,
      layout,
      prefs.colourBy,
    ],
  );

  const shared: RowShared = {
    cols,
    ctx,
    collapsible: !model.filterActive,
    sortActive: prefs.sort !== null,
    registerCell,
    onEditDone: stable.endEdit,
    onStartEdit: stable.startEdit,
    onGripDown: drag.start,
    onCheck: stable.onCheck,
    onCellSelect: stable.onCellSelect,
    onMenu: stable.openRowMenu,
    onAddItem: stable.onAddItem,
    onAddGroup: stable.onAddGroup,
  };

  const hasRows = model.entries.some((e) => e.kind === 'row');
  const activeKey = activeEff.key;

  // What renders: every entry, or on a large board the window plus the rows that
  // hold focus, an editor, a drag or an error message.
  const pinnedKeys = [
    activeKey,
    editing ? `r:${editing.rowId}` : null,
    focusedId !== null ? `r:${focusedId}` : null,
    drag.dragId !== null ? `r:${drag.dragId}` : null,
    errorCell ? `r:${errorCell.rowId}` : null,
  ];
  const pinned: number[] = [];
  for (const k of pinnedKeys) {
    const i = k === null ? undefined : indexByKey.get(k);
    if (i !== undefined) pinned.push(i);
  }
  const plan = renderPlan(model.entries, rowWindow, pinned);

  return (
    <div
      ref={paneRef}
      className={`tl-table tl-table--${layout}`}
      style={paneStyle}
      data-layout={layout}
    >
      {/* The treegrid routes keys from its stops; the stops are the focusable elements. */}
      {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus */}
      <div
        role="treegrid"
        aria-label={`${boardName} rows`}
        aria-rowcount={model.entries.length + 1}
        aria-colcount={cols.length + 2}
        aria-multiselectable="true"
        className="tl-grid"
        ref={gridRef}
        onKeyDown={onKeyDown}
        onFocus={onFocusIn}
      >
        <div className="tl-headwrap">
          <TableHeader
            cols={cols}
            sort={prefs.sort}
            filteredColumns={filteredColumns}
            allState={selectedAll}
            activeCol={activeKey === 'h' ? activeEff.col : null}
            canSelect
            columnsMenuOpen={columnsMenuOpen}
            registerCell={registerCell}
            getWidth={(c) => (c === 'name' ? fit.nameWidth : columnWidth(c, shownWidths))}
            onSort={onSort}
            onFilter={(col, anchor) => setFilterMenu({ col, anchor })}
            onSelectAll={() => {
              if (selectedAll === true) api.getState().clearSelection();
              else api.getState().selectAll();
            }}
            onResize={(c, w) => setLiveWidths((m) => ({ ...m, [c]: w }))}
            onResizeEnd={(c, w) => {
              setLiveWidths({});
              setPrefs({ columnWidths: { ...prefs.columnWidths, [c]: w } });
            }}
            onResizeFit={fitColumn}
            onColumnsMenu={onOpenColumns}
          />
        </div>
        {hasRows ? (
          <div
            ref={bodyRef}
            className="tl-tbody"
            role="rowgroup"
            style={{ height: model.totalHeight }}
          >
            {plan.map((item) => {
              if (item.kind === 'gap') {
                return (
                  <div
                    key={item.key}
                    className="tl-tgap"
                    aria-hidden="true"
                    style={{ height: item.height }}
                  />
                );
              }
              const entry = model.entries[item.index]!;
              const rowIndex = item.index + 2;
              if (entry.kind === 'row') {
                return (
                  <RowView
                    key={entry.key}
                    {...shared}
                    entry={entry}
                    rowIndex={rowIndex}
                    selected={selection.has(entry.row.id)}
                    activeCol={activeKey === entry.key ? activeEff.col : null}
                    editing={
                      editing?.rowId === entry.row.id
                        ? { col: editing.col, initial: editing.initial, pointer: editing.pointer }
                        : null
                    }
                    error={
                      errorCell?.rowId === entry.row.id
                        ? { col: errorCell.col, reason: errorCell.reason }
                        : null
                    }
                    dragging={drag.dragId === entry.row.id}
                    others={othersByRow.get(entry.row.id)}
                  />
                );
              }
              if (entry.kind === 'add') {
                return (
                  <AddRowView
                    key={entry.key}
                    entry={entry}
                    rowIndex={rowIndex}
                    groupName={tree.byId.get(entry.groupId)?.name ?? ''}
                    activeCol={activeKey === entry.key ? 'name' : null}
                    shared={shared}
                    showNum={cols.includes('num')}
                  />
                );
              }
              if (entry.kind === 'footer')
                return (
                  <FooterRowView key={entry.key} entry={entry} cols={cols} rowIndex={rowIndex} />
                );
              return (
                <AddGroupRowView
                  key={entry.key}
                  rowIndex={rowIndex}
                  entry={entry}
                  activeCol={activeKey === entry.key ? 'name' : null}
                  shared={shared}
                  showNum={cols.includes('num')}
                />
              );
            })}
          </div>
        ) : (
          <div className="tl-tempty">
            {model.filterActive || isFilterActive(prefs.filter) ? (
              <EmptyState
                title="No rows match these filters"
                hint={filterSummary(prefs.filter, people, { dateFormat })}
                action={
                  <Button variant="secondary" onClick={() => setPrefs({ filter: {} })}>
                    Show all rows
                  </Button>
                }
              />
            ) : canEdit ? (
              <EmptyState
                title="This board has no groups yet"
                hint="Groups hold items. Start with one, such as a phase or a workstream."
                action={
                  <Button onClick={() => addAndEdit({ parentId: null, level: 1 })}>
                    Add the first group
                  </Button>
                }
              />
            ) : (
              <EmptyState title="This board is empty" hint="A writer adds groups and items here." />
            )}
          </div>
        )}
      </div>
      {scrolls && split ? (
        // The proxy scrollbar (see the header comment): decoration for the pointer, not a stop.
        <div
          ref={proxyRef}
          className="tl-hscroll"
          aria-hidden="true"
          tabIndex={-1}
          style={{ marginLeft: split.frozenW, width: split.viewW }}
        >
          <div className="tl-hscroll__spacer" style={{ width: split.scrollW }} />
        </div>
      ) : null}
      {filterMenu ? (
        <ColumnFilterMenu
          anchor={filterMenu.anchor}
          column={COLUMN_BY_KEY.get(filterMenu.col)?.label ?? filterMenu.col}
          values={filterValuesFor(filterMenu.col, tree, storeDerived, people, dateFormat)}
          selected={columnFilterOf(filterMenu.col)}
          onChange={(next) => setColumnFilter(filterMenu.col, next)}
          onClose={() => setFilterMenu(null)}
        />
      ) : null}
      {rowMenu ? (
        <ContextMenu
          key={rowMenu.label ?? 'row'}
          anchor={rowMenu.anchor}
          items={rowMenu.items}
          label={rowMenu.label ?? 'Row menu'}
          onClose={() => setRowMenu(null)}
        />
      ) : null}
      <ConfirmDialog
        open={confirm !== null}
        title={confirm ? `Delete \u201c${confirm.name}\u201d and its ${confirm.count} items?` : ''}
        message="You can undo this straight after, and deleted rows stay restorable for 30 days."
        confirmLabel="Delete group and items"
        cancelLabel="Keep group"
        danger
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm) deleteIds(confirm.ids);
          setConfirm(null);
        }}
      />
    </div>
  );
}
