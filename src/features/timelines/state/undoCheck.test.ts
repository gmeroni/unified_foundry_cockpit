// Every op the history records, and every command that records one: apply it,
// apply its inverse, and the live board deep-equals where it started. Then each
// clobber check in undoCheck.ts refuses the case it exists for, and lets the
// harmless ones through. docs/design/2026-12-undo-redo-timelines.md.

import { describe, expect, it } from 'vitest';
import type { TlBoardOp, TlDependency, TlRow } from '@/domain/timelines';
import { applyOps, flattenInverses } from './apply';
import type { Entities } from './apply';
import {
  buildAddDependency,
  buildAddRow,
  buildBulkSet,
  buildDeleteRows,
  buildDuplicateRows,
  buildIndent,
  buildMoveDown,
  buildMoveRow,
  buildMoveUp,
  buildOutdent,
  buildPaste,
  buildRemoveDependency,
  buildRestoreRows,
  buildSetDates,
  buildShiftDates,
  buildUpdateDependency,
  buildUpdateField,
  collectClip,
} from './ops';
import type { BuildResult, Built, OpsContext } from './ops';
import { ctxFor, dep, leaf, row, wd } from './testkit';
import { afterImageOf, checkInverse } from './undoCheck';

const CTX = { now: '2026-03-04T10:00:00.000Z', rev: 1 };

function fixture(): { rows: TlRow[]; deps: TlDependency[] } {
  const rows = [
    row({ id: 'g', level: 1, num: 1, position: 1000, name: 'Phase one' }),
    leaf('a', 'g', 0, 2, { num: 2, position: 1000, name: 'Quay wall', tags: ['civil'] }),
    leaf('b', 'g', 3, 4, { num: 3, position: 2000, name: 'Pier survey' }),
    leaf('c', 'g', 5, 6, { num: 4, position: 3000, name: 'Crane check' }),
    row({ id: 'h', level: 1, num: 5, position: 2000, name: 'Phase two' }),
    leaf('d', 'h', 0, 1, { num: 6, position: 1000, name: 'Dredging' }),
  ];
  return { rows, deps: [dep('a', 'b')] };
}

/** The board people see: everything but the bin, which only caches soft-deleted rows. */
const live = (e: Entities) => ({
  board: e.board,
  rows: e.rows,
  deps: e.deps,
  baselines: e.baselines,
  links: e.links,
});

function roundTrip(ops: TlBoardOp[], ctx: OpsContext = baseCtx()): void {
  const start = ctx.state;
  const fwd = applyOps(start, ops, CTX);
  expect(live(fwd.entities)).not.toEqual(live(start));
  const back = applyOps(fwd.entities, flattenInverses(fwd.inverses), CTX);
  expect(live(back.entities)).toEqual(live(start));
}

function baseCtx(): OpsContext {
  const f = fixture();
  return ctxFor(f.rows, f.deps);
}

function built(r: BuildResult): Built {
  if (!r.ok) throw new Error(r.reason);
  return r;
}

function commandRoundTrip(make: (ctx: OpsContext) => BuildResult, ctx = baseCtx()): void {
  const b = built(make(ctx));
  expect(b.ops.length).toBeGreaterThan(0);
  const back = applyOps(b.state, b.inverse, CTX);
  expect(live(back.entities)).toEqual(live(ctx.state));
}

describe('every op kind: apply, apply the inverse, back where it started', () => {
  it('row.create', () => {
    roundTrip([
      {
        kind: 'row.create',
        row: { id: 'n', parentId: 'g', level: 2, position: 4000, name: 'New' },
      },
    ]);
  });

  it('row.update, every editable field at once', () => {
    roundTrip([
      {
        kind: 'row.update',
        id: 'a',
        fields: {
          name: { from: 'Quay wall', to: 'Quay wall north' },
          color: { from: null, to: 'teal' },
          ownerId: { from: null, to: 'p1' },
          coOwnerId: { from: null, to: 'p2' },
          status: { from: 'not-started', to: 'in-progress' },
          statusOverride: { from: null, to: 'on-hold' },
          start: { from: wd(0), to: wd(1) },
          end: { from: wd(2), to: wd(3) },
          pct: { from: 0, to: 40 },
          effortTenths: { from: null, to: 25 },
          milestone: { from: false, to: true },
          tags: { from: ['civil'], to: ['civil', 'urgent'] },
          adoId: { from: null, to: 4711 },
        },
      },
    ]);
  });

  it('row.move to another group, and into a deeper level with its subtree', () => {
    roundTrip([
      {
        kind: 'row.move',
        id: 'b',
        from: { parentId: 'g', level: 2, position: 2000 },
        to: { parentId: 'h', level: 2, position: 500 },
      },
    ]);
    roundTrip([
      {
        kind: 'row.move',
        id: 'h',
        from: { parentId: null, level: 1, position: 2000 },
        to: { parentId: 'g', level: 2, position: 9000 },
      },
    ]);
  });

  it('row.delete brings back the subtree, its position and its links', () => {
    roundTrip([{ kind: 'row.delete', id: 'g' }]);
  });

  it('row.restore', () => {
    const ctx = baseCtx();
    const deleted = applyOps(ctx.state, [{ kind: 'row.delete', id: 'd' }], CTX).entities;
    roundTrip([{ kind: 'row.restore', id: 'd' }], { ...ctx, state: deleted });
  });

  it('dep.create, dep.update, dep.delete', () => {
    roundTrip([
      {
        kind: 'dep.create',
        dep: { id: 'x', predId: 'b', succId: 'c', type: 'SS', lagDays: 2, strictness: 'strict' },
      },
    ]);
    roundTrip([
      {
        kind: 'dep.update',
        id: 'a>b',
        fields: { type: { from: 'FS', to: 'FF' }, lagDays: { from: 0, to: 3 } },
      },
    ]);
    roundTrip([{ kind: 'dep.delete', id: 'a>b' }]);
  });

  it('board.update', () => {
    roundTrip([
      {
        kind: 'board.update',
        fields: {
          name: { from: 'Harbour Intake', to: 'Harbour Intake 2' },
          workingDays: { from: 31, to: 63 },
        },
      },
    ]);
  });

  it('link.add and link.remove', () => {
    roundTrip([{ kind: 'link.add', projectId: 'q1' }]);
    const ctx = baseCtx();
    const linked = applyOps(ctx.state, [{ kind: 'link.add', projectId: 'q1' }], CTX).entities;
    roundTrip([{ kind: 'link.remove', projectId: 'q1' }], { ...ctx, state: linked });
  });
});

describe('every command that records a step: one step, undone whole', () => {
  it('field edits: title, dates, owner, status, tags, progress', () => {
    commandRoundTrip((c) => buildUpdateField(c, 'a', 'name', 'Quay wall north'));
    commandRoundTrip((c) => buildUpdateField(c, 'a', 'ownerId', 'p1'));
    commandRoundTrip((c) => buildUpdateField(c, 'a', 'status', 'done'));
    commandRoundTrip((c) => buildUpdateField(c, 'a', 'tags', ['civil', 'late']));
    commandRoundTrip((c) => buildUpdateField(c, 'a', 'pct', 50));
    commandRoundTrip((c) => buildUpdateField(c, 'a', 'start', wd(1)));
  });

  it('group create, rename, colour, delete', () => {
    commandRoundTrip((c) => buildAddRow(c, { parentId: null, level: 1, name: 'Phase three' }));
    commandRoundTrip((c) => buildUpdateField(c, 'g', 'name', 'Phase 1'));
    commandRoundTrip((c) => buildUpdateField(c, 'g', 'color', 'amber'));
    commandRoundTrip((c) => buildDeleteRows(c, ['g']));
  });

  it('a Gantt drag with its cascade', () => {
    // a ends past b's start: the link breaks and the cascade moves b, in one batch.
    commandRoundTrip((c) => buildSetDates(c, 'a', wd(2), wd(4)));
  });

  it('selection-bar bulk actions', () => {
    commandRoundTrip((c) => buildBulkSet(c, ['a', 'b', 'd'], { status: 'on-hold' }));
    commandRoundTrip((c) => buildBulkSet(c, ['a', 'c'], { ownerId: 'p9' }));
    commandRoundTrip((c) => buildShiftDates(c, ['a', 'b', 'c'], 2));
    commandRoundTrip((c) => buildDeleteRows(c, ['a', 'd']));
    commandRoundTrip((c) => buildDuplicateRows(c, ['a', 'b']));
  });

  it('reorder, move between groups, indent, outdent', () => {
    commandRoundTrip((c) => buildMoveUp(c, 'b'));
    commandRoundTrip((c) => buildMoveDown(c, 'b'));
    commandRoundTrip((c) => buildMoveRow(c, 'b', { parentId: 'h', level: 2, beforeId: 'd' }));
    commandRoundTrip((c) => buildIndent(c, 'b'));
    commandRoundTrip((c) => buildOutdent(c, 'd'));
  });

  it('restore from the bin, and paste', () => {
    const ctx = baseCtx();
    const gone = built(buildDeleteRows(ctx, ['c'])).state;
    commandRoundTrip((c) => buildRestoreRows(c, ['c']), { ...ctx, state: gone });
    commandRoundTrip((c) => {
      const clip = collectClip(c, ['a', 'b']);
      if (!clip) throw new Error('no clip');
      return buildPaste(c, clip, 'd');
    });
  });

  it('dependency add, edit, remove', () => {
    commandRoundTrip((c) => buildAddDependency(c, 'b', 'c'));
    commandRoundTrip((c) => buildUpdateDependency(c, 'a>b', { lagDays: 2 }));
    commandRoundTrip((c) => buildRemoveDependency(c, 'a>b'));
  });
});

describe('checkInverse: never clobber someone else', () => {
  /** Commits `make` as a step, lets `meanwhile` change the board, then checks the step's undo. */
  function undoAfter(make: (c: OpsContext) => BuildResult, meanwhile: TlBoardOp[] = []) {
    const b = built(make(baseCtx()));
    const after = afterImageOf(b.state, b.inverses);
    const now = applyOps(b.state, meanwhile, CTX).entities;
    return checkInverse(now, b.inverse, after, CTX);
  }

  const rename = (id: string, from: string, to: string): TlBoardOp => ({
    kind: 'row.update',
    id,
    fields: { name: { from, to } },
  });

  it('lets an untouched step through', () => {
    expect(undoAfter((c) => buildUpdateField(c, 'a', 'name', 'Mine'))).toBeNull();
    expect(undoAfter((c) => buildDeleteRows(c, ['g']))).toBeNull();
    expect(undoAfter((c) => buildAddRow(c, { parentId: 'g', level: 2, name: 'Mine' }))).toBeNull();
  });

  it('a field someone changed blocks; another field of the same row does not', () => {
    expect(
      undoAfter((c) => buildUpdateField(c, 'a', 'name', 'Mine'), [rename('a', 'Mine', 'Theirs')]),
    ).toEqual({ rowId: 'a', field: 'name', itemName: '\u201cTheirs\u201d' });
    expect(
      undoAfter(
        (c) => buildUpdateField(c, 'a', 'name', 'Mine'),
        [{ kind: 'row.update', id: 'a', fields: { pct: { from: 0, to: 30 } } }],
      ),
    ).toBeNull();
  });

  it('a value someone put back to exactly what the step wrote does not block', () => {
    expect(
      undoAfter(
        (c) => buildUpdateField(c, 'a', 'name', 'Mine'),
        [rename('a', 'Mine', 'Theirs'), rename('a', 'Theirs', 'Mine')],
      ),
    ).toBeNull();
  });

  it('a row someone moved blocks the undo of a move', () => {
    const blocked = undoAfter(
      (c) => buildMoveRow(c, 'b', { parentId: 'h', level: 2, beforeId: 'd' }),
      [
        {
          kind: 'row.move',
          id: 'b',
          from: { parentId: 'h', level: 2, position: 500 },
          to: { parentId: 'g', level: 2, position: 9999 },
        },
      ],
    );
    expect(blocked).toMatchObject({ rowId: 'b', field: null });
  });

  it('undoing a create refuses when someone filled the row in or added under it', () => {
    const add = (c: OpsContext) => buildAddRow(c, { parentId: null, level: 1, name: 'Mine' });
    const id = built(add(baseCtx())).createdIds[0];
    expect(undoAfter(add, [rename(id, 'Mine', 'Theirs')])).toMatchObject({
      rowId: id,
      field: 'name',
    });
    expect(
      undoAfter(add, [
        {
          kind: 'row.create',
          row: { id: 'kid', parentId: id, level: 2, position: 1, name: 'Theirs' },
        },
      ]),
    ).toMatchObject({ rowId: id, field: null });
  });

  it('a group and its child created in one step undo together', () => {
    const b = built(
      buildPaste(baseCtx(), collectClip(baseCtx(), ['g']) ?? { rows: [], deps: [] }, null),
    );
    expect(checkInverse(b.state, b.inverse, afterImageOf(b.state, b.inverses), CTX)).toBeNull();
  });

  it('undoing a delete refuses once someone restored the row', () => {
    expect(
      undoAfter((c) => buildDeleteRows(c, ['d']), [{ kind: 'row.restore', id: 'd' }]),
    ).toMatchObject({ rowId: 'd', field: null });
  });

  it('undoing a link removal refuses when an end is gone; a link add when the link changed', () => {
    expect(
      undoAfter((c) => buildRemoveDependency(c, 'a>b'), [{ kind: 'row.delete', id: 'b' }]),
    ).toMatchObject({ itemName: expect.stringContaining('link') });
    const add = (c: OpsContext) => buildAddDependency(c, 'b', 'c');
    const depId = built(add(baseCtx())).ops[0];
    const id = (depId as { dep: { id: string } }).dep.id;
    expect(
      undoAfter(add, [{ kind: 'dep.update', id, fields: { lagDays: { from: 0, to: 4 } } }]),
    ).toMatchObject({ rowId: 'c' });
  });

  it('a cascade a colleague has since moved blocks the whole drag', () => {
    expect(
      undoAfter(
        (c) => buildSetDates(c, 'a', wd(2), wd(4)),
        [{ kind: 'row.update', id: 'b', fields: { start: { from: wd(5), to: wd(8) } } }],
      ),
    ).toMatchObject({ rowId: 'b', field: 'start' });
  });
});
