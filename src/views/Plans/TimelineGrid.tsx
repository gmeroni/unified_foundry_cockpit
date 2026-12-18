'use client';

// THE GANTT: one CSS grid -- a name gutter, then one column per WEEK -- of ONE
// plan. It is the Roadmap's field (src/views/Roadmap/RoadmapField.tsx) at a
// finer tick, and it keeps that file's three rules, whose arguments are there:
//
//   * ONE GRID, EVERY ITEM PLACED ON BOTH AXES. The axis, the hairlines, the
//     today rule and the bars cannot disagree about where a week is, because a
//     week is a grid column and there is only one of those. Nothing is
//     auto-placed: an overlay element that took a slot would shift every row.
//   * THE GUTTER IS STICKY AND OPAQUE, and names WRAP in it. A bar is only a bar;
//     what a task is called never depends on how long it runs.
//   * THE HEADER ROWS HAVE FIXED HEIGHTS, because the sticky offsets of the rows
//     under them have to know them.
//
// ONE DEPARTURE: the scroller here is always bounded and always a scroller.
// Where the Roadmap's horizon fits and its header sticks to the page, a plan
// runs for 26 to 60 weeks at a 30px minimum column, so it does not fit; and a
// plan has far more rows than the Roadmap, so the header sticks to the scroller
// and the scroller is capped to the viewport.
//
// STATUS IS FILL AND SHAPE, never colour (DESIGN.md: colour is never the only
// channel): done is solid, in progress is an outline filled to its percentage,
// not started is an outline, on hold is hatched. "Late" is a word. Every bar is
// an image with a text that says all of it; see describeTask.
//
// COLLAPSE STATE LIVES HERE, and the parent keys this component on the plan, so
// choosing another plan starts expanded without an effect to reset anything.

import { useMemo, useState } from 'react';
import { ChevronIcon } from '@/components/ui';
import type { PlanProject, PlanTaskStatus } from '@/domain/plan';
import {
  buildAxis,
  buildRows,
  clampPct,
  describeTask,
  formatDay,
  STATUS_LABEL,
  todayPosition,
  weekIndex,
  type TimelineRow,
} from './timelineModel';

export interface TimelineGridProps {
  plan: PlanProject;
  hideDone: boolean;
  today: string;
}

/** A tag in the last four columns hangs left of its rule; the grid clips on the right. */
const FLIP_WITHIN = 4;
/** Grid rows above the first task: months, weeks, the today marker. */
const HEADER_ROWS = 3;

const BAR_BY_STATUS: Record<PlanTaskStatus, string> = {
  'not-started': 'todo',
  'in-progress': 'prog',
  done: 'done',
  'on-hold': 'hold',
};

function Gutter({
  row,
  row0,
  open,
  onToggle,
}: {
  row: TimelineRow;
  row0: number;
  open: boolean;
  onToggle: () => void;
}) {
  const { task, span } = row;
  const dates = span
    ? span.start === span.end
      ? formatDay(span.start)
      : `${formatDay(span.start)} – ${formatDay(span.end)}`
    : 'No dates';
  return (
    <div
      className={`pt-g${row.kind === 'phase' ? ' pt-g--phase' : ''}${row0 > 0 ? ' pt-g--sep' : ''}`}
      style={{
        gridRow: HEADER_ROWS + 1 + row0,
        gridColumn: 1,
        ['--pt-depth' as string]: row.depth,
      }}
      data-pt="label"
    >
      {row.collapsible ? (
        <button
          type="button"
          className="pt-g__btn focus-ring-inset"
          aria-expanded={open}
          onClick={onToggle}
        >
          <ChevronIcon dir={open ? 'down' : 'right'} />
          <span className="pt-g__n">{task.name}</span>
        </button>
      ) : (
        <span className="pt-g__n">{task.name}</span>
      )}
      <span className="pt-g__s">
        <span className="num">{dates}</span>
        {/* THE STATUS IN WORDS, per row: a hatch is a channel a reader has to
            know, so no state is carried by the bar's pattern alone. A phase with
            tasks says how many of them are done instead. */}
        {row.collapsible ? (
          row.leafTotal > 0 && (
            <span className="num">
              {' '}
              · {row.leafDone} of {row.leafTotal} done
            </span>
          )
        ) : (
          <span className="num">
            {' '}
            · {STATUS_LABEL[task.status]}
            {task.status === 'in-progress' ? ` ${clampPct(task.pct)}%` : ''}
          </span>
        )}
        {row.late && (
          <>
            {/* The space keeps "0% Late" two words for a screen reader and a copy;
                the chip's margin is the visible gap. */}{' '}
            <span className="pt-late">Late</span>
          </>
        )}
      </span>
    </div>
  );
}

export function TimelineGrid({ plan, hideDone, today }: TimelineGridProps) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const axis = useMemo(() => buildAxis(plan.tasks), [plan.tasks]);
  const rows = useMemo(
    () => buildRows(plan.tasks, { hideDone, collapsed, today }),
    [plan.tasks, hideDone, collapsed, today],
  );

  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  if (!axis) {
    return (
      <p className="pt-note" role="status">
        None of this plan&rsquo;s tasks has a date, so there is nothing to draw on a timeline.
      </p>
    );
  }

  const weeks = axis.weeks.length;
  const bodyRows = Math.max(1, rows.length);
  const bodyFrom = HEADER_ROWS + 1;
  const bodySpan = `${bodyFrom} / span ${bodyRows}`;
  const col = (week: number) => week + 2;
  const monthStarts = new Set(axis.months.map((m) => m.startIndex));
  const todayAt = todayPosition(axis, today);
  const flip = todayAt !== null && todayAt.index > weeks - 1 - FLIP_WITHIN;
  const range = `${formatDay(axis.weeks[0])} to ${formatDay(axis.weeks[weeks - 1])}`;

  return (
    <div
      className="pt-scroll"
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scroll region must be focusable so a keyboard user can scroll it
      tabIndex={0}
      role="region"
      aria-label={`${plan.name} timeline, scrollable`}
    >
      <div
        className="pt-grid"
        style={{ ['--pt-cols' as string]: weeks }}
        role="group"
        aria-label={`${plan.name}, ${weeks} weeks from ${range}`}
        data-pt="grid"
        data-weeks={weeks}
        data-rows={rows.length}
      >
        {/* Hairlines first in DOM order so the bars paint over them. Column 0 is
            skipped: a rule on the first column line is the gutter's own edge. */}
        {axis.weeks.map((week, i) =>
          i === 0 ? null : (
            <div
              key={`wl-${week}`}
              aria-hidden="true"
              className={`pt-wl${monthStarts.has(i) ? ' pt-wl--m' : ''}`}
              style={{ gridColumn: col(i), gridRow: bodySpan }}
            />
          ),
        )}

        {/* ---- header: months, week ticks, the today marker ---------------- */}
        <div
          className="pt-head pt-corner"
          style={{ gridRow: `1 / span ${HEADER_ROWS}`, gridColumn: 1 }}
        >
          Task
        </div>
        {axis.months.map((band) => (
          <div
            key={band.key}
            className={`pt-head pt-hm${band.startIndex > 0 ? ' pt-head--ms' : ''}${band.span === 1 ? ' pt-hm--narrow' : ''}`}
            title={band.span === 1 ? band.full : undefined}
            style={{ gridRow: 1, gridColumn: `${col(band.startIndex)} / span ${band.span}` }}
          >
            {band.label}
          </div>
        ))}
        {axis.weeks.map((week, i) => (
          <div
            key={`hw-${week}`}
            className={`pt-head pt-hw num${monthStarts.has(i) && i > 0 ? ' pt-head--ms' : ''}`}
            title={`Week of ${formatDay(week)}`}
            style={{ gridRow: 2, gridColumn: col(i) }}
          >
            {Number(week.slice(8, 10))}
          </div>
        ))}
        {/* The marker row is one opaque strip with the tag on top, so rows can
            pass under it as they scroll. The tag is in the header and not in the
            body so "today" is still named when the first screen has scrolled. */}
        <div
          className="pt-head pt-hmark"
          style={{ gridRow: 3, gridColumn: '2 / -1' }}
          aria-hidden="true"
        />
        {todayAt && (
          <div
            className={`pt-mark${flip ? ' pt-mark--flip' : ''}`}
            data-pt="mark-today"
            style={{
              gridRow: 3,
              gridColumn: col(todayAt.index),
              ['--pt-today-frac' as string]: todayAt.fraction,
            }}
          >
            <span className="pt-tag num">Today · {formatDay(today, today)}</span>
          </div>
        )}

        {/* ---- rows --------------------------------------------------------- */}
        {rows.length === 0 && (
          <div className="pt-g pt-g--none" style={{ gridRow: bodyFrom, gridColumn: '1 / -1' }}>
            Every task is done, and Hide done is on.
          </div>
        )}

        {rows.slice(1).map((row, i) => (
          <div
            key={`sep-${row.task.id}`}
            className="pt-lsep"
            aria-hidden="true"
            style={{ gridRow: bodyFrom + i + 1, gridColumn: '2 / -1' }}
          />
        ))}

        {rows.map((row, i) => {
          const gridRow = bodyFrom + i;
          const { task, span } = row;
          const pct = clampPct(task.pct);
          const startAt = span ? weekIndex(axis, span.start) : 0;
          const endAt = span ? weekIndex(axis, span.end) : 0;
          const bar = row.collapsible ? 'span' : BAR_BY_STATUS[task.status];
          const text = describeTask(row);
          return (
            <div
              key={task.id}
              className="pt-row"
              role="group"
              aria-label={task.name}
              data-pt="row"
              data-row={i}
              data-status={task.status}
              data-late={row.late || undefined}
            >
              <Gutter row={row} row0={i} open={!row.collapsed} onToggle={() => toggle(task.id)} />
              {row.kind === 'phase' && (
                <div
                  className="pt-band"
                  aria-hidden="true"
                  style={{ gridRow, gridColumn: '2 / -1' }}
                />
              )}
              {span && (
                <div
                  className={`pt-bar pt-bar--${bar}`}
                  role="img"
                  aria-label={text}
                  title={text}
                  data-pt="bar"
                  data-status={task.status}
                  style={{
                    gridRow,
                    gridColumn: `${col(startAt)} / span ${endAt - startAt + 1}`,
                    ['--pt-p' as string]: `${pct}%`,
                  }}
                />
              )}
            </div>
          );
        })}

        {todayAt && (
          <div
            className="pt-today"
            aria-hidden="true"
            data-pt="today"
            style={{
              gridColumn: col(todayAt.index),
              gridRow: bodySpan,
              ['--pt-today-frac' as string]: todayAt.fraction,
            }}
          />
        )}
      </div>
    </div>
  );
}

export default TimelineGrid;
