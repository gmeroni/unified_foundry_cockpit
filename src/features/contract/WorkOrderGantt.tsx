'use client';

// The Work Order Gantt — the Work orders section's second view.
//
// THE ROADMAP'S GRAMMAR, REDRAWN FOR A DIFFERENT UNIT. One row per bar, a sticky
// name gutter, FY / quarter / month rows that stick, quarter and month rules down
// the field, a Today line whose tag flips left near the right edge, and a bounded
// scroller (`data-wide`) when the months do not fit. The Roadmap's own hook for
// that is not exported and is not this file's to move, so the measurement is
// restated here, small, with the same reasoning: compare the grid with the card
// that holds the scroller, not with the scroller, or the attribute flips on every
// measurement (the scroller's padding differs between the two modes).
//
// WHAT IS DIFFERENT. A row is a Work Order and its bar is its TERM, placed by
// the day on one absolutely positioned track (workOrderGanttModel.ts says why);
// the Roadmap's rows are projects whose segments are whole quarters in a CSS
// grid. A row opens (Collapse) into one strip per project on that order, and
// the strip is where the hand-off shows: a quarter on THIS order is solid, a
// quarter on ANOTHER order is an outline that prints that order's code, a
// quarter on none is the pipeline hatch. Three marks, three channels (fill,
// outline + text, hatch): never colour alone.
//
// ONE TAB STOP PER ROW, THE GUTTER BUTTON. It expands the row, and its focus also
// raises the tooltip the bar's hover raises. The bar is an `img` carrying the
// same facts as its accessible name, so a screen reader meets the term, the
// length and the value without having to expand anything. The tooltip itself is
// aria-hidden: it would be the same sentence read twice.
//
// NO MONEY ON THE BAR (DESIGN.md rule 13). The effective value is in the tooltip
// and the accessible name, and in the table beside this view; the bar prints the
// code, 6px past its end, and nothing on its fill.
//
// CLOSED ORDERS ARE BEHIND "Archive · N closed", the ledger's own disclosure, and
// differ from open ones in shape as well as ink (squared ends, not a pill).
//
// MOTION. Bars grow from their start edge once, when the panel is first shown
// (CSS, on mount: a re-render replays nothing), 40ms apart, capped so the last
// one starts at 140ms and the whole reveal ends inside 400ms. Reduced motion: a
// fade. A row's projects open with Collapse. Nothing loops.

import Link from 'next/link';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ChevronIcon, Collapse } from '@/components/ui';
import { formatMoney } from '@/lib/format';
import type { Project } from '@/domain/types';
import type { SowLine } from './contractModel';
import {
  MONTH_MIN_PX,
  barFacts,
  buildWoGantt,
  type GanttBar,
  type GanttCell,
  type GanttSeg,
} from './workOrderGanttModel';

/** The Financials settings panel that holds the Work Order dates (features/data, `Panel id="wo"`). */
export const WO_SETTINGS_HREF = '/data#wo';

export interface WorkOrderGanttProps {
  sows: ReadonlyArray<SowLine>;
  projects: ReadonlyArray<Project>;
  /** 'YYYY-MM-DD'. Handed in, so the view stays as pure as the model. */
  today: string;
}

/** See the header: restated from RoadmapField's useOverflowsX, which is not exported. */
function useWideAxis(active: boolean) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);

  useEffect(() => {
    const scroll = scrollRef.current;
    const grid = gridRef.current;
    const band = scroll?.parentElement;
    if (!scroll || !grid || !band || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const pad = getComputedStyle(band);
      const room =
        band.clientWidth - parseFloat(pad.paddingLeft || '0') - parseFloat(pad.paddingRight || '0');
      setWide(grid.offsetWidth > room + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(band);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [active]);

  return { scrollRef, gridRef, wide };
}

const pctStyle = (left: number, width: number): CSSProperties => ({
  left: `${left}%`,
  width: `${width}%`,
});

/** A strip segment, inset 1px a side so two adjacent quarters stay two marks. */
const segStyle = (left: number, width: number): CSSProperties => ({
  left: `calc(${left}% + 1px)`,
  width: `calc(${width}% - 2px)`,
});

function segLabel(s: GanttSeg, thisCode: string): string {
  if (s.kind === 'this') return `${s.quarter}: contracted to ${thisCode}`;
  if (s.kind === 'other') return `${s.quarter}: contracted to ${s.code}, another work order`;
  return `${s.quarter}: pipeline, not yet contracted`;
}

function Tip({ bar }: { bar: GanttBar }) {
  const length =
    bar.months === null ? 'open-ended' : `${bar.months} ${bar.months === 1 ? 'month' : 'months'}`;
  return (
    <div className="wg-tip" aria-hidden="true" style={{ '--wg-l': bar.left } as CSSProperties}>
      <span className="wg-tip__code">{bar.code}</span>
      {bar.label && <span className="wg-tip__label">{bar.label}</span>}
      <span className="wg-tip__row">
        {bar.term} · {length}
      </span>
      <span className="wg-tip__row">
        {bar.projectCount} {bar.projectCount === 1 ? 'project' : 'projects'}
        {bar.closed ? ' · Closed' : ''}
      </span>
      <span className="wg-tip__row num">{formatMoney(bar.effective)} contracted</span>
    </div>
  );
}

interface RowProps {
  bar: GanttBar;
  open: boolean;
  onToggle: () => void;
  /** Reveal order among the open rows; null = no entrance (archive rows). */
  index: number | null;
  tipUp: boolean;
}

function WoRow({ bar, open, onToggle, index, tipUp }: RowProps) {
  const subId = `wg-sub-${bar.code}`;
  const expandable = bar.projectCount > 0;
  const nameBody = (
    <>
      <span className="wg-name__chev" aria-hidden="true">
        {expandable && <ChevronIcon dir={open ? 'down' : 'right'} />}
      </span>
      <span className="wg-name__text">
        <span className="wg-name__code">{bar.code}</span>
        {bar.label && <span className="wg-name__label">{bar.label}</span>}
        <span className="wg-name__meta">
          {bar.projectCount} {bar.projectCount === 1 ? 'project' : 'projects'}
        </span>
      </span>
    </>
  );

  const barClass =
    'wg-bar' + (bar.closed ? ' wg-bar--closed' : '') + (bar.openEnded ? ' wg-bar--openended' : '');
  const reveal =
    index === null
      ? undefined
      : ({ animationDelay: `${Math.min(index * 40, 140)}ms` } as CSSProperties);

  return (
    <div className={'wg-group' + (bar.closed ? ' wg-group--closed' : '')}>
      <div className="wg-row" data-tip={tipUp ? 'up' : 'down'}>
        {expandable ? (
          <button
            type="button"
            className="wg-name wg-name--btn focus-ring-inset"
            aria-expanded={open}
            aria-controls={subId}
            onClick={onToggle}
          >
            {nameBody}
          </button>
        ) : (
          <div className="wg-name">{nameBody}</div>
        )}
        <div className="wg-track">
          <div
            className={barClass}
            style={pctStyle(bar.left, bar.width)}
            role="img"
            aria-label={`${barFacts(bar)} ${formatMoney(bar.effective)} contracted.`}
          >
            <span className="wg-bar__fill" style={reveal} />
          </div>
          {bar.codeSide !== 'none' && (
            <span
              className={'wg-bar__code wg-bar__code--' + bar.codeSide}
              style={
                bar.codeSide === 'right'
                  ? { left: `${bar.left + bar.width}%` }
                  : { right: `${100 - bar.left}%` }
              }
              aria-hidden="true"
            >
              {bar.code}
            </span>
          )}
          <Tip bar={bar} />
        </div>
      </div>
      {expandable && (
        <Collapse open={open} id={subId}>
          <ul className="wg-sub">
            {bar.projects.map((p) => (
              <li key={p.id} className="wg-subrow">
                <div className="wg-name wg-name--sub">
                  <Link className="wg-name__link focus-ring" href={`/demand#project-card-${p.id}`}>
                    {p.name}
                  </Link>
                </div>
                <div className="wg-track wg-track--sub">
                  {p.segs.map((s) => (
                    <span
                      key={s.quarter}
                      className={`wg-seg wg-seg--${s.kind}`}
                      style={segStyle(s.left, s.width)}
                      role="img"
                      aria-label={segLabel(s, bar.code)}
                      title={segLabel(s, bar.code)}
                    >
                      {s.kind === 'other' && <span className="wg-seg__code">{s.code}</span>}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </Collapse>
      )}
    </div>
  );
}

function HeadRow({ cells, kind }: { cells: GanttCell[]; kind: 'fy' | 'q' | 'm' }) {
  return (
    <div className={`wg-hrow wg-hrow--${kind}`}>
      <div className="wg-hcells">
        {cells.map((c) => (
          <span
            key={c.key}
            className={`wg-hcell wg-hcell--${kind}`}
            style={pctStyle(c.left, c.width)}
          >
            {c.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export function WorkOrderGantt({ sows, projects, today }: WorkOrderGanttProps) {
  const g = buildWoGantt({ sows, projects, today });
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [archiveOpen, setArchiveOpen] = useState(false);
  const { scrollRef, gridRef, wide } = useWideAxis(!g.empty);

  if (g.empty) {
    return (
      <div className="card ct-card wg-card">
        <p className="wg-empty">
          No work order has a start date yet, so there is nothing to place on a calendar.{' '}
          <Link className="wg-link focus-ring" href={WO_SETTINGS_HREF}>
            Add dates in Financials settings
          </Link>
        </p>
      </div>
    );
  }

  const all = [...g.open, ...g.closed].filter((b) => b.projectCount > 0).map((b) => b.code);
  const allOpen = all.length > 0 && all.every((c) => expanded.has(c));
  const toggle = (code: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  const setAll = (on: boolean) => setExpanded(on ? new Set(all) : new Set());

  const style = {
    '--wg-months': g.monthCount,
    '--wg-col-min': `${MONTH_MIN_PX}px`,
    ...(g.today ? { '--wg-today': g.today.left } : null),
  } as CSSProperties;

  // The last row on screen raises its tooltip upward: below it there is only the
  // card's edge, and the card clips.
  const lastCode =
    archiveOpen && g.closed.length > 0
      ? g.closed[g.closed.length - 1]!.code
      : g.open[g.open.length - 1]?.code;

  return (
    <div className="card ct-card wg-card">
      <div className="wg-tools">
        {all.length > 0 && (
          <button type="button" className="wg-textbtn focus-ring" onClick={() => setAll(!allOpen)}>
            {allOpen ? 'Collapse all' : 'Expand all'}
          </button>
        )}
        <ul className="wg-legend" aria-label="Project strips">
          <li>
            <span className="wg-key wg-key--this" aria-hidden="true" />
            On this work order
          </li>
          <li>
            <span className="wg-key wg-key--other" aria-hidden="true" />
            On another
          </li>
          <li>
            <span className="wg-key wg-key--pipeline" aria-hidden="true" />
            Pipeline
          </li>
        </ul>
      </div>

      <div className="wg-scroll" ref={scrollRef} data-wide={wide ? '' : undefined}>
        <div className="wg-grid" ref={gridRef} style={style} data-reveal="">
          <div className="wg-head">
            <div className="wg-corner">Work order</div>
            <div className="wg-hrows">
              <HeadRow cells={g.years} kind="fy" />
              <HeadRow cells={g.quarters} kind="q" />
              <HeadRow cells={g.monthCells} kind="m" />
              <div className="wg-hrow wg-hrow--t">
                <div className="wg-hcells">
                  {g.today && (
                    <span className="wg-today-h" style={{ left: `${g.today.left}%` }}>
                      <span
                        className={'wg-today__tag' + (g.today.flip ? ' wg-today__tag--flip' : '')}
                      >
                        Today
                      </span>
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="wg-rules" aria-hidden="true">
            {g.monthCells.map((c) =>
              c.left === 0 ? null : (
                <span
                  key={c.key}
                  className={
                    'wg-rule ' +
                    (g.quarters.some((q) => q.left === c.left) ? 'wg-rule--q' : 'wg-rule--m')
                  }
                  style={{ left: `${c.left}%` }}
                />
              ),
            )}
            {g.today && <span className="wg-today" style={{ left: `${g.today.left}%` }} />}
          </div>

          <div className="wg-body">
            {g.open.map((b, i) => (
              <WoRow
                key={b.code}
                bar={b}
                open={expanded.has(b.code)}
                onToggle={() => toggle(b.code)}
                index={i}
                tipUp={b.code === lastCode}
              />
            ))}

            {g.closed.length > 0 && (
              <>
                <div className="wg-arch">
                  <div className="wg-arch__in">
                    <button
                      type="button"
                      className="ct-wo__toggle focus-ring"
                      aria-expanded={archiveOpen}
                      aria-controls="wg-archive"
                      onClick={() => setArchiveOpen((v) => !v)}
                    >
                      <ChevronIcon dir={archiveOpen ? 'down' : 'right'} />
                      Archive · {g.closed.length} closed
                    </button>
                  </div>
                </div>
                <Collapse open={archiveOpen} id="wg-archive">
                  {g.closed.map((b) => (
                    <WoRow
                      key={b.code}
                      bar={b}
                      open={expanded.has(b.code)}
                      onToggle={() => toggle(b.code)}
                      index={null}
                      tipUp={b.code === lastCode}
                    />
                  ))}
                </Collapse>
              </>
            )}
          </div>
        </div>
      </div>

      {g.undated.length > 0 && (
        <div className="wg-undated">
          <span className="wg-undated__t">No term set</span>
          <span className="wg-undated__codes">
            {g.undated.map((u) => (
              <span key={u.code} className="wg-undated__code" title={u.label ?? undefined}>
                {u.code}
              </span>
            ))}
          </span>
          <Link className="wg-link focus-ring" href={WO_SETTINGS_HREF}>
            Add dates in Financials settings
          </Link>
        </div>
      )}
    </div>
  );
}

export default WorkOrderGantt;
