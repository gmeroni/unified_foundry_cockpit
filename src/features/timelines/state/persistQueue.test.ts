// Unsent edits survive a reload: the board store over a fake server and a fake
// device (one browser's IndexedDB and Web Locks, in memory). A "tab" is a store
// with its own page id; closing it releases its lock, as unloading a page does.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TlRow } from '@/domain/timelines';
import { TimelinesApiError } from './api';
import { createBoardStore } from './boardStore';
import type { BoardStoreApi } from './boardStore';
import { createEventBus } from './events';
import type { FakeDevice, FakeServer } from './testkit';
import { fakeDevice, fakeServer, leaf, payloadOf, result, row } from './testkit';
import type { TimelinesEvent } from './types';

function fixture(): TlRow[] {
  return [
    row({ id: 'g', level: 1, num: 1, position: 1000 }),
    leaf('a', 'g', 0, 2, { num: 2, position: 1000, name: 'Quay wall' }),
    leaf('b', 'g', 3, 4, { num: 3, position: 2000, name: 'Pier survey' }),
  ];
}

const offline = () => new TimelinesApiError({ code: 'network', status: null, message: 'offline' });

interface Tab {
  store: BoardStoreApi;
  events: TimelinesEvent[];
}

/** Every batch the server accepted, and which tab sent it. */
const delivered: { tab: string; opId: string }[] = [];

async function openTab(server: FakeServer, device: FakeDevice, page: string): Promise<Tab> {
  const bus = createEventBus();
  const events: TimelinesEvent[] = [];
  bus.subscribe((e) => events.push(e));
  let n = 0;
  const store = createBoardStore('b1', {
    api: {
      ...server.api,
      postBoardOps: async (id, batch) => {
        const answer = await server.api.postBoardOps(id, batch);
        delivered.push({ tab: page, opId: batch.opId });
        return answer;
      },
    },
    bus,
    now: () => new Date(2026, 2, 4, 10, 0, 0),
    newId: () => `${page}-op-${(n += 1)}`,
    clipboard: null,
    persistence: device.page(page),
  });
  await store.getState().load();
  return { store, events };
}

/** Lets the queue, the fake server and the fake device settle. */
const tick = () => vi.advanceTimersByTimeAsync(0);
const drained = async (t: Tab) => {
  for (let i = 0; i < 20 && t.store.getState().save.pending > 0; i++) await tick();
  expect(t.store.getState().save).toMatchObject({ state: 'saved', pending: 0 });
};
const nameOf = (t: Tab, id: string) => t.store.getState().rows.get(id)?.name;

afterEach(() => {
  vi.useRealTimers();
  delivered.length = 0;
});

describe('the op queue across a reload', () => {
  it('sends each offline edit exactly once after the tab reloads, with its own baseRev', async () => {
    vi.useFakeTimers();
    const device = fakeDevice();
    const server = fakeServer(payloadOf(fixture()));
    server.onOps = () => {
      throw offline();
    };
    const a = await openTab(server, device, 'tab-a');
    a.store.getState().updateField('a', 'name', 'Quay wall north');
    a.store.getState().updateField('b', 'name', 'Pier survey east');
    a.store.getState().updateField('a', 'pct', 40);
    await tick();
    expect(a.store.getState().save).toMatchObject({ state: 'offline', pending: 3 });
    expect(device.records.size).toBe(3);

    // The tab reloads while still offline-queued; the network is back and a
    // colleague has written meanwhile.
    device.close('tab-a');
    const before = server.posted.length;
    server.rev = 5;
    server.onOps = (batch) => {
      server.rev += 1;
      return result({ rev: server.rev, applied: batch.ops.map((_, i) => i) });
    };
    const b = await openTab(server, device, 'tab-b');
    await drained(b);

    const sent = server.posted.slice(before);
    expect(sent.map((p) => p.opId)).toEqual(['tab-a-op-1', 'tab-a-op-2', 'tab-a-op-3']);
    expect(delivered.map((d) => d.tab)).toEqual(['tab-b', 'tab-b', 'tab-b']);
    expect(sent.map((p) => p.baseRev)).toEqual([1, 1, 1]);
    expect(nameOf(b, 'a')).toBe('Quay wall north');
    expect(nameOf(b, 'b')).toBe('Pier survey east');
    expect(b.store.getState().rows.get('a')?.pct).toBe(40);
    expect(device.records.size).toBe(0);
    expect(b.events.filter((e) => e.kind === 'error')).toEqual([]);
  });

  it('drops a stale op for a row deleted meanwhile, and still sends the rest', async () => {
    vi.useFakeTimers();
    const device = fakeDevice();
    const server = fakeServer(payloadOf(fixture()));
    server.onOps = () => {
      throw offline();
    };
    const a = await openTab(server, device, 'tab-a');
    a.store.getState().updateField('b', 'name', 'Pier survey east');
    a.store.getState().updateField('a', 'name', 'Quay wall north');
    await tick();
    device.close('tab-a');

    // Row b was deleted and purged on the server before the reload.
    server.board = payloadOf(fixture().filter((r) => r.id !== 'b'));
    server.onOps = (batch) => {
      server.rev += 1;
      const gone = batch.ops.findIndex((o) => o.kind === 'row.update' && o.id === 'b');
      return gone >= 0
        ? result({ rev: server.rev, rejected: [{ opIndex: gone, reason: 'That row is gone.' }] })
        : result({ rev: server.rev, applied: batch.ops.map((_, i) => i) });
    };
    const b = await openTab(server, device, 'tab-b');
    await drained(b);

    expect(b.store.getState().rows.has('b')).toBe(false);
    expect(nameOf(b, 'a')).toBe('Quay wall north');
    expect(device.records.size).toBe(0);
    expect(b.events.filter((e) => e.kind === 'error')).toEqual([]);
  });

  it('a row soft-deleted meanwhile answers as deleted elsewhere, as it would have live', async () => {
    vi.useFakeTimers();
    const device = fakeDevice();
    const server = fakeServer(payloadOf(fixture()));
    server.onOps = () => {
      throw offline();
    };
    const a = await openTab(server, device, 'tab-a');
    a.store.getState().updateField('b', 'name', 'Pier survey east');
    await tick();
    device.close('tab-a');

    server.board = payloadOf(fixture().filter((r) => r.id !== 'b'));
    server.onOps = () =>
      result({
        rev: server.rev,
        conflicts: [{ opIndex: 0, field: null, server: fixture()[2], reason: 'deleted' }],
      });
    const b = await openTab(server, device, 'tab-b');
    await drained(b);

    expect(b.store.getState().rows.has('b')).toBe(false);
    expect(b.events.map((e) => e.kind)).toContain('deleted-elsewhere');
    expect(device.records.size).toBe(0);
  });

  it('never sends another person\u2019s left-behind edit: it is deleted instead', async () => {
    vi.useFakeTimers();
    const device = fakeDevice();
    const server = fakeServer(payloadOf(fixture()));
    server.onOps = () => {
      throw offline();
    };
    const a = await openTab(server, device, 'tab-a');
    a.store.getState().updateField('a', 'name', 'Quay wall north');
    await tick();
    expect([...device.records.values()].map((r) => r.sub)).toEqual(['u1']);
    device.close('tab-a');

    // Someone else signs in on this browser and opens the board.
    server.access = { ...server.access, sub: 'u2' };
    const before = server.posted.length;
    server.onOps = (batch) => {
      server.rev += 1;
      return result({ rev: server.rev, applied: batch.ops.map((_, i) => i) });
    };
    const b = await openTab(server, device, 'tab-b');
    await tick();
    expect(server.posted.slice(before)).toEqual([]);
    expect(nameOf(b, 'a')).toBe('Quay wall');
    expect(device.records.size).toBe(0);
  });

  it('two tabs open on one board never send the same batch', async () => {
    vi.useFakeTimers();
    const device = fakeDevice();
    const server = fakeServer(payloadOf(fixture()));
    let online = false;
    server.onOps = (batch) => {
      if (!online) throw offline();
      server.rev += 1;
      return result({ rev: server.rev, applied: batch.ops.map((_, i) => i) });
    };
    const a = await openTab(server, device, 'tab-a');
    a.store.getState().updateField('a', 'name', 'Quay wall north');
    await tick();

    // A second tab opens while A is alive and still holding its edit.
    const b = await openTab(server, device, 'tab-b');
    expect(b.store.getState().save.pending).toBe(0);
    online = true;
    await vi.advanceTimersByTimeAsync(5_000);
    await drained(a);
    await drained(b);
    expect(delivered).toEqual([{ tab: 'tab-a', opId: 'tab-a-op-1' }]);
    expect(device.records.size).toBe(0);
  });

  it('a closed tab\u2019s batch goes to exactly one of two tabs opening at once', async () => {
    vi.useFakeTimers();
    const device = fakeDevice();
    const server = fakeServer(payloadOf(fixture()));
    server.onOps = () => {
      throw offline();
    };
    const a = await openTab(server, device, 'tab-a');
    a.store.getState().updateField('a', 'name', 'Quay wall north');
    await tick();
    device.close('tab-a');

    const before = server.posted.length;
    server.onOps = (batch) => {
      server.rev += 1;
      return result({ rev: server.rev, applied: batch.ops.map((_, i) => i) });
    };
    const [c, d] = await Promise.all([
      openTab(server, device, 'tab-c'),
      openTab(server, device, 'tab-d'),
    ]);
    await drained(c);
    await drained(d);
    expect(server.posted.slice(before).map((p) => p.opId)).toEqual(['tab-a-op-1']);
    expect(delivered).toHaveLength(1);
    expect(['tab-c', 'tab-d']).toContain(delivered[0]?.tab);
  });

  it('a 401 purges the copy, and signing back in saves the queue again', async () => {
    vi.useFakeTimers();
    const device = fakeDevice();
    const server = fakeServer(payloadOf(fixture()));
    let signedIn = false;
    server.onOps = (batch) => {
      if (!signedIn) {
        throw new TimelinesApiError({
          code: 'unauthenticated',
          status: 401,
          message: 'signed out',
        });
      }
      server.rev += 1;
      return result({ rev: server.rev, applied: batch.ops.map((_, i) => i) });
    };
    const a = await openTab(server, device, 'tab-a');
    a.store.getState().updateField('a', 'name', 'Quay wall north');
    await tick();
    expect(a.events.map((e) => e.kind)).toContain('signed-out');
    expect(device.records.size).toBe(0);

    // Back from the sign-in page, before the queue resumes: on disk again.
    server.onOps = () => {
      throw offline();
    };
    await a.store.getState().reload();
    await tick();
    expect([...device.records.values()].map((r) => r.opId)).toEqual(['tab-a-op-1']);
    signedIn = true;
    server.onOps = (batch) => {
      server.rev += 1;
      return result({ rev: server.rev, applied: batch.ops.map((_, i) => i) });
    };
    await vi.advanceTimersByTimeAsync(5_000);
    await drained(a);
    expect(device.records.size).toBe(0);
  });

  it('forgets its batches when a permission change clears the queue', async () => {
    vi.useFakeTimers();
    const device = fakeDevice();
    const server = fakeServer(payloadOf(fixture()));
    server.onOps = () => {
      throw new TimelinesApiError({ code: 'forbidden', status: 403, message: 'forbidden' });
    };
    const a = await openTab(server, device, 'tab-a');
    server.access = { ...server.access, level: 'read' };
    a.store.getState().updateField('a', 'name', 'Quay wall north');
    for (let i = 0; i < 10; i++) await tick();
    expect(a.store.getState().save.pending).toBe(0);
    expect(device.records.size).toBe(0);
  });
});
