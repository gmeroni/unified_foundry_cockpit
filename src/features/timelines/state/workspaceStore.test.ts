// The workspace store over a fake server: optimistic person/area/group/settings
// edits, conflict adoption, remote changes, and the pending-field keep.

import { describe, expect, it, vi } from 'vitest';
import type { TlPerson } from '@/domain/timelines';
import { createEventBus } from './events';
import { change, fakeServer, payloadOf, result } from './testkit';
import type { TimelinesEvent } from './types';
import { createWorkspaceStore } from './workspaceStore';

const person = (id: string, name: string): TlPerson => ({
  id,
  name,
  fullName: null,
  areaId: null,
  role: null,
  kind: 'member',
  color: null,
  active: true,
});

async function setup() {
  const server = fakeServer(payloadOf([]));
  server.workspace = {
    people: [person('p1', 'Person A'), person('p2', 'Person B')],
    areas: [{ id: 'a1', name: 'Delivery', position: 1000 }],
    budgetGroups: [{ id: 'g1', name: 'Core', plannedMdTenths: 100 }],
    settings: { timezone: 'Europe/Rome', adoBaseUrl: null, adoIterationPattern: null },
    wrev: 5,
  };
  const bus = createEventBus();
  const events: TimelinesEvent[] = [];
  bus.subscribe((e) => events.push(e));
  let n = 0;
  const store = createWorkspaceStore({ api: server.api, bus, newId: () => `w${(n += 1)}` });
  await store.getState().load();
  return { store, server, events };
}
const settle = (s: Awaited<ReturnType<typeof setup>>) =>
  vi.waitFor(() => {
    expect(s.server.wsPosted.length).toBeGreaterThan(0);
  });

describe('workspace store', () => {
  it('loads people, areas, groups and settings', async () => {
    const { store } = await setup();
    const s = store.getState();
    expect(s.status).toBe('ready');
    expect([...s.people.keys()]).toEqual(['p1', 'p2']);
    expect(s.wrev).toBe(5);
    expect(s.settings.timezone).toBe('Europe/Rome');
  });

  it('creates a person optimistically with a client id and sends the op', async () => {
    const t = await setup();
    const id = t.store.getState().createPerson({ name: 'Person C', kind: 'vendor' });
    expect(id).toBe('w1');
    expect(t.store.getState().people.get('w1')).toMatchObject({
      name: 'Person C',
      kind: 'vendor',
      active: true,
    });
    await settle(t);
    expect(t.server.wsPosted[0]).toMatchObject({
      baseRev: 5,
      ops: [{ kind: 'person.create', person: { id: 'w1', name: 'Person C', kind: 'vendor' } }],
    });
    await vi.waitFor(() => expect(t.store.getState().wrev).toBe(6));
  });

  it('updates with a from/to patch and skips a no-op', async () => {
    const t = await setup();
    expect(t.store.getState().updatePerson('p1', { name: 'Person A' })).toEqual({ ok: true });
    expect(t.server.wsPosted).toHaveLength(0);
    t.store.getState().updatePerson('p1', { name: 'Person Alpha', role: 'Lead' });
    expect(t.store.getState().people.get('p1')?.name).toBe('Person Alpha');
    await settle(t);
    expect(t.server.wsPosted[0].ops[0]).toEqual({
      kind: 'person.update',
      id: 'p1',
      fields: { name: { from: 'Person A', to: 'Person Alpha' }, role: { from: null, to: 'Lead' } },
    });
    expect(t.store.getState().updatePerson('p1', { name: ' ' }).ok).toBe(false);
  });

  it('deletePerson sends the one workspace op with reassignTo', async () => {
    const t = await setup();
    expect(t.store.getState().deletePerson('p1', 'p1').ok).toBe(false);
    t.store.getState().deletePerson('p1', 'p2');
    expect(t.store.getState().people.has('p1')).toBe(false);
    await settle(t);
    expect(t.server.wsPosted[0].ops).toEqual([
      { kind: 'person.delete', id: 'p1', reassignTo: 'p2' },
    ]);
  });

  it('areas, budget groups and settings', async () => {
    const t = await setup();
    const s = t.store.getState();
    const area = s.createArea('Platform');
    const group = s.createBudgetGroup('Run', null);
    s.updateBudgetGroup('g1', { plannedMdTenths: 200 });
    s.updateSettings({ adoBaseUrl: 'https://dev.example.test/org' });
    s.deleteArea('a1');
    const now = t.store.getState();
    expect(now.areas.map((a) => a.id)).toEqual([area]);
    expect(now.areas[0].position).toBeGreaterThan(1000);
    expect(now.budgetGroups.map((g) => g.id)).toEqual(['g1', group]);
    expect(now.budgetGroups[0].plannedMdTenths).toBe(200);
    expect(now.settings.adoBaseUrl).toBe('https://dev.example.test/org');
    await vi.waitFor(() => expect(t.server.wsPosted.length).toBe(5));
  });

  it('sends the iteration path pattern as a settings field patch', async () => {
    const t = await setup();
    t.store.getState().updateSettings({ adoIterationPattern: 'Programme\\{yyyy}\\{pp}\\{sprint}' });
    expect(t.store.getState().settings.adoIterationPattern).toBe(
      'Programme\\{yyyy}\\{pp}\\{sprint}',
    );
    await vi.waitFor(() => expect(t.server.wsPosted.length).toBe(1));
    expect(JSON.stringify(t.server.wsPosted[0])).toContain('adoIterationPattern');
    expect(t.server.wsPosted[0]).toMatchObject({
      ops: [
        {
          kind: 'settings.update',
          fields: { adoIterationPattern: { from: null, to: 'Programme\\{yyyy}\\{pp}\\{sprint}' } },
        },
      ],
    });
  });

  it('adopts the server value on a field conflict', async () => {
    const t = await setup();
    t.server.onWsOps = () =>
      result({
        rev: 6,
        conflicts: [{ opIndex: 0, field: 'name', server: 'Person Theirs', reason: 'changed' }],
      });
    t.store.getState().updatePerson('p1', { name: 'Person Mine' });
    await vi.waitFor(() => expect(t.store.getState().people.get('p1')?.name).toBe('Person Theirs'));
    expect(t.events).toContainEqual({ kind: 'conflict', field: 'name', rowName: null });
  });

  it('refetches after a rejected op', async () => {
    const t = await setup();
    t.server.onWsOps = () =>
      result({ rev: 5, rejected: [{ opIndex: 0, reason: 'Only an admin can change settings.' }] });
    t.store.getState().updateSettings({ timezone: 'UTC' });
    expect(t.store.getState().settings.timezone).toBe('UTC');
    await vi.waitFor(() => expect(t.store.getState().settings.timezone).toBe('Europe/Rome'));
    expect(t.events).toContainEqual({
      kind: 'rejected',
      reason: 'Only an admin can change settings.',
    });
  });

  it('applies remote changes but keeps a field with a local edit in flight', async () => {
    const t = await setup();
    let release: ((r: ReturnType<typeof result>) => void) | undefined;
    t.server.onWsOps = () => new Promise((r) => (release = r));
    t.store.getState().updatePerson('p1', { name: 'Person Mine' });
    await vi.waitFor(() => expect(t.server.wsPosted).toHaveLength(1));
    t.server.onWsChanges = () => ({
      rev: 7,
      reset: false,
      changes: [
        change({
          entity: 'person',
          entityId: 'p1',
          after: { ...person('p1', 'Person Remote'), role: 'Architect' },
        }),
        change({
          entity: 'person',
          entityId: 'p3',
          op: 'create',
          after: person('p3', 'Person New'),
        }),
      ],
    });
    await t.store.getState().sync();
    const s = t.store.getState();
    expect(s.people.get('p1')).toMatchObject({ name: 'Person Mine', role: 'Architect' });
    expect(s.people.has('p3')).toBe(true);
    expect(s.wrev).toBe(7);
    release?.(result({ rev: 8, applied: [0] }));
    await vi.waitFor(() => expect(t.store.getState().wrev).toBe(8));
  });

  it('reports a failed load', async () => {
    const server = fakeServer(payloadOf([]));
    server.api.fetchWorkspace = async () => {
      throw new Error('down');
    };
    const store = createWorkspaceStore({ api: server.api, bus: createEventBus() });
    await store.getState().load();
    expect(store.getState()).toMatchObject({ status: 'error', failure: { code: 'network' } });
  });
});
