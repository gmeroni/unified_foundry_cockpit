// The activity model: coalescing, bulk collapse, sentences, days. Invented data.

import { describe, expect, it } from 'vitest';
import type { TlActivityEntry } from '@/domain/timelines';
import { buildLines, dayOf, groupByDay, lineText, rangeStart, timeOf } from './activityModel';
import type { ActivityContext } from './activityModel';

const ctx: ActivityContext = {
  row: (id) =>
    id === 'r1'
      ? { num: 12, name: 'Quay wall' }
      : id === 'g'
        ? { num: 1, name: 'Foundations' }
        : null,
  person: (id) =>
    id === 'p1'
      ? {
          id,
          name: 'Person A',
          fullName: null,
          areaId: null,
          role: null,
          kind: 'member',
          color: null,
          active: true,
        }
      : null,
  dateFormat: 'dmy2',
};

let seq = 0;
function entry(over: Partial<TlActivityEntry> & { at: string }): TlActivityEntry {
  seq += 1;
  return {
    rev: 100 - seq,
    seq,
    opId: `op${seq}`,
    actor: 'u1',
    actorName: 'Person A',
    entity: 'row',
    entityId: 'r1',
    op: 'update',
    fields: {},
    after: null,
    ...over,
  };
}

describe('buildLines', () => {
  it('spells out a key contact change on the board, with names (RQ-0018)', () => {
    const lines = buildLines(
      [
        entry({
          at: '2026-03-04T10:00:00Z',
          entity: 'board',
          entityId: 'b1',
          fields: {
            backendContactId: { from: null, to: 'p1' },
            leadId: { from: 'p1', to: 'gone' },
          },
        }),
        entry({
          at: '2026-03-04T09:00:00Z',
          entity: 'board',
          entityId: 'b1',
          fields: {
            frontendContactId: { from: 'p1', to: null },
            name: { from: 'Old', to: 'New' },
          },
        }),
      ],
      ctx,
    );
    expect(lines.map(lineText)).toEqual([
      'Person A changed Backend contact on the board from none to Person A',
      'Person A changed Lead (retired) on the board from Person A to Former person',
      'Person A changed Frontend contact on the board from Person A to none',
      'Person A changed the board',
    ]);
    expect(lines.every((l) => l.rowId === null)).toBe(true);
  });

  it('writes a field change as "field: from -> to"', () => {
    const [l] = buildLines(
      [
        entry({
          at: '2026-03-04T10:00:00Z',
          fields: { end: { from: '2026-12-12', to: '2026-12-19' } },
        }),
      ],
      ctx,
    );
    expect(lineText(l)).toBe('Person A changed End on #12 Quay wall from 12/12/26 to 19/12/26');
  });

  it('merges consecutive same-field edits by one actor within 10 minutes', () => {
    const lines = buildLines(
      [
        entry({ at: '2026-03-04T10:08:00Z', fields: { pct: { from: 50, to: 55 } } }),
        entry({ at: '2026-03-04T10:04:00Z', fields: { pct: { from: 5, to: 50 } } }),
        entry({ at: '2026-03-04T10:00:00Z', fields: { pct: { from: 0, to: 5 } } }),
      ],
      ctx,
    );
    expect(lines).toHaveLength(1);
    expect(lineText(lines[0])).toBe('Person A changed % done on #12 Quay wall from 0% to 55%');
  });

  it('keeps edits apart when the gap passes 10 minutes or the actor differs', () => {
    const gap = buildLines(
      [
        entry({ at: '2026-03-04T10:30:00Z', fields: { pct: { from: 5, to: 50 } } }),
        entry({ at: '2026-03-04T10:00:00Z', fields: { pct: { from: 0, to: 5 } } }),
      ],
      ctx,
    );
    expect(gap).toHaveLength(2);
    const actors = buildLines(
      [
        entry({
          at: '2026-03-04T10:02:00Z',
          actor: 'u2',
          actorName: 'Person B',
          fields: { pct: { from: 5, to: 50 } },
        }),
        entry({ at: '2026-03-04T10:00:00Z', fields: { pct: { from: 0, to: 5 } } }),
      ],
      ctx,
    );
    expect(actors).toHaveLength(2);
  });

  it('drops a merged edit that ended where it began', () => {
    const lines = buildLines(
      [
        entry({ at: '2026-03-04T10:02:00Z', fields: { name: { from: 'B', to: 'A' } } }),
        entry({ at: '2026-03-04T10:00:00Z', fields: { name: { from: 'A', to: 'B' } } }),
      ],
      ctx,
    );
    expect(lines).toHaveLength(0);
  });

  it('collapses a batch over 5 rows into one line, and leaves 5 alone', () => {
    const mk = (n: number, op: string) =>
      Array.from({ length: n }, (_, i) =>
        entry({
          at: '2026-03-04T10:00:00Z',
          opId: op,
          entityId: `row${i}`,
          fields: { status: { from: 'not-started', to: 'in-progress' } },
        }),
      );
    const bulk = buildLines(mk(6, 'big'), ctx);
    expect(bulk).toHaveLength(1);
    expect(lineText(bulk[0])).toBe('Person A changed 6 rows');
    expect(buildLines(mk(5, 'small'), ctx)).toHaveLength(5);
  });

  it('calls a same-delta date move a shift in working days', () => {
    const rows = Array.from({ length: 6 }, (_, i) =>
      entry({
        at: '2026-03-04T10:00:00Z',
        opId: 'shift',
        entityId: `row${i}`,
        fields: {
          start: { from: '2026-03-02', to: '2026-03-05' },
          end: { from: '2026-03-06', to: '2026-03-11' },
        },
      }),
    );
    expect(lineText(buildLines(rows, ctx)[0])).toBe('Person A shifted 6 rows by 3 working days');
  });

  it('writes create, delete, restore, move and a former user', () => {
    const lines = buildLines(
      [
        entry({ at: '2026-03-04T10:04:00Z', op: 'delete', actor: null, actorName: null }),
        entry({ at: '2026-03-04T10:03:00Z', op: 'create' }),
        entry({ at: '2026-03-04T10:02:00Z', op: 'restore' }),
        entry({ at: '2026-03-04T10:01:00Z', op: 'move', after: { parentId: 'g' } }),
      ],
      ctx,
    );
    expect(lines.map(lineText)).toEqual([
      'Former user deleted #12 Quay wall',
      'Person A added #12 Quay wall',
      'Person A restored #12 Quay wall',
      'Person A moved #12 Quay wall into Foundations',
    ]);
  });
});

describe('days and ranges', () => {
  it('reads the day and time in the workspace zone', () => {
    expect(dayOf('2026-03-04T23:30:00Z', 'Europe/Rome')).toBe('2026-03-05');
    expect(timeOf('2026-03-04T23:30:00Z', 'Europe/Rome')).toBe('00:30');
  });

  it('starts a range N days back', () => {
    expect(rangeStart('7', '2026-03-10')).toBe('2026-03-03');
    expect(rangeStart('today', '2026-03-10')).toBe('2026-03-10');
  });

  it('groups lines by day, newest first', () => {
    const lines = buildLines(
      [
        entry({ at: '2026-03-05T09:00:00Z', op: 'create' }),
        entry({ at: '2026-03-04T09:00:00Z', op: 'create' }),
        entry({ at: '2026-03-04T08:00:00Z', op: 'create' }),
      ],
      ctx,
    );
    const g = groupByDay(lines, 'UTC');
    expect(g.map((x) => [x.day, x.lines.length])).toEqual([
      ['2026-03-05', 1],
      ['2026-03-04', 2],
    ]);
  });
});

describe('a time machine restore (RQ-0004)', () => {
  it('collapses every change of one restore into one line naming the version time', () => {
    const restore = {
      opId: 'restore-v1.op-abcdefgh',
      restoredTo: '2026-03-04T08:30:00Z',
      actorName: 'Person B',
    };
    const lines = buildLines(
      [
        entry({ at: '2026-03-05T10:00:00Z', ...restore, fields: { pct: { from: 10, to: 50 } } }),
        entry({ at: '2026-03-05T10:00:00Z', ...restore, entity: 'dependency', op: 'create' }),
        entry({ at: '2026-03-05T10:00:00Z', ...restore, op: 'delete', entityId: 'g' }),
        entry({ at: '2026-03-05T09:00:00Z', fields: { pct: { from: 0, to: 10 } } }),
      ],
      { ...ctx, timeZone: 'Europe/Rome' },
    );
    expect(lines.map(lineText)).toEqual([
      'Person B restored the board to 04/03/26 09:30',
      'Person A changed % done on #12 Quay wall from 0% to 10%',
    ]);
  });

  it('still reads when the restore time is missing', () => {
    const [l] = buildLines(
      [entry({ at: '2026-03-05T10:00:00Z', opId: 'restore-v1.op-abcdefgh', op: 'delete' })],
      ctx,
    );
    expect(lineText(l!)).toBe('Person A restored the board to an earlier version');
  });
});
