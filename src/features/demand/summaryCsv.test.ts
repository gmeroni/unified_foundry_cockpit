import { describe, expect, it } from 'vitest';
import type { SummaryProjectRow } from './projectsSummaryImage';
import { summaryCsvRows, summaryTotals } from './summaryCsv';

const row = (name: string, uncontracted: number, earlier: number): SummaryProjectRow => ({
  name,
  funding: [],
  uncontracted,
  earlier,
  type: uncontracted < 0 ? 'credit' : 'debit',
});

describe('summaryCsvRows', () => {
  const rows = [row('A', 120000.5, 20000), row('B, "Ltd"', -5000, 0), row('C', 800, 800)];
  it('Total row equals the dialog totals', () => {
    const csv = summaryCsvRows(rows, 'Pipeline', 'Q3.26');
    const total = csv[csv.length - 1];
    const t = summaryTotals(rows);
    expect(total).toEqual(['Total', 'Pipeline', 'Q3.26', '', t.net, t.earlier, t.current]);
    const body = csv.slice(1, -1);
    expect(body.reduce((s, r) => s + Number(r[4]), 0)).toBeCloseTo(t.net, 9);
    expect(t.net).toBeCloseTo(115800.5, 9);
  });
});
