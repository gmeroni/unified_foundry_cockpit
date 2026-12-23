/**
 * Where one row's mark sits inside its row box: a leaf bar, a milestone
 * diamond, or a container's summary bracket, plus its baseline ghost. Pure, so
 * the row renderer, the arrow router and the drag code read the same numbers
 * (design.md §4.4).
 *
 * A ONE-DATE ROW IS A ONE-DAY ROW on that date, and a row whose end precedes its
 * start ends where it starts (the Plans Gantt's rule, the former timelineModel.ts
 * taskSpan): a bar is never drawn backwards. Only a row with neither date has
 * no mark.
 *
 * VERTICAL NUMBERS ARE DERIVED FROM THE ROW HEIGHT, not hard-coded per kind:
 * a 20px bar centres in its row (top 6 in 32), moves up 2px when a baseline is
 * shown so the 4px ghost fits 2px under it (top 4 / ghost 26 in 32, as the
 * spec says), and a level-1 leaf in a 36px group row follows the same rule.
 */

import type { IsoDate, TlLevel } from '@/domain/timelines';
import { toDay } from '@/features/timelines/engine';
import type { DayNum } from '@/features/timelines/engine';
import { barSpan, dayToX } from './axis';
import type { Axis } from './axis';

export const BAR_H = 20;
export const MS_SIZE = 14;
export const BASELINE_H = 4;

export type MarkKind = 'bar' | 'milestone' | 'group' | 'item';

export interface MarkGeom {
  kind: MarkKind;
  /** Left edge and width of the mark's box, px from the axis start. */
  x: number;
  w: number;
  /** Top and height inside the row box. */
  top: number;
  h: number;
  /** Arrow anchors: left and right attachment x, and the vertical centre (row-relative). */
  left: number;
  right: number;
  cy: number;
  /** Day numbers drawn, after the one-date and backwards rules. */
  startDay: DayNum;
  endDay: DayNum;
}

export interface MarkInput {
  start: IsoDate | null;
  end: IsoDate | null;
  leaf: boolean;
  level: TlLevel;
  milestone: boolean;
}

export function drawnDays(start: IsoDate | null, end: IsoDate | null): [DayNum, DayNum] | null {
  const s = start ?? end;
  const e = end ?? start;
  if (s === null || e === null) return null;
  const sd = toDay(s);
  const ed = toDay(e);
  return [sd, ed < sd ? sd : ed];
}

export function markGeometry(
  input: MarkInput,
  axis: Pick<Axis, 'start' | 'ppd'>,
  rowHeight: number,
  withBaseline: boolean,
): MarkGeom | null {
  const days = drawnDays(input.start, input.end);
  if (!days) return null;
  const [startDay, endDay] = days;
  const barTop = (rowHeight - BAR_H) / 2 - (withBaseline ? 2 : 0);

  if (!input.leaf) {
    const { x, w } = barSpan(axis, startDay, endDay);
    const group = input.level === 1;
    const h = group ? 6 : 4;
    const top = group ? 14 : 12;
    return {
      kind: group ? 'group' : 'item',
      x,
      w,
      top,
      h,
      left: x,
      right: x + w,
      cy: top + h / 2,
      startDay,
      endDay,
    };
  }
  if (input.milestone) {
    const day = input.end !== null ? toDay(input.end) : startDay;
    const cx = dayToX(axis, day) + axis.ppd / 2;
    const top = barTop + (BAR_H - MS_SIZE) / 2;
    return {
      kind: 'milestone',
      x: cx - MS_SIZE / 2,
      w: MS_SIZE,
      top,
      h: MS_SIZE,
      left: cx - MS_SIZE / 2,
      right: cx + MS_SIZE / 2,
      cy: top + MS_SIZE / 2,
      startDay: day,
      endDay: day,
    };
  }
  const { x, w } = barSpan(axis, startDay, endDay);
  return {
    kind: 'bar',
    x,
    w,
    top: barTop,
    h: BAR_H,
    left: x,
    right: x + w,
    cy: barTop + BAR_H / 2,
    startDay,
    endDay,
  };
}

/** The baseline ghost under a mark: 4px at the baseline dates (design.md §4.4). */
export function baselineGeometry(
  base: { start: IsoDate | null; end: IsoDate | null },
  mark: Pick<MarkGeom, 'kind' | 'top' | 'h'>,
  axis: Pick<Axis, 'start' | 'ppd'>,
): { x: number; w: number; top: number; tickX: number } | null {
  const days = drawnDays(base.start, base.end);
  if (!days) return null;
  const { x, w } = barSpan(axis, days[0], days[1]);
  // Under a group bracket 30 (the spec's number), under an item bracket 26
  // (clear of its 10px caps), otherwise 2px under the 20px bar box; a diamond
  // is 3px inside that box, hence +5.
  const top =
    mark.kind === 'group'
      ? 30
      : mark.kind === 'item'
        ? 26
        : mark.kind === 'milestone'
          ? mark.top + mark.h + 5
          : mark.top + mark.h + 2;
  return { x, w, top, tickX: x + w };
}
