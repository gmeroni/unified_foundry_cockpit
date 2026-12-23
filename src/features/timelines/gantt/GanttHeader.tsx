'use client';

/**
 * The Gantt's sticky two-row time header, 56px (24 + 32) so it equals the
 * table's header and both panes' first rows align (design.md §4.2, §13 #10).
 *
 * YEAR AND MONTH LABELS ARE BUTTONS THAT ZOOM IN (year → month scale on that
 * year, month → day scale on that month). They are mouse shortcuts with
 * `tabIndex={-1}`: a month-scale header holds three dozen of them, and as Tab
 * stops they would stand between the toolbar and the bars. Their keyboard twins
 * are the toolbar's scale select and Go to date, so nothing is mouse-only.
 *
 * THE UPPER LABEL STICKS. Each upper band's label is `position: sticky` against
 * the table gutter (`--tl-split`), so "December 2026" stays readable while its
 * band scrolls under the table.
 */

import { memo } from 'react';
import type { CSSProperties } from 'react';
import type { HeaderCell, ZoomTarget } from './axis';

export interface GanttHeaderProps {
  upper: readonly HeaderCell[];
  lower: readonly HeaderCell[];
  calendarBg: string | null;
  todayX: number | null;
  /** "18 December", spoken after "Today". */
  todayLong: string;
  flipToday: boolean;
  marker: { x: number; label: string; key: number } | null;
  onZoom(target: ZoomTarget): void;
}

const px = (n: number): string => `${Math.round(n * 100) / 100}px`;

function Label({
  cell,
  onZoom,
  band,
}: {
  cell: HeaderCell;
  onZoom(t: ZoomTarget): void;
  band: 'upper' | 'lower';
}) {
  const text = cell.label;
  if (cell.zoom) {
    const target = cell.zoom;
    return (
      <button
        type="button"
        tabIndex={-1}
        className={`tl-gantt__zoom tl-gantt__zoom--${band}`}
        aria-label={`Zoom to ${target.name}`}
        title={`Zoom to ${target.name}`}
        onClick={() => onZoom(target)}
      >
        {text}
      </button>
    );
  }
  return (
    <span className="tl-gantt__label" title={text === cell.full ? undefined : cell.full}>
      {cell.sub !== undefined ? (
        <>
          <span className="tl-gantt__num">{text}</span>
          <span className="tl-gantt__wd">{cell.sub}</span>
        </>
      ) : (
        text
      )}
    </span>
  );
}

// A LABEL THE TODAY PILL WOULD HALF COVER IS HIDDEN, NOT LEFT AS A FRAGMENT. The
// opaque pill sits on the lower band; a tick label beneath it read as "1" for 14.
// The pill names the date itself (its screen-reader text), so nothing is lost.
const PILL_HALF = 24;
const LABEL_HALF = 12;
function underPill(labelX: number, todayX: number | null, flip: boolean | undefined): boolean {
  if (todayX === null) return false;
  const pillCentre = flip ? todayX - 4 - PILL_HALF : todayX;
  return Math.abs(labelX - pillCentre) < PILL_HALF + LABEL_HALF;
}

export const GanttHeader = memo(function GanttHeader(p: GanttHeaderProps) {
  return (
    <div className="tl-gantt__head">
      <div className="tl-gantt__upper">
        {p.upper.map((c) => (
          <div
            key={c.key}
            className={`tl-gantt__band${c.strong ? ' tl-gantt__band--year' : ''}`}
            style={{ left: px(c.x), width: px(c.w) }}
          >
            <Label cell={c} onZoom={p.onZoom} band="upper" />
          </div>
        ))}
      </div>
      <div
        className="tl-gantt__lower"
        style={
          p.calendarBg
            ? ({ ['--tl-calendar-bg' as string]: p.calendarBg } as CSSProperties)
            : undefined
        }
      >
        {p.lower.map((c) => (
          <div
            key={c.key}
            className={`tl-gantt__cell${c.strong ? ' tl-gantt__cell--year' : ''}${
              underPill(c.x + c.w / 2, p.todayX, p.flipToday) ? ' tl-gantt__cell--under-pill' : ''
            }`}
            style={{ left: px(c.x), width: px(c.w) }}
          >
            <Label cell={c} onZoom={p.onZoom} band="lower" />
          </div>
        ))}
        {p.todayX !== null && (
          <span
            className={`tl-gantt__pill${p.flipToday ? ' tl-gantt__pill--flip' : ''}`}
            style={{ left: px(p.todayX) }}
            data-gantt="today-pill"
          >
            Today<span className="tl-gantt__sr">, {p.todayLong}</span>
          </span>
        )}
        {p.marker && (
          <span
            key={p.marker.key}
            className="tl-gantt__pill tl-gantt__pill--marker"
            style={{ left: px(p.marker.x) }}
            aria-hidden="true"
          >
            {p.marker.label}
          </span>
        )}
      </div>
    </div>
  );
});
