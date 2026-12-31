'use client';

/**
 * One Gantt row box: exactly the row model's height, holding the row's mark
 * (bar, milestone or summary bracket), its baseline ghost and its label
 * (design.md §4.4). Memoised on primitive props only, so a 500-row board
 * re-renders just the rows whose dates, status, selection or focus changed;
 * the geometry is computed here, from those primitives, never stored.
 *
 * SHAPE CARRIES STATUS, THE HUE FOLLOWS THE COLOUR-BY MODE. To start is an
 * outline, In progress a track filled to %, Completed solid, On hold the fill
 * plus a hatch; every one wears `--tl-bar`. The row box sets it from `hue`
 * (features/timelines/engine/colourBy.ts): a group hue keeps the `data-group` attribute
 * the board always had, a status hue is `data-hue="status-…"` (RQ-0006). Late
 * is a flag and the end date in deficit ink after the bar, never a bar colour.
 *
 * NO TEXT ON A FILL. The name sits 6px right of the mark and is aria-hidden; the
 * bar's accessible name already says it, with every other fact.
 *
 * HANDLES EXIST ONLY FOR WRITERS ON LEAVES. A reader's bar and a container's
 * bracket render no handle element at all, not a hidden one.
 */

import { memo, useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type { CSSProperties } from 'react';
import type { IsoDate, TlLevel, TlStatus } from '@/domain/timelines';
import { toDay, workdays } from '@/features/timelines/engine';
import type { HueKey } from '@/features/timelines/engine';
import { useFindMarks } from '../board/findContext';
import { describeBar, formatDay } from './describe';
import { hitZones } from './drag';
import { baselineGeometry, markGeometry } from './geometry';
import { FlagGlyph } from './glyphs';
import { STATUS_CLASS } from './paneModel';

export interface GanttRowProps {
  rowId: string;
  height: number;
  level: TlLevel;
  leaf: boolean;
  milestone: boolean;
  start: IsoDate | null;
  end: IsoDate | null;
  pct: number;
  status: TlStatus;
  late: boolean;
  name: string;
  num: number;
  owner: string | null;
  workingDays: number | null;
  /** The row's hue key from hueFor: 'group-1'..'group-8' or 'status-todo'|'-prog'|'-done'|'-hold'. */
  hue: HueKey;
  critical: boolean;
  selected: boolean;
  /** The one bar with tabindex 0 (roving). */
  tabbable: boolean;
  editable: boolean;
  axisStart: number;
  ppd: number;
  today: IsoDate;
  mask: number;
  /** A baseline is shown on the board. */
  baseline: boolean;
  hasBase: boolean;
  baseStart: IsoDate | null;
  baseEnd: IsoDate | null;
  /** The previewed version's id while ghosts are a version's dates: a change morphs the ghost. */
  ghostKey: string | null;
  describedBy: string | undefined;
}

const px = (n: number): string => `${Math.round(n * 100) / 100}px`;

/**
 * FLIP for the version ghost: when the previewed version changes on a row that was
 * already drawn, the ghost travels from where it was (or from its live bar, if it
 * had none) to its new box. `transform` only, `--dur-4` `--ease-out`; the next pick
 * restarts it from the new layout, so a held arrow key never queues. Zoom, pan and
 * baseline switches leave `ghostKey` alone and never animate. Reduced motion: the
 * ghost swaps in place and the variance tick carries the change.
 */
function useGhostMorph(
  ref: RefObject<HTMLSpanElement | null>,
  ghost: { x: number; w: number } | null,
  live: { x: number; w: number } | null,
  key: string | null,
): void {
  const prev = useRef<{ box: { x: number; w: number } | null; key: string | null } | null>(null);
  useLayoutEffect(() => {
    const before = prev.current;
    prev.current = { box: ghost, key };
    const el = ref.current;
    if (el === null || ghost === null || key === null || before === null || before.key === key) {
      return;
    }
    const from = before.key !== null ? before.box : live;
    if (from === null || (from.x === ghost.x && from.w === ghost.w)) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.style.transition = 'none';
    el.style.transformOrigin = '0 50%';
    el.style.transform = `translateX(${from.x - ghost.x}px) scaleX(${ghost.w > 0 ? from.w / ghost.w : 1})`;
    void el.offsetWidth;
    el.style.transition = 'transform var(--dur-4) var(--ease-out)';
    el.style.transform = '';
  });
}

/** 'group-3' to '3', the attribute gantt.css has always keyed on; nothing for a status hue. */
const groupOf = (hue: HueKey): string | undefined =>
  hue.startsWith('group-') ? hue.slice(6) : undefined;

export const GanttRow = memo(function GanttRow(p: GanttRowProps) {
  const isFound = useFindMarks().currentId === p.rowId;
  const axis = { start: p.axisStart, ppd: p.ppd };
  const isMilestone = p.leaf && p.milestone;
  const mark = markGeometry(
    { start: p.start, end: p.end, leaf: p.leaf, level: p.level, milestone: isMilestone },
    axis,
    p.height,
    p.baseline,
  );
  const ghost =
    mark && p.baseline && p.hasBase
      ? baselineGeometry({ start: p.baseStart, end: p.baseEnd }, mark, axis)
      : null;
  const ghostRef = useRef<HTMLSpanElement>(null);
  useGhostMorph(ghostRef, ghost, mark, p.ghostKey);
  const drift =
    ghost && p.end !== null && p.baseEnd !== null
      ? Math.abs(workdays(toDay(p.baseEnd), toDay(p.end), p.mask)) >= 1
      : false;

  const lateDay = p.late ? (p.end ?? p.start) : null;
  const after = (
    <span className={`tl-bar__after${p.leaf ? '' : ' tl-bar__after--summary'}`} aria-hidden="true">
      {lateDay && (
        <span className="tl-bar__late">
          <FlagGlyph />
          {formatDay(lateDay, p.today)}
        </span>
      )}
      <span className="tl-bar__name">{p.name}</span>
    </span>
  );

  let markEl = null;
  if (mark) {
    const label = describeBar(
      {
        kind: !p.leaf ? 'summary' : isMilestone ? 'milestone' : 'bar',
        num: p.num,
        name: p.name,
        start: p.start,
        end: p.end,
        workingDays: p.workingDays,
        status: p.status,
        pct: p.pct,
        owner: p.owner,
        late: p.late,
        critical: p.critical && p.leaf,
      },
      p.today,
    );
    const common = {
      role: 'button' as const,
      tabIndex: p.tabbable ? 0 : -1,
      'aria-label': label,
      'aria-describedby': p.editable ? p.describedBy : undefined,
      'data-bar-id': p.rowId,
      'data-editable': p.editable ? '' : undefined,
    };
    const pctVar = {
      ['--tl-pct' as string]: `${Math.max(0, Math.min(100, Math.round(p.pct)))}%`,
    } as CSSProperties;
    const status = STATUS_CLASS[p.status];

    if (mark.kind === 'group' || mark.kind === 'item') {
      markEl = (
        <div
          {...common}
          aria-roledescription="summary bar"
          className={`tl-bracket tl-bracket--${mark.kind} focus-ring`}
          style={{ left: px(mark.x), width: px(mark.w), top: px(mark.top) }}
        >
          <span className="tl-bracket__fill" style={pctVar} />
          {after}
        </div>
      );
    } else if (mark.kind === 'milestone') {
      markEl = (
        <div
          {...common}
          aria-roledescription="milestone"
          className={`tl-ms tl-ms--${status}${p.critical ? ' tl-ms--critical' : ''} focus-ring`}
          style={{ left: px(mark.x), top: px(mark.top) }}
        >
          <span className="tl-ms__d" />
          {p.editable && <span className="tl-bar__link" data-handle="link" />}
          {after}
        </div>
      );
    } else {
      const zones = hitZones(mark.w);
      const inner = { ['--tl-h-in' as string]: `${zones.inner}px` } as CSSProperties;
      markEl = (
        <div
          {...common}
          aria-roledescription="task bar"
          className={`tl-bar tl-bar--${status}${p.critical ? ' tl-bar--critical' : ''} focus-ring`}
          style={{ left: px(mark.x), width: px(mark.w), top: px(mark.top) }}
        >
          {(p.status === 'in-progress' || p.status === 'on-hold') && (
            <span className="tl-bar__fill" style={pctVar} />
          )}
          {p.editable && zones.resize && (
            <>
              <span className="tl-bar__h tl-bar__h--start" data-handle="start" style={inner} />
              <span className="tl-bar__h tl-bar__h--end" data-handle="end" style={inner} />
            </>
          )}
          {p.editable && zones.link && <span className="tl-bar__link" data-handle="link" />}
          {after}
        </div>
      );
    }
  }

  return (
    <div
      className="tl-gantt__row"
      data-row-id={p.rowId}
      data-group={groupOf(p.hue)}
      data-hue={p.hue.startsWith('status-') ? p.hue : undefined}
      data-level={p.level}
      data-selected={p.selected ? '' : undefined}
      data-find={isFound ? 'current' : undefined}
      style={{ height: p.height }}
    >
      {ghost && (
        <span
          ref={ghostRef}
          className="tl-baseline"
          aria-hidden="true"
          style={{ left: px(ghost.x), width: px(ghost.w), top: px(ghost.top) }}
        >
          {drift && <span className="tl-baseline__tick" />}
        </span>
      )}
      {markEl}
    </div>
  );
});
