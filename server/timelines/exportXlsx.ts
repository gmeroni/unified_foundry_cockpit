// The board as a workbook (`?format=xlsx`): ONE ROW PER ITEM with its fields,
// then ONE COLUMN PER WEEK (headed by the Monday, ISO date) shaded where the bar
// runs (F2). Same row order, same derived dates / status / % / effort as the CSV
// (a group shows what the board shows, from deriveAll), same people limits (only
// names the export already carries).
//
// A WEEK IS SHADED when the item's [start, end] shares at least one calendar day
// with it, Monday to Sunday; the working-day calendar is not applied, so a bar
// ending on a Monday still shades that week. Groups use the darker shade and
// leaves the lighter one. Items with no dates shade nothing. The grid spans the
// earliest start to the latest end on the board, capped at MAX_WEEKS from the
// earliest week (a typo'd year 2099 must not make a 4,000-column sheet).
//
// Dates are ISO text, effort is a NUMBER in man-days with a dot decimal: this is
// a data file, unlike the CSV's dd/mm/yyyy and decimal comma for a European
// double-click.

import type { TlBoardExportData } from '../../db/timelines.ts';
import { TL_STATUS_LABEL, type IsoDate, type TlDependency } from '../../src/domain/timelines.ts';
import { buildTree, deriveAll } from '../../src/features/timelines/engine/index.ts';
import { predecessorText } from './export.ts';
import { buildXlsx, type XlsxCell, type XlsxSheet } from './xlsx.ts';

export const MAX_WEEKS = 260;
const DAY = 86_400_000;

const dayNumber = (iso: IsoDate): number => {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / DAY);
};
const isoOf = (day: number): IsoDate => new Date(day * DAY).toISOString().slice(0, 10);
/** The Monday on or before `day`. 1970-01-01 (day 0) was a Thursday. */
const mondayOf = (day: number): number => day - ((day + 3) % 7);

export const XLSX_FIXED_HEADER = [
  'ID',
  'Level',
  'Name',
  'Owner',
  'Co-owner',
  'Status',
  'Start',
  'End',
  'Duration',
  '% done',
  'Effort MD',
  'Predecessors',
  'Tags',
] as const;

export function boardXlsxSheet(data: TlBoardExportData, today: IsoDate): XlsxSheet {
  const { payload, people } = data;
  const tree = buildTree(payload.rows);
  const derived = deriveAll(tree, today, payload.board.workingDays);
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  const numOf = new Map(payload.rows.map((r) => [r.id, r.num]));
  const predsOf = new Map<string, TlDependency[]>();
  for (const dep of payload.deps) {
    const list = predsOf.get(dep.succId) ?? [];
    list.push(dep);
    predsOf.set(dep.succId, list);
  }

  const items = tree.order.map((row) => {
    const d = derived.get(row.id);
    return { row, d, start: d?.start ?? row.start, end: d?.end ?? row.end };
  });
  const dated = items.filter((i) => i.start !== null || i.end !== null);
  const firstDay = Math.min(...dated.map((i) => dayNumber((i.start ?? i.end)!)));
  const lastDay = Math.max(...dated.map((i) => dayNumber((i.end ?? i.start)!)));
  const weeks: number[] = [];
  if (dated.length > 0) {
    for (let w = mondayOf(firstDay); w <= lastDay && weeks.length < MAX_WEEKS; w += 7)
      weeks.push(w);
  }

  const bold = (v: string): XlsxCell => ({ v, s: 'bold' });
  const rows: XlsxSheet['rows'][number][] = [
    [...XLSX_FIXED_HEADER.map(bold), ...weeks.map((w) => bold(isoOf(w)))],
  ];
  for (const { row, d, start, end } of items) {
    const person = (id: string | null) => (id === null ? '' : (nameOf.get(id) ?? ''));
    const effort = d?.effortTenths ?? row.effortTenths;
    const s = start ?? end;
    const e = end ?? start;
    const shade: XlsxCell['s'] = tree.isLeaf(row.id) ? 'fill' : 'fillDone';
    rows.push([
      `#${row.num}`,
      row.level,
      row.name,
      person(row.ownerId),
      person(row.coOwnerId),
      TL_STATUS_LABEL[d?.status ?? row.status],
      start ?? '',
      end ?? '',
      d?.durationDays ?? null,
      Math.round(d?.pct ?? row.pct),
      effort === null ? null : effort / 10,
      predecessorText(predsOf.get(row.id) ?? [], numOf),
      row.tags.join('; '),
      ...weeks.map((w): XlsxCell => {
        if (s === null || e === null) return { v: null };
        const on = dayNumber(s) <= w + 6 && dayNumber(e) >= w;
        return on ? { v: null, s: shade } : { v: null };
      }),
    ]);
  }
  return {
    name: 'Weekly Gantt',
    rows,
    widths: [7, 11, 40, 18, 18, 13, 11, 11, 9, 8, 10, 18, 20, ...weeks.map(() => 3.5)],
    freeze: { rows: 1, cols: 3 },
  };
}

export function boardXlsx(data: TlBoardExportData, today: IsoDate): Buffer {
  return buildXlsx([boardXlsxSheet(data, today)]);
}
