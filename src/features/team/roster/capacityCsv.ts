// The Weekly roster as a CSV: one row per person, one column per week, then the
// month averages and the quarter average, with a Total row per area and one for
// the roster. EVERY NUMBER IS READ FROM THE CapacityModel the grid renders
// (person.weeks, area.weekTotals, area.monthTotals), never re-summed here, so
// the file and the screen cannot drift; capacityCsv.test.ts checks both from
// one state. The server-built people list (name;email;role) is a different
// export, RosterExportButton.tsx.

import { monthLabel } from '@/engine';
import type { CsvCell } from '@/lib/exportCsv';
import type { CapacityModel } from './capacityModel';

export function capacityCsvRows(model: CapacityModel): CsvCell[][] {
  const weekHeads = model.weeks.map((w) => {
    const [y, m, wi] = /^(\d{4}-\d{2})-W(\d)$/.exec(w)?.slice(1) ?? [w, '', ''];
    return m ? `${monthLabel(y)} ${'W' + wi}` : y;
  });
  const monthHeads = model.months.map((m) => `${monthLabel(m)} avg`);
  const rows: CsvCell[][] = [
    ['Area', 'Name', 'Skill', ...weekHeads, ...monthHeads, `${model.quarterKey} avg`],
  ];
  const sum = (xs: number[][]): number[] =>
    xs.length === 0 ? [] : xs[0].map((_, i) => xs.reduce((s, x) => s + x[i], 0));
  for (const a of model.areas) {
    for (const p of a.people) {
      rows.push([
        a.area,
        p.name,
        p.skillName,
        ...p.weeks.map((c) => c.fte),
        ...p.months.map((m) => m.fte),
        p.qAvg,
      ]);
    }
    rows.push([a.area, 'Total', '', ...a.weekTotals, ...a.monthTotals.map((m) => m.fte), a.qAvg]);
  }
  rows.push([
    'All areas',
    'Total',
    '',
    ...sum(model.areas.map((a) => a.weekTotals)),
    ...model.totals.map((t) => t.fte),
    model.qAvg,
  ]);
  return rows;
}
