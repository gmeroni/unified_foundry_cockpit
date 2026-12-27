'use client';

// The report header a printed or PDF board carries (RQ-0013, design.md §4.9):
// board name, export time, view, filters, columns, levels and sort, so the page
// says which selection produced it. Words come from printModel.ts.
//
// PRINT ONLY. `.tl-printhead` is display: none on screen and block in
// `@media print` (timelines.css), so it is out of the accessibility tree and the
// layout on screen; the screen board is unchanged.
//
// THE TIME IS THE PRINT'S. `now` is re-read on `beforeprint` (flushSync, so the
// DOM holds it before the browser snapshots the page), whichever way the print
// started: the board menu or Ctrl+P.
//
// THE GANTT LEGEND PRINTS HERE, in Split and Gantt views. As a caption above the
// Gantt pane it pushed the Gantt rows below the table rows beside them. It
// lists the colours for the board's Colour by choice (RQ-0006).

import { useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import type { TlPerson } from '@/domain/timelines';
import { legendGroups, type DateFormat, type TlTree } from '@/features/timelines/engine';
import type { ViewMode, ViewPrefs } from '@/features/timelines/state';
import { Legend } from '../ui/Legend';
import { printSummary } from './printModel';

export interface BoardPrintHeaderProps {
  boardName: string;
  prefs: Pick<
    ViewPrefs,
    'filter' | 'hiddenColumns' | 'columnOrder' | 'collapsed' | 'sort' | 'colourBy'
  >;
  view: ViewMode;
  tree: TlTree;
  people: ReadonlyMap<string, TlPerson>;
  cockpit: boolean;
  dateFormat: DateFormat;
  timeZone: string;
}

export function BoardPrintHeader(p: BoardPrintHeaderProps) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const before = () => flushSync(() => setNow(new Date()));
    window.addEventListener('beforeprint', before);
    return () => window.removeEventListener('beforeprint', before);
  }, []);

  const s = useMemo(
    () =>
      printSummary({
        boardName: p.boardName,
        now,
        timeZone: p.timeZone,
        dateFormat: p.dateFormat,
        view: p.view,
        filter: p.prefs.filter,
        people: p.people,
        hiddenColumns: p.prefs.hiddenColumns,
        columnOrder: p.prefs.columnOrder,
        cockpit: p.cockpit,
        collapsed: p.prefs.collapsed,
        tree: p.tree,
        sort: p.prefs.sort,
      }),
    [
      p.boardName,
      now,
      p.timeZone,
      p.dateFormat,
      p.view,
      p.prefs.filter,
      p.people,
      p.prefs.hiddenColumns,
      p.prefs.columnOrder,
      p.cockpit,
      p.prefs.collapsed,
      p.tree,
      p.prefs.sort,
    ],
  );

  const groups = useMemo(() => legendGroups(p.tree), [p.tree]);

  return (
    <section className="tl-printhead" aria-label="Print summary" data-testid="print-header">
      <h2 className="tl-printhead__title">{s.title}</h2>
      <p className="tl-printhead__when">Exported {s.exportedAt}</p>
      <dl className="tl-printhead__list">
        <div>
          <dt>View</dt>
          <dd>{s.view}</dd>
        </div>
        <div>
          <dt>Filters</dt>
          <dd>
            {s.filters.map((f) => (
              <span key={f} className="tl-printhead__line">
                {f}
              </span>
            ))}
          </dd>
        </div>
        <div>
          <dt>Columns</dt>
          <dd>
            {s.columns.join(', ')}
            {s.columnsNote ? <span className="tl-printhead__note"> ({s.columnsNote})</span> : null}
          </dd>
        </div>
        <div>
          <dt>Levels</dt>
          <dd>{s.levels}</dd>
        </div>
        <div>
          <dt>Sort</dt>
          <dd>{s.sort}</dd>
        </div>
      </dl>
      {p.view !== 'table' ? (
        <div className="tl-printhead__legend">
          <Legend inline mode={p.prefs.colourBy} groups={groups} />
        </div>
      ) : null}
    </section>
  );
}
