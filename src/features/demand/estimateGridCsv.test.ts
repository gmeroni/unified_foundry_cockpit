import { describe, expect, it } from 'vitest';
import { seedState } from '@/state/seed';
import { csvText } from '@/lib/exportCsv';
import { estimateGridCsvRows } from './estimateGridCsv';

describe('estimateGridCsvRows', () => {
  const s = seedState();
  const skillName = (id: string) => s.skillProfiles.find((k) => k.id === id)?.name ?? '';
  const rows = estimateGridCsvRows({ projects: s.projects, ...s, skillName });
  const head = rows[0];
  const first = head.indexOf('Avg') - 1;
  const monthCols = Array.from({ length: head.indexOf('Avg') - 4 }, (_, i) => 4 + i);

  it('each project Totals row is the column sum of its role rows', () => {
    let checked = 0;
    for (const p of s.projects) {
      const mine = rows.filter((r) => r[0] === p.name);
      const total = mine.find((r) => r[1] === 'Totals (FTE)')!;
      const roles = mine.filter((r) => r !== total);
      for (const c of monthCols) {
        const sum = roles.reduce((a, r) => a + Number(r[c] ?? 0), 0);
        expect(Number(total[c] ?? 0)).toBeCloseTo(sum, 9);
        if (sum > 0) checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
    expect(first).toBeGreaterThan(3);
  });
  it('the grand total of the estimates table equals the grid total', () => {
    const fromState = s.estimates.reduce((a, e) => a + e.fte, 0);
    const fromCsv = rows
      .filter((r) => r[1] !== 'Totals (FTE)' && r[0] !== 'Project')
      .reduce((a, r) => a + monthCols.reduce((b, c) => b + Number(r[c] ?? 0), 0), 0);
    expect(fromCsv).toBeCloseTo(fromState, 6);
    expect(csvText(rows).startsWith('\uFEFF')).toBe(true);
  });
});
