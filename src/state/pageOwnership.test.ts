// Which pages each store action's change belongs to, driven through the real
// store so a new side effect in an action shows up here as a new page.

import { beforeEach, describe, expect, it } from 'vitest';
import { ALL_EDIT, NO_GRANTS, type PageGrants, type PageId } from '@/domain/pages';
import type { AppState } from '@/domain/types';
import {
  changeUnits,
  editsAnySnapshotPage,
  editsEverySnapshotPage,
  refusalSentence,
  refusedUnits,
} from './pageOwnership';
import { useStore } from './store';

const s = () => useStore.getState();

beforeEach(() => {
  s().resetToSeed();
});

/** Run `act` on the seed and return the pages any one of which permits each unit. */
function pagesFor(act: () => void): PageId[][] {
  const before = s().data;
  act();
  const after = s().data;
  expect(after, 'the action must have changed something').not.toBe(before);
  return changeUnits(before, after).map((u) => [...u.pages]);
}

function only(page: PageId): PageGrants {
  return { ...NO_GRANTS, [page]: 'edit' };
}

describe('changeUnits', () => {
  it('finds nothing between a snapshot and itself, or a structural copy of it', () => {
    const data = s().data;
    expect(changeUnits(data, data)).toEqual([]);
    expect(changeUnits(data, structuredClone(data))).toEqual([]);
  });

  it('treats null and absent as the same value, and ignores key order', () => {
    const data = s().data;
    const sow = { ...data.sows[0]!, overrideValue: undefined };
    const base: AppState = { ...data, sows: [sow, ...data.sows.slice(1)] };
    const reordered = Object.fromEntries(Object.entries({ ...sow, overrideValue: null }).reverse());
    const next: AppState = {
      ...data,
      sows: [reordered as unknown as typeof sow, ...data.sows.slice(1)],
    };
    expect(changeUnits(base, next)).toEqual([]);
  });

  it('ignores meta.updatedAt', () => {
    const data = s().data;
    const next: AppState = { ...data, meta: { ...data.meta, updatedAt: '2099-01-01T00:00:00Z' } };
    expect(changeUnits(data, next)).toEqual([]);
  });

  it('puts an allocation on Team', () => {
    const { allocations } = s().data;
    const a = allocations[0]!;
    expect(pagesFor(() => s().setAllocation(a.resourceId, a.weekKey, a.fte + 0.5))).toEqual([
      ['team'],
    ]);
  });

  it('puts an estimate cell on Quotations', () => {
    const row = s().data.estimateRows[0]!;
    const month = s().data.estimateMonths[0]!;
    const units = pagesFor(() => s().setEstimate(row.id, month, 3.25));
    expect(units).toEqual([['estimates']]);
  });

  it('puts a project attribute on Quotations', () => {
    const project = s().data.projects[0]!;
    expect(pagesFor(() => s().updateProject(project.id, { descoped: !project.descoped }))).toEqual([
      ['estimates'],
    ]);
  });

  it('lets a rename of a standard name from Financials settings rename its projects', () => {
    const name = s().data.projectNames.find((n) =>
      s().data.projects.some((p) => p.name === n.name),
    );
    expect(name, 'the seed must carry a standard name some project uses').toBeDefined();
    const before = s().data;
    s().renameProjectName(name!.id, `${name!.name} (renamed)`);
    const units = changeUnits(before, s().data);
    expect(units.map((u) => u.pages)).toContainEqual(['financials_settings']);
    expect(units.map((u) => u.pages)).toContainEqual(['estimates', 'financials_settings']);
    expect(refusedUnits(units, only('financials_settings'))).toEqual([]);
    expect(refusedUnits(units, only('estimates'))).toHaveLength(1);
  });

  it('removing a project prunes its plan links without counting as a Monitor change', () => {
    const project = s().data.projects[0]!;
    s().linkPlan(project.id, 'plan-1');
    const units = pagesFor(() => s().removeProject(project.id));
    expect(units.flat()).not.toContain('delivery_monitor');
    expect(units.flat()).toContain('estimates');
  });

  it('puts a SOW override value on Contracting, and its label on Financials settings', () => {
    const sow = s().data.sows[0]!;
    expect(pagesFor(() => s().updateSow(sow.code, { overrideValue: 123_456 }))).toEqual([
      ['contracting'],
    ]);
    expect(pagesFor(() => s().updateSow(sow.code, { label: 'Relabelled' }))).toEqual([
      ['financials_settings'],
    ]);
  });

  it('puts the rate card and business days on Financials settings', () => {
    const rate = s().data.rateConfig;
    expect(
      pagesFor(() => s().updateRateConfig({ ...rate, baselineRate: rate.baselineRate + 1 })),
    ).toEqual([['financials_settings']]);
    const month = s().data.estimateMonths[0]!;
    expect(pagesFor(() => s().setBusinessDayOverride(month, 7))).toEqual([['financials_settings']]);
  });

  it('puts links on Delivery Monitor', () => {
    const project = s().data.projects[0]!;
    expect(pagesFor(() => s().linkPlan(project.id, 'plan-x'))).toEqual([['delivery_monitor']]);
  });

  // A3: a snapshot save no longer writes these (db/snapshot.ts MONITOR_TABLES), so
  // a difference in them is no change at all. A Financials tab holding an old copy
  // must not be refused for a rule the Monitor changed after it booted.
  it('counts no change for the Monitor settings: a snapshot save does not write them', () => {
    const data = s().data;
    const moved: AppState = {
      ...data,
      tagRules: [{ tag: 'some-tag', projectName: null }],
      deliveryConfig: { mdPerSp: data.deliveryConfig.mdPerSp + 1 },
      burnArchive: [{ projectName: 'Some burn name' }],
    };
    expect(changeUnits(data, moved)).toEqual([]);
  });

  it('accepts a recomputed horizon as no change of its own, and refuses an invented one', () => {
    const data = s().data;
    const invented: AppState = { ...data, estimateMonths: ['2099-01'] };
    expect(changeUnits(data, invented).map((u) => u.pages)).toEqual([['estimates']]);
  });
});

describe('refusedUnits and the sentence', () => {
  it('refuses a Team change for a person with edit on Estimates only', () => {
    const before = s().data;
    const a = before.allocations[0]!;
    s().setAllocation(a.resourceId, a.weekKey, a.fte + 0.5);
    const refused = refusedUnits(changeUnits(before, s().data), only('estimates'));
    expect(refused).toHaveLength(1);
    expect(refusalSentence(refused)).toContain('needs edit access on Team');
    expect(refusalSentence(refused)).toContain('Nothing was saved');
  });

  it('refuses nothing for an admin, and everything for view-only grants', () => {
    const before = s().data;
    const a = before.allocations[0]!;
    s().setAllocation(a.resourceId, a.weekKey, a.fte + 0.5);
    const units = changeUnits(before, s().data);
    expect(refusedUnits(units, ALL_EDIT)).toEqual([]);
    expect(refusedUnits(units, { ...NO_GRANTS, team: 'view' })).toHaveLength(1);
  });

  it('needs every Financials page for a reset to the seed from changed data', () => {
    const a = s().data.allocations[0]!;
    s().setAllocation(a.resourceId, a.weekKey, a.fte + 0.5);
    const row = s().data.estimateRows[0]!;
    s().setEstimate(row.id, s().data.estimateMonths[0]!, 9);
    const before = s().data;
    s().resetToSeed();
    const pages = new Set(changeUnits(before, s().data).flatMap((u) => u.pages));
    expect(pages).toEqual(new Set(['team', 'estimates']));
  });
});

describe('editsEverySnapshotPage, the shortcut past the diff', () => {
  const FOUR: PageGrants = {
    ...NO_GRANTS,
    team: 'edit',
    estimates: 'edit',
    contracting: 'edit',
    financials_settings: 'edit',
  };

  it('needs Delivery Monitor edit too, because a snapshot save writes its plan links', () => {
    expect(editsAnySnapshotPage(FOUR)).toBe(true);
    expect(editsEverySnapshotPage(FOUR)).toBe(false);
    expect(editsEverySnapshotPage({ ...FOUR, delivery_monitor: 'view' })).toBe(false);
    expect(editsEverySnapshotPage({ ...FOUR, delivery_monitor: 'edit' })).toBe(true);
    expect(editsEverySnapshotPage(ALL_EDIT)).toBe(true);
  });

  it('covers every page a change unit can name', () => {
    const base = s().data;
    const named = new Set<PageId>();
    const next: AppState = {
      ...base,
      planLinks: [...base.planLinks, { projectId: base.projects[0]!.id, planId: 'plan-x' }],
    };
    for (const unit of changeUnits(base, next)) for (const page of unit.pages) named.add(page);
    expect(named.has('delivery_monitor')).toBe(true);
    for (const page of named) {
      const without: PageGrants = { ...ALL_EDIT, [page]: 'view' };
      expect(editsEverySnapshotPage(without), page).toBe(false);
    }
  });
});
