// The apply dialog names what it changes. A change someone is asked to confirm
// is described by the names they know, never by an internal key.

import { describe, expect, it } from 'vitest';
import { seedState } from '@/state/seed';
import { changeWords, nameIndex } from './changeWords';
import { threeWayDiff } from './engine/diff';
import { copyPlan } from './engine/plan';

describe('changeWords', () => {
  const base = seedState();

  it('names an estimate cell by its role and month, in FTE', () => {
    const scenario = copyPlan(base);
    const cell = scenario.estimates[0]!;
    scenario.estimates[0] = { ...cell, fte: cell.fte + 1 };
    const [change] = threeWayDiff(base, scenario, base).changes;
    const row = base.estimateRows.find((r) => r.id === cell.rowId)!;
    const w = changeWords(change!, nameIndex(scenario, base, base));
    expect(w.what).toContain(row.roleLabel);
    expect(w.what).not.toContain(cell.rowId);
    expect(w.live).toMatch(/FTE$/);
    expect(w.scenario).toMatch(/FTE$/);
  });

  it('names a project field by the project and a word for the field', () => {
    const scenario = copyPlan(base);
    scenario.projects[0] = { ...scenario.projects[0]!, description: 'A sharper scope' };
    const [change] = threeWayDiff(base, scenario, base).changes;
    const w = changeWords(change!, nameIndex(scenario, base, base));
    expect(w.what).toBe(`${base.projects[0]!.name} · Description`);
    expect(w.scenario).toBe('A sharper scope');
  });

  it('says added and removed for a whole project', () => {
    const scenario = copyPlan(base);
    const gone = scenario.projects.shift()!;
    const removed = threeWayDiff(base, scenario, base).changes.find(
      (c) => c.kind === 'project' && c.key === gone.id,
    )!;
    const w = changeWords(removed, nameIndex(scenario, base, base));
    expect(w.what).toBe(gone.name);
    expect(w.scenario).toBe('removed');
  });

  it('names a Team allocation by the person', () => {
    const scenario = copyPlan(base);
    const a = scenario.allocations[0]!;
    scenario.allocations[0] = { ...a, fte: a.fte + 0.5 };
    const [change] = threeWayDiff(base, scenario, base).changes;
    const person = base.resources.find((r) => r.id === a.resourceId)!;
    const what = changeWords(change!, nameIndex(scenario, base, base)).what;
    expect(what).toContain(person.name);
    expect(what).toMatch(/· [A-Z][a-z]{2} \d{2} W\d$/);
  });
});
