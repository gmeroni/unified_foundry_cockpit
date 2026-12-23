// Applying ops and remote changes to normalized state: the optimistic side, the
// remote side, the field-level merge, and folding a server answer back in.

import { describe, expect, it } from 'vitest';
import type { TlBoardOp, TlRow } from '@/domain/timelines';
import { applyChanges, applyOps, flattenInverses, pendingKeys, resolveBatch } from './apply';
import { change, ctxFor, leaf, result, row } from './testkit';

const CTX = { now: '2026-03-04T10:00:00.000Z', rev: 5 };

function base() {
  const g = row({ id: 'g', level: 1, num: 1 });
  const a = leaf('a', 'g', 0, 2, { num: 2, name: 'Quay wall', pct: 10 });
  const b = leaf('b', 'g', 3, 4, { num: 3 });
  return ctxFor([g, a, b]).state;
}

const upd = (id: string, field: string, from: unknown, to: unknown): TlBoardOp =>
  ({ kind: 'row.update', id, fields: { [field]: { from, to } } }) as TlBoardOp;

describe('applyOps', () => {
  it('applies a field patch and returns the inverse', () => {
    const { entities, inverses } = applyOps(base(), [upd('a', 'name', 'Quay wall', 'Quay')], CTX);
    expect(entities.rows.get('a')?.name).toBe('Quay');
    expect(inverses[0]).toEqual([upd('a', 'name', 'Quay', 'Quay wall')]);
  });

  it('never mutates the state it was given', () => {
    const e = base();
    applyOps(e, [upd('a', 'name', 'Quay wall', 'Quay')], CTX);
    expect(e.rows.get('a')?.name).toBe('Quay wall');
  });

  it('delete moves the subtree to trash and takes its links; the inverse restores them', () => {
    const e = base();
    e.deps.set('d1', {
      id: 'd1',
      boardId: 'b1',
      predId: 'a',
      succId: 'b',
      type: 'FS',
      lagDays: 1,
      strictness: 'strict',
      updatedRev: 1,
    });
    const { entities, inverses, dropped } = applyOps(e, [{ kind: 'row.delete', id: 'g' }], CTX);
    expect(entities.rows.size).toBe(0);
    expect(entities.trash.size).toBe(3);
    expect(entities.deps.size).toBe(0);
    expect(dropped).toHaveLength(1);
    const back = applyOps(entities, flattenInverses(inverses), CTX).entities;
    expect([...back.rows.keys()].sort()).toEqual(['a', 'b', 'g']);
    expect(back.deps.get('d1')).toMatchObject({ predId: 'a', lagDays: 1, strictness: 'strict' });
    expect(back.rows.get('a')?.deletedAt).toBeNull();
  });

  it('restore gives a colliding num a free one', () => {
    const e = base();
    const gone = applyOps(e, [{ kind: 'row.delete', id: 'a' }], CTX).entities;
    const taken = applyOps(
      gone,
      [{ kind: 'row.create', row: { id: 'z', parentId: 'g', level: 2, position: 9, num: 2 } }],
      CTX,
    ).entities;
    const back = applyOps(taken, [{ kind: 'row.restore', id: 'a' }], CTX).entities;
    expect(back.rows.get('a')?.num).not.toBe(2);
    expect(back.rows.get('z')?.num).toBe(2);
  });

  it('a move shifts the subtree levels and the inverse moves it back', () => {
    const e = ctxFor([
      row({ id: 'g1', level: 1, num: 1 }),
      row({ id: 'g2', level: 1, num: 2 }),
      leaf('a', 'g2', 0, 1, { num: 3 }),
    ]).state;
    const op: TlBoardOp = {
      kind: 'row.move',
      id: 'g2',
      from: { parentId: null, level: 1, position: 1 },
      to: { parentId: 'g1', level: 2, position: 5 },
    };
    const { entities, inverses } = applyOps(e, [op], CTX);
    expect(entities.rows.get('a')?.level).toBe(3);
    const back = applyOps(entities, inverses[0], CTX).entities;
    expect(back.rows.get('a')?.level).toBe(2);
    expect(back.rows.get('g2')?.parentId).toBeNull();
  });

  it('create is idempotent on the id', () => {
    const op: TlBoardOp = {
      kind: 'row.create',
      row: { id: 'n', parentId: null, level: 1, position: 1 },
    };
    const once = applyOps(base(), [op], CTX).entities;
    const twice = applyOps(once, [op], CTX).entities;
    expect(twice.rows.size).toBe(once.rows.size);
  });
});

describe('pendingKeys', () => {
  it('names fields, places and whole entities', () => {
    const keys = pendingKeys([
      upd('a', 'name', 'x', 'y'),
      {
        kind: 'row.move',
        id: 'b',
        from: { parentId: null, level: 1, position: 1 },
        to: { parentId: null, level: 1, position: 2 },
      },
      { kind: 'row.delete', id: 'c' },
      { kind: 'dep.delete', id: 'd' },
    ]);
    expect([...keys].sort()).toEqual(['dep:d:$', 'row:a:name', 'row:b:place', 'row:c:$']);
  });
});

describe('remote changes and the field-level merge', () => {
  const remote = (id: string, patch: Partial<TlRow>) => {
    const cur = base().rows.get(id) as TlRow;
    return change({ entity: 'row', entityId: id, after: { ...cur, ...patch } });
  };

  it('applies a remote update', () => {
    const { entities, held } = applyChanges(
      base(),
      [remote('a', { name: 'Quay east' })],
      new Set(),
      CTX,
    );
    expect(entities.rows.get('a')?.name).toBe('Quay east');
    expect(held).toHaveLength(0);
  });

  it('keeps a local field that is pending, applies the others, and holds the change', () => {
    const local = applyOps(base(), [upd('a', 'name', 'Quay wall', 'Quay local')], CTX).entities;
    const skip = pendingKeys([upd('a', 'name', 'Quay wall', 'Quay local')]);
    const { entities, held } = applyChanges(
      local,
      [remote('a', { name: 'Quay remote', pct: 60 })],
      skip,
      CTX,
    );
    expect(entities.rows.get('a')).toMatchObject({ name: 'Quay local', pct: 60 });
    expect(held).toHaveLength(1);
  });

  it('an update takes only the fields it names, so an older snapshot cannot undo a newer edit', () => {
    // B set pct to 80 and the save is confirmed (its echo is skipped by opId). A's
    // rename was committed before it, so A's `after` still carries the old pct.
    const mine = applyOps(base(), [upd('a', 'pct', base().rows.get('a')!.pct, 80)], CTX).entities;
    const rename = change({
      entity: 'row',
      entityId: 'a',
      fields: { name: { from: 'Quay wall', to: 'Quay A' } },
      after: { ...(base().rows.get('a') as TlRow), name: 'Quay A', updatedRev: 5 },
    });
    const { entities, held } = applyChanges(mine, [rename], new Set(), CTX);
    expect(entities.rows.get('a')).toMatchObject({ name: 'Quay A', pct: 80, updatedRev: 5 });
    expect(held).toHaveLength(0);
  });

  it('a create still takes the whole entity', () => {
    const cur = base().rows.get('a') as TlRow;
    const { entities } = applyChanges(
      base(),
      [
        change({
          entity: 'row',
          entityId: 'n1',
          op: 'create',
          after: { ...cur, id: 'n1', num: 99 },
        }),
      ],
      new Set(),
      CTX,
    );
    expect(entities.rows.get('n1')).toMatchObject({ id: 'n1', num: 99, name: cur.name });
  });

  it('holds a whole-entity change for a row with a pending delete', () => {
    const skip = pendingKeys([{ kind: 'row.delete', id: 'a' }]);
    const { held } = applyChanges(base(), [remote('a', { name: 'x' })], skip, CTX);
    expect(held).toHaveLength(1);
  });

  it('a remote update never resurrects a row this tab deleted', () => {
    const gone = applyOps(base(), [{ kind: 'row.delete', id: 'a' }], CTX).entities;
    const { entities } = applyChanges(gone, [remote('a', { name: 'x' })], new Set(), CTX);
    expect(entities.rows.has('a')).toBe(false);
  });

  it('applies remote create, delete, restore and dependency changes', () => {
    const fresh = leaf('n', 'g', 5, 6, { num: 9 });
    let e = applyChanges(
      base(),
      [change({ entity: 'row', entityId: 'n', op: 'create', after: fresh })],
      new Set(),
      CTX,
    ).entities;
    expect(e.rows.has('n')).toBe(true);
    e = applyChanges(
      e,
      [change({ entity: 'row', entityId: 'n', op: 'delete', after: null })],
      new Set(),
      CTX,
    ).entities;
    expect(e.rows.has('n')).toBe(false);
    e = applyChanges(
      e,
      [change({ entity: 'row', entityId: 'n', op: 'restore', after: fresh })],
      new Set(),
      CTX,
    ).entities;
    expect(e.rows.has('n')).toBe(true);
    const d = {
      id: 'd',
      boardId: 'b1',
      predId: 'a',
      succId: 'b',
      type: 'FS' as const,
      lagDays: 0,
      strictness: null,
      updatedRev: 2,
    };
    e = applyChanges(
      e,
      [change({ entity: 'dependency', entityId: 'd', op: 'create', after: d })],
      new Set(),
      CTX,
    ).entities;
    expect(e.deps.has('d')).toBe(true);
  });
});

describe('resolveBatch', () => {
  const ops = [upd('a', 'name', 'Quay wall', 'Quay local'), upd('b', 'pct', 0, 50)];

  function pending() {
    const { entities, inverses } = applyOps(base(), ops, CTX);
    return { entities, batch: { ops, inverses } };
  }

  it('adopts the server value of a conflicted field and notes it', () => {
    const { entities, batch } = pending();
    const r = resolveBatch(
      entities,
      batch,
      result({
        rev: 6,
        applied: [1],
        conflicts: [{ opIndex: 0, field: 'name', server: 'Quay theirs', reason: 'changed' }],
      }),
      CTX,
    );
    expect(r.entities.rows.get('a')?.name).toBe('Quay theirs');
    expect(r.entities.rows.get('b')?.pct).toBe(50);
    expect(r.notes).toEqual([
      expect.objectContaining({ kind: 'conflict', field: 'name', rowName: 'Quay local' }),
    ]);
    expect(r.notes[0]).toHaveProperty('mine');
    expect([...r.failed]).toEqual([0]);
    expect([...r.appliedKeys]).toEqual(['row:b:pct']);
  });

  it('rolls a rejected op back with its inverse', () => {
    const { entities, batch } = pending();
    const r = resolveBatch(
      entities,
      batch,
      result({
        rev: 6,
        applied: [0],
        rejected: [{ opIndex: 1, reason: 'Progress is out of range.' }],
      }),
      CTX,
    );
    expect(r.entities.rows.get('b')?.pct).toBe(0);
    expect(r.entities.rows.get('a')?.name).toBe('Quay local');
    expect(r.notes).toEqual([{ kind: 'rejected', reason: 'Progress is out of range.' }]);
  });

  it('an edit against a row deleted elsewhere removes it and offers restore', () => {
    const { entities, batch } = pending();
    const r = resolveBatch(
      entities,
      batch,
      result({
        rev: 6,
        applied: [1],
        conflicts: [{ opIndex: 0, field: null, server: null, reason: 'deleted' }],
      }),
      CTX,
    );
    expect(r.entities.rows.has('a')).toBe(false);
    expect(r.entities.trash.has('a')).toBe(true);
    expect(r.notes[0]).toMatchObject({ kind: 'deleted-elsewhere', rowId: 'a' });
  });

  it('a delete refused because the row changed is rolled back', () => {
    const del: TlBoardOp[] = [{ kind: 'row.delete', id: 'a' }];
    const { entities, inverses } = applyOps(base(), del, CTX);
    const r = resolveBatch(
      entities,
      { ops: del, inverses },
      result({ rev: 6, conflicts: [{ opIndex: 0, field: null, server: null, reason: 'changed' }] }),
      CTX,
    );
    expect(r.entities.rows.has('a')).toBe(true);
  });

  it('takes server-assigned numbers', () => {
    const create: TlBoardOp[] = [
      { kind: 'row.create', row: { id: 'n', parentId: 'g', level: 2, position: 9, num: 4 } },
    ];
    const { entities, inverses } = applyOps(base(), create, CTX);
    const r = resolveBatch(
      entities,
      { ops: create, inverses },
      result({ rev: 6, applied: [0], assigned: [{ opIndex: 0, rowId: 'n', num: 7 }] }),
      CTX,
    );
    expect(r.entities.rows.get('n')?.num).toBe(7);
  });
});
