// The Projects summary (the Export dialog) as a CSV: one row per project, its
// amount for the chosen lens through the selected quarter, the part carried from
// earlier quarters and the part in the quarter, and a Total row. `summaryTotals`
// is the ONE place the dialog's footer and this file get net / earlier / current,
// so the two cannot disagree (summaryCsv.test.ts).

import type { CsvCell } from '@/lib/exportCsv';
import type { SummaryProjectRow } from './projectsSummaryImage';

export interface SummaryTotals {
  net: number;
  earlier: number;
  current: number;
}

export function summaryTotals(rows: ReadonlyArray<SummaryProjectRow>): SummaryTotals {
  const net = rows.reduce((s, r) => s + r.uncontracted, 0);
  const earlier = rows.reduce((s, r) => s + r.earlier, 0);
  return { net, earlier, current: net - earlier };
}

export function summaryCsvRows(
  rows: ReadonlyArray<SummaryProjectRow>,
  lensLabel: string,
  quarter: string,
): CsvCell[][] {
  const t = summaryTotals(rows);
  return [
    [
      'Project',
      'Lens',
      'Quarter',
      'Type',
      'Amount EUR',
      `Carried from earlier EUR`,
      'In quarter EUR',
    ],
    ...rows.map((r): CsvCell[] => [
      r.name,
      lensLabel,
      quarter,
      r.type,
      r.uncontracted,
      r.earlier,
      r.uncontracted - r.earlier,
    ]),
    ['Total', lensLabel, quarter, '', t.net, t.earlier, t.current],
  ];
}
