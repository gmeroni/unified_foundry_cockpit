// timelineModel -- every pure decision the Timeline view makes, with no React in
// it, and the head claim the shell renders beside the switch. Lowercase .ts and
// not helpers inside the component: react-refresh wants component files to
// export components only, and coverage counts `src/views/**/*.ts` and not .tsx.
//
// THE AXIS IS WEEKS, and weeks are Mondays. The Roadmap's grid counts months
// (roadmapModel.ts) and cannot be borrowed for arithmetic: a plan runs for a
// quarter or two, and a month column would turn a three-week task into a
// shrug. What IS borrowed is the structure -- one sticky name gutter, one grid
// column per tick, every item placed on both axes -- see TimelineGrid.tsx.
//
// DATES ARE ISO TEXT END TO END (src/domain/plan.ts). The arithmetic goes
// through UTC day numbers, never `new Date('YYYY-MM-DD')` local parsing, so a
// plan reads the same in every timezone and across a DST change.
//
// WHAT "LATE" MEANS, in one place: a LEAF task whose end is before today and
// whose status is not done. Phases and parent tasks are containers; tagging them
// too would count one overdue piece of work once per level, and the head claim
// ("3 tasks late") has to equal the number of Late tags on screen.
//
// A TASK WITH ONE DATE IS A ONE-DAY TASK on that date. Only a task with neither
// is "No dates". A task whose end precedes its start is read as ending where it
// starts: the importer passes the tool's dates through, and a bar must never be
// drawn backwards.

import type { IsoDate, PlanProject, PlanTask, PlanTaskStatus } from '@/domain/plan';
import { todayIso } from '@/derive/workOrderTerm';
import type { ViewHead } from './plansView';

const DAY_MS = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** UTC day number of an ISO date. */
export function dayNumber(iso: IsoDate): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
}

export function isoFromDay(day: number): IsoDate {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** The Monday on or before `iso`. */
export function mondayOf(iso: IsoDate): IsoDate {
  const day = dayNumber(iso);
  // 1970-01-01 was a Thursday: day 0 -> weekday 4 (Mon = 1).
  const weekday = (((day + 4) % 7) + 7) % 7;
  return isoFromDay(day - ((weekday + 6) % 7));
}

/** '12 Mar'; with the year ('12 Mar 2027') unless `today` is given and shares it. */
export function formatDay(iso: IsoDate, today?: IsoDate): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const base = `${d} ${MONTHS[m - 1]}`;
  return today !== undefined && Number(today.slice(0, 4)) === y ? base : `${base} ${y}`;
}

export const STATUS_LABEL: Record<PlanTaskStatus, string> = {
  'not-started': 'Not started',
  'in-progress': 'In progress',
  done: 'Done',
  'on-hold': 'On hold',
};

/** A task's dates as a bar would draw them, or null for "No dates". */
export function taskSpan(
  task: Pick<PlanTask, 'start' | 'end'>,
): { start: IsoDate; end: IsoDate } | null {
  const start = task.start ?? task.end;
  if (start === null) return null;
  const end = task.end ?? start;
  return { start, end: end < start ? start : end };
}

/** A leaf past its end date and not done. See the header. */
export function isLate(task: PlanTask, today: IsoDate): boolean {
  const span = taskSpan(task);
  return task.leaf && span !== null && span.end < today && task.status !== 'done';
}

export function clampPct(pct: number): number {
  return Number.isFinite(pct) ? Math.min(100, Math.max(0, Math.round(pct))) : 0;
}

// ---------------------------------------------------------------------------
// The axis
// ---------------------------------------------------------------------------

export interface MonthBand {
  key: string;
  label: string;
  /** Month and year, whatever the label prints: the tooltip on a narrow band. */
  full: string;
  /** 0-based week column of the band's first week. */
  startIndex: number;
  span: number;
}

export interface TimelineAxis {
  /** Mondays, one per column. */
  weeks: IsoDate[];
  /** Weeks are banded by the month of their Monday. */
  months: MonthBand[];
}

/**
 * The axis from the plan's earliest start to its latest end, padded out to whole
 * weeks. Built from EVERY task, hidden or not, so "Hide done" and collapsing a
 * phase never move a bar. Null when nothing has a date.
 */
export function buildAxis(tasks: readonly PlanTask[]): TimelineAxis | null {
  let min: IsoDate | null = null;
  let max: IsoDate | null = null;
  for (const task of tasks) {
    const span = taskSpan(task);
    if (!span) continue;
    if (min === null || span.start < min) min = span.start;
    if (max === null || span.end > max) max = span.end;
  }
  if (min === null || max === null) return null;
  const first = dayNumber(mondayOf(min));
  const count = Math.floor((dayNumber(max) - first) / 7) + 1;
  const weeks = Array.from({ length: count }, (_, i) => isoFromDay(first + i * 7));

  const months: MonthBand[] = [];
  weeks.forEach((week, index) => {
    const key = week.slice(0, 7);
    const last = months[months.length - 1];
    if (last && last.key === key) {
      last.span += 1;
      return;
    }
    const label = MONTHS[Number(key.slice(5, 7)) - 1] ?? key;
    months.push({ key, label, full: `${label} ${key.slice(0, 4)}`, startIndex: index, span: 1 });
  });
  // The year is printed where it begins and where it turns, not on every band.
  // "Where it begins" is the first band wide enough to hold it: a plan that
  // starts on the last Monday of a month opens on a one-week band, and a year
  // squeezed into one week column was clipped to "Aug 202".
  const opening = months.findIndex((band) => band.span >= 2);
  months.forEach((band, i) => {
    if (i === (opening === -1 ? 0 : opening) || band.key.endsWith('-01')) {
      band.label = band.full;
    }
  });
  return { weeks, months };
}

/** 0-based week column holding `iso`, clamped onto the axis. */
export function weekIndex(axis: TimelineAxis, iso: IsoDate): number {
  const index = Math.floor((dayNumber(iso) - dayNumber(axis.weeks[0])) / 7);
  return Math.min(axis.weeks.length - 1, Math.max(0, index));
}

export interface TodayPosition {
  index: number;
  /** 0..1 through the week, Monday = 0. */
  fraction: number;
}

/** Where today sits, or null when it is before or after the axis: no rule is drawn then. */
export function todayPosition(axis: TimelineAxis, today: IsoDate): TodayPosition | null {
  const offset = dayNumber(today) - dayNumber(axis.weeks[0]);
  if (offset < 0 || offset >= axis.weeks.length * 7) return null;
  return { index: Math.floor(offset / 7), fraction: (offset % 7) / 7 };
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

export interface TimelineRow {
  task: PlanTask;
  kind: 'phase' | 'task';
  /** Indent steps: level - 1. */
  depth: 0 | 1 | 2;
  /** The bar's dates. A phase without dates of its own takes its tasks' extent. */
  span: { start: IsoDate; end: IsoDate } | null;
  /** A phase with tasks under it: the only rows that collapse. */
  collapsible: boolean;
  collapsed: boolean;
  /** Leaf tasks under a phase, and how many are done. 0 / 0 outside phases. */
  leafTotal: number;
  leafDone: number;
  late: boolean;
}

export interface RowOptions {
  hideDone: boolean;
  /** Ids of collapsed phases. */
  collapsed: ReadonlySet<string>;
  today: IsoDate;
}

/** Index of the first task after `from` that is not deeper than it. */
function subtreeEnd(tasks: readonly PlanTask[], from: number): number {
  let end = from + 1;
  while (end < tasks.length && tasks[end].level > tasks[from].level) end += 1;
  return end;
}

/**
 * The rows to draw, in the plan's own order.
 *
 * "HIDE DONE" HIDES A TASK ONLY WHEN IT AND EVERYTHING UNDER IT IS DONE. A done
 * parent with an unfinished sub-task is not finished work, and hiding it would
 * hide the sub-task's context with it.
 */
export function buildRows(tasks: readonly PlanTask[], options: RowOptions): TimelineRow[] {
  const rows: TimelineRow[] = [];
  let hiddenUntil = -1;
  for (let i = 0; i < tasks.length; i += 1) {
    if (i < hiddenUntil) continue;
    const task = tasks[i];
    const end = subtreeEnd(tasks, i);
    const family = tasks.slice(i + 1, end);

    if (options.hideDone && task.status === 'done' && family.every((t) => t.status === 'done')) {
      hiddenUntil = end;
      continue;
    }

    const phase = task.level === 1;
    const collapsible = phase && family.length > 0;
    const collapsed = collapsible && options.collapsed.has(task.id);
    if (collapsed) hiddenUntil = end;

    let span = taskSpan(task);
    if (phase && (task.start === null || task.end === null)) {
      let min: IsoDate | null = null;
      let max: IsoDate | null = null;
      for (const t of family) {
        const s = taskSpan(t);
        if (!s) continue;
        if (min === null || s.start < min) min = s.start;
        if (max === null || s.end > max) max = s.end;
      }
      if (min !== null && max !== null) span = { start: min, end: max };
    }

    const leaves = family.filter((t) => t.leaf);
    rows.push({
      task,
      kind: phase ? 'phase' : 'task',
      depth: (task.level - 1) as 0 | 1 | 2,
      span,
      collapsible,
      collapsed,
      leafTotal: leaves.length,
      leafDone: leaves.filter((t) => t.status === 'done').length,
      late: isLate(task, options.today),
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------
// The plan as a whole
// ---------------------------------------------------------------------------

export interface PlanSummary {
  start: IsoDate | null;
  end: IsoDate | null;
  phases: number;
  /** Leaf tasks: the units of work. */
  tasks: number;
  byStatus: Record<PlanTaskStatus, number>;
  late: number;
}

export function summarisePlan(plan: Pick<PlanProject, 'tasks'>, today: IsoDate): PlanSummary {
  const byStatus: Record<PlanTaskStatus, number> = {
    done: 0,
    'in-progress': 0,
    'on-hold': 0,
    'not-started': 0,
  };
  let start: IsoDate | null = null;
  let end: IsoDate | null = null;
  let tasks = 0;
  let late = 0;
  for (const task of plan.tasks) {
    const span = taskSpan(task);
    if (span) {
      if (start === null || span.start < start) start = span.start;
      if (end === null || span.end > end) end = span.end;
    }
    if (!task.leaf) continue;
    tasks += 1;
    byStatus[task.status] += 1;
    if (isLate(task, today)) late += 1;
  }
  return {
    start,
    end,
    phases: plan.tasks.filter((t) => t.level === 1).length,
    tasks,
    byStatus,
    late,
  };
}

/** "5 tasks" / "1 task". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * What a bar says to a screen reader: the name, the dates, the status and the
 * progress, in words. The bar itself carries status by fill and shape; this is
 * the same fact as text.
 */
export function describeTask(row: TimelineRow): string {
  const { task, span } = row;
  const when = span ? `${formatDay(span.start)} to ${formatDay(span.end)}` : 'No dates';
  const progress = task.status === 'in-progress' ? ` ${clampPct(task.pct)}%` : '';
  const late = row.late ? '. Late' : '';
  const group =
    row.kind === 'phase' && row.leafTotal > 0
      ? `. ${row.leafDone} of ${row.leafTotal} tasks done`
      : '';
  return `${task.name}. ${when}. ${STATUS_LABEL[task.status]}${progress}${late}${group}`;
}

// ---------------------------------------------------------------------------
// The head claim
// ---------------------------------------------------------------------------

/**
 * The claim the shell prints beside the switch: a computed sentence, not a
 * label. `today` is a parameter so a test does not depend on the day it runs.
 */
export function timelineHead(
  model: { plans: readonly PlanProject[] },
  selectedPlanId: string | null,
  today: IsoDate = todayIso(),
): ViewHead {
  if (model.plans.length === 0) return { title: 'No plan export imported' };
  const plan = model.plans.find((p) => p.id === selectedPlanId) ?? model.plans[0];
  const sum = summarisePlan(plan, today);
  const name = `Plan ${plan.name}`;

  const parts: string[] = [];
  const statuses: [PlanTaskStatus, string][] = [
    ['done', 'done'],
    ['in-progress', 'in progress'],
    ['on-hold', 'on hold'],
    ['not-started', 'not started'],
  ];
  const breakdown = statuses
    .filter(([s]) => sum.byStatus[s] > 0)
    .map(([s, label]) => `${sum.byStatus[s]} ${label}`)
    .join(', ');
  if (sum.tasks > 0) parts.push(`${plural(sum.tasks, 'task')}: ${breakdown}`);
  const note = parts.join(' · ') || undefined;

  if (sum.end === null) return { title: `${name} has no dated tasks`, note };
  if (sum.tasks > 0 && sum.byStatus.done === sum.tasks) {
    return { title: `${name} is complete, all ${plural(sum.tasks, 'task')} done`, note };
  }
  const verb = sum.end < today ? 'ended' : 'ends';
  const when = `${verb} ${formatDay(sum.end, today)}`;
  return {
    title:
      sum.late > 0
        ? `${name} ${when} with ${plural(sum.late, 'task')} late`
        : `${name} ${when} and is on schedule`,
    note,
  };
}
