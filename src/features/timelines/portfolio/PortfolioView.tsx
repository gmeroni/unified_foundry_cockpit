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
// SCALE AUTO-FITS: px/day = (scroller width - name gutter) / days on the axis, so the chart
// fills the frame (below a floor it scrolls). LATE has no ring on the bar: the label's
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
// Cell text is `portfolioColumnText`; a board line's owner is the project lead.
//
// BOARD ROWS ARE INK, NOT HUE (`--c-text-muted`): a board is a summary, and the
// eight group hues belong to the groups and items beneath. Status is a word and
// a shape (StatusBadge), never the bar's colour.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { TL_STATUSES, TL_STATUS_LABEL } from '@/domain/timelines';
import type { TlAccess } from '@/domain/timelines';
import { todayIso } from '@/features/timelines/engine';
import type { DateFormat } from '@/features/timelines/engine';
import { Banner, Button, ChevronIcon, EmptyState, Toggle } from '@/components/ui';
import { DEFAULT_PORTFOLIO_HIDDEN, useUserPrefs, useWorkspace } from '@/features/timelines/state';
import type { ColumnKey } from '@/features/timelines/state';
import { useJsonResource } from '../activity/useJsonResource';
import { boardHref } from '../home/homeModel';
import { useElementWidth } from '../hooks/useElementWidth';
import { collapsedForLevel, shownLevel } from '../board/levels';
import type { ShownLevel } from '../board/levels';
import { Avatar } from '../ui/Avatar';
import { LevelButtons } from '../ui/LevelButtons';
import { PeopleFilter } from '../ui/PersonPicker';
import { Popup } from '../ui/Popup';
import { StatusBadge } from '../ui/StatusBadge';
import { bandWidth, portfolioColumns } from '../table/columns';
import type { ColumnDef } from '../table/columns';
import { useColumnsMenu } from '../table/useColumnsMenu';
import {
  barBox,
  buildLinks,
  buildPortfolioAxis,
  fitPpd,
  buildPortfolioLines,
  chunkRanges,
  emptyFilter,
  isFiltered,
  portfolioColumnText,
  portfolioLevelTree,
} from './portfolioModel';
import type {
  PAxis,
  PLine,
  PortfolioData,
  PortfolioFilter,
  StatusFilterValue,
} from './portfolioModel';

const ROW_H = 32;
const BOARD_H = 36;
const HEAD_H = 56;
// The name cell's width; the column band adds its own width on top.
const GUTTER = 320;
const CHUNK = 40;
// Breathing room kept right of the last week so the final bar is not flush with the frame.
const FIT_MARGIN = 16;
// Week labels need about this much room each; a narrower week keeps its tick but drops the number.
const WEEK_LABEL_PX = 26;

/** A band cell's width and its sticky-left offset (the name cell's width plus the cells before it). */
const colBox = (cols: readonly ColumnDef[], i: number): CSSProperties => ({
  inlineSize: cols[i].width,
  insetInlineStart: GUTTER + bandWidth(cols.slice(0, i)),
});

const heightOf = (l: PLine): number => (l.kind === 'board' ? BOARD_H : ROW_H);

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
      </div>
      {cols.map((c, i) => {
        const text = portfolioColumnText(c.key, line, { people, dateFormat });
        const title =
          c.key === 'owner' && line.kind === 'board' && text !== ''
            ? `Project lead: ${text}`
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

export function PortfolioView() {
  const feed = useJsonResource<PortfolioData>('/api/timelines/portfolio');
  const access = useJsonResource<TlAccess>('/api/timelines/access');
  const timeZone = useWorkspace((s) => s.settings.timezone);
  const { prefs, update } = useUserPrefs(access.data?.sub ?? '');
  const [filter, setFilter] = useState<PortfolioFilter>(emptyFilter);
  const [showDeps, setShowDeps] = useState(false);
  const [columnsAnchor, setColumnsAnchor] = useState<HTMLButtonElement | null>(null);
  const allCols = useMemo(() => portfolioColumns(), []);
  const cols = useMemo(
    () => allCols.filter((c) => !prefs.portfolioHiddenColumns.includes(c.key)),
    [allCols, prefs.portfolioHiddenColumns],
  );
  const band = bandWidth(cols);
  const columnsMenu = useColumnsMenu({
    hidden: prefs.portfolioHiddenColumns,
    cockpit: false,
    columns: allCols,
    defaultHidden: DEFAULT_PORTFOLIO_HIDDEN,
    onChange: (hidden) => update({ portfolioHiddenColumns: hidden }),
  });

  const today = todayIso(timeZone);
  const collapsed = useMemo(() => new Set(prefs.portfolioCollapsed), [prefs.portfolioCollapsed]);
  const data = feed.data;
  const lines = useMemo(
    () => (data ? buildPortfolioLines(data, filter, collapsed, today) : []),
    [data, filter, collapsed, today],
  );
  const [scrollerRef, scrollerWidth] = useElementWidth<HTMLDivElement>(1310);
  // AUTO-FIT: a first pass at one px/day only counts the days; the scale then divides the
  // measured scroller width (less the name gutter) over them, as the board's Auto-fit does.
  const days = useMemo(() => buildPortfolioAxis(lines, today, 1)?.days ?? 0, [lines, today]);
  const ppd = fitPpd(days, scrollerWidth - GUTTER - band - FIT_MARGIN);
  const axis = useMemo(() => buildPortfolioAxis(lines, today, ppd), [lines, today, ppd]);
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
      y += heightOf(l);
    }
    return { tops: out, total: y };
  }, [lines]);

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
        <Toggle checked={showDeps} onChange={setShowDeps} label="Dependencies" />
        <LevelButtons level={level} onLevel={setLevel} disabled={levelTree === null} />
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
      </div>
      {columnsMenu.menu}

      <p className="tl-sr" role="status">
        {feed.status === 'loading'
          ? 'Loading portfolio'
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
              '--tl-pf-name': `${GUTTER}px`,
              '--tl-pf-gutter': `${GUTTER + band}px`,
              '--tl-pf-head': `${HEAD_H}px`,
            } as CSSProperties
          }
        >
          <div className="tl-pf__scroller" ref={scrollerRef}>
            <div
              className="tl-pf__inner"
              role="table"
              aria-label="Portfolio timeline"
              aria-rowcount={lines.length + 1}
            >
              <div className="tl-pf__head" role="row" aria-rowindex={1}>
                <div className="tl-pf__name tl-pf__name--head" role="columnheader">
                  Board
                </div>
                {cols.map((c, i) => (
                  <div
                    key={c.key}
                    className={`tl-pf__col tl-pf__col--head${c.align === 'right' ? ' is-right' : ''}${i === cols.length - 1 ? ' is-last' : ''}`}
                    role="columnheader"
                    style={colBox(cols, i)}
                  >
                    {c.label}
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
                        {axis.months.map((m) => (
                          <span key={m.x} style={{ left: m.x, width: m.width }}>
                            {m.width >= 48 ? m.label : ''}
                          </span>
                        ))}
                      </div>
                      <div className="tl-pf__weeks">
                        {axis.weeks.map((w, wi) => (
                          <span key={w.x} style={{ left: w.x }}>
                            {wi % Math.max(1, Math.ceil(WEEK_LABEL_PX / (7 * axis.ppd))) === 0
                              ? w.label
                              : ''}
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
                        {lines.slice(c.from, c.to).map((l, i) => (
                          <Line
                            key={l.key}
                            line={l}
                            axis={axis}
                            cols={cols}
                            dateFormat={prefs.dateFormat}
                            index={c.from + i}
                            onToggle={toggleRow}
                          />
                        ))}
                      </Chunk>
                    </div>
                  );
                })}

                {axis ? (
                  <svg
                    className="tl-pf__overlay"
                    style={{ left: GUTTER + band, width: axis.width, height: offsets.total }}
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
