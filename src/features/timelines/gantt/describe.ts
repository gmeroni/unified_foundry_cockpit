/**
 * The words a bar says: its accessible name (design.md §11.12), the bar
 * tooltip's lines (§11.10) and the editing announcements. Copied from the
 * Plans Gantt's `describeTask` (the Delivery page's former timelineModel.ts, removed in W2b; copied, never
 * imported) and moved onto the module's D5 status labels.
 *
 * THE ACCESSIBLE NAME CARRIES EVERY FACT. The tooltip is aria-hidden (§4.6), so
 * nothing in it may exist only there: dates, working days, status and %,
 * owner, late and the critical path are all in the name. The tooltip adds the
 * detail a reader can afford to miss (co-owner, late-by count, baseline
 * variance, the unmet links), which the drawer repeats in text.
 *
 * DATES READ "12 Mar", WITH THE YEAR ONLY WHEN IT IS NOT THIS YEAR. Spoken and
 * glanced text, not a table cell: the user's table format (dmy2) would read
 * "12/03/27" aloud.
 */

import { TL_STATUS_LABEL } from '@/domain/timelines';
import type { IsoDate, TlStatus } from '@/domain/timelines';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** '12 Mar', or '12 Mar 2027' when `today` is in another year (or not given). */
export function formatDay(iso: IsoDate, today?: IsoDate): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const base = `${d} ${MONTHS[m - 1]}`;
  return today !== undefined && Number(today.slice(0, 4)) === y ? base : `${base} ${y}`;
}

/** '18 December', for the today pill's accessible text. */
export function formatDayLong(iso: IsoDate): string {
  const [, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS_FULL[m - 1]}`;
}

/** '5 working days' / '1 working day'. */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export type BarKindWord = 'bar' | 'milestone' | 'summary';

export interface BarFacts {
  kind: BarKindWord;
  num: number;
  name: string;
  start: IsoDate | null;
  end: IsoDate | null;
  /** Inclusive working days, or null without both dates. */
  workingDays: number | null;
  status: TlStatus;
  pct: number;
  owner: string | null;
  late: boolean;
  critical: boolean;
}

const pctWords = (status: TlStatus, pct: number): string =>
  status === 'in-progress' || status === 'on-hold' ? ` ${Math.round(pct)}%` : '';

function range(start: IsoDate | null, end: IsoDate | null, today: IsoDate): string {
  const s = start ?? end;
  const e = end ?? start;
  if (s === null || e === null) return 'No dates';
  return s === e ? formatDay(s, today) : `${formatDay(s, today)} to ${formatDay(e, today)}`;
}

/** The bar's aria-label (design.md §11.12 "Bar name"). */
export function describeBar(f: BarFacts, today: IsoDate): string {
  const parts: string[] = [];
  const title = `#${f.num} ${f.name || 'Untitled'}`;
  if (f.kind === 'milestone') {
    const day = f.end ?? f.start;
    parts.push(
      title,
      day ? `Milestone on ${formatDay(day, today)}` : 'No dates',
      TL_STATUS_LABEL[f.status],
    );
  } else {
    const when = range(f.start, f.end, today);
    const days = f.workingDays !== null ? `, ${plural(f.workingDays, 'working day')}` : '';
    parts.push(title, `${when}${days}`);
    parts.push(
      f.kind === 'summary'
        ? `${Math.round(f.pct)}% done`
        : `${TL_STATUS_LABEL[f.status]}${pctWords(f.status, f.pct)}`,
    );
  }
  if (f.owner) parts.push(`Owner ${f.owner}`);
  if (f.late) parts.push('Late');
  if (f.critical) parts.push('On the critical path');
  return `${parts.join('. ')}.`;
}

export const BAR_INSTRUCTIONS =
  'Arrow keys move by one working day. Shift with arrow keys changes the end date. Enter opens details.';

export interface TooltipFacts extends BarFacts {
  coOwner: string | null;
  /** Working days past the end, when late. */
  lateBy: number | null;
  /** The ghost bars' source (a baseline or a version) and how far this row's end has moved from it. */
  ghost: { label: string; delta: number } | null;
  /** One entry per unmet incoming link: the predecessor's #num and the shortfall in working days. */
  notMet: readonly { pred: number; days: number }[];
  /** Summary bars: completed and total leaves. */
  done?: number;
  total?: number;
}

export interface TooltipLine {
  text: string;
  tone?: 'late';
}

/** The tooltip's title and lines (design.md §11.10). */
export function tooltipLines(
  f: TooltipFacts,
  today: IsoDate,
): { title: string; lines: TooltipLine[] } {
  const lines: TooltipLine[] = [];
  const s = f.start ?? f.end;
  const e = f.end ?? f.start;
  const span = s && e ? `${formatDay(s, today)} – ${formatDay(e, today)}` : 'No dates';
  const days = f.workingDays !== null ? ` · ${plural(f.workingDays, 'working day')}` : '';

  if (f.kind === 'summary') {
    lines.push({ text: `${span}${days}` });
    const counts =
      f.total !== undefined && f.done !== undefined
        ? ` · ${f.done} of ${plural(f.total, 'item')} completed`
        : '';
    lines.push({ text: `${Math.round(f.pct)}% done${counts}` });
    if (f.late && f.lateBy !== null)
      lines.push({ text: `Late by ${plural(f.lateBy, 'working day')}`, tone: 'late' });
    return { title: f.name || 'Untitled', lines };
  }

  const title = `#${f.num} ${f.name || 'Untitled'}`;
  if (f.kind === 'milestone') {
    const day = f.end ?? f.start;
    lines.push({ text: day ? `Milestone on ${formatDay(day, today)}` : 'No dates' });
    lines.push({ text: TL_STATUS_LABEL[f.status] });
  } else {
    lines.push({ text: `${span}${days}` });
    lines.push({ text: `${TL_STATUS_LABEL[f.status]} · ${Math.round(f.pct)}%` });
  }
  const people = [f.owner ? `Owner ${f.owner}` : null, f.coOwner ? `Co-owner ${f.coOwner}` : null]
    .filter((x): x is string => x !== null)
    .join(' · ');
  if (people) lines.push({ text: people });
  if (f.late && f.lateBy !== null)
    lines.push({ text: `Late by ${plural(f.lateBy, 'working day')}`, tone: 'late' });
  if (f.ghost && f.ghost.delta !== 0) {
    const n = Math.abs(f.ghost.delta);
    const way = f.ghost.delta > 0 ? 'later' : 'earlier';
    lines.push({ text: `${f.ghost.label}: ends ${plural(n, 'working day')} ${way}` });
  }
  if (f.critical) lines.push({ text: 'On the critical path' });
  if (f.notMet.length > 0) {
    lines.push({
      text: `${plural(f.notMet.length, 'dependency', 'dependencies')} not met`,
      tone: 'late',
    });
    for (const n of f.notMet) {
      lines.push({
        text: `Not met: starts ${plural(n.days, 'working day')} before #${n.pred} allows`,
        tone: 'late',
      });
    }
  }
  return { title, lines };
}

/** "Moved #4 to 3 Mar to 7 Mar." */
export function movedText(
  num: number,
  start: IsoDate | null,
  end: IsoDate | null,
  today: IsoDate,
): string {
  return `Moved #${num} to ${range(start, end, today)}.`;
}

/** "#4 now ends 7 Mar, 5 working days." */
export function resizedText(
  num: number,
  end: IsoDate,
  workingDays: number,
  today: IsoDate,
): string {
  return `#${num} now ends ${formatDay(end, today)}, ${plural(workingDays, 'working day')}.`;
}

/** The drag chip: "3 Mar – 7 Mar · 5 d". */
export function chipText(
  start: IsoDate | null,
  end: IsoDate | null,
  workingDays: number | null,
  today: IsoDate,
): string {
  const s = start ?? end;
  const e = end ?? start;
  if (!s || !e) return '';
  const span = s === e ? formatDay(s, today) : `${formatDay(s, today)} – ${formatDay(e, today)}`;
  return workingDays !== null ? `${span} · ${workingDays} d` : span;
}
