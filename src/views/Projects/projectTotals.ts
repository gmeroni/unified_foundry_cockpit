import type { AppState, MonthKey, Project, QuarterKey } from '../../domain/types';
import {
  projectQuarterCost,
  quarterKeyOf,
  quarterLabel,
} from '../../engine';

interface YM {
  year: number;
  month: number; // 1..12
}

function parseMonth(monthKey: MonthKey): YM {
  const [y, m] = monthKey.split('-').map(Number);
  return { year: y, month: m };
}

function compareMonth(a: MonthKey, b: MonthKey): number {
  const ma = parseMonth(a);
  const mb = parseMonth(b);
  return ma.year - mb.year || ma.month - mb.month;
}

/**
 * Distinct fiscal quarters a project spans, chronological.
 *
 * Walks every month from `startMonth` to `endMonth` (inclusive), maps each to
 * its anchor quarter key, and dedupes. If `endMonth` precedes `startMonth` the
 * span collapses to just the start quarter. A guard bounds the walk so a
 * malformed range can never loop unbounded.
 */
export function projectQuarterKeys(
  project: Pick<Project, 'startMonth' | 'endMonth'>,
  state: Pick<AppState, 'fiscalConfig'>,
): QuarterKey[] {
  const cfg = state.fiscalConfig;
  const seen = new Set<QuarterKey>();
  const out: QuarterKey[] = [];

  let cursor = parseMonth(project.startMonth);
  const end =
    compareMonth(project.endMonth, project.startMonth) < 0
      ? parseMonth(project.startMonth)
      : parseMonth(project.endMonth);

  let guard = 0;
  while (
    (cursor.year < end.year ||
      (cursor.year === end.year && cursor.month <= end.month)) &&
    guard < 600
  ) {
    const monthKey: MonthKey = `${cursor.year}-${String(cursor.month).padStart(2, '0')}`;
    const qk = quarterKeyOf(monthKey, cfg);
    if (!seen.has(qk)) {
      seen.add(qk);
      out.push(qk);
    }
    // advance one month
    const idx = cursor.year * 12 + (cursor.month - 1) + 1;
    cursor = { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
    guard++;
  }

  return out;
}

/**
 * Total committed/forecast € for a project: the sum of `projectQuarterCost`
 * over every quarter the project spans. Full precision — round only at display.
 */
export function projectTotalCost(project: Project, state: AppState): number {
  let total = 0;
  for (const qk of projectQuarterKeys(project, state)) {
    total += projectQuarterCost(project.id, qk, state);
  }
  return total;
}

/**
 * Human label for a project's quarter span, e.g. `FY26 Q1 → FY26 Q3`.
 * Single-quarter spans render just that quarter's label.
 */
export function projectQuarterSpanLabel(
  project: Pick<Project, 'startMonth' | 'endMonth'>,
  state: Pick<AppState, 'fiscalConfig'>,
): string {
  const keys = projectQuarterKeys(project, state);
  if (keys.length === 0) return '—';
  const first = quarterLabel(keys[0], state.fiscalConfig);
  if (keys.length === 1) return first;
  const last = quarterLabel(keys[keys.length - 1], state.fiscalConfig);
  return `${first} → ${last}`;
}

