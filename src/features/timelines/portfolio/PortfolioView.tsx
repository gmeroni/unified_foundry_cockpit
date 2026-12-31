'use client';

// The portfolio timeline (plan §3.1, design §3.2): every live board as one
// summary bar, its groups and items beneath, on one shared axis. READ-ONLY: no
// handles, no editors, nothing draggable.
//
// DATA is GET /api/timelines/portfolio ({boards, rows, deps}); the summary bars
// are derived on the client with the engine (portfolioModel.ts). Filters (board,
// owner, co-owner, status) and the Dependencies toggle live in component state;
// WHICH BOARDS AND GROUPS ARE COLLAPSED IS PER USER and persists through the store's
// user prefs (`portfolioCollapsed`, in the same per-user localStorage record as the
// date format) rather than a second key. The user's `sub` comes from /access.
//
// LEVELS 1 2 3 are the board's own buttons (ui/LevelButtons.tsx) over the board's
// own helpers (Board/levels.ts), fed `portfolioLevelTree`: 1 = boards only, 2 = +
// groups, 3 = + items, across every live board whatever the filters. A press
// REPLACES `portfolioCollapsed`; a board or group chevron then edits that list, so
// the pressed button clears when the rows stop being uniform, exactly as on the
// board. Readers get them too: nothing here writes to the server.
//
// SCALE: FIT BY DEFAULT, THE BOARD'S CONTROLS AFTER. Fit is px/day = (scroller width - name
// gutter) / days on the axis, so the chart fills the frame (below a floor it scrolls). Zoom
// out, the scale select, Zoom in, Today and Fit after the Columns button use the board's
// scale ladder and header rows (portfolioScale.ts); the choice is per person
// (`portfolioScale`, null = Fit). Names stay pinned while the timeline scrolls sideways. LATE has no ring on the bar: the label's
// StatusBadge carries the flag and the word. GROUP HUES come from each group's own colour
// token, as on the board.
//
// WINDOWED WITHOUT SCROLL LISTENERS. Lines are cut into chunks of CHUNK rows at
// a fixed row height, so every chunk's height is known before it renders. Each
// chunk watches itself with an IntersectionObserver (800px margin) and renders
// its rows only while near the viewport; a far chunk is an empty box of the
// same height. Where there is no IntersectionObserver (jsdom, old browsers)
// every chunk renders.
//
// FILTERS SHARE ONE SHELL: Boards and Status (CheckFilter) use the same sm Button + top-layer
// Popup as the people filters, so Esc, outside click and focus return behave identically.
//
// THE COLUMN BAND (RQ-0020). A Columns button in the toolbar opens the board's own
// Columns menu (table/ColumnsMenu.tsx) over the six `portfolioColumns()`: Owner,
// Co-owner, Status, Start, End, % done. What is OFF persists per user in
// `portfolioHiddenColumns` (localStorage, no server call; readers get it too). The
// factory set hides all six, so the view is unchanged until someone opens the menu.
// A shown column is a header cell plus one cell per line, between the name cell and
// the track; each is sticky-left at its own offset so the band travels with the name.
// The gutter the scale, the `--tl-pf-gutter` variable and the dependency overlay use is
// GUTTER + the band's width, so bars stay under their lines. A shown Status or Owner
// column replaces the badge or avatar in the name cell (the value would print twice).
// Cell text is `portfolioColumnText`; a board line's Owner cell lists the board's UF Key
// Contacts (RQ-0018), titled "Key contacts", and its name cell shows them as avatars.
//
// TABULAR MODE (RQ-0019). A Hierarchy / Tabular switch in the toolbar (SegSwitch) sets
// `portfolioMode` in the user prefs (localStorage, no server call; readers get it too).
// Tabular is one flat row per leaf task (`buildTabularLines`): Project, L1, L2, L3 cells
// replace the name cell, then the band columns, then the bars on the same axis. The
// filters are the same state in both modes. Levels are disabled (nothing folds) and
// `portfolioCollapsed` is left alone, so Hierarchy comes back as it was. Project, Owner,
// Start, End and Status headers sort (click: ascending, again: descending, again: default
// order); the sort is component state, not stored. The band follows the person's Columns
// choice, except that the untouched factory set (all off and never arranged:
// `portfolioColumnOrder` empty) shows Owner, Status, Start, End. The menu then shows those
// four as on, so the first click edits what is on screen instead of replacing it, and
// switching the last column off leaves the band empty rather than bringing the four back.
//
// THE BAND KEEPS THE PERSON'S ORDER (table/columnOrder.ts): a column switched on joins the
// right end of the band, and the Columns menu reorders (drag, or Alt+Up / Alt+Down).
//
// BOARD ROWS ARE INK, NOT HUE (`--c-text-muted`): a board is a summary, and the
// eight group hues belong to the groups and items beneath. Status is a word and
// a shape (StatusBadge), never the bar's colour.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { TL_STATUSES, TL_STATUS_LABEL } from '@/domain/timelines';
import type { TlAccess } from '@/domain/timelines';
import { todayIso } from '@/features/timelines/engine';
import type { DateFormat } from '@/features/timelines/engine';
import {
  Banner,
  Button,
  ChevronIcon,
  EmptyState,
  SegSwitch,
  Select,
  Toggle,
} from '@/components/ui';
import { DEFAULT_PORTFOLIO_HIDDEN, useUserPrefs, useWorkspace } from '@/features/timelines/state';
import type { ColumnKey, TimeScale } from '@/features/timelines/state';
import { FitIcon, ZoomInIcon, ZoomOutIcon } from '../board/boardIcons';
import { SCALE_LABEL, SCALES } from '../gantt/axis';
import { useJsonResource } from '../activity/useJsonResource';
import { boardHref } from '../home/homeModel';
import { useElementWidth } from '../hooks/useElementWidth';
import { collapsedForLevel, shownLevel } from '../board/levels';
import type { ShownLevel } from '../board/levels';
import { Avatar } from '../ui/Avatar';
import { KeyContactAvatars } from '../ui/KeyContactAvatars';
import { LevelButtons } from '../ui/LevelButtons';
import { PeopleFilter } from '../ui/PersonPicker';
import { Popup } from '../ui/Popup';
import { StatusBadge } from '../ui/StatusBadge';
import { bandWidth, portfolioColumns } from '../table/columns';
import type { ColumnDef } from '../table/columns';
import { shownKeys } from '../table/columnOrder';
import type { ColumnLayout } from '../table/columnOrder';
import { useColumnsMenu } from '../table/useColumnsMenu';
import {
  barBox,
  buildLinks,
  buildPortfolioAxis,
  buildPortfolioLines,
  buildTabularLines,
  chunkRanges,
  emptyFilter,
  isFiltered,
  portfolioColumnText,
  portfolioLevelTree,
  sortTabularLines,
  TAB_PATH_HEADERS,
} from './portfolioModel';
import {
  dayAt,
  LAND_FRACTION,
  portfolioHeader,
  scrollFor,
  shownScale,
  stepScale,
} from './portfolioScale';
import type {
  PAxis,
  PLine,
  PortfolioData,
  PortfolioFilter,
  StatusFilterValue,
  TabLine,
  TabSortDir,
  TabSortKey,
} from './portfolioModel';

const ROW_H = 32;
const BOARD_H = 36;
const HEAD_H = 56;
// The name cell's width; the column band adds its own width on top.
const GUTTER = 320;
const CHUNK = 40;
// Breathing room kept right of the last week so the final bar is not flush with the frame.
const FIT_MARGIN = 16;
const SCALE_OPTIONS = SCALES.map((s) => ({ value: s, label: SCALE_LABEL[s] }));

/** A band cell's width and its sticky-left offset (the name cell's width plus the cells before it). */
const colBox = (cols: readonly ColumnDef[], i: number, base = GUTTER): CSSProperties => ({
  inlineSize: cols[i].width,
  insetInlineStart: base + bandWidth(cols.slice(0, i)),
});

// Tabular: the four path cells (Project, L1, L2, L3) take the name cell's place.
const PATH_W = [150, 130, 130, 130] as const;
const PATH_TOTAL = PATH_W.reduce((a, b) => a + b, 0);
const pathLeft = (i: number): number => PATH_W.slice(0, i).reduce((a, b) => a + b, 0);
const SORTABLE: Record<string, TabSortKey> = {
  owner: 'owner',
  start: 'start',
  end: 'end',
  status: 'status',
};
const MODE_OPTIONS = [
  { value: 'hierarchy', label: 'Hierarchy' },
  { value: 'tabular', label: 'Tabular' },
];

const heightOf = (l: PLine): number => (l.kind === 'board' ? BOARD_H : ROW_H);

/** The factory band: every column off, never arranged. */
const FACTORY_LAYOUT: ColumnLayout = { hidden: DEFAULT_PORTFOLIO_HIDDEN, order: [] };
/** What Tabular shows for the factory band: Owner, Status, Start, End. */
const TABULAR_DEFAULT: ColumnLayout = { hidden: ['coOwner', 'pct'], order: [] };

function CheckFilter<V extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: V; label: string }[];
  value: V[];
  onChange(v: V[]): void;
}) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const toggle = (v: V) =>
    onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <>
      <Button
        ref={setAnchor}
        variant="secondary"
        size="sm"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {label}
        {value.length > 0 ? ` · ${value.length}` : ''}
      </Button>
      {open && anchor ? (
        <Popup
          anchor={anchor}
          onClose={() => setOpen(false)}
          role="dialog"
          label={label}
          className="tl-picker"
          width={240}
        >
          <div className="tl-pf__checks">
            {options.map((o) => (
              <label key={o.value} className="tl-pf__check">
                <input
                  type="checkbox"
                  checked={value.includes(o.value)}
                  onChange={() => toggle(o.value)}
                />
                {o.label}
              </label>
            ))}
            {options.length === 0 ? <span className="tl-muted">Nothing to filter yet.</span> : null}
          </div>
        </Popup>
      ) : null}
    </>
  );
}

function Chunk({ height, children }: { height: number; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), {
      rootMargin: '800px 0px',
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className="tl-pf__chunk" style={{ height }}>
      {near ? children : null}
    </div>
  );
}

function Line({
  line,
  axis,
  index,
  cols,
  dateFormat,
  onToggle,
}: {
  line: PLine;
  axis: PAxis | null;
  index: number;
  cols: readonly ColumnDef[];
  dateFormat: DateFormat;
  onToggle(id: string): void;
}) {
  const people = useWorkspace((s) => s.people);
  const shows = (k: ColumnKey): boolean => cols.some((c) => c.key === k);
  const person = line.ownerId === null ? null : (people.get(line.ownerId) ?? null);
  const contacts = line.contacts.map((c) => ({
    label: c.label,
    person: people.get(c.personId) ?? null,
  }));
  const box = axis ? barBox(axis, line) : null;
  const hue = { '--tl-bar': `var(--tl-group-${line.hue})` } as CSSProperties;
  return (
    <div
      className={`tl-pf__row tl-pf__row--${line.kind}`}
      role="row"
      aria-rowindex={index + 2}
      aria-level={line.kind === 'board' ? 1 : line.kind === 'group' ? 2 : 3}
      style={{ height: heightOf(line), ...hue }}
    >
      <div className="tl-pf__name" role="rowheader">
        {line.kind === 'board' ? (
          <button
            type="button"
            className="tl-pf__toggle"
            aria-expanded={!line.collapsed}
            aria-label={`${line.name}, ${line.collapsed ? 'expand' : 'collapse'} board`}
            onClick={() => onToggle(line.boardId)}
          >
            <ChevronIcon dir={line.collapsed ? 'right' : 'down'} />
          </button>
        ) : line.kind === 'group' && line.rowId !== null && line.childCount > 0 ? (
          <button
            type="button"
            className="tl-pf__toggle"
            aria-expanded={!line.collapsed}
            aria-label={`${line.name}, ${line.collapsed ? 'expand' : 'collapse'} group`}
            onClick={() => onToggle(line.rowId as string)}
          >
            <ChevronIcon dir={line.collapsed ? 'right' : 'down'} />
          </button>
        ) : line.kind === 'group' ? (
          <span className="tl-pf__togglegap" aria-hidden="true" />
        ) : null}
        <span className="tl-pf__label">
          {line.num !== null ? <span className="tl-pf__num">#{line.num}</span> : null}
          {line.kind === 'board' ? (
            <a href={boardHref(line.boardId, 'portfolio')}>{line.name}</a>
          ) : (
            line.name
          )}
        </span>
        {shows('status') ? null : <StatusBadge status={line.status} late={line.late} size="sm" />}
        {person && !shows('owner') ? <Avatar person={person} size={20} /> : null}
        {contacts.length > 0 && !shows('owner') ? <KeyContactAvatars contacts={contacts} /> : null}
      </div>
      {cols.map((c, i) => {
        const text = portfolioColumnText(c.key, line, { people, dateFormat });
        const title =
          c.key === 'owner' && line.kind === 'board' && contacts.length > 0
            ? `Key contacts: ${contacts.map((k) => `${k.person?.name ?? 'Former user'} (${k.label})`).join(', ')}`
            : text;
        return (
          <div
            key={c.key}
            className={`tl-pf__col${c.align === 'right' ? ' is-right' : ''}${i === cols.length - 1 ? ' is-last' : ''}`}
            role="gridcell"
            style={{ ...colBox(cols, i) }}
            title={title || undefined}
          >
            {text}
          </div>
        );
      })}
      <div className="tl-pf__track" role="gridcell" style={{ width: axis?.width ?? 0 }}>
        {box ? (
          line.milestone ? (
            <span className="tl-pf__ms" style={{ left: box.x }} role="img" aria-label="Milestone" />
          ) : (
            <span
              className={`tl-pf__bar tl-pf__bar--${line.kind}${line.narrowed ? ' is-narrowed' : ''}`}
              style={{ left: box.x, width: box.w }}
              title={
                line.narrowed
                  ? `Filtered: ${line.narrowed.kept} of ${line.narrowed.total} tasks`
                  : undefined
              }
            >
              <span
                className="tl-pf__fill"
                style={{ width: `${Math.max(0, Math.min(100, line.pct))}%` }}
              />
            </span>
          )
        ) : (
          <span className="tl-pf__nodates">No dates</span>
        )}
      </div>
    </div>
  );
}

function TabRow({
  line,
  prevProject,
  axis,
  index,
  cols,
  dateFormat,
}: {
  line: TabLine;
  prevProject: string | null;
  axis: PAxis | null;
  index: number;
  cols: readonly ColumnDef[];
  dateFormat: DateFormat;
}) {
  const people = useWorkspace((s) => s.people);
  const box = axis ? barBox(axis, line) : null;
  const hue = { '--tl-bar': `var(--tl-group-${line.hue})` } as CSSProperties;
  return (
    <div
      className={`tl-pf__row tl-pf__row--tab${line.kind === 'board' ? ' tl-pf__row--bare' : ''}`}
      role="row"
      aria-rowindex={index + 2}
      style={{ height: ROW_H, ...hue }}
    >
      {line.path.map((text, i) => (
        <div
          key={TAB_PATH_HEADERS[i]}
          className={`tl-pf__col tl-pf__path${i === 0 && text === prevProject ? ' is-repeat' : ''}${i === 3 ? ' is-last' : ''}`}
          role={i === 0 ? 'rowheader' : 'gridcell'}
          style={{ inlineSize: PATH_W[i], insetInlineStart: pathLeft(i) }}
          title={text || undefined}
        >
          {i === 0 && text !== '' ? (
            <a href={boardHref(line.boardId, 'portfolio')}>{text}</a>
          ) : (
            text
          )}
        </div>
      ))}
      {cols.map((c, i) => {
        const text =
          line.kind === 'board' ? '' : portfolioColumnText(c.key, line, { people, dateFormat });
        return (
          <div
            key={c.key}
            className={`tl-pf__col${c.align === 'right' ? ' is-right' : ''}${i === cols.length - 1 ? ' is-last' : ''}`}
            role="gridcell"
            style={colBox(cols, i, PATH_TOTAL)}
            title={text || undefined}
          >
            {text}
          </div>
        );
      })}
      <div className="tl-pf__track" role="gridcell" style={{ width: axis?.width ?? 0 }}>
        {box && line.kind !== 'board' ? (
          line.milestone ? (
            <span className="tl-pf__ms" style={{ left: box.x }} role="img" aria-label="Milestone" />
          ) : (
            <span className="tl-pf__bar tl-pf__bar--item" style={{ left: box.x, width: box.w }}>
              <span
                className="tl-pf__fill"
                style={{ width: `${Math.max(0, Math.min(100, line.pct))}%` }}
              />
            </span>
          )
        ) : line.kind === 'board' ? null : (
          <span className="tl-pf__nodates">No dates</span>
        )}
      </div>
    </div>
  );
}

export function PortfolioView() {
  const feed = useJsonResource<PortfolioData>('/api/timelines/portfolio');
  const access = useJsonResource<TlAccess>('/api/timelines/access');
  const timeZone = useWorkspace((s) => s.settings.timezone);
  const { prefs, update } = useUserPrefs(access.data?.sub ?? '');
  const [filter, setFilter] = useState<PortfolioFilter>(emptyFilter);
  const [showDeps, setShowDeps] = useState(false);
  const [columnsAnchor, setColumnsAnchor] = useState<HTMLButtonElement | null>(null);
  const allCols = useMemo(() => portfolioColumns(), []);
  const tabular = prefs.portfolioMode === 'tabular';
  // Untouched: every column off and never arranged. Tabular fills it with Owner, Status,
  // Start and End, and the menu shows that set as the one to edit.
  const untouched =
    prefs.portfolioColumnOrder.length === 0 &&
    DEFAULT_PORTFOLIO_HIDDEN.every((k) => prefs.portfolioHiddenColumns.includes(k));
  const layout = useMemo<ColumnLayout>(
    () =>
      tabular && untouched
        ? TABULAR_DEFAULT
        : { hidden: prefs.portfolioHiddenColumns, order: prefs.portfolioColumnOrder },
    [tabular, untouched, prefs.portfolioHiddenColumns, prefs.portfolioColumnOrder],
  );
  const shownCols = useMemo(() => {
    const byKey = new Map(allCols.map((c) => [c.key, c]));
    return shownKeys(
      allCols.map((c) => c.key),
      layout,
    ).flatMap((k) => byKey.get(k) ?? []);
  }, [allCols, layout]);
  const band = bandWidth(shownCols);
  const nameW = tabular ? PATH_TOTAL : GUTTER;
  const people = useWorkspace((s) => s.people);
  const [sort, setSort] = useState<{ key: TabSortKey; dir: TabSortDir } | null>(null);
  const clickSort = (key: TabSortKey) =>
    setSort((s) =>
      s?.key !== key ? { key, dir: 'asc' } : s.dir === 'asc' ? { key, dir: 'desc' } : null,
    );
  const columnsMenu = useColumnsMenu({
    layout,
    cockpit: false,
    columns: allCols,
    defaultLayout: tabular ? TABULAR_DEFAULT : FACTORY_LAYOUT,
    // An empty order is "Show default columns": store the factory band, which is
    // untouched again (so Tabular shows its four). Anything else is the person's arrangement.
    onChange: ({ hidden, order }) =>
      update(
        order.length === 0
          ? { portfolioHiddenColumns: [...DEFAULT_PORTFOLIO_HIDDEN], portfolioColumnOrder: [] }
          : { portfolioHiddenColumns: hidden, portfolioColumnOrder: order },
      ),
  });

  const today = todayIso(timeZone);
  const collapsed = useMemo(() => new Set(prefs.portfolioCollapsed), [prefs.portfolioCollapsed]);
  const data = feed.data;
  const lines: PLine[] = useMemo(() => {
    if (!data) return [];
    if (!tabular) return buildPortfolioLines(data, filter, collapsed, today);
    const flat = buildTabularLines(data, filter, today);
    return sort ? sortTabularLines(flat, sort.key, sort.dir, people) : flat;
  }, [data, filter, collapsed, today, tabular, sort, people]);
  const [measureRef, scrollerWidth] = useElementWidth<HTMLDivElement>(1310);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const setScroller = useCallback(
    (el: HTMLDivElement | null) => {
      scrollerRef.current = el;
      measureRef(el);
    },
    [measureRef],
  );
  // AUTO-FIT: a first pass at one px/day only counts the days; the scale then divides the
  // measured scroller width (less the name gutter) over them, as the board's Auto-fit does.
  const days = useMemo(() => buildPortfolioAxis(lines, today, 1)?.days ?? 0, [lines, today]);
  const view = Math.max(0, scrollerWidth - nameW - band);
  const shown = shownScale(prefs.portfolioScale, days, view - FIT_MARGIN);
  const ppd = shown.ppd;
  // Fit already fills the width; a chosen scale runs the axis on to the frame's edge.
  const fillTo = shown.fitted ? 0 : view;
  const axis = useMemo(
    () => buildPortfolioAxis(lines, today, ppd, fillTo),
    [lines, today, ppd, fillTo],
  );
  const header = useMemo(
    () => (axis ? portfolioHeader(axis, shown.scale, today) : null),
    [axis, shown.scale, today],
  );

  // A zoom or scale change puts the date that was at `frac` of the timeline back at
  // `frac`; Today lands today at LAND_FRACTION. Applied after the new axis is laid out.
  const landing = useRef<{ day: number; frac: number } | null>(null);
  const setScale = (next: { scale: TimeScale; zoom: number } | null) => {
    const el = scrollerRef.current;
    landing.current = next && el ? { day: dayAt(el.scrollLeft, view, ppd, 0.5), frac: 0.5 } : null;
    update({ portfolioScale: next });
    if (!next && el) el.scrollLeft = 0;
  };
  const goToday = () => {
    const el = scrollerRef.current;
    if (el && axis?.todayX != null) el.scrollLeft = scrollFor(axis.todayX, view, LAND_FRACTION);
  };
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    const land = landing.current;
    if (!el || !land) return;
    landing.current = null;
    el.scrollLeft = scrollFor(land.day * ppd, view, land.frac);
  }, [ppd, view]);
  const links = useMemo(
    () => (data && axis && showDeps ? buildLinks(lines, data.deps, axis, data) : []),
    [data, axis, showDeps, lines],
  );

  // Board ids and group row ids share the one list; a level press rewrites it whole.
  const toggleRow = (id: string) =>
    update({
      portfolioCollapsed: collapsed.has(id)
        ? prefs.portfolioCollapsed.filter((x) => x !== id)
        : [...prefs.portfolioCollapsed, id],
    });
  const levelTree = useMemo(() => (data ? portfolioLevelTree(data) : null), [data]);
  const level = useMemo(
    () => (levelTree ? shownLevel(levelTree, prefs.portfolioCollapsed) : null),
    [levelTree, prefs.portfolioCollapsed],
  );
  const setLevel = (n: ShownLevel) => {
    if (levelTree) update({ portfolioCollapsed: collapsedForLevel(levelTree, n) });
  };

  const boardOptions = useMemo(
    () =>
      (data?.boards ?? [])
        .filter((b) => !b.archived)
        .sort((a, b) => a.position - b.position)
        .map((b) => ({ value: b.id, label: b.name })),
    [data],
  );
  const statusOptions: { value: StatusFilterValue; label: string }[] = [
    ...TL_STATUSES.map((s) => ({ value: s as StatusFilterValue, label: TL_STATUS_LABEL[s] })),
    { value: 'late', label: 'Late' },
  ];

  const offsets = useMemo(() => {
    const out: number[] = [];
    let y = 0;
    for (const l of lines) {
      out.push(y);
      y += tabular ? ROW_H : heightOf(l);
    }
    return { tops: out, total: y };
  }, [lines, tabular]);

  if (feed.status === 'error') {
    return (
      <main className="tl-portfolio">
        <Banner
          type="critical"
          title="The portfolio did not load. Nothing you saved is affected."
          detail="Check the connection and retry."
          action={
            <Button variant="secondary" size="sm" onClick={feed.reload}>
              Retry
            </Button>
          }
        />
      </main>
    );
  }

  const sortState = (k: TabSortKey): 'ascending' | 'descending' | 'none' =>
    sort?.key !== k ? 'none' : sort.dir === 'asc' ? 'ascending' : 'descending';
  const sortButton = (label: string, k: TabSortKey) => (
    <button type="button" className="tl-pf__sort" onClick={() => clickSort(k)}>
      {label}
      <span aria-hidden="true">
        {sort?.key === k ? (sort.dir === 'asc' ? ' \u2191' : ' \u2193') : ''}
      </span>
    </button>
  );
  const filtered = isFiltered(filter);
  const chunks = chunkRanges(lines.length, CHUNK);

  return (
    <main className="tl-portfolio" aria-busy={feed.status === 'loading'}>
      <div className="tl-pf__tools" role="toolbar" aria-label="Portfolio filters">
        <CheckFilter
          label="Boards"
          options={boardOptions}
          value={filter.boards}
          onChange={(boards) => setFilter({ ...filter, boards })}
        />
        <PeopleFilter
          label="Owner"
          value={filter.owners}
          onChange={(owners) => setFilter({ ...filter, owners })}
        />
        <PeopleFilter
          label="Co-owner"
          value={filter.coOwners}
          onChange={(coOwners) => setFilter({ ...filter, coOwners })}
        />
        <CheckFilter
          label="Status"
          options={statusOptions}
          value={filter.statuses}
          onChange={(statuses) => setFilter({ ...filter, statuses })}
        />
        <SegSwitch
          label="Portfolio layout"
          options={MODE_OPTIONS}
          value={prefs.portfolioMode}
          onChange={(v) => update({ portfolioMode: v === 'tabular' ? 'tabular' : 'hierarchy' })}
        />
        <Toggle checked={showDeps} onChange={setShowDeps} label="Dependencies" />
        <LevelButtons level={level} onLevel={setLevel} disabled={levelTree === null || tabular} />
        <Button
          ref={setColumnsAnchor}
          variant="secondary"
          size="sm"
          title="Choose the columns to show"
          aria-haspopup="menu"
          aria-expanded={columnsMenu.isOpen}
          onClick={() => columnsAnchor && columnsMenu.open(columnsAnchor)}
        >
          Columns
        </Button>
        <div className="tl-pf__zoom" role="group" aria-label="Timeline scale">
          <button
            type="button"
            className="ui-btn ui-btn--ghost ui-btn--icon tl-iconbtn"
            aria-label="Zoom out"
            title="Zoom out"
            disabled={!axis}
            onClick={() => setScale(stepScale(shown, -1))}
          >
            <ZoomOutIcon />
          </button>
          <Select
            size="sm"
            ariaLabel="Scale"
            value={shown.scale}
            options={SCALE_OPTIONS}
            disabled={!axis}
            onChange={(v) => setScale({ scale: v as TimeScale, zoom: 1 })}
          />
          <button
            type="button"
            className="ui-btn ui-btn--ghost ui-btn--icon tl-iconbtn"
            aria-label="Zoom in"
            title="Zoom in"
            disabled={!axis}
            onClick={() => setScale(stepScale(shown, 1))}
          >
            <ZoomInIcon />
          </button>
          <Button
            variant="secondary"
            size="sm"
            disabled={axis?.todayX == null}
            title={axis?.todayX == null ? 'Today is outside every board' : undefined}
            onClick={goToday}
          >
            Today
          </Button>
          <button
            type="button"
            className="ui-btn ui-btn--ghost ui-btn--icon tl-iconbtn"
            aria-label="Fit"
            title="Fit every board"
            aria-pressed={shown.fitted}
            disabled={!axis}
            onClick={() => setScale(null)}
          >
            <FitIcon />
          </button>
        </div>
      </div>
      {columnsMenu.menu}

      <p className="tl-sr" role="status">
        {feed.status === 'loading'
          ? 'Loading portfolio'
          : tabular
            ? `${lines.length} rows in ${new Set(lines.map((l) => l.boardId)).size} projects`
            : `${lines.filter((l) => l.kind === 'board').length} boards shown`}
      </p>

      {feed.status === 'loading' ? (
        <ol className="tl-act__skeleton" aria-hidden="true">
          {Array.from({ length: 8 }, (_, i) => (
            <li key={i} style={{ '--w': `${40 + ((i * 13) % 40)}%` } as CSSProperties} />
          ))}
        </ol>
      ) : null}

      {feed.status === 'ready' && lines.length === 0 ? (
        filtered ? (
          <EmptyState
            title="No board matches these filters"
            hint={summary(filter, boardOptions)}
            action={<Button onClick={() => setFilter(emptyFilter())}>Show all boards</Button>}
          />
        ) : (
          <EmptyState title="No boards yet" hint="Boards appear here when a writer creates them." />
        )
      ) : null}

      {feed.status === 'ready' && lines.length > 0 ? (
        <div
          className="tl-pf"
          style={
            {
              '--tl-pf-name': `${nameW}px`,
              '--tl-pf-gutter': `${nameW + band}px`,
              '--tl-pf-head': `${HEAD_H}px`,
            } as CSSProperties
          }
        >
          <div className="tl-pf__scroller" ref={setScroller}>
            <div
              className="tl-pf__inner"
              role="table"
              aria-label="Portfolio timeline"
              aria-rowcount={lines.length + 1}
            >
              <div className="tl-pf__head" role="row" aria-rowindex={1}>
                {tabular ? (
                  TAB_PATH_HEADERS.map((h, i) => (
                    <div
                      key={h}
                      className={`tl-pf__col tl-pf__col--head${i === 3 ? ' is-last' : ''}`}
                      role="columnheader"
                      aria-sort={i === 0 ? sortState('project') : undefined}
                      style={{ inlineSize: PATH_W[i], insetInlineStart: pathLeft(i) }}
                    >
                      {i === 0 ? sortButton(h, 'project') : h}
                    </div>
                  ))
                ) : (
                  <div className="tl-pf__name tl-pf__name--head" role="columnheader">
                    Board
                  </div>
                )}
                {shownCols.map((c, i) => (
                  <div
                    key={c.key}
                    className={`tl-pf__col tl-pf__col--head${c.align === 'right' ? ' is-right' : ''}${i === shownCols.length - 1 ? ' is-last' : ''}`}
                    role="columnheader"
                    aria-sort={tabular && SORTABLE[c.key] ? sortState(SORTABLE[c.key]) : undefined}
                    style={colBox(shownCols, i, nameW)}
                  >
                    {tabular && SORTABLE[c.key] ? sortButton(c.label, SORTABLE[c.key]) : c.label}
                  </div>
                ))}
                <div
                  className="tl-pf__axis"
                  role="columnheader"
                  style={{ width: axis?.width ?? 0 }}
                >
                  {axis ? (
                    <>
                      <div className="tl-pf__months">
                        {header?.upper.map((c) => (
                          <span
                            key={c.key}
                            style={{ left: c.x, width: c.w }}
                            title={c.label === c.full ? undefined : c.full}
                          >
                            {c.label}
                          </span>
                        ))}
                      </div>
                      <div className="tl-pf__weeks">
                        {header?.lower.map((c) => (
                          <span
                            key={c.key}
                            style={{ left: c.x, width: c.w }}
                            title={c.label === c.full ? undefined : c.full}
                          >
                            {c.label}
                          </span>
                        ))}
                      </div>
                    </>
                  ) : null}
                </div>
              </div>

              <div className="tl-pf__body" style={{ height: offsets.total }}>
                {chunks.map((c) => {
                  const top = offsets.tops[c.from] ?? 0;
                  const end =
                    c.to >= lines.length ? offsets.total : (offsets.tops[c.to] ?? offsets.total);
                  return (
                    <div key={c.from} className="tl-pf__chunkpos" style={{ top }}>
                      <Chunk height={end - top}>
                        {lines
                          .slice(c.from, c.to)
                          .map((l, i) =>
                            tabular ? (
                              <TabRow
                                key={l.key}
                                line={l as TabLine}
                                prevProject={
                                  c.from + i > 0 ? (lines[c.from + i - 1] as TabLine).path[0] : null
                                }
                                axis={axis}
                                cols={shownCols}
                                dateFormat={prefs.dateFormat}
                                index={c.from + i}
                              />
                            ) : (
                              <Line
                                key={l.key}
                                line={l}
                                axis={axis}
                                cols={shownCols}
                                dateFormat={prefs.dateFormat}
                                index={c.from + i}
                                onToggle={toggleRow}
                              />
                            ),
                          )}
                      </Chunk>
                    </div>
                  );
                })}

                {axis ? (
                  <svg
                    className="tl-pf__overlay"
                    style={{ left: nameW + band, width: axis.width, height: offsets.total }}
                    aria-hidden="true"
                    focusable="false"
                  >
                    {axis.todayX !== null ? (
                      <line
                        className="tl-pf__today"
                        x1={axis.todayX}
                        x2={axis.todayX}
                        y1={0}
                        y2={offsets.total}
                      />
                    ) : null}
                    {links.map((k) => {
                      const y1 = (offsets.tops[k.fromRow] ?? 0) + ROW_H / 2;
                      const y2 = (offsets.tops[k.toRow] ?? 0) + ROW_H / 2;
                      const mid = k.x1 + 6;
                      return (
                        <path
                          key={k.key}
                          className={`tl-pf__link${k.violated ? ' is-violated' : ''}`}
                          d={`M${k.x1} ${y1} H${mid} V${y2} H${k.x2}`}
                        />
                      );
                    })}
                  </svg>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

function summary(f: PortfolioFilter, boards: { value: string; label: string }[]): string {
  const parts: string[] = [];
  if (f.boards.length > 0)
    parts.push(
      `Boards: ${f.boards.map((id) => boards.find((b) => b.value === id)?.label ?? id).join(', ')}`,
    );
  if (f.owners.length > 0) parts.push(`Owner: ${f.owners.length} selected`);
  if (f.coOwners.length > 0) parts.push(`Co-owner: ${f.coOwners.length} selected`);
  if (f.statuses.length > 0)
    parts.push(
      `Status: ${f.statuses.map((s) => (s === 'late' ? 'Late' : TL_STATUS_LABEL[s])).join(', ')}`,
    );
  return parts.join(' · ');
}
