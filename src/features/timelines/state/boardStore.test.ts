// The board store end to end over a fake server: optimistic apply, the queue's
// outcomes folded back in, undo with remote interleave, the sync cursor, the
// held remote merge, sign-out replay, permission changes and the clipboard.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TlRow } from '@/domain/timelines';
import { addWork, fromDay, toDay } from '@/features/timelines/engine';
import { TimelinesApiError } from './api';
import { createBoardStore } from './boardStore';
import { createEventBus } from './events';
import { presenceKey } from '@/domain/presence';
import type { Harness } from './testkit';
import {
  change,
  dep,
  fakeServer,
  leaf,
  loadedStore,
  payloadOf,
  result,
  row,
  WRITE,
} from './testkit';

function fixture(): TlRow[] {
  return [
    row({ id: 'g', level: 1, num: 1, position: 1000 }),
    leaf('a', 'g', 0, 2, {
      num: 2,
      position: 1000,
      name: 'Quay wall',
      status: 'in-progress',
      pct: 50,
    }),
    leaf('b', 'g', 3, 4, { num: 3, position: 2000, name: 'Pier survey' }),
  ];
}

const state = (h: Harness) => h.store.getState();
const settle = (h: Harness) =>
  vi.waitFor(() => {
    expect(state(h).save.pending).toBe(0);
  });
const rowOf = (h: Harness, id: string): TlRow => state(h).rows.get(id) as TlRow;
const rejects = (code: 'network' | 'unauthenticated' | 'forbidden', status: number | null = null) =>
  new TimelinesApiError({ code, status, message: code });

function remoteName(id: string, name: string, rev: number) {
  const cur = fixture().find((r) => r.id === id) as TlRow;
  return change({
    entity: 'row',
    entityId: id,
    rev,
    after: { ...cur, name },
    opId: `remote-${rev}`,
  });
}

afterEach(() => vi.useRealTimers());

describe('loading and deriving', () => {
  it('loads access and board, derives tree, dates and today', async () => {
    const h = await loadedStore(fixture(), [dep('a', 'b')]);
    const s = state(h);
    expect(s.status).toBe('ready');
    expect(s.access.level).toBe('write');
    expect(s.rev).toBe(1);
    expect(s.tree.order.map((r) => r.id)).toEqual(['g', 'a', 'b']);
    expect(s.derived.get('g')).toMatchObject({ pct: 25, leaf: false });
    expect(s.today).toBe('2026-03-04');
    expect(s.violated.size).toBe(0);
  });

  it('reports a missing board and a failed load', async () => {
    for (const [code, status, want] of [
      ['not-found', 404, 'missing'],
      ['server', 500, 'error'],
    ] as const) {
      const server = fakeServer(payloadOf(fixture()));
      server.api.fetchBoard = async () => {
        throw new TimelinesApiError({ code, status, message: 'nope' });
      };
      const store = createBoardStore('b1', {
        api: server.api,
        bus: createEventBus(),
        clipboard: null,
      });
      await store.getState().load();
      expect(store.getState().status).toBe(want);
      expect(store.getState().failure).toMatchObject({ code, status });
    }
  });

  it('flags a violated link and computes the critical path only when asked', async () => {
    const rows = [leaf('x', null, 3, 4, { num: 1 }), leaf('y', null, 0, 1, { num: 2 })];
    const h = await loadedStore(rows, [dep('x', 'y')], { dependencyMode: 'none' });
    expect([...state(h).violated]).toEqual(['x>y']);
    expect(state(h).critical).toBeNull();
    state(h).setShowCritical(true);
    expect(state(h).critical).toBeInstanceOf(Set);
    state(h).setShowCritical(false);
    expect(state(h).critical).toBeNull();
  });
});

describe('optimistic edits and the queue', () => {
  it('applies at once, posts one batch with the board rev, then settles', async () => {
    const h = await loadedStore(fixture());
    expect(state(h).updateField('b', 'name', 'Pier survey B')).toEqual({ ok: true });
    expect(rowOf(h, 'b').name).toBe('Pier survey B');
    expect(state(h).save).toMatchObject({ state: 'saving', pending: 1 });
    await settle(h);
    expect(h.server.posted).toHaveLength(1);
    expect(h.server.posted[0]).toMatchObject({
      baseRev: 1,
      ops: [{ kind: 'row.update', id: 'b' }],
    });
    expect(state(h).rev).toBe(2);
    expect(state(h).save.state).toBe('saved');
    expect(h.events.some((e) => e.kind === 'saved')).toBe(true);
  });

  it('refuses every write on read-only access', async () => {
    const h = await loadedStore(fixture(), [], {}, { access: { ...WRITE, level: 'read' } });
    const r = state(h).updateField('b', 'name', 'x');
    expect(r).toEqual({ ok: false, reason: 'You have read-only access to this board.' });
    expect(h.server.posted).toHaveLength(0);
    expect(state(h).addRow({ parentId: 'g', level: 2 })).toBe('');
    expect(h.events.at(-1)).toMatchObject({ kind: 'rejected' });
  });

  it('puts the cascade in the same batch and announces it with an undo', async () => {
    const h = await loadedStore(
      [leaf('A', null, 0, 2, { num: 1 }), leaf('B', null, 3, 5, { num: 2 })],
      [dep('A', 'B')],
    );
    state(h).updateField('A', 'end', '2026-03-09'); // wd(5)
    await settle(h);
    expect(h.server.posted[0].ops).toHaveLength(2);
    const ev = h.events.find((e) => e.kind === 'cascade');
    expect(ev).toMatchObject({ kind: 'cascade', moved: 1, rows: [{ id: 'B', depth: 1 }] });
    expect(rowOf(h, 'B').start).toBe('2026-03-10');
  });

  it('a start past the end shifts the end and announces it with an undo', async () => {
    const h = await loadedStore(fixture());
    const before = rowOf(h, 'b');
    const newStart = fromDay(addWork(toDay(before.end as string), 2));
    state(h).updateField('b', 'start', newStart);
    await settle(h);
    const ev = h.events.find((e) => e.kind === 'end-shifted');
    expect(ev).toMatchObject({ kind: 'end-shifted', rowName: 'Pier survey' });
    expect(rowOf(h, 'b').end! > (before.end as string)).toBe(true);
    expect(ev && ev.kind === 'end-shifted' ? ev.days : 0).toBeGreaterThan(0);
  });

  it('a conflicted field adopts the server value and says so', async () => {
    const h = await loadedStore(fixture());
    h.server.onOps = () =>
      result({
        rev: 2,
        conflicts: [{ opIndex: 0, field: 'name', server: 'Pier theirs', reason: 'changed' }],
      });
    state(h).updateField('b', 'name', 'Pier mine');
    await settle(h);
    expect(rowOf(h, 'b').name).toBe('Pier theirs');
    expect(h.events).toContainEqual(
      expect.objectContaining({ kind: 'conflict', field: 'name', rowName: 'Pier mine' }),
    );
    const cf = h.events.find((e) => e.kind === 'conflict');
    expect(cf && cf.kind === 'conflict' ? typeof cf.retry : 'none').toBe('function');
    expect(state(h).canUndo).toBe(false);
  });

  it('a rejected op rolls back and announces the server sentence', async () => {
    const h = await loadedStore(fixture());
    h.server.onOps = () =>
      result({ rev: 1, rejected: [{ opIndex: 0, reason: 'That name is taken.' }] });
    state(h).updateField('b', 'name', 'Quay wall');
    expect(rowOf(h, 'b').name).toBe('Quay wall');
    await settle(h);
    expect(rowOf(h, 'b').name).toBe('Pier survey');
    expect(h.events).toContainEqual({ kind: 'rejected', reason: 'That name is taken.' });
    expect(state(h).canUndo).toBe(false);
  });

  it('an edit against a row deleted elsewhere offers Restore', async () => {
    const h = await loadedStore(fixture());
    h.server.onOps = () =>
      result({ rev: 2, conflicts: [{ opIndex: 0, field: null, server: null, reason: 'deleted' }] });
    state(h).updateField('b', 'name', 'Pier survey B');
    await settle(h);
    expect(state(h).rows.has('b')).toBe(false);
    const ev = h.events.find((e) => e.kind === 'deleted-elsewhere');
    expect(ev).toMatchObject({ kind: 'deleted-elsewhere', rowName: 'Pier survey B' });
    h.server.onOps = (b) => result({ rev: 3, applied: b.ops.map((_, i) => i) });
    if (ev?.kind === 'deleted-elsewhere') ev.restore();
    await settle(h);
    expect(state(h).rows.has('b')).toBe(true);
    expect(h.server.posted.at(-1)?.ops[0]).toMatchObject({ kind: 'row.restore', id: 'b' });
  });

  it('retries a network failure with the same opId and reports offline', async () => {
    vi.useFakeTimers();
    const h = await loadedStore(fixture());
    let n = 0;
    h.server.onOps = (b) => {
      n += 1;
      if (n < 3) throw rejects('network');
      return result({ rev: 2, applied: b.ops.map((_, i) => i) });
    };
    state(h).updateField('b', 'name', 'Pier survey B');
    await vi.advanceTimersByTimeAsync(0);
    expect(state(h).save).toMatchObject({ state: 'offline', pending: 1 });
    expect(h.events).toContainEqual({ kind: 'offline', pending: 1 });
    await vi.advanceTimersByTimeAsync(3000);
    expect(state(h).save).toMatchObject({ state: 'saved', pending: 0 });
    expect(new Set(h.server.posted.map((p) => p.opId)).size).toBe(1);
    expect(h.server.posted).toHaveLength(3);
  });

  it('401 keeps the edit, announces sign-out, and replays it after a reload', async () => {
    const h = await loadedStore(fixture());
    let signedIn = false;
    h.server.onOps = (b) => {
      if (!signedIn) throw rejects('unauthenticated', 401);
      return result({ rev: 2, applied: b.ops.map((_, i) => i) });
    };
    state(h).updateField('b', 'name', 'Pier survey B');
    await vi.waitFor(() => expect(h.events.some((e) => e.kind === 'signed-out')).toBe(true));
    expect(state(h).save).toMatchObject({ state: 'error', pending: 1 });

    signedIn = true;
    await state(h).reload();
    await settle(h);
    expect(rowOf(h, 'b').name).toBe('Pier survey B'); // optimistic edit survived the reload
    expect(h.server.posted).toHaveLength(2);
    expect(h.server.posted[1].opId).toBe(h.server.posted[0].opId);
  });

  it('403 refetches access and announces the new level', async () => {
    const h = await loadedStore(fixture());
    h.server.onOps = () => {
      throw rejects('forbidden', 403);
    };
    h.server.access = { ...WRITE, level: 'read' };
    const before = h.server.accessCalls;
    state(h).updateField('b', 'name', 'Pier survey B');
    await vi.waitFor(() =>
      expect(h.events.some((e) => e.kind === 'permission-changed')).toBe(true),
    );
    expect(h.events).toContainEqual({ kind: 'permission-changed', level: 'read' });
    expect(h.server.accessCalls).toBeGreaterThan(before);
    await vi.waitFor(() => expect(state(h).access.level).toBe('read'));
    await vi.waitFor(() => expect(rowOf(h, 'b').name).toBe('Pier survey'));
  });

  it('splits a batch over 500 ops into server-sized posts, still one undo step', async () => {
    const rows = Array.from({ length: 600 }, (_, i) =>
      leaf(`r${i}`, null, 0, 1, { num: i + 1, position: (i + 1) * 1000 }),
    );
    const h = await loadedStore(rows, [], { dependencyMode: 'none' });
    expect(
      state(h).shiftDates(
        rows.map((r) => r.id),
        1,
      ),
    ).toEqual({ ok: true });
    await settle(h);
    expect(h.server.posted.map((p) => p.ops.length)).toEqual([500, 100]);
    state(h).undo();
    await settle(h);
    expect(rowOf(h, 'r599').start).toBe('2026-03-02');
    expect(h.server.posted.map((p) => p.ops.length)).toEqual([500, 100, 500, 100]);
    expect(state(h).canUndo).toBe(false);
  });
});

describe('undo and redo', () => {
  it('undoes and redoes as new batches', async () => {
    const h = await loadedStore(fixture());
    state(h).updateField('b', 'name', 'Pier survey B');
    await settle(h);
    expect(state(h).canUndo).toBe(true);
    state(h).undo();
    expect(rowOf(h, 'b').name).toBe('Pier survey');
    expect(state(h).canRedo).toBe(true);
    await settle(h);
    state(h).redo();
    expect(rowOf(h, 'b').name).toBe('Pier survey B');
    await settle(h);
    expect(h.server.posted).toHaveLength(3);
    expect(new Set(h.server.posted.map((p) => p.opId)).size).toBe(3);
  });

  it('one batch is one step: a cascade undoes with its edit', async () => {
    const h = await loadedStore(
      [leaf('A', null, 0, 2, { num: 1 }), leaf('B', null, 3, 5, { num: 2 })],
      [dep('A', 'B')],
    );
    state(h).updateField('A', 'end', '2026-03-09');
    state(h).undo();
    expect(rowOf(h, 'A').end).toBe('2026-03-04');
    expect(rowOf(h, 'B').start).toBe('2026-03-05');
  });

  it('delete is undoable and brings the links back', async () => {
    const h = await loadedStore(fixture(), [dep('a', 'b')]);
    state(h).deleteRows(['a']);
    expect(state(h).deps.size).toBe(0);
    const ev = h.events.find((e) => e.kind === 'deleted');
    expect(ev).toMatchObject({ kind: 'deleted', count: 1 });
    state(h).undo();
    expect(state(h).rows.has('a')).toBe(true);
    expect(state(h).deps.size).toBe(1);
    await settle(h);
  });

  it('a remote change does not clear the stacks and survives an undo', async () => {
    const h = await loadedStore(fixture());
    state(h).updateField('a', 'name', 'Quay A');
    await settle(h);
    h.server.onChanges = () => ({
      rev: 3,
      reset: false,
      changes: [remoteName('b', 'Pier remote', 3)],
    });
    await state(h).sync();
    expect(rowOf(h, 'b').name).toBe('Pier remote');
    expect(state(h).canUndo).toBe(true);
    state(h).undo();
    expect(rowOf(h, 'a').name).toBe('Quay wall');
    expect(rowOf(h, 'b').name).toBe('Pier remote');
    await settle(h);
  });

  it('two people: an undo of a field someone else changed is not sent, names them, drops what depends on it', async () => {
    const h = await loadedStore(fixture());
    state(h).updateField('a', 'name', 'Quay A'); // step 1: a.name
    state(h).updateField('b', 'status', 'done'); // step 2: unrelated
    state(h).updateField('a', 'name', 'Quay AA'); // step 3: a.name again
    await settle(h);
    expect(state(h).undoLabel).toBe('Rename \u201cQuay A\u201d');

    // Bea renames the same row in her own tab; this tab polls it in.
    h.server.onChanges = () => ({
      rev: 5,
      reset: false,
      changes: [
        {
          ...remoteName('a', 'Quay remote', 5),
          fields: { name: { from: 'Quay AA', to: 'Quay remote' } },
        },
      ],
    });
    await state(h).sync();
    h.server.api.fetchRowActivity = async (_b, rowId) => {
      expect(rowId).toBe('a');
      return [
        {
          ...change({ entity: 'row', entityId: 'a', after: null }),
          opId: h.server.posted[2].opId,
          actorName: 'Me Myself',
          fields: { name: { from: 'Quay A', to: 'Quay AA' } },
        },
        {
          ...change({ entity: 'row', entityId: 'a', after: null }),
          opId: 'remote-5',
          actorName: 'Bea Remote',
          fields: { name: { from: 'Quay AA', to: 'Quay remote' } },
        },
      ]; // newest first; this tab's own entry is skipped by opId
    };
    const posted = h.server.posted.length;

    state(h).undo();
    expect(h.server.posted).toHaveLength(posted); // nothing sent
    expect(rowOf(h, 'a').name).toBe('Quay remote'); // theirs stands
    await vi.waitFor(() =>
      expect(h.events).toContainEqual({
        kind: 'not-undone',
        itemName: '\u201cQuay remote\u201d',
        person: 'Bea Remote',
        redo: false,
      }),
    );
    // Step 1 (the same field) went with it; step 2 is still there.
    expect(state(h).undoLabel).toBe('Change status of \u201cPier survey\u201d');
    state(h).undo();
    expect(rowOf(h, 'b').status).toBe('not-started');
    expect(state(h).canUndo).toBe(false);
    await settle(h);
  });

  it('another field of the same row does not block an undo', async () => {
    const h = await loadedStore(fixture());
    state(h).updateField('a', 'name', 'Quay A');
    await settle(h);
    const cur = rowOf(h, 'a');
    h.server.onChanges = () => ({
      rev: 3,
      reset: false,
      changes: [
        change({
          entity: 'row',
          entityId: 'a',
          rev: 3,
          opId: 'remote-3',
          after: { ...cur, pct: 80 },
          fields: { pct: { from: 50, to: 80 } },
        }),
      ],
    });
    await state(h).sync();
    state(h).undo();
    expect(rowOf(h, 'a').name).toBe('Quay wall');
    expect(rowOf(h, 'a').pct).toBe(80);
    await settle(h);
  });

  it('a change the server finds after our last poll says Not undone, never Use mine', async () => {
    const h = await loadedStore(fixture());
    state(h).updateField('a', 'name', 'Quay A');
    await settle(h);
    h.server.onOps = () =>
      result({
        rev: 3,
        conflicts: [{ opIndex: 0, field: 'name', server: 'Quay remote', reason: 'changed' }],
      });
    state(h).undo();
    expect(rowOf(h, 'a').name).toBe('Quay wall'); // optimistic
    await settle(h);
    expect(rowOf(h, 'a').name).toBe('Quay remote');
    expect(h.events.some((e) => e.kind === 'conflict')).toBe(false);
    await vi.waitFor(() =>
      expect(h.events).toContainEqual(
        expect.objectContaining({ kind: 'not-undone', person: null, redo: false }),
      ),
    );
    expect(state(h).canUndo).toBe(false);
    expect(state(h).canRedo).toBe(false);
  });

  it('labels the step, announces Undone with Redo and Redone with Undo', async () => {
    const h = await loadedStore(fixture());
    state(h).shiftDates(['a', 'b'], 1);
    expect(state(h).undoLabel).toBe('Shift dates of 2 rows');
    state(h).undo();
    expect(state(h).redoLabel).toBe('Shift dates of 2 rows');
    const undone = h.events.find((e) => e.kind === 'undone');
    expect(undone).toMatchObject({ kind: 'undone', label: 'Shift dates of 2 rows' });
    if (undone?.kind === 'undone') undone.redo();
    expect(h.events).toContainEqual(
      expect.objectContaining({ kind: 'redone', label: 'Shift dates of 2 rows' }),
    );
    expect(state(h).undoLabel).toBe('Shift dates of 2 rows');
    await settle(h);
  });

  it('labels a bulk add tag', async () => {
    const h = await loadedStore(fixture());
    state(h).addTags(['a', 'b'], ['urgent']);
    expect(state(h).undoLabel).toBe('Add tag to 2 rows');
    state(h).undo();
    expect(rowOf(h, 'a').tags).toEqual([]);
    await settle(h);
  });

  it('a drop to view-only clears the history', async () => {
    const h = await loadedStore(fixture());
    state(h).updateField('a', 'name', 'Quay A');
    state(h).undo();
    state(h).updateField('b', 'name', 'Pier B');
    await settle(h);
    expect(state(h).canUndo).toBe(true);
    h.server.access = { ...h.server.access, level: 'read' };
    await state(h).refreshAccess();
    expect(state(h).canUndo).toBe(false);
    expect(state(h).canRedo).toBe(false);
    expect(state(h).undoLabel).toBeNull();
    h.server.access = { ...h.server.access, level: 'write' };
    await state(h).refreshAccess();
    expect(state(h).canUndo).toBe(false);
  });
});

describe('sync', () => {
  it("skips this tab's own echoes by opId", async () => {
    const h = await loadedStore(fixture());
    state(h).updateField('b', 'name', 'Pier survey B');
    await settle(h);
    const own = h.server.posted[0].opId;
    const cur = rowOf(h, 'b');
    h.server.onChanges = () => ({
      rev: 2,
      reset: false,
      changes: [
        change({
          entity: 'row',
          entityId: 'b',
          opId: own,
          rev: 2,
          after: { ...cur, name: 'stale echo' },
        }),
      ],
    });
    await state(h).sync();
    expect(rowOf(h, 'b').name).toBe('Pier survey B');
  });

  it('keeps a local field that is in flight and lets the batch outcome decide', async () => {
    const h = await loadedStore(fixture());
    let release: ((r: ReturnType<typeof result>) => void) | undefined;
    h.server.onOps = () => new Promise((r) => (release = r));
    state(h).updateField('a', 'name', 'Quay local');
    await vi.waitFor(() => expect(h.server.posted).toHaveLength(1));

    const cur = rowOf(h, 'a');
    h.server.onChanges = () => ({
      rev: 3,
      reset: false,
      changes: [
        change({
          entity: 'row',
          entityId: 'a',
          rev: 3,
          after: { ...cur, name: 'Quay remote', pct: 70 },
        }),
      ],
    });
    await state(h).sync();
    expect(rowOf(h, 'a')).toMatchObject({ name: 'Quay local', pct: 70 });

    release?.(result({ rev: 4, applied: [0] }));
    await settle(h);
    expect(rowOf(h, 'a').name).toBe('Quay local');
    expect(state(h).rev).toBe(4);
  });

  it('a held remote change loses to the server when the batch conflicts', async () => {
    const h = await loadedStore(fixture());
    let release: ((r: ReturnType<typeof result>) => void) | undefined;
    h.server.onOps = () => new Promise((r) => (release = r));
    state(h).updateField('a', 'name', 'Quay local');
    await vi.waitFor(() => expect(h.server.posted).toHaveLength(1));
    const cur = rowOf(h, 'a');
    h.server.onChanges = () => ({
      rev: 3,
      reset: false,
      changes: [
        change({ entity: 'row', entityId: 'a', rev: 3, after: { ...cur, name: 'Quay remote' } }),
      ],
    });
    await state(h).sync();
    release?.(
      result({
        rev: 3,
        conflicts: [{ opIndex: 0, field: 'name', server: 'Quay remote', reason: 'changed' }],
      }),
    );
    await settle(h);
    expect(rowOf(h, 'a').name).toBe('Quay remote');
  });

  it('a gap in the rev makes the next batch wait for a poll', async () => {
    const h = await loadedStore(fixture());
    // Our batch lands at 3: someone else wrote rev 2 in between.
    h.server.onOps = (b) => result({ rev: 3, applied: b.ops.map((_, i) => i) });
    state(h).updateField('a', 'name', 'Quay A');
    await settle(h);
    expect(state(h).rev).toBe(1);
    let polled = 0;
    h.server.onChanges = () => {
      polled += 1;
      return { rev: 3, reset: false, changes: [remoteName('b', 'Pier remote', 2)] };
    };
    h.server.onOps = (b) => result({ rev: 4, applied: b.ops.map((_, i) => i) });
    state(h).updateField('a', 'name', 'Quay B');
    await settle(h);
    expect(polled).toBe(1);
    expect(h.server.posted.at(-1)?.baseRev).toBe(3);
    expect(rowOf(h, 'b').name).toBe('Pier remote');
  });

  it('reset refetches the whole board', async () => {
    const h = await loadedStore(fixture());
    const calls = h.server.boardCalls;
    h.server.onChanges = () => ({ rev: 9, reset: true, changes: [] });
    await state(h).sync();
    expect(h.server.boardCalls).toBe(calls + 1);
  });

  it('announces a board deleted or archived elsewhere', async () => {
    const h = await loadedStore(fixture());
    const board = state(h).board!;
    h.server.onChanges = () => ({
      rev: 2,
      reset: false,
      changes: [
        change({
          entity: 'board',
          entityId: 'b1',
          after: { ...board, archivedAt: '2026-03-04T11:00:00.000Z' },
        }),
      ],
    });
    await state(h).sync();
    expect(h.events).toContainEqual({ kind: 'board-gone', archived: true });
  });

  it('does not poll while dragging', async () => {
    const h = await loadedStore(fixture());
    let polled = 0;
    h.server.onChanges = () => {
      polled += 1;
      return { rev: 1, reset: false, changes: [] };
    };
    state(h).setDragging(true);
    await state(h).sync();
    expect(polled).toBe(0);
    state(h).setDragging(false);
    await state(h).sync();
    expect(polled).toBe(1);
  });
});

describe('version preview', () => {
  it('setPreview stores and clears a preview without touching baselineRows', async () => {
    const h = await loadedStore(fixture());
    const rows = new Map([
      [
        'a',
        {
          rowId: 'a',
          start: '2026-12-01',
          end: '2026-12-05',
          effortTenths: null,
          status: 'not-started' as const,
          pct: 0,
        },
      ],
    ]);
    expect(state(h).preview).toBeNull();
    state(h).setPreview({ versionId: 'v1', when: 'Mon 15:10', rows });
    expect(state(h).preview).toEqual({ versionId: 'v1', when: 'Mon 15:10', rows });
    expect(state(h).baselineRows).toBeNull();
    state(h).setPreview(null);
    expect(state(h).preview).toBeNull();
  });
});

describe('selection', () => {
  it('replace, toggle and range follow display order', async () => {
    const rows = [...fixture(), leaf('c', 'g', 5, 6, { num: 4, position: 3000 })];
    const h = await loadedStore(rows);
    state(h).select('a', 'replace');
    state(h).select('c', 'range');
    expect([...state(h).selection]).toEqual(['a', 'b', 'c']);
    state(h).select('b', 'toggle');
    expect([...state(h).selection].sort()).toEqual(['a', 'c']);
    state(h).selectAll();
    expect(state(h).selection.size).toBe(4);
    state(h).clearSelection();
    expect(state(h).selection.size).toBe(0);
  });

  it('drops selected rows that disappear', async () => {
    const h = await loadedStore(fixture());
    state(h).select('a', 'replace');
    state(h).deleteRows(['a']);
    expect(state(h).selection.size).toBe(0);
    expect(state(h).focusedId).toBeNull();
  });
});

describe('clipboard commands', () => {
  it('copy then paste adds rows with fresh ids and nums', async () => {
    const h = await loadedStore(fixture());
    expect(await state(h).copy(['a'])).toEqual({ ok: true });
    expect(await state(h).paste('b')).toEqual({ ok: true });
    expect(state(h).rows.size).toBe(4);
    await settle(h);
    const op = h.server.posted[0].ops.find((o) => o.kind === 'row.create');
    expect(op).toMatchObject({ row: { name: 'Quay wall', num: 4, parentId: 'g', level: 2 } });
  });

  it('keeps the ADO id only on the first paste after a cut', async () => {
    const rows = fixture();
    rows[1] = { ...rows[1], adoId: 77 };
    const h = await loadedStore(rows);
    await state(h).cut(['a']);
    await state(h).paste('b');
    const first = [...state(h).rows.values()].filter((r) => r.name === 'Quay wall');
    expect(first).toHaveLength(1);
    expect(first[0].adoId).toBe(77);
    expect(state(h).rows.has('a')).toBe(false);
    await state(h).paste('b');
    const again = [...state(h).rows.values()].filter((r) => r.name === 'Quay wall');
    expect(again).toHaveLength(2);
    expect(again.filter((r) => r.adoId === 77)).toHaveLength(1);
  });

  it('pastes nothing from a clipboard that holds foreign text', async () => {
    const h = await loadedStore(
      fixture(),
      [],
      {},
      {
        deps: {
          clipboard: { writeText: async () => undefined, readText: async () => 'just a sentence' },
        },
      },
    );
    const r = await state(h).paste('b');
    expect(r.ok).toBe(false);
    expect(state(h).rows.size).toBe(3);
  });
});

describe('board commands and baselines', () => {
  it('updates the board with a field patch and validates', async () => {
    const h = await loadedStore(fixture());
    expect(state(h).updateBoard({ name: ' ' }).ok).toBe(false);
    expect(state(h).updateBoard({ workingDays: 0 }).ok).toBe(false);
    expect(state(h).updateBoard({ name: 'Harbour Intake 2' })).toEqual({ ok: true });
    expect(state(h).board?.name).toBe('Harbour Intake 2');
    await settle(h);
    expect(h.server.posted[0].ops[0]).toEqual({
      kind: 'board.update',
      fields: { name: { from: 'Harbour Intake', to: 'Harbour Intake 2' } },
    });
  });

  it('saves a baseline and links a quotation', async () => {
    const h = await loadedStore(fixture());
    expect(state(h).saveBaseline('  ').ok).toBe(false);
    expect(state(h).saveBaseline('Kick-off')).toEqual({ ok: true });
    expect(state(h).baselines.map((b) => b.name)).toEqual(['Kick-off']);
    expect(state(h).linkQuotation('p1')).toEqual({ ok: true });
    expect(state(h).linkQuotation('p1').ok).toBe(false);
    await settle(h);
  });

  it('stops editing an archived board', async () => {
    const h = await loadedStore(fixture(), [], { archivedAt: '2026-03-01T00:00:00.000Z' });
    expect(state(h).updateField('b', 'name', 'x').ok).toBe(false);
    expect(state(h).restoreBoard()).toEqual({ ok: true });
    await settle(h);
  });
});

describe('performance', () => {
  it('recomputes a 500-row board well under 50 ms', async () => {
    const rows: TlRow[] = [];
    for (let g = 0; g < 10; g += 1) {
      rows.push(row({ id: `g${g}`, level: 1, num: rows.length + 1, position: (g + 1) * 1000 }));
      for (let i = 0; i < 49; i += 1) {
        rows.push(
          leaf(`l${g}-${i}`, `g${g}`, i % 20, (i % 20) + 2, {
            num: rows.length + 1,
            position: (i + 1) * 1000,
          }),
        );
      }
    }
    const links = rows
      .filter((r) => r.level === 2)
      .slice(0, 200)
      .map((r, i, all) => (i > 0 ? dep(all[i - 1].id, r.id) : null))
      .filter((d) => d !== null);
    const h = await loadedStore(rows, links, { dependencyMode: 'none' });
    state(h).setShowCritical(true);
    const t0 = performance.now();
    state(h).updateField('l0-0', 'name', 'Renamed');
    const dt = performance.now() - t0;
    expect(rows).toHaveLength(500);
    expect(dt).toBeLessThan(50);
    await settle(h);
  });
});

// RQ-0022: one change-feed request in flight, presence, live mode, and the
// held request ended on drag, selection change, leaving and before a batch
// that needs the rev. A held request is faked the way fetch behaves: it never
// answers on its own and rejects once its signal aborts.
describe('live sync and presence', () => {
  const BOB = { name: 'Bob Ray', rowIds: ['task-bbbb-01'] };

  function liveFixture(): TlRow[] {
    return [
      row({ id: 'group-0001', level: 1, num: 1, position: 1000 }),
      leaf('task-aaaa-01', 'group-0001', 0, 2, { num: 2, position: 1000, name: 'Quay wall' }),
      leaf('task-bbbb-01', 'group-0001', 3, 4, { num: 3, position: 2000, name: 'Pier survey' }),
    ];
  }

  async function liveStore(deps: Record<string, unknown> = {}): Promise<Harness> {
    const h = await loadedStore(
      liveFixture(),
      [],
      {},
      {
        deps: { tabId: 'tab-test-000001', reselectDelayMs: 0, ...deps },
      },
    );
    h.server.onChanges = () => ({
      rev: h.server.rev,
      changes: [],
      reset: false,
      presence: [BOB],
      live: true,
    });
    await state(h).sync();
    return h;
  }

  /** The next change-feed request is held until aborted. Resolves when it is. */
  function holdNext(h: Harness): { aborted: Promise<void> } {
    let markAborted!: () => void;
    const aborted = new Promise<void>((r) => (markAborted = r));
    const previous = h.server.onChanges;
    h.server.onChanges = (_since, opts) => {
      h.server.onChanges = previous;
      return new Promise((_resolve, reject) => {
        opts.signal?.addEventListener('abort', () => {
          markAborted();
          reject(rejects('network'));
        });
      });
    };
    return { aborted };
  }

  it('sends its tab and selected task, and keeps who else is here and whether to go live', async () => {
    const h = await loadedStore(liveFixture(), [], {}, { deps: { tabId: 'tab-test-000001' } });
    state(h).select('task-aaaa-01', 'replace');
    h.server.onChanges = () => ({ rev: 1, changes: [], reset: false, presence: [BOB], live: true });
    expect(await state(h).sync({ wait: true })).toBe(true);
    // Not live before this answer, so it did not ask the server to hold.
    expect(h.server.changeCalls.at(-1)).toMatchObject({
      tab: 'tab-test-000001',
      row: 'task-aaaa-01',
      wait: false,
    });
    expect(state(h).presence).toEqual([BOB]);
    expect(state(h).live).toBe(true);
  });

  it('asks to wait only while live, with the key of the presence it holds', async () => {
    const h = await liveStore();
    await state(h).sync({ wait: true });
    const call = h.server.changeCalls.at(-1)!;
    expect(call.wait).toBe(true);
    expect(call.seen).toBe(presenceKey({ live: true, people: [BOB] }));
    h.server.onChanges = () => ({ rev: 1, changes: [], reset: false, presence: [], live: false });
    await state(h).sync({ wait: true });
    expect(state(h).live).toBe(false);
    await state(h).sync({ wait: true });
    expect(h.server.changeCalls.at(-1)!.wait).toBe(false);
  });

  it('reports no task for a multi-row selection without focus, or an id the feed would refuse', async () => {
    const h = await loadedStore(fixture());
    state(h).select('a', 'replace');
    await state(h).sync();
    expect(h.server.changeCalls.at(-1)!.row).toBeNull();
  });

  it('a sync called while one is in flight joins it: one request, not two', async () => {
    const h = await liveStore();
    let release!: () => void;
    h.server.onChanges = () =>
      new Promise((r) => {
        release = () => r({ rev: 1, changes: [], reset: false, presence: [BOB], live: true });
      });
    const before = h.server.changeCalls.length;
    const a = state(h).sync({ wait: true });
    const b = state(h).sync();
    release();
    expect(await Promise.all([a, b])).toEqual([true, true]);
    expect(h.server.changeCalls.length).toBe(before + 1);
  });

  it('before a batch that needs the rev, ends a held request and syncs, so baseRev is current', async () => {
    const h = await liveStore();
    const held = holdNext(h);
    void state(h).sync({ wait: true });
    // Our batch lands at 3: someone else wrote rev 2 in between.
    h.server.onOps = (b) => result({ rev: 3, applied: b.ops.map((_, i) => i) });
    state(h).updateField('task-aaaa-01', 'name', 'Quay A');
    await settle(h);
    expect(state(h).rev).toBe(1);

    h.server.onChanges = () => ({
      rev: 3,
      reset: false,
      changes: [
        change({
          entity: 'row',
          entityId: 'task-bbbb-01',
          rev: 2,
          after: { ...liveFixture()[2]!, name: 'Pier remote' },
          opId: 'remote-2',
        }),
      ],
      presence: [BOB],
      live: true,
    });
    h.server.onOps = (b) => result({ rev: 4, applied: b.ops.map((_, i) => i) });
    state(h).updateField('task-aaaa-01', 'name', 'Quay B');
    await held.aborted;
    await settle(h);
    expect(h.server.posted.at(-1)?.baseRev).toBe(3);
    expect(h.server.changeCalls.at(-1)!.wait).toBe(false);
    expect(rowOf(h, 'task-bbbb-01').name).toBe('Pier remote');
  });

  it('an ended held request counts as success, not a failure to back off from', async () => {
    const h = await liveStore();
    const held = holdNext(h);
    const run = state(h).sync({ wait: true });
    state(h).endLive();
    await held.aborted;
    expect(await run).toBe(true);
    expect(h.events.filter((e) => e.kind === 'error')).toEqual([]);
  });

  it('a failing request resolves false', async () => {
    const h = await liveStore();
    h.server.onChanges = () => Promise.reject(rejects('network'));
    expect(await state(h).sync({ wait: true })).toBe(false);
  });

  it('starting a drag ends the held request', async () => {
    const h = await liveStore();
    const held = holdNext(h);
    void state(h).sync({ wait: true });
    state(h).setDragging(true);
    await held.aborted;
  });

  it('selecting another task ends the held request so the next carries it; the same task does not', async () => {
    const h = await liveStore();
    state(h).select('task-aaaa-01', 'replace');
    let ended = false;
    const held = holdNext(h);
    void held.aborted.then(() => (ended = true));
    void state(h).sync({ wait: true });
    expect(h.server.changeCalls.at(-1)!.row).toBe('task-aaaa-01');
    state(h).select('task-aaaa-01', 'replace');
    await new Promise((r) => setTimeout(r, 10));
    expect(ended).toBe(false);
    state(h).select('task-bbbb-01', 'replace');
    await held.aborted;
  });

  it('does not end a request that is not held', async () => {
    const h = await loadedStore(
      liveFixture(),
      [],
      {},
      {
        deps: { tabId: 'tab-test-000001', reselectDelayMs: 0 },
      },
    );
    let aborted = false;
    h.server.onChanges = (_s, opts) => {
      opts.signal?.addEventListener('abort', () => (aborted = true));
      return { rev: 1, changes: [], reset: false };
    };
    const run = state(h).sync();
    state(h).setDragging(true);
    state(h).endLive();
    await run;
    expect(aborted).toBe(false);
  });
});
