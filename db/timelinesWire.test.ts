// db/timelinesWire.ts: what a Timelines write body may be. Accept and refuse
// tables per rule, the normalisation (trim, emails cut, empty tags dropped,
// the same on `from` as on `to`), and the promise that an error names a path
// and never quotes a value.

import { describe, expect, it } from 'vitest';
import {
  MAX_OPS_PER_BATCH,
  isPlanDate,
  parseBoardCreate,
  parseBoardOpBatch,
  parseWorkspaceOpBatch,
} from './timelinesWire.ts';

const OP_ID = 'op-abcdefgh';
const ROW = 'row-12345678';

const batch = (ops: unknown[], extra: Record<string, unknown> = {}) => ({
  opId: OP_ID,
  baseRev: 3,
  ops,
  ...extra,
});

function board(ops: unknown[]) {
  return parseBoardOpBatch(batch(ops));
}

function errorsOf(result: ReturnType<typeof parseBoardOpBatch>): readonly string[] {
  return result.ok ? [] : result.errors;
}

describe('the batch envelope', () => {
  it('accepts a well-formed batch', () => {
    const r = board([{ kind: 'board.archive' }]);
    expect(r).toEqual({
      ok: true,
      value: { opId: OP_ID, baseRev: 3, ops: [{ kind: 'board.archive' }] },
    });
  });

  const REFUSED: Array<[string, unknown]> = [
    ['not an object', []],
    ['a short opId', { ...batch([{ kind: 'board.archive' }]), opId: 'short' }],
    ['an opId with spaces', { ...batch([{ kind: 'board.archive' }]), opId: 'op with space' }],
    ['a negative baseRev', { ...batch([{ kind: 'board.archive' }]), baseRev: -1 }],
    ['a fractional baseRev', { ...batch([{ kind: 'board.archive' }]), baseRev: 1.5 }],
    ['no ops', batch([])],
    [
      'too many ops',
      batch(Array.from({ length: MAX_OPS_PER_BATCH + 1 }, () => ({ kind: 'board.archive' }))),
    ],
    ['an unknown kind', batch([{ kind: 'row.explode' }])],
    ['a workspace op on a board', batch([{ kind: 'area.delete', id: ROW }])],
  ];
  for (const [what, body] of REFUSED) {
    it(`refuses ${what}`, () => {
      expect(parseBoardOpBatch(body).ok).toBe(false);
    });
  }

  it('accepts exactly the cap', () => {
    const r = board(Array.from({ length: MAX_OPS_PER_BATCH }, () => ({ kind: 'board.restore' })));
    expect(r.ok).toBe(true);
  });
});

describe('row.update field patches', () => {
  const update = (fields: unknown) => board([{ kind: 'row.update', id: ROW, fields }]);

  const ACCEPTED: Array<[string, unknown]> = [
    ['a name', { name: { from: 'Old', to: 'New' } }],
    ['an empty name', { name: { from: 'Old', to: '' } }],
    ['dates', { start: { from: null, to: '2026-02-28' }, end: { from: null, to: '2100-12-31' } }],
    ['a pct of 100', { pct: { from: 0, to: 100 } }],
    ['half a man-day', { effortTenths: { from: null, to: 5 } }],
    ['thirty man-days', { effortTenths: { from: 10, to: 300 } }],
    ['no effort', { effortTenths: { from: 10, to: null } }],
    [
      'a status and an override',
      {
        status: { from: 'not-started', to: 'done' },
        statusOverride: { from: null, to: 'on-hold' },
      },
    ],
    ['an owner', { ownerId: { from: null, to: 'person-0001' } }],
    ['an ado id', { adoId: { from: null, to: 123456 } }],
    ['a colour token', { color: { from: null, to: 'tl-group-3' } }],
    ['a milestone', { milestone: { from: false, to: true } }],
  ];
  for (const [what, fields] of ACCEPTED) {
    it(`accepts ${what}`, () => {
      expect(update(fields)).toMatchObject({ ok: true });
    });
  }

  const REFUSED: Array<[string, unknown]> = [
    ['an unknown field', { secret: { from: 1, to: 2 } }],
    ['a stored-only field', { updatedRev: { from: 1, to: 2 } }],
    ['no fields', {}],
    ['a patch without from', { name: { to: 'x' } }],
    ['an impossible date', { start: { from: null, to: '2026-02-30' } }],
    ['a date before 2000', { start: { from: null, to: '1999-12-31' } }],
    ['a date after 2100', { end: { from: null, to: '2101-01-01' } }],
    ['a date with time', { end: { from: null, to: '2026-01-01T00:00' } }],
    ['a pct over 100', { pct: { from: 0, to: 101 } }],
    ['a fractional pct', { pct: { from: 0, to: 12.5 } }],
    ['an effort off the scale', { effortTenths: { from: null, to: 15 } }],
    ['an effort over 30 MD', { effortTenths: { from: null, to: 310 } }],
    ['an unknown status', { status: { from: 'not-started', to: 'late' } }],
    ['a zero ado id', { adoId: { from: null, to: 0 } }],
    ['a malformed owner id', { ownerId: { from: null, to: 'x' } }],
    ['a name too long', { name: { from: '', to: 'n'.repeat(256) } }],
    ['too many tags', { tags: { from: [], to: Array.from({ length: 51 }, (_, i) => `t${i}`) } }],
    ['a tag too long', { tags: { from: [], to: ['t'.repeat(61)] } }],
    ['a tag with a semicolon', { tags: { from: [], to: ['a;b'] } }],
    ['a colour that is free text', { color: { from: null, to: 'red; background:url(x)' } }],
    ['a string pct', { pct: { from: 0, to: '50' } }],
  ];
  for (const [what, fields] of REFUSED) {
    it(`refuses ${what}`, () => {
      expect(update(fields).ok).toBe(false);
    });
  }

  it('trims and cuts emails on both sides of a patch, and drops empty tags', () => {
    const r = update({
      name: { from: '  Old  ', to: ' Call jane.doe@example.test about intake ' },
      tags: { from: [' a ', ''], to: ['x', '  ', 'ops@example.test'] },
    });
    expect(r).toMatchObject({
      ok: true,
      value: {
        ops: [
          {
            fields: {
              name: { from: 'Old', to: 'Call about intake' },
              tags: { from: ['a'], to: ['x'] },
            },
          },
        ],
      },
    });
  });

  it('names the path and never the value in an error', () => {
    const errors = errorsOf(update({ pct: { from: 0, to: 'SECRET-VALUE' } }));
    expect(errors.join(' ')).toContain('ops[0].fields.pct.to');
    expect(errors.join(' ')).not.toContain('SECRET-VALUE');
  });
});

describe('other board ops', () => {
  it('accepts a row.create with optional fields and an optional num', () => {
    const r = board([
      {
        kind: 'row.create',
        row: { id: ROW, parentId: null, level: 1, position: 1000, name: 'Build', num: 4 },
      },
    ]);
    expect(r).toMatchObject({
      ok: true,
      value: { ops: [{ kind: 'row.create', row: { id: ROW, level: 1, name: 'Build', num: 4 } }] },
    });
  });

  const REFUSED: Array<[string, unknown]> = [
    [
      'a row.create at level 4',
      { kind: 'row.create', row: { id: ROW, parentId: ROW, level: 4, position: 1 } },
    ],
    [
      'a row.create with a bad num',
      { kind: 'row.create', row: { id: ROW, parentId: null, level: 1, position: 1, num: 0 } },
    ],
    [
      'a row.create with a bad field',
      { kind: 'row.create', row: { id: ROW, parentId: null, level: 1, position: 1, pct: 300 } },
    ],
    [
      'a row.move without from',
      { kind: 'row.move', id: ROW, to: { parentId: null, level: 1, position: 1 } },
    ],
    [
      'a dep with a lag over a year',
      {
        kind: 'dep.create',
        dep: { id: ROW, predId: 'pred-0001', succId: 'succ-0001', type: 'FS', lagDays: 366 },
      },
    ],
    [
      'a dep of an unknown type',
      {
        kind: 'dep.create',
        dep: { id: ROW, predId: 'pred-0001', succId: 'succ-0001', type: 'XX', lagDays: 0 },
      },
    ],
    [
      'a dep with an unknown strictness',
      {
        kind: 'dep.create',
        dep: {
          id: ROW,
          predId: 'pred-0001',
          succId: 'succ-0001',
          type: 'FS',
          lagDays: 0,
          strictness: 'none',
        },
      },
    ],
    [
      'a dep.update to an unknown strictness',
      { kind: 'dep.update', id: ROW, fields: { strictness: { from: null, to: 'none' } } },
    ],
    [
      'a dep.update of an unknown field',
      { kind: 'dep.update', id: ROW, fields: { predId: { from: 'a', to: 'b' } } },
    ],
    ['a baseline without a name', { kind: 'baseline.create', id: ROW, name: '   ' }],
    ['a link to a malformed id', { kind: 'link.add', projectId: 'has space' }],
    [
      'a board name that is empty',
      { kind: 'board.update', fields: { name: { from: 'A', to: ' ' } } },
    ],
    [
      'a working week of zero days',
      { kind: 'board.update', fields: { workingDays: { from: 31, to: 0 } } },
    ],
    [
      'a working week past Sunday',
      { kind: 'board.update', fields: { workingDays: { from: 31, to: 128 } } },
    ],
    [
      'an unknown dependency mode',
      { kind: 'board.update', fields: { dependencyMode: { from: 'none', to: 'auto' } } },
    ],
  ];
  for (const [what, op] of REFUSED) {
    it(`refuses ${what}`, () => {
      expect(board([op]).ok).toBe(false);
    });
  }

  const ACCEPTED: Array<[string, unknown]> = [
    [
      'a row.move',
      {
        kind: 'row.move',
        id: ROW,
        from: { parentId: null, level: 1, position: 1 },
        to: { parentId: 'parent-01', level: 2, position: 2 },
      },
    ],
    [
      'a dep with a negative lag',
      {
        kind: 'dep.create',
        dep: { id: ROW, predId: 'pred-0001', succId: 'succ-0001', type: 'SF', lagDays: -365 },
      },
    ],
    [
      'a dep with an explicit strictness',
      {
        kind: 'dep.create',
        dep: {
          id: ROW,
          predId: 'pred-0001',
          succId: 'succ-0001',
          type: 'FS',
          lagDays: 0,
          strictness: 'strict',
        },
      },
    ],
    [
      'a dep without strictness (an older tab), read as null',
      {
        kind: 'dep.create',
        dep: { id: ROW, predId: 'pred-0001', succId: 'succ-0001', type: 'FS', lagDays: 0 },
      },
    ],
    [
      'a dep.update back to following the board',
      { kind: 'dep.update', id: ROW, fields: { strictness: { from: 'strict', to: null } } },
    ],
    ['a link to a seed-style id', { kind: 'link.add', projectId: 'prj-01' }],
    [
      'an empty area path, read as null',
      { kind: 'board.update', fields: { adoAreaPath: { from: null, to: '  ' } } },
    ],
  ];
  for (const [what, op] of ACCEPTED) {
    it(`accepts ${what}`, () => {
      expect(board([op]).ok).toBe(true);
    });
  }
});

describe('workspace ops', () => {
  const ws = (ops: unknown[]) => parseWorkspaceOpBatch(batch(ops));

  it('accepts people, areas, budget groups and settings', () => {
    const r = ws([
      { kind: 'person.create', person: { id: 'person-0001', name: ' Person A ', kind: 'vendor' } },
      { kind: 'person.update', id: 'person-0001', fields: { fullName: { from: null, to: '' } } },
      { kind: 'person.delete', id: 'person-0001', reassignTo: null },
      { kind: 'area.create', area: { id: 'area-00001', name: 'Data', position: 0 } },
      {
        kind: 'budgetGroup.create',
        group: { id: 'group-0001', name: 'Run', plannedMdTenths: null },
      },
      {
        kind: 'settings.update',
        fields: {
          timezone: { from: 'Europe/Rome', to: 'America/New_York' },
          adoBaseUrl: { from: null, to: 'https://dev.example.test/org/' },
        },
      },
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.ops[0]).toMatchObject({ person: { name: 'Person A', kind: 'vendor' } });
    expect(r.value.ops[1]).toMatchObject({ fields: { fullName: { from: null, to: null } } });
    expect(r.value.ops[5]).toMatchObject({
      fields: { adoBaseUrl: { to: 'https://dev.example.test/org' } },
    });
  });

  const REFUSED: Array<[string, unknown]> = [
    ['a person without a name', { kind: 'person.create', person: { id: 'person-0001' } }],
    [
      'a person whose name is only an email',
      { kind: 'person.create', person: { id: 'person-0001', name: 'a@example.test' } },
    ],
    [
      'a person name past 120',
      { kind: 'person.create', person: { id: 'person-0001', name: 'n'.repeat(121) } },
    ],
    [
      'an unknown person kind',
      { kind: 'person.create', person: { id: 'person-0001', name: 'A', kind: 'robot' } },
    ],
    [
      'an invalid time zone',
      {
        kind: 'settings.update',
        fields: { timezone: { from: 'Europe/Rome', to: 'Mars/Olympus' } },
      },
    ],
    [
      'a plain http URL',
      {
        kind: 'settings.update',
        fields: { adoBaseUrl: { from: null, to: 'http://dev.example.test' } },
      },
    ],
    [
      'an iteration path pattern without {sprint}',
      {
        kind: 'settings.update',
        fields: { adoIterationPattern: { from: null, to: 'Root\\{yyyy}\\{pp}' } },
      },
    ],
    [
      'an iteration path pattern without {pp}',
      {
        kind: 'settings.update',
        fields: { adoIterationPattern: { from: null, to: 'Root\\{sprint}' } },
      },
    ],
    [
      'an iteration path pattern past 255',
      {
        kind: 'settings.update',
        fields: { adoIterationPattern: { from: null, to: '{pp}{sprint}' + 'x'.repeat(250) } },
      },
    ],
    ['a board op', { kind: 'row.delete', id: ROW }],
  ];
  for (const [what, op] of REFUSED) {
    it(`refuses ${what}`, () => {
      expect(ws([op]).ok).toBe(false);
    });
  }

  it('trims an iteration path pattern, and empty text becomes null', () => {
    const r = ws([
      {
        kind: 'settings.update',
        fields: {
          adoIterationPattern: { from: '  ', to: ' Root\\{yyyy}\\{pp}\\{sprint} ' },
        },
      },
      { kind: 'settings.update', fields: { adoIterationPattern: { from: null, to: '' } } },
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.ops[0]).toMatchObject({
      fields: { adoIterationPattern: { from: null, to: 'Root\\{yyyy}\\{pp}\\{sprint}' } },
    });
    expect(r.value.ops[1]).toMatchObject({
      fields: { adoIterationPattern: { from: null, to: null } },
    });
  });

  it('names the requirement for a bad pattern, never the value', () => {
    const r = ws([
      {
        kind: 'settings.update',
        fields: { adoIterationPattern: { from: null, to: 'Secret\\{yyyy}' } },
      },
    ]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.join(' ')).toContain('containing {pp} and {sprint}');
    expect(r.errors.join(' ')).not.toContain('Secret');
  });
});

describe('parseBoardCreate', () => {
  it('accepts a blank board and a duplicate', () => {
    expect(parseBoardCreate({ opId: OP_ID, name: ' Harbour Intake ' })).toEqual({
      ok: true,
      value: { opId: OP_ID, name: 'Harbour Intake', from: null },
    });
    expect(
      parseBoardCreate({
        opId: OP_ID,
        name: 'Copy',
        from: { boardId: 'board-0001', withRows: false },
      }),
    ).toEqual({
      ok: true,
      value: { opId: OP_ID, name: 'Copy', from: { boardId: 'board-0001', withRows: false } },
    });
  });

  it('accepts an absent reset and a full one, and refuses a malformed one', () => {
    const from = { boardId: 'board-0001', withRows: true };
    const reset = { dates: true, owners: false, progress: true };
    const r = parseBoardCreate({ opId: OP_ID, name: 'Copy', from: { ...from, reset } });
    expect(r).toEqual({ ok: true, value: { opId: OP_ID, name: 'Copy', from: { ...from, reset } } });
    for (const bad of [
      'yes',
      { dates: 1, owners: false, progress: false },
      { dates: true, owners: false },
      [],
    ]) {
      expect(
        parseBoardCreate({ opId: OP_ID, name: 'Copy', from: { ...from, reset: bad } }).ok,
      ).toBe(false);
    }
  });

  it('refuses a missing name, a bad opId and a malformed source', () => {
    expect(parseBoardCreate({ opId: OP_ID, name: '' }).ok).toBe(false);
    expect(parseBoardCreate({ opId: 'x', name: 'A' }).ok).toBe(false);
    expect(parseBoardCreate({ opId: OP_ID, name: 'A', from: { boardId: 'board-0001' } }).ok).toBe(
      false,
    );
    expect(parseBoardCreate('nope').ok).toBe(false);
  });
});

describe('isPlanDate', () => {
  it('knows leap years and the range', () => {
    expect(isPlanDate('2028-02-29')).toBe(true);
    expect(isPlanDate('2027-02-29')).toBe(false);
    expect(isPlanDate('2000-01-01')).toBe(true);
    expect(isPlanDate('2100-12-31')).toBe(true);
    expect(isPlanDate(20260101)).toBe(false);
  });
});
