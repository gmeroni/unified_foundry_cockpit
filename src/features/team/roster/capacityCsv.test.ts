import { describe, expect, it } from 'vitest';
import { AREAS } from '@/domain/period';
import { indexAllocations, quarterMonths } from '@/engine';
import { csvText } from '@/lib/exportCsv';
import { seedState } from '@/state/seed';
import { buildCapacityModel } from './capacityModel';
import { capacityCsvRows } from './capacityCsv';

const Q = 'Q3.26';

function model() {
  const state = seedState();
  const staffed = new Set(
    state.resourceQuarters.filter((m) => m.quarterKey === Q).map((m) => m.resourceId),
  );
  return buildCapacityModel({
    quarterKey: Q,
    months: quarterMonths(Q),
    roster: state.resources.filter((r) => staffed.has(r.id)),
    skills: [...state.skillProfiles].sort((a, b) => a.order - b.order),
    areaOrder: AREAS,
    allocIdx: indexAllocations(state.allocations),
    orphans: null,
  });
}

describe('capacityCsvRows', () => {
  it('has the model totals, and its people rows sum to them', () => {
    const m = model();
    const rows = capacityCsvRows(m);
    const nWeeks = m.weeks.length;
    const col = (r: (string | number | null | undefined)[], i: number) => Number(r[3 + i]);
    const total = rows[rows.length - 1];
    expect(total[1]).toBe('Total');
    for (let i = 0; i < nWeeks; i++) {
      const people = rows.filter((r) => r[1] !== 'Total' && r[0] !== 'Area');
      const sumPeople = people.reduce((s, r) => s + col(r, i), 0);
      expect(sumPeople).toBeCloseTo(col(total, i), 9);
    }
    expect(Number(total[3 + nWeeks + m.months.length])).toBeCloseTo(m.qAvg, 9);
    expect(m.headcount).toBeGreaterThan(0);
  });
  it('writes dot decimals, no separators, a BOM', () => {
    const text = csvText(capacityCsvRows(model()));
    expect(text.startsWith('\uFEFF')).toBe(true);
    expect(text).toMatch(/,0\.5[,\r]/);
  });
});
