// The Quotations estimate grid as a CSV: one row per project role, one column
// per month, then Avg, and a "Totals (FTE)" row per project. It reads what the
// card's grid reads (the project's own `estimateMonths`, its estimate rows in
// `order`, the sparse `estimates`) and sums the way its footer does: a month's
// total is Σ over roles, the Avg column and the total's last cell AVERAGE over
// the project's months (src/engine/rollup.ts averageOverMonths), because a
// monthly headcount does not sum over time. A month outside a project's horizon
// is blank, not 0. estimateGridCsv.test.ts recomputes the footer from the same
// state. FTE only: euro figures live on Contract and the summary export.

import type { EstimateRow, MonthKey, Project, Estimate } from '@/domain/types';
import { projectMonths } from '@/derive/project';
import { averageOverMonths } from '@/engine/rollup';
import type { CsvCell } from '@/lib/exportCsv';

export interface EstimateGridInput {
  projects: ReadonlyArray<Project>;
  estimateRows: ReadonlyArray<EstimateRow>;
  estimates: ReadonlyArray<Estimate>;
  skillName: (skillProfileId: string) => string;
}

export function estimateGridCsvRows(input: EstimateGridInput): CsvCell[][] {
  const fte = new Map<string, number>();
  for (const e of input.estimates) fte.set(`${e.rowId}|${e.monthKey}`, e.fte);
  const months: MonthKey[] = [...new Set(input.projects.flatMap((p) => projectMonths(p)))].sort();
  const rows: CsvCell[][] = [['Project', 'Role', 'Skill', 'Rate EUR/day', ...months, 'Avg']];
  for (const p of input.projects) {
    const own = projectMonths(p);
    const inHorizon = new Set(own);
    const roles = input.estimateRows
      .filter((r) => r.projectId === p.id)
      .sort((a, b) => a.order - b.order);
    const cell = (row: EstimateRow, m: MonthKey): number => fte.get(`${row.id}|${m}`) ?? 0;
    for (const r of roles) {
      rows.push([
        p.name,
        r.roleLabel,
        input.skillName(r.skillProfileId),
        r.rateOverride,
        ...months.map((m) => (inHorizon.has(m) ? cell(r, m) : null)),
        averageOverMonths(own, (m) => cell(r, m)),
      ]);
    }
    const monthTotal = (m: MonthKey): number => roles.reduce((s, r) => s + cell(r, m), 0);
    rows.push([
      p.name,
      'Totals (FTE)',
      '',
      null,
      ...months.map((m) => (inHorizon.has(m) ? monthTotal(m) : null)),
      averageOverMonths(own, monthTotal),
    ]);
  }
  return rows;
}
