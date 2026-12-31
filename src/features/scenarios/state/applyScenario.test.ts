// Applying a scenario: what the dialog promises, and the one store write it makes.
//
// The live save after it is persistence's and is tested there; what is pinned
// here is that the merge enters the store as ONE undo step, that the store's
// write scope can refuse it whole, and that the dialog's page list and refusal
// come from the same rule the server applies (src/state/pageOwnership.ts).

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ALL_EDIT, NO_GRANTS, type PageGrants } from '@/domain/pages';
import type { AppState } from '@/domain/types';
import { getHistorySnapshot, resetHistoryForTests, undo, withoutHistory } from '@/state/history';
import { seedState } from '@/state/seed';
import { useStore } from '@/state/store';
import { setWriteScope, withoutScope } from '@/state/writeScope';
import { copyPlan, planContent } from '../engine/plan';
import { commitApply, groupChanges, planApply } from './applyScenario';

const grants = (levels: Partial<PageGrants>): PageGrants => ({ ...NO_GRANTS, ...levels });

/** The scenario's own edit: one estimate cell up by an FTE. */
function editEstimate(s: AppState): AppState {
  const next = copyPlan(s);
  next.estimates[0] = { ...next.estimates[0]!, fte: next.estimates[0]!.fte + 1 };
  return next;
}

/** A Team edit: one allocation up by half an FTE. */
function editAllocation(s: AppState): AppState {
  const next = copyPlan(s);
  next.allocations[0] = { ...next.allocations[0]!, fte: next.allocations[0]!.fte + 0.5 };
  return next;
}

function loadLive(state: AppState): AppState {
  withoutHistory(() => withoutScope(() => useStore.getState().replaceAll(state)));
  resetHistoryForTests();
  return useStore.getState().data;
}

beforeEach(() => {
  setWriteScope(null);
  resetHistoryForTests();
});
afterEach(() => {
  setWriteScope(null);
});

describe('planApply', () => {
  it('is a no-op when the scenario changed nothing', () => {
    const base = seedState();
    const plan = planApply(base, copyPlan(base), copyPlan(base), new Set(), ALL_EDIT);
    expect(plan.noop).toBe(true);
    expect(plan.pages).toEqual([]);
    expect(plan.refusedPages).toEqual([]);
    expect(plan.problems).toEqual([]);
  });

  it('names Quotations for an estimate change, and refuses it to a Quotations viewer', () => {
    const base = seedState();
    const scenario = editEstimate(base);
    const editor = planApply(
      base,
      scenario,
      copyPlan(base),
      new Set(),
      grants({ estimates: 'edit' }),
    );
    expect(editor.pages).toEqual(['estimates']);
    expect(editor.refusedPages).toEqual([]);
    expect(editor.problems).toEqual([]);
    expect(editor.effect.totals.pricedTotal.delta).toBeGreaterThan(0);

    const viewer = planApply(
      base,
      scenario,
      copyPlan(base),
      new Set(),
      grants({ estimates: 'view' }),
    );
    expect(viewer.refusedPages).toEqual(['estimates']);
  });

  it('refuses an apply that touches Team to someone without Team edit', () => {
    const base = seedState();
    const scenario = editAllocation(editEstimate(base));
    const plan = planApply(
      base,
      scenario,
      copyPlan(base),
      new Set(),
      grants({ estimates: 'edit' }),
    );
    expect(plan.pages).toContain('team');
    expect(plan.refusedPages).toEqual(['team']);
    const both = planApply(
      base,
      scenario,
      copyPlan(base),
      new Set(),
      grants({ estimates: 'edit', team: 'edit' }),
    );
    expect(both.refusedPages).toEqual([]);
  });

  it('keeps the live value of a conflict unless the scenario is picked for it', () => {
    const base = seedState();
    const scenario = editEstimate(base);
    const live = copyPlan(base);
    live.estimates[0] = { ...live.estimates[0]!, fte: live.estimates[0]!.fte + 2 };

    const kept = planApply(base, scenario, live, new Set(), ALL_EDIT);
    expect(kept.diff.conflicts).toHaveLength(1);
    expect(kept.noop).toBe(true);

    const picked = planApply(base, scenario, live, new Set([kept.diff.conflicts[0]!.id]), ALL_EDIT);
    expect(picked.noop).toBe(false);
    expect(picked.merged.estimates[0]!.fte).toBe(scenario.estimates[0]!.fte);
  });

  it('groups a project change under its project, a Team change under Team', () => {
    const base = seedState();
    const plan = planApply(
      base,
      editAllocation(editEstimate(base)),
      copyPlan(base),
      new Set(),
      ALL_EDIT,
    );
    const groups = groupChanges(plan.diff.changes);
    expect(groups.map((g) => g.area)).toEqual(['project', 'team']);
    expect(groups[0]!.projectId).not.toBeNull();
  });
});

describe('commitApply', () => {
  it('puts the merged plan in the store as ONE undo step, and one undo restores the live plan', () => {
    const live = loadLive(seedState());
    const before = JSON.stringify(live);
    const plan = planApply(live, editAllocation(editEstimate(live)), live, new Set(), ALL_EDIT);

    expect(commitApply('Two more engineers', live, plan.merged)).toBe(true);
    // The store stamps meta.updatedAt on every write; the plan itself is the merge.
    expect(planContent(useStore.getState().data)).toEqual(planContent(plan.merged));
    const h = getHistorySnapshot();
    expect(h.size).toBe(1);
    expect(h.undoLabel).toBe('Apply scenario · Two more engineers');

    undo();
    expect(planContent(useStore.getState().data)).toEqual(planContent(JSON.parse(before)));
  });

  it('changes nothing when the write scope refuses any page it touches', () => {
    const live = loadLive(seedState());
    const plan = planApply(live, editAllocation(editEstimate(live)), live, new Set(), ALL_EDIT);
    setWriteScope(grants({ estimates: 'edit', team: 'view' }));

    expect(commitApply('Refused', live, plan.merged)).toBe(false);
    expect(useStore.getState().data).toBe(live);
    expect(getHistorySnapshot().size).toBe(0);
  });

  it('changes nothing when the live plan moved since the dialog computed the merge', () => {
    const live = loadLive(seedState());
    const plan = planApply(live, editEstimate(live), live, new Set(), ALL_EDIT);
    const moved = loadLive(editAllocation(live));

    expect(commitApply('Stale', live, plan.merged)).toBe(false);
    expect(useStore.getState().data).toBe(moved);
  });
});
