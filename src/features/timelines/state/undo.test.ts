// The undo/redo stacks on their own; the interleave with remote changes and the
// conflict path are tested through the store (boardStore.test.ts).

import { describe, expect, it } from 'vitest';
import type { TlBoardOp } from '@/domain/timelines';
import { chunk, createHistory, inverseOf, keysOverlap } from './undo';
import type { HistoryStep } from './undo';

const op = (id: string): TlBoardOp => ({ kind: 'row.delete', id });
const step = (opId: string, ids: string[]): HistoryStep => ({
  opIds: [opId],
  ops: ids.map(op),
  inverses: ids.map((id) => [{ kind: 'row.restore', id }]),
});

describe('history', () => {
  it('a new edit clears redo; an undo or redo does not', () => {
    const h = createHistory();
    h.record(step('1', ['a']));
    const s = h.takeUndo() as HistoryStep;
    h.recordRedo(s);
    expect(h.canRedo()).toBe(true);
    h.record(step('2', ['b']));
    expect(h.canRedo()).toBe(false);

    const t = h.takeUndo() as HistoryStep;
    h.recordRedo(t);
    const r = h.takeRedo() as HistoryStep;
    h.recordUndo(r);
    expect(h.canUndo()).toBe(true);
    expect(h.canRedo()).toBe(false);
  });

  it('keeps 100 steps, dropping the oldest', () => {
    const h = createHistory();
    for (let i = 0; i < 250; i += 1) h.record(step(`o${i}`, [`r${i}`]));
    let n = 0;
    let last: HistoryStep | null = null;
    for (let s = h.takeUndo(); s; s = h.takeUndo()) {
      n += 1;
      last = s;
    }
    expect(n).toBe(100);
    expect(last?.opIds).toEqual(['o150']);
  });

  it('names the step an undo or redo would take', () => {
    const h = createHistory();
    expect(h.undoLabel()).toBeNull();
    h.record({ ...step('1', ['a']), label: 'Delete \u201ca\u201d' });
    expect(h.undoLabel()).toBe('Delete \u201ca\u201d');
    h.recordRedo(h.takeUndo() as HistoryStep);
    expect(h.undoLabel()).toBeNull();
    expect(h.redoLabel()).toBe('Delete \u201ca\u201d');
  });

  it('dropBlocked forgets the overlapping steps behind, transitively, and keeps the rest', () => {
    const upd = (id: string, field: string): TlBoardOp => ({
      kind: 'row.update',
      id,
      fields: { [field]: { from: 0, to: 1 } },
    });
    const st = (opId: string, ops: TlBoardOp[]): HistoryStep => ({
      opIds: [opId],
      ops,
      inverses: ops.map(() => []),
    });
    const h = createHistory();
    h.record(st('create-z', [{ kind: 'row.restore', id: 'z' }])); // row:z:$
    h.record(st('y-pct', [upd('y', 'pct')])); // unrelated
    h.record(st('x-pct', [upd('x', 'pct')])); // other field of x
    h.record(st('bulk', [upd('x', 'name'), upd('z', 'pct')])); // x.name AND z.pct
    h.record(st('x-name', [upd('x', 'name')]));
    // x's name was changed by someone since: the top step is taken and refused.
    expect(h.takeUndo()?.opIds).toEqual(['x-name']);
    // bulk shares x.name; once dropped, its z.pct reaches create-z's whole row.
    expect(h.dropBlocked('undo', new Set(['row:x:name']))).toBe(2);
    const left: string[] = [];
    for (let s = h.takeUndo(); s; s = h.takeUndo()) left.push(s.opIds[0]);
    expect(left).toEqual(['x-pct', 'y-pct']);
  });

  it('keysOverlap: same field, or the whole entity', () => {
    expect(keysOverlap(new Set(['row:a:name']), new Set(['row:a:name']))).toBe(true);
    expect(keysOverlap(new Set(['row:a:name']), new Set(['row:a:pct']))).toBe(false);
    expect(keysOverlap(new Set(['row:a:$']), new Set(['row:a:pct']))).toBe(true);
    expect(keysOverlap(new Set(['row:a:pct']), new Set(['row:a:$']))).toBe(true);
    expect(keysOverlap(new Set(['row:a:$']), new Set(['row:b:$']))).toBe(false);
    expect(keysOverlap(new Set(['dep:a>b:$']), new Set(['dep:a>b:lagDays']))).toBe(true);
  });

  it('the inverse of a step is every op inverse, last op first', () => {
    const s = step('1', ['a', 'b', 'c']);
    expect(inverseOf(s).map((o) => (o as { id: string }).id)).toEqual(['c', 'b', 'a']);
  });

  it('prune drops only the failed ops, in both stacks, and removes an emptied step', () => {
    const h = createHistory();
    h.record(step('1', ['a', 'b']));
    h.record(step('2', ['c']));
    h.prune('1', new Set([0]));
    h.prune('2', new Set([0]));
    expect(h.takeUndo()).toMatchObject({ opIds: ['1'] });
    const only = h.takeUndo();
    expect(only).toBeNull();
  });

  it('prune keeps indexes stable across chunks', () => {
    const h = createHistory();
    const ops = Array.from({ length: 600 }, (_, i) => op(`r${i}`));
    h.record({
      opIds: ['c0', 'c1'],
      ops,
      inverses: ops.map((o) => [{ kind: 'row.restore', id: (o as { id: string }).id }]),
    });
    h.prune('c0', new Set([0]));
    h.prune('c1', new Set([0])); // global index 500, not 499
    const s = h.takeUndo() as HistoryStep;
    const inv = inverseOf(s).map((o) => (o as { id: string }).id);
    expect(inv).toHaveLength(598);
    expect(inv).not.toContain('r0');
    expect(inv).not.toContain('r500');
    expect(inv).toContain('r499');
  });

  it('chunk cuts at the server limit', () => {
    expect(chunk(Array.from({ length: 1001 }, (_, i) => i)).map((c) => c.length)).toEqual([
      500, 500, 1,
    ]);
  });
});
