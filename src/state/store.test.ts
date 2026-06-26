import { beforeEach, describe, expect, it } from 'vitest';
import { seedState } from '../domain/defaults';
import { useStore } from './store';
import type { Resource } from '../domain/types';

function api() {
  return useStore.getState();
}

function reset() {
  // deterministic baseline: empty engagement
  useStore.setState({ data: seedState() });
}

const RESOURCE_INPUT: Omit<Resource, 'id'> = {
  name: 'Ada',
  skillProfileId: 'will-set',
  resourceClass: 'Baseline',
  active: true,
};

describe('store', () => {
  beforeEach(reset);

  it('addResource adds and bumps updatedAt', async () => {
    const before = api().data.meta.updatedAt;
    // ensure a clock tick so the timestamp can differ
    await new Promise((r) => setTimeout(r, 2));
    const skillId = api().data.skillProfiles[0].id;
    const created = api().addResource({ ...RESOURCE_INPUT, skillProfileId: skillId });

    expect(created.id).toBeTruthy();
    expect(api().data.resources).toHaveLength(1);
    expect(api().data.resources[0].name).toBe('Ada');
    expect(api().data.meta.updatedAt).not.toBe(before);
  });

  it('setAllocation upserts and removes on 0', () => {
    const r = api().addResource({ ...RESOURCE_INPUT, skillProfileId: api().data.skillProfiles[0].id });

    api().setAllocation(r.id, '2026-W03', 50);
    expect(api().data.allocations).toHaveLength(1);
    expect(api().data.allocations[0].pct).toBe(50);

    // upsert same cell
    api().setAllocation(r.id, '2026-W03', 80);
    expect(api().data.allocations).toHaveLength(1);
    expect(api().data.allocations[0].pct).toBe(80);

    // remove on 0
    api().setAllocation(r.id, '2026-W03', 0);
    expect(api().data.allocations).toHaveLength(0);
  });

  it('upsertDemandLine matches composite key and removes on fte 0', () => {
    const projectId = 'proj-1';
    const skillProfileId = api().data.skillProfiles[0].id;

    api().upsertDemandLine({ projectId, skillProfileId, monthKey: '2026-01', fte: 1, demandClass: 'Baseline' });
    expect(api().data.demandLines).toHaveLength(1);
    const firstId = api().data.demandLines[0].id;

    // same composite key -> update, keep id
    api().upsertDemandLine({ projectId, skillProfileId, monthKey: '2026-01', fte: 2.5, demandClass: 'Flex' });
    expect(api().data.demandLines).toHaveLength(1);
    expect(api().data.demandLines[0].id).toBe(firstId);
    expect(api().data.demandLines[0].fte).toBe(2.5);
    expect(api().data.demandLines[0].demandClass).toBe('Flex');

    // different month -> new line
    api().upsertDemandLine({ projectId, skillProfileId, monthKey: '2026-02', fte: 1, demandClass: 'Baseline' });
    expect(api().data.demandLines).toHaveLength(2);

    // fte 0 -> remove matching cell only
    api().upsertDemandLine({ projectId, skillProfileId, monthKey: '2026-01', fte: 0, demandClass: 'Baseline' });
    expect(api().data.demandLines).toHaveLength(1);
    expect(api().data.demandLines[0].monthKey).toBe('2026-02');
  });

  it('setCommitment upserts by quarterKey', () => {
    api().setCommitment('2026-01', 100000);
    expect(api().data.quarterCommitments).toHaveLength(1);
    expect(api().data.quarterCommitments[0].committed).toBe(100000);

    api().setCommitment('2026-01', 250000);
    expect(api().data.quarterCommitments).toHaveLength(1);
    expect(api().data.quarterCommitments[0].committed).toBe(250000);

    api().setCommitment('2026-01', 0);
    expect(api().data.quarterCommitments).toHaveLength(0);
  });

  it('updateRateCard merges patch', () => {
    api().updateRateCard({ baselinePerDay: 999 });
    expect(api().data.rateCard.baselinePerDay).toBe(999);
    expect(api().data.rateCard.flexStandardPerDay).toBe(520); // untouched
  });

  it('removeProject cascades its demand lines', () => {
    const p = api().addProject({ name: 'P1', priced: true, startMonth: '2026-01', endMonth: '2026-03' });
    const other = api().addProject({ name: 'P2', priced: true, startMonth: '2026-01', endMonth: '2026-03' });
    const skillProfileId = api().data.skillProfiles[0].id;

    api().upsertDemandLine({ projectId: p.id, skillProfileId, monthKey: '2026-01', fte: 1, demandClass: 'Baseline' });
    api().upsertDemandLine({ projectId: other.id, skillProfileId, monthKey: '2026-01', fte: 1, demandClass: 'Baseline' });

    api().removeProject(p.id);
    expect(api().data.projects.map((x) => x.id)).toEqual([other.id]);
    expect(api().data.demandLines).toHaveLength(1);
    expect(api().data.demandLines[0].projectId).toBe(other.id);
  });

  it('removeSkillProfile is blocked when referenced and succeeds when unused', () => {
    const used = api().data.skillProfiles[0].id;
    const unused = api().data.skillProfiles[1].id;

    api().addResource({ ...RESOURCE_INPUT, skillProfileId: used });

    const blocked = api().removeSkillProfile(used);
    expect(blocked.ok).toBe(false);
    expect(blocked.usage).toEqual({ resources: 1, demandLines: 0 });
    expect(api().data.skillProfiles.some((p) => p.id === used)).toBe(true);

    const ok = api().removeSkillProfile(unused);
    expect(ok.ok).toBe(true);
    expect(api().data.skillProfiles.some((p) => p.id === unused)).toBe(false);
  });

  it('removeSkillProfile reports demandLine usage too', () => {
    const skill = api().data.skillProfiles[0].id;
    api().upsertDemandLine({ projectId: 'p', skillProfileId: skill, monthKey: '2026-01', fte: 1, demandClass: 'Baseline' });
    const res = api().removeSkillProfile(skill);
    expect(res.ok).toBe(false);
    expect(res.usage).toEqual({ resources: 0, demandLines: 1 });
  });

  it('removeResource soft-deletes when allocations exist, hard-deletes otherwise', () => {
    const withAlloc = api().addResource({ ...RESOURCE_INPUT, skillProfileId: api().data.skillProfiles[0].id });
    const withoutAlloc = api().addResource({ ...RESOURCE_INPUT, name: 'Bob', skillProfileId: api().data.skillProfiles[0].id });

    api().setAllocation(withAlloc.id, '2026-W03', 50);

    const soft = api().removeResource(withAlloc.id);
    expect(soft).toEqual({ removed: false, softDeleted: true });
    const stillThere = api().data.resources.find((r) => r.id === withAlloc.id);
    expect(stillThere?.active).toBe(false);
    expect(api().data.allocations).toHaveLength(1); // kept

    const hard = api().removeResource(withoutAlloc.id);
    expect(hard).toEqual({ removed: true, softDeleted: false });
    expect(api().data.resources.some((r) => r.id === withoutAlloc.id)).toBe(false);
  });

  it('removeSow is blocked when referenced by a project', () => {
    const sow = api().addSow({ name: 'SOW1' });
    const used = api().addSow({ name: 'SOW2' });
    api().addProject({ name: 'P', sowId: used.id, priced: true, startMonth: '2026-01', endMonth: '2026-03' });

    const blocked = api().removeSow(used.id);
    expect(blocked.ok).toBe(false);
    expect(blocked.usedByProjects).toBe(1);
    expect(api().data.sows.some((w) => w.id === used.id)).toBe(true);

    const ok = api().removeSow(sow.id);
    expect(ok.ok).toBe(true);
    expect(api().data.sows.some((w) => w.id === sow.id)).toBe(false);
  });

  it('removeDemandLine removes by id', () => {
    const skill = api().data.skillProfiles[0].id;
    api().upsertDemandLine({ projectId: 'p', skillProfileId: skill, monthKey: '2026-01', fte: 1, demandClass: 'Baseline' });
    const id = api().data.demandLines[0].id;
    api().removeDemandLine(id);
    expect(api().data.demandLines).toHaveLength(0);
  });

  it('reorderSkillProfiles applies the given order', () => {
    const ids = api().data.skillProfiles.map((p) => p.id);
    const reversed = [...ids].reverse();
    api().reorderSkillProfiles(reversed);
    expect(api().data.skillProfiles.map((p) => p.id)).toEqual(reversed);
    expect(api().data.skillProfiles.map((p) => p.order)).toEqual(reversed.map((_, i) => i));
  });

  it('setBusinessDayOverride upserts and removes on null', () => {
    api().setBusinessDayOverride('2026-01', 20);
    expect(api().data.businessDayOverrides).toEqual([{ monthKey: '2026-01', businessDays: 20 }]);
    api().setBusinessDayOverride('2026-01', 18);
    expect(api().data.businessDayOverrides).toEqual([{ monthKey: '2026-01', businessDays: 18 }]);
    api().setBusinessDayOverride('2026-01', null);
    expect(api().data.businessDayOverrides).toHaveLength(0);
  });

  it('mutations do not mutate the previous array in place', () => {
    const before = api().data.resources;
    api().addResource({ ...RESOURCE_INPUT, skillProfileId: api().data.skillProfiles[0].id });
    expect(api().data.resources).not.toBe(before);
    expect(before).toHaveLength(0);
  });

  it('resetToSeed replaces data', () => {
    api().addResource({ ...RESOURCE_INPUT, skillProfileId: api().data.skillProfiles[0].id });
    api().resetToSeed();
    expect(api().data.resources).toHaveLength(0);
  });
});
