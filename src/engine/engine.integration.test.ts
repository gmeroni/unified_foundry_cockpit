import { seedState } from '../domain/defaults';
import type { AppState } from '../domain/types';
import {
  businessDaysInMonth,
  demandFTE,
  gapBySkillMonth,
  isoWeeksOverlappingMonth,
  orderedQuarterKeys,
  quarterActual,
  quarterBreakdownByProject,
  quarterFinancials,
  supplyFTE,
} from './index';

/**
 * End-to-end fixture: Jan-start FY, real calendar business days. One project in
 * Q1, one project spanning Q1→Q2, plus a Data Eng resource fully staffed across
 * every week of January (-> exactly 1.0 FTE). Money expectations are derived from
 * the business-day primitive so they stay correct on any calendar.
 */
const RC = { baseline: 835, flexStd: 520, flexPrem: 1120 };

function fixture(): { state: AppState; dataEngId: string; smeId: string } {
  const base = seedState();
  const dataEngId = base.skillProfiles.find((p) => p.name === 'Data Eng')!.id;
  const smeId = base.skillProfiles.find((p) => p.name === 'SME')!.id; // premium flex

  const janWeeks = isoWeeksOverlappingMonth('2026-01').map((w) => w.weekKey);

  const state: AppState = {
    ...base,
    resources: [
      { id: 'r1', name: 'Eng One', skillProfileId: dataEngId, resourceClass: 'Baseline', active: true },
      { id: 'r2', name: 'Eng Two', skillProfileId: dataEngId, resourceClass: 'Flex', active: true },
    ],
    allocations: janWeeks.map((weekKey) => ({ resourceId: 'r1', weekKey, pct: 100 })),
    projects: [
      { id: 'pA', name: 'Project A', priced: true, startMonth: '2026-01', endMonth: '2026-02' },
      { id: 'pB', name: 'Project B', priced: false, startMonth: '2026-03', endMonth: '2026-04' },
    ],
    demandLines: [
      { id: 'd1', projectId: 'pA', skillProfileId: dataEngId, monthKey: '2026-01', fte: 2, demandClass: 'Baseline' },
      { id: 'd2', projectId: 'pA', skillProfileId: dataEngId, monthKey: '2026-02', fte: 2, demandClass: 'Baseline' },
      { id: 'd3', projectId: 'pA', skillProfileId: smeId, monthKey: '2026-01', fte: 1, demandClass: 'Flex' },
      { id: 'd4', projectId: 'pB', skillProfileId: dataEngId, monthKey: '2026-03', fte: 1, demandClass: 'Flex' },
      { id: 'd5', projectId: 'pB', skillProfileId: dataEngId, monthKey: '2026-04', fte: 1, demandClass: 'Flex' },
    ],
    quarterCommitments: [
      { quarterKey: '2026-01', committed: 120000 },
      { quarterKey: '2026-04', committed: 5000 },
    ],
  };
  return { state, dataEngId, smeId };
}

const bd = (m: string) => businessDaysInMonth(m, []);

describe('engine integration', () => {
  it('orders the touched quarters chronologically', () => {
    expect(orderedQuarterKeys(fixture().state)).toEqual(['2026-01', '2026-04']);
  });

  it('computes quarter actuals from demand × business-days × rate', () => {
    const { state } = fixture();
    const q1 =
      2 * bd('2026-01') * RC.baseline +
      2 * bd('2026-02') * RC.baseline +
      1 * bd('2026-01') * RC.flexPrem +
      1 * bd('2026-03') * RC.flexStd;
    const q2 = 1 * bd('2026-04') * RC.flexStd;
    expect(quarterActual('2026-01', state)).toBe(q1);
    expect(quarterActual('2026-04', state)).toBe(q2);
  });

  it('per-project breakdown sums to the quarter actual', () => {
    const { state } = fixture();
    const pA =
      2 * bd('2026-01') * RC.baseline +
      2 * bd('2026-02') * RC.baseline +
      1 * bd('2026-01') * RC.flexPrem;
    const pB = 1 * bd('2026-03') * RC.flexStd;
    const lines = quarterBreakdownByProject('2026-01', state);
    expect(lines.find((b) => b.projectId === 'pA')!.cost).toBe(pA);
    expect(lines.find((b) => b.projectId === 'pB')!.cost).toBe(pB);
    expect(lines.reduce((a, b) => a + b.cost, 0)).toBe(quarterActual('2026-01', state));
  });

  it('runs the carryover chain across the two quarters', () => {
    const fins = quarterFinancials(fixture().state);
    const [q1, q2] = fins;
    expect(q1.quarterKey).toBe('2026-01');
    expect(q1.carryIn).toBe(0);
    expect(q1.carryOut).toBe(q1.committed - q1.actual);
    expect(q2.quarterKey).toBe('2026-04');
    expect(q2.carryIn).toBe(q1.carryOut);
    expect(q2.carryOut).toBe(q2.carryIn + (q2.committed - q2.actual));
  });

  it('flags a Data Eng deficit in January (demand 2 vs supply 1)', () => {
    const { state, dataEngId } = fixture();
    expect(demandFTE(dataEngId, '2026-01', state)).toBe(2);
    expect(supplyFTE(dataEngId, '2026-01', state)).toBeCloseTo(1, 5);
    const cell = gapBySkillMonth(state).find(
      (g) => g.skillProfileId === dataEngId && g.periodKey === '2026-01',
    )!;
    expect(cell.gap).toBeCloseTo(-1, 5);
  });
});
