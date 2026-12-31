import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeCost } from '@/engine';
import { NO_GRANTS } from '@/domain/pages';
import {
  COALESCE_MS,
  HISTORY_CAP,
  clearHistory,
  getHistorySnapshot,
  redo,
  resetHistoryForTests,
  subscribeHistory,
  undo,
  withHistory,
  withoutHistory,
  type HistoryEvent,
} from './history';
import { HISTORY_LABELS } from './historyLabels';
import { useStore } from './store';
import { setWriteScope } from './writeScope';

const s = () => useStore.getState();
const h = () => getHistorySnapshot();

let clock = 0;
const tick = (ms = COALESCE_MS + 1) => {
  clock += ms;
};

beforeEach(() => {
  withoutHistory(() => s().resetToSeed());
  clock = 1_000_000;
  resetHistoryForTests(() => clock);
});
afterEach(() => setWriteScope(null));

const firstRow = () => s().data.estimateRows[0];
const month = () => s().data.projects.find((p) => p.id === firstRow().projectId)!.estimateMonths[0];
const cell = (rowId: string, m: string) =>
  s().data.estimates.find((e) => e.rowId === rowId && e.monthKey === m)?.fte;

describe('a step per action', () => {
  it('records an edit with a human label and undoes it exactly', () => {
    const before = s().data;
    const row = firstRow();
    const project = s().data.projects.find((p) => p.id === row.projectId)!;
    s().setEstimate(row.id, month(), 4.5);
    expect(h().undoLabel).toMatch(new RegExp(`^Edit estimate · ${project.name} · \\w{3} \\d{2}$`));
    expect(undo()?.label).toBe(h().redoLabel);
    expect(s().data).toBe(before);
    expect(h().canUndo).toBe(false);
    redo();
    expect(cell(row.id, month())).toBe(4.5);
  });

  it('records nothing for a no-op', () => {
    const p = s().data.projects[0];
    s().updateProject(p.id, { name: p.name });
    expect(h().size).toBe(0);
  });

  it('makes one step of an action that calls set several times or other actions', () => {
    const before = s().data;
    const p = s().addProject('Nested', 'Q3.26');
    expect(h().size).toBe(1);
    s().duplicateProject(p.id, 'Q4.26');
    expect(h().size).toBe(2);
    undo();
    undo();
    expect(s().data).toBe(before);
  });

  it('labels every store action', () => {
    const actions = Object.entries(s())
      .filter(([, v]) => typeof v === 'function')
      .map(([k]) => k)
      .sort();
    expect(Object.keys(HISTORY_LABELS).sort()).toEqual(actions);
  });
});

describe('coalescing', () => {
  it('folds typing into one cell within a second into one step', () => {
    const before = s().data;
    const row = firstRow();
    s().setEstimate(row.id, month(), 7.5);
    tick(300);
    s().setEstimate(row.id, month(), 1.5);
    tick(300);
    s().setEstimate(row.id, month(), 2);
    expect(h().size).toBe(1);
    undo();
    expect(s().data).toBe(before);
  });

  it('starts a new step after a pause, or in another cell', () => {
    const row = firstRow();
    s().setEstimate(row.id, month(), 7.5);
    tick();
    s().setEstimate(row.id, month(), 6.5);
    expect(h().size).toBe(2);
    tick(10);
    s().setEstimate(s().data.estimateRows[1].id, month(), 3);
    expect(h().size).toBe(3);
  });

  it('does not fold into a step that was undone and redone past', () => {
    const row = firstRow();
    s().setEstimate(row.id, month(), 1);
    undo();
    s().setEstimate(row.id, month(), 2);
    expect(h().size).toBe(1);
    expect(h().canRedo).toBe(false);
  });
});

describe('the stacks', () => {
  it('caps at HISTORY_CAP steps, dropping the oldest', () => {
    const row = firstRow();
    for (let i = 1; i <= HISTORY_CAP + 5; i += 1) {
      tick();
      s().setEstimate(row.id, month(), i);
    }
    expect(h().size).toBe(HISTORY_CAP);
    while (undo());
    expect(cell(row.id, month())).toBe(5);
  });

  it('a new edit clears redo', () => {
    const row = firstRow();
    s().setEstimate(row.id, month(), 1);
    tick();
    s().setEstimate(row.id, month(), 2);
    undo();
    expect(h().canRedo).toBe(true);
    tick();
    s().updateRateConfig({ baselineRate: 999 });
    expect(h().canRedo).toBe(false);
  });
});

describe('transactions', () => {
  it('withHistory makes several actions one step with its label', () => {
    const before = s().data;
    withHistory('Apply scenario · Lean Q4', () => {
      s().updateRateConfig({ baselineRate: 1 });
      s().setEstimate(firstRow().id, month(), 9);
      withHistory('inner', () => s().addProject('Inner', 'Q3.26'));
    });
    expect(h().size).toBe(1);
    expect(h().undoLabel).toBe('Apply scenario · Lean Q4');
    undo();
    expect(s().data).toBe(before);
  });

  it('withoutHistory records nothing', () => {
    withoutHistory(() => s().updateRateConfig({ baselineRate: 1 }));
    expect(h().size).toBe(0);
  });
});

describe('divergence and refusal', () => {
  it('refuses and clears when data moved without history', () => {
    s().setEstimate(firstRow().id, month(), 3);
    withoutHistory(() => s().updateRateConfig({ baselineRate: 1 }));
    const events: HistoryEvent[] = [];
    const off = subscribeHistory((e) => e && events.push(e));
    expect(undo()).toBeNull();
    off();
    expect(s().data.rateConfig.baselineRate).toBe(1);
    expect(h().size).toBe(0);
    expect(events.map((e) => e.kind)).toEqual(['refused', 'cleared']);
  });

  it('an undo the write scope refuses leaves the state and the stacks as they were', () => {
    s().updateRateConfig({ baselineRate: 1 });
    const after = s().data;
    // Now this person may edit nothing at all.
    setWriteScope({ ...NO_GRANTS });
    expect(undo()).toBeNull();
    expect(s().data).toBe(after);
    expect(h().canUndo).toBe(true);
  });

  it('clearHistory reports how many undo steps it dropped', () => {
    s().updateRateConfig({ baselineRate: 1 });
    tick();
    s().updateRateConfig({ baselineRate: 2 });
    undo();
    const listener = vi.fn();
    const off = subscribeHistory(listener);
    expect(clearHistory('remote')).toBe(1);
    off();
    expect(listener).toHaveBeenCalledWith({ kind: 'cleared', reason: 'remote', dropped: 1 });
    expect(h()).toMatchObject({ canUndo: false, canRedo: false });
  });
});

// ---- Property: N random edits, N undos, N redos ------------------------------

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rand = () => number;
const pick = <T>(rand: Rand, xs: readonly T[]): T | undefined =>
  xs.length === 0 ? undefined : xs[Math.floor(rand() * xs.length)];
const fte = (rand: Rand) => Math.round(rand() * 8) / 2;

/** One random store edit. Some are no-ops; history must not mind. */
const EDITS: Array<(rand: Rand) => void> = [
  (rand) => {
    const row = pick(rand, s().data.estimateRows);
    const p = row && s().data.projects.find((x) => x.id === row.projectId);
    const m = p && pick(rand, p.estimateMonths);
    if (row && m) s().setEstimate(row.id, m, fte(rand));
  },
  (rand) => {
    const m = pick(
      rand,
      s().data.resourceQuarters.filter((q) => q.quarterKey === 'Q3.26'),
    );
    const w = pick(rand, ['2026-07-W1', '2026-08-W2', '2026-09-W4']);
    if (m && w) s().setAllocation(m.resourceId, w, fte(rand));
  },
  (rand) => {
    const p = pick(rand, s().data.projects);
    if (p) s().updateProject(p.id, { clientEstimate: Math.round(rand() * 100_000) });
  },
  (rand) => {
    const p = pick(rand, s().data.projects);
    if (p) s().setProjectArchived(p.id, !p.archived);
  },
  (rand) => {
    const p = pick(rand, s().data.projects);
    if (p) s().shiftProjectHorizon(p.id, rand() < 0.5 ? -1 : 2);
  },
  (rand) => {
    const p = pick(rand, s().data.projects);
    const sow = pick(rand, [...s().data.sows.map((w) => w.code), null]);
    if (p && sow !== undefined) s().setProjectQuarterWO(p.id, 'Q3.26', sow);
  },
  (rand) => s().updateRateConfig({ baselineRate: 300 + Math.round(rand() * 900) }),
  (rand) =>
    s().setBusinessDayOverride('2026-08', rand() < 0.3 ? null : 15 + Math.floor(rand() * 6)),
  (rand) => {
    const row = pick(rand, s().data.estimateRows);
    if (row) s().setRowRateOverride(row.id, rand() < 0.4 ? null : 500 + Math.round(rand() * 500));
  },
  (rand) => {
    const row = pick(rand, s().data.estimateRows);
    if (row) s().removeEstimateRow(row.id);
  },
  (rand) => {
    const p = s().addProject(`Gen ${Math.floor(rand() * 1e6)}`, 'Q4.26');
    const skill = pick(rand, s().data.skillProfiles);
    if (skill) s().addEstimateRow(p.id, 'Generated role', skill.id);
  },
  (rand) => {
    const p = pick(rand, s().data.projects);
    if (p)
      s().extendProjectHorizon(p.id, {
        edge: rand() < 0.5 ? 'end' : 'start',
        months: rand() < 0.5 ? 1 : 3,
      });
  },
  (rand) => {
    const sow = pick(rand, s().data.sows);
    if (sow) s().updateSow(sow.code, { overrideValue: rand() < 0.5 ? null : 50_000 });
  },
];

describe('property: undo restores the exact prior state', () => {
  for (const seed of [1, 7, 42, 2026, 31337]) {
    it(`seed ${seed}: N edits, N undos == start; N redos == end`, () => {
      const rand = mulberry32(seed);
      const start = s().data;
      const startJson = structuredClone(start);
      const startCost = computeCost(start);
      const N = 60;
      for (let i = 0; i < N; i += 1) {
        tick(rand() < 0.3 ? 200 : COALESCE_MS + 1);
        pick(rand, EDITS)!(rand);
      }
      const end = s().data;
      const endJson = structuredClone(end);
      const steps = h().size;
      expect(steps).toBeGreaterThan(10);

      for (let i = 0; i < steps; i += 1) expect(undo()).not.toBeNull();
      expect(undo()).toBeNull();
      expect(s().data).toBe(start);
      expect(s().data).toEqual(startJson);
      expect(computeCost(s().data)).toEqual(startCost);

      for (let i = 0; i < steps; i += 1) expect(redo()).not.toBeNull();
      expect(redo()).toBeNull();
      expect(s().data).toBe(end);
      expect(s().data).toEqual(endJson);
    });
  }
});
