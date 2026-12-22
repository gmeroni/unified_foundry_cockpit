// The fiscal sprint a date falls in, for the Sprint column, the item drawer and
// the board CSV. Derived, never stored. Ported from the planning tool this
// replaces (isoWeek, sprintOf).
//
//   * The fiscal year is the ISO week-year (so 1 January can belong to the
//     previous year's week 52 or 53).
//   * 13 periods P01..P13 of 4 ISO weeks; P13 absorbs week 53, so it has 5.
//   * Sprints inside a period: weeks 1-2 W1W2, weeks 3-4 W3W4, week 5 W5.
//   The label is "P05.W1W2".
//
// A ROW'S SPRINT IS THE ONE ITS START FALLS IN (rowSprintDate: start, else
// end). A row that spans periods, quarters or the year end gets the first
// sprint it touches (RQ-0005). Table, drawer, sort and CSV all read this.
//
// THE ITERATION PATH is the sprint written into a workspace-level pattern
// (tl_workspace.ado_iteration_pattern, admin-edited), because the root and the
// folder layout of the Azure DevOps iteration tree are client data, not code.
// Tokens: {yyyy} the fiscal year, {pp} the period ("P05"), {sprint} the label
// ("P05.W1W2"). No pattern, no path.

import type { IsoDate } from '@/domain/timelines';
import { toDay } from './calendar';

function isoWeek(n: number): { y: number; w: number } {
  const wd = (((n + 3) % 7) + 7) % 7; // 0 = Monday
  const thursday = n - wd + 3;
  const y = new Date(thursday * 86_400_000).getUTCFullYear();
  const jan4 = Math.round(Date.UTC(y, 0, 4) / 86_400_000);
  const week1 = jan4 - ((((jan4 + 3) % 7) + 7) % 7);
  return { y, w: Math.floor((n - wd - week1) / 7) + 1 };
}

export type SprintName = 'W1W2' | 'W3W4' | 'W5';

export interface Sprint {
  /** The fiscal (ISO week-) year. */
  year: number;
  /** 1..13. */
  period: number;
  sprint: SprintName;
  /** "P05.W1W2". */
  label: string;
}

export function sprintOf(iso: IsoDate | null): Sprint | null {
  if (!iso) return null;
  const { y, w } = isoWeek(toDay(iso));
  const period = Math.min(13, Math.floor((w - 1) / 4) + 1);
  const k = w - (period - 1) * 4;
  const sprint: SprintName = k <= 2 ? 'W1W2' : k <= 4 ? 'W3W4' : 'W5';
  return { year: y, period, sprint, label: `${periodLabel(period)}.${sprint}` };
}

function periodLabel(period: number): string {
  return `P${String(period).padStart(2, '0')}`;
}

export function sprintLabel(iso: IsoDate | null): string | null {
  return sprintOf(iso)?.label ?? null;
}

/** The date a row's sprint is read from: its start, else its end. */
export function rowSprintDate(d: { start: IsoDate | null; end: IsoDate | null }): IsoDate | null {
  return d.start ?? d.end;
}

/** The tokens a pattern must carry to name one sprint. */
export const ITERATION_PATTERN_TOKENS = ['{pp}', '{sprint}'] as const;

/** `pattern` with the sprint of `iso` filled in, or null without either. */
export function iterationPath(iso: IsoDate | null, pattern: string | null): string | null {
  if (pattern === null || pattern.trim() === '') return null;
  const s = sprintOf(iso);
  if (s === null) return null;
  return pattern
    .replaceAll('{yyyy}', String(s.year))
    .replaceAll('{pp}', periodLabel(s.period))
    .replaceAll('{sprint}', s.label);
}
