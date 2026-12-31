'use client';

/**
 * The editable Gantt pane of a board (design.md §4, the dominant element of the
 * Split view). It renders a sticky 56px two-row header, then one row box per
 * row-model entry at exactly that entry's height, so it aligns with the table
 * pane by construction inside the board's one 2D scroller (§3.3).
 *
 * THE AXIS SPANS THE WHOLE BOARD. It is built from every dated row in the store
 * (and the shown baseline), never from the visible entries, so collapsing or
 * filtering never moves a bar (axis.ts).
 *
 * ONE SCROLL LISTENER, AND ONLY ONE. Vertical scroll is shared because there is
 * one scroller; horizontal position is set by assigning `scroller.scrollLeft`
 * (accounting for the sticky table gutter, `tableWidth`), and remembered on
 * `scrollend` (useGanttView.ts). Sticky parts are CSS. The exception is the
 * Gantt's own horizontal bar (GanttHScroll.tsx, RQ-0011): the scroller's native
 * bar is hidden in Split and Gantt because it ran under the table too, and the
 * proxy that replaces it has to follow every way the Gantt moves, so it listens
 * to the scroller, passively and rAF-throttled. Nothing else may.
 *
 * PAINT ORDER WITHOUT STACKING CONTEXTS. The pane isolates itself (so the
 * table gutter covers it as one unit), and inside it row boxes are positioned
 * but never stacking contexts: their opaque hover and selection bands paint
 * over the weekend layer, the arrow SVG (z 1) paints over the bands, and the
 * bars (z 2) escape their rows to paint over the arrows. That is the spec's
 * "arrows under bars, above gridlines" with real row boxes (gantt.css).
 *
 * A 500-ROW BOARD HAS NO PER-ROW STATE. Rows are memoised on primitives; hover,
 * tooltip and arrow highlight live in tiny external cells read by the two
 * components that need them; drags write geometry straight to the bar
 * (useGanttInteractions.ts). The only React state here is the Go to date
 * marker.
 *
 * THE PANE KEEPS TWO STORE TOGGLES IN STEP WITH PREFS. `prefs.showCritical` and
 * `prefs.baselineId` are the person's choice; the store computes the critical
 * path and loads baseline rows only when told, so the pane tells it. The
 * toolbar only has to write prefs.
 *
 * PRINT FITS THE PAGE (design.md §4.9). On `beforeprint` the pane swaps in the
 * scale and zoom that fit the whole axis into a landscape page (flushSync, so
 * the DOM is re-laid before the browser snapshots it) and puts prefs back on
 * `afterprint`, restoring the exact scrollLeft it had: the screen axis is
 * identical again, so the same pixel is the same date. Prefs are never written.
 * The legend prints in the board's print header (BoardPrintHeader), not here: a
 * caption above this pane only pushed its rows below the table's (RQ-0013).
 */

import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { CSSProperties, RefObject } from 'react';
import { flushSync } from 'react-dom';
import { MON_TO_FRI } from '@/domain/timelines';
import { effectiveStrictness, fromDay, hueFor } from '@/features/timelines/engine';
import { useBoard, useBoardApi, useWorkspace } from '@/features/timelines/state';
import type { TimeScale, ViewPrefs } from '@/features/timelines/state';
import type { RowModel } from '../board/rowModel';
import { renderPlan, type RowWindow } from '../board/rowWindow';
import { layoutArrows } from './arrows';
import type { ArrowGeom } from './arrows';
import {
  buildAxis,
  calendarBackground,
  dayToX,
  fitScale,
  headerRows,
  monthLines,
  spanOf,
} from './axis';
import { BAR_INSTRUCTIONS, formatDay, formatDayLong } from './describe';
import { GanttArrows } from './GanttArrows';
import { GanttHeader } from './GanttHeader';
import { GanttHScroll } from './GanttHScroll';
import { GanttRow } from './GanttRow';
import { GanttTip } from './GanttTip';
import { createCell } from './ganttApi';
import type { GanttApi, TipTarget } from './ganttApi';
import { ghostSource } from './ghosts';
import { buildAnchors, resolveEndpoint } from './paneModel';
import type { PaneCtx } from './paneModel';
import { useGanttInteractions } from './useGanttInteractions';
import type { GanttCells } from './useGanttInteractions';
import { useGanttView } from './useGanttView';
import { useRipple } from './useRipple';

export interface GanttPaneProps {
  model: RowModel;
  prefs: ViewPrefs;
  setPrefs(patch: Partial<ViewPrefs>): void;
  canEdit: boolean;
  scroller: RefObject<HTMLDivElement | null>;
  tableWidth: number;
  /** The scroller's width in px, so the axis can run on to fill it. */
  viewWidth?: number;
  onOpenItem(rowId: string): void;
  apiRef: RefObject<GanttApi | null>;
  /** The entries to render on a large board; null or absent renders all (board/rowWindow.ts). */
  rowWindow?: RowWindow | null;
}

const MARKER_MS = 3250;
const SKELETON_ROWS = 12;
const ROW_H = 32;
/** CSS px of a landscape page's printable width (Letter at 10mm margins; A4 is wider). */
const PRINT_WIDTH = 980;
const PRINT_MIN_PANE = 400;

export function GanttPane({
  model,
  prefs,
  setPrefs,
  canEdit,
  scroller,
  tableWidth,
  viewWidth,
  onOpenItem,
  apiRef,
  rowWindow = null,
}: GanttPaneProps) {
  const store = useBoardApi();
  const status = useBoard((s) => s.status);
  const derived = useBoard((s) => s.derived);
  const baselineRows = useBoard((s) => s.baselineRows);
  const baselines = useBoard((s) => s.baselines);
  const preview = useBoard((s) => s.preview);
  const today = useBoard((s) => s.today);
  const mask = useBoard((s) => s.board?.workingDays ?? MON_TO_FRI);
  const boardName = useBoard((s) => s.board?.name ?? '');
  const tree = useBoard((s) => s.tree);
  const deps = useBoard((s) => s.deps);
  const violated = useBoard((s) => s.violated);
  const dependencyMode = useBoard((s) => s.board?.dependencyMode ?? 'none');
  const critical = useBoard((s) => s.critical);
  const selection = useBoard((s) => s.selection);
  const focusedId = useBoard((s) => s.focusedId);
  const people = useWorkspace((s) => s.people);
  const ready = status === 'ready';

  const paneRef = useRef<HTMLDivElement>(null);
  const ctx = useRef<PaneCtx | null>(null);
  const [cells] = useState<GanttCells>(() => ({
    tip: createCell<TipTarget | null>(null),
    active: createCell<string | null>(null),
    tipHover: createCell(false),
  }));
  const [marker, setMarker] = useState<{ day: number; key: number; shown: boolean } | null>(null);
  const [printFit, setPrintFit] = useState<{ scale: TimeScale; zoom: number } | null>(null);
  const instrId = useId();

  // The ghost bars come from a version being previewed, else the picked baseline.
  const ghosts = useMemo(
    () => ghostSource({ preview, baselineRows, baselines }, prefs.baselineId),
    [preview, baselineRows, baselines, prefs.baselineId],
  );
  const baselineShown = ghosts !== null;

  // ---- axis ------------------------------------------------------------------

  const span = useMemo(() => {
    function* pairs(): Generator<readonly [string | null, string | null]> {
      for (const d of derived.values()) yield [d.start, d.end];
      if (ghosts) for (const b of ghosts.rows.values()) yield [b.start, b.end];
    }
    const s = spanOf(pairs());
    if (marker === null) return s;
    return s ? { min: Math.min(s.min, marker.day), max: Math.max(s.max, marker.day) } : null;
  }, [derived, ghosts, marker]);

  const scale = printFit?.scale ?? prefs.scale;
  const zoom = printFit?.zoom ?? prefs.zoom;
  const minWidth = Math.max(0, (viewWidth ?? 0) - tableWidth);
  const axis = useMemo(
    () => buildAxis({ span, today, scale, zoom, minWidth }),
    [span, today, scale, zoom, minWidth],
  );
  const rows = useMemo(() => headerRows(axis), [axis]);
  const lines = useMemo(() => monthLines(axis), [axis]);
  const calendarBg = useMemo(() => calendarBackground(axis, mask), [axis, mask]);

  // ---- arrows ----------------------------------------------------------------

  const anchors = useMemo(
    () => buildAnchors(model, axis, baselineShown),
    [model, axis, baselineShown],
  );
  const arrows = useMemo<ArrowGeom[]>(() => {
    if (!prefs.showDependencies) return [];
    const links = [...deps.values()].map((d) => ({
      id: d.id,
      predId: d.predId,
      succId: d.succId,
      type: d.type,
      violated: violated.has(d.id),
      strict: effectiveStrictness(d, dependencyMode) === 'strict',
    }));
    return layoutArrows(links, (id) =>
      resolveEndpoint(id, model, anchors, (x) => tree.ancestorsOf(x)),
    );
  }, [prefs.showDependencies, deps, violated, dependencyMode, model, anchors, tree]);

  // ---- latest props for the native handlers ------------------------------------

  useLayoutEffect(() => {
    ctx.current = {
      model,
      axis,
      prefs,
      setPrefs,
      canEdit,
      tableWidth,
      onOpenItem,
      baselineShown,
      ready,
    };
  });

  const onGoto = useCallback((day: number) => {
    setMarker({ day, key: Date.now(), shown: true });
  }, []);
  useEffect(() => {
    if (!marker) return;
    const t = setTimeout(
      () => setMarker((m) => (m && m.key === marker.key ? { ...m, shown: false } : m)),
      MARKER_MS,
    );
    return () => clearTimeout(t);
  }, [marker]);

  const view = useGanttView({
    pane: paneRef,
    scroller,
    ctx,
    axis,
    ready,
    prefs,
    tableWidth,
    onGoto,
  });
  useImperativeHandle(
    apiRef,
    () => ({
      scrollToToday: view.scrollToToday,
      goToDate: view.goToDate,
      fit: view.fit,
      zoomIn: () => view.zoomBy(1),
      zoomOut: () => view.zoomBy(-1),
    }),
    [view],
  );
  useGanttInteractions({ pane: paneRef, scroller, ctx, view, cells, store });
  useRipple(paneRef, ctx);

  // ---- print: fit the axis to the page, then put the screen back exactly -------

  useEffect(() => {
    let savedLeft: number | null = null;
    const before = () => {
      const c = ctx.current;
      if (!c) return;
      savedLeft = scroller.current?.scrollLeft ?? null;
      const fit = fitScale(c.axis.dataDays, Math.max(PRINT_MIN_PANE, PRINT_WIDTH - c.tableWidth));
      flushSync(() => setPrintFit(fit));
    };
    const after = () => {
      flushSync(() => setPrintFit(null));
      const sc = scroller.current;
      if (sc && savedLeft !== null) sc.scrollLeft = savedLeft;
      savedLeft = null;
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, [scroller]);

  // THE FRAME, NOT THE PANE, keeps the store's critical-path and baseline toggles
  // in step with prefs (BoardPage), because the frame is mounted in table-only view
  // too and also drops a stored baseline id that no longer exists. A second sync
  // here fetched every baseline twice.

  // ---- rows ------------------------------------------------------------------

  let roving: string | null = focusedId !== null && anchors.has(focusedId) ? focusedId : null;
  if (roving === null) roving = anchors.keys().next().value ?? null;

  const body = [];
  if (status === 'loading' && model.entries.length === 0) {
    for (let i = 0; i < SKELETON_ROWS; i += 1) {
      body.push(
        <div key={`sk${i}`} className="tl-gantt__row" style={{ height: ROW_H }} aria-hidden="true">
          <span
            className="tl-gantt__skel"
            style={{ left: `${8 + ((i * 37) % 30)}%`, width: `${12 + ((i * 53) % 22)}%` }}
          />
        </div>,
      );
    }
  }
  // A large board renders the window plus the focused row and the roving stop,
  // so keyboard focus always has its bar; gaps keep every row at its `top`.
  const pinned: number[] = [];
  for (const id of [focusedId, roving]) {
    const i = id === null ? undefined : model.indexOf.get(id);
    if (i !== undefined) pinned.push(i);
  }
  for (const item of renderPlan(model.entries, rowWindow, pinned)) {
    if (item.kind === 'gap') {
      body.push(
        <div
          key={item.key}
          className="tl-gantt__row tl-gantt__row--blank"
          style={{ height: item.height }}
          aria-hidden="true"
        />,
      );
      continue;
    }
    const entry = model.entries[item.index]!;
    if (entry.kind !== 'row') {
      body.push(
        <div
          key={entry.key}
          className="tl-gantt__row tl-gantt__row--blank"
          style={{ height: entry.height }}
        />,
      );
      continue;
    }
    const { row, d } = entry;
    const base = ghosts?.rows.get(row.id);
    body.push(
      <GanttRow
        key={entry.key}
        rowId={row.id}
        height={entry.height}
        level={entry.level}
        leaf={entry.leaf}
        milestone={row.milestone}
        start={d.start}
        end={d.end}
        pct={d.pct}
        status={d.status}
        late={d.late}
        name={row.name}
        num={row.num}
        owner={row.ownerId ? (people.get(row.ownerId)?.name ?? null) : null}
        workingDays={d.durationDays}
        hue={hueFor(d.status, tree.byId.get(entry.groupId)?.color, prefs.colourBy).key}
        critical={critical?.has(row.id) ?? false}
        selected={selection.has(row.id)}
        tabbable={row.id === roving}
        editable={canEdit && entry.leaf && (d.start !== null || d.end !== null)}
        axisStart={axis.start}
        ppd={axis.ppd}
        today={today}
        mask={mask}
        baseline={baselineShown}
        ghostKey={preview?.versionId ?? null}
        hasBase={base !== undefined}
        baseStart={base?.start ?? null}
        baseEnd={base?.end ?? null}
        describedBy={canEdit ? instrId : undefined}
      />,
    );
  }

  const bodyHeight = Math.max(
    model.totalHeight,
    status === 'loading' && model.entries.length === 0 ? SKELETON_ROWS * ROW_H : 0,
  );
  const todayX =
    axis.today >= axis.start && axis.today <= axis.end
      ? dayToX(axis, axis.today) + axis.ppd / 2
      : null;
  const markerX = marker ? dayToX(axis, marker.day) + axis.ppd / 2 : null;
  const headerMarker = useMemo(
    () =>
      marker && marker.shown && markerX !== null
        ? { x: markerX, label: formatDay(fromDay(marker.day), today), key: marker.key }
        : null,
    [marker, markerX, today],
  );
  const hasRows = tree.order.length > 0;
  const empty =
    ready && axis.span === null
      ? hasRows
        ? {
            title: 'No item has dates yet',
            hint: 'Add a start and end date in the table, or open an item and set them.',
          }
        : { title: 'Bars appear here once items have dates.', hint: null }
      : null;

  const style = {
    width: axis.width,
    ['--tl-split' as string]: `${tableWidth}px`,
    ['--tl-ppd' as string]: String(axis.ppd),
  } as CSSProperties;

  return (
    <div
      ref={paneRef}
      className="tl-gantt"
      role="group"
      aria-roledescription="Gantt chart"
      aria-label={`${boardName || 'Board'} timeline`}
      aria-busy={status === 'loading' ? true : undefined}
      data-scale={axis.scale}
      data-editable={canEdit ? '' : undefined}
      style={style}
    >
      <GanttHeader
        upper={rows.upper}
        lower={rows.lower}
        calendarBg={calendarBg}
        todayX={todayX}
        todayLong={formatDayLong(today)}
        flipToday={todayX !== null && todayX > axis.width - 64}
        marker={headerMarker}
        onZoom={view.zoomTo}
      />
      <div className="tl-gantt__body" style={{ height: bodyHeight }}>
        {calendarBg && (
          <div
            className="tl-gantt__calendar"
            aria-hidden="true"
            style={{ ['--tl-calendar-bg' as string]: calendarBg } as CSSProperties}
          />
        )}
        <div className="tl-gantt__grid" aria-hidden="true">
          {lines.map((l) => (
            <span
              key={l.key}
              className={`tl-gantt__gl${l.strong ? ' tl-gantt__gl--year' : ''}`}
              style={{ left: l.x }}
            />
          ))}
        </div>
        {todayX !== null && (
          <div className="tl-gantt__today" aria-hidden="true" style={{ left: todayX }} />
        )}
        {marker && marker.shown && markerX !== null && (
          <div
            key={marker.key}
            className="tl-gantt__marker"
            aria-hidden="true"
            style={{ left: markerX }}
          />
        )}
        {prefs.showDependencies && (
          <GanttArrows
            arrows={arrows}
            width={axis.width}
            height={bodyHeight}
            active={cells.active}
          />
        )}
        <div className="tl-gantt__ghosts" aria-hidden="true" />
        {body}
        <div className="tl-gantt__origin" aria-hidden="true" />
        <span className="tl-gantt__chip" aria-hidden="true" />
        <svg
          className="tl-gantt__rubber"
          aria-hidden="true"
          focusable="false"
          width={axis.width}
          height={bodyHeight}
        >
          <line />
        </svg>
        {empty && todayX !== null && (
          <div className="tl-gantt__empty" style={{ left: todayX }}>
            <p className="tl-gantt__empty-title">{empty.title}</p>
            {empty.hint && <p className="tl-gantt__empty-hint">{empty.hint}</p>}
          </div>
        )}
      </div>
      <GanttHScroll
        scroller={scroller}
        tableWidth={tableWidth}
        paneWidth={axis.width}
        viewWidth={viewWidth ?? 0}
      />
      {canEdit && (
        <p id={instrId} className="tl-gantt__sr">
          {BAR_INSTRUCTIONS}
        </p>
      )}
      <GanttTip tip={cells.tip} hover={cells.tipHover} model={model} ghosts={ghosts} />
    </div>
  );
}
