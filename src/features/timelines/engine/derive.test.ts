import { describe, expect, it } from 'vitest';
import { deriveAll } from './derive';
import { effPct, effortOf } from './effort';
import { summarizeBoard } from './summary';
import { buildTree } from './tree';
import { leaf, row, wd } from './testkit';
import { toDay } from './calendar';
import type { TlRow } from '@/domain/timelines';

const TODAY = wd(5); // Monday 2026-03-09

/** G (group) > [I1, I2]; I2 is a container of [S1, S2]. */
function board(): TlRow[] {
  return [
    row({ id: 'G', position: 1 }),
    leaf('I1', 'G', 0, 2, { position: 1, status: 'done', pct: 100, effortTenths: 20 }),
    row({ id: 'I2', parentId: 'G', level: 2, position: 2 }),
    leaf('S1', 'I2', 3, 6, {
      level: 3,
      position: 1,
      status: 'in-progress',
      pct: 50,
      effortTenths: 40,
    }),
    leaf('S2', 'I2', null, null, { level: 3, position: 2, status: 'on-hold', pct: 0 }),
  ];
}

describe('buildTree', () => {
  it('indexes live rows, sorted, depth first', () => {
    const rows = board();
    rows.push(leaf('X', 'G', 0, 0, { position: 0, deletedAt: '2026-01-01T00:00:00Z' }));
    const t = buildTree(rows);
    expect(t.order.map((r) => r.id)).toEqual(['G', 'I1', 'I2', 'S1', 'S2']);
    expect(t.byId.has('X')).toBe(false);
    expect(t.isLeaf('I1')).toBe(true);
    expect(t.isLeaf('I2')).toBe(false);
    expect(t.leavesOf('G').map((r) => r.id)).toEqual(['I1', 'S1', 'S2']);
    expect(t.leavesOf('I1').map((r) => r.id)).toEqual(['I1']);
    expect(t.leavesOf('nope')).toEqual([]);
    expect(t.ancestorsOf('S1').map((r) => r.id)).toEqual(['I2', 'G']);
    expect(t.descendantsOf('G').map((r) => r.id)).toEqual(['I1', 'I2', 'S1', 'S2']);
  });
  it('promotes the child of a missing parent to a root', () => {
    const t = buildTree([leaf('Y', 'gone', 0, 0)]);
    expect(t.order.map((r) => r.id)).toEqual(['Y']);
  });
  it('a container whose children are all deleted becomes a leaf', () => {
    const t = buildTree([
      row({ id: 'G' }),
      leaf('A', 'G', 0, 0, { deletedAt: '2026-01-01T00:00:00Z' }),
    ]);
    expect(t.isLeaf('G')).toBe(true);
  });
});

describe('deriveAll', () => {
  const d = deriveAll(buildTree(board()), TODAY);

  it('a leaf uses its own values', () => {
    const s1 = d.get('S1')!;
    expect(s1).toMatchObject({
      leaf: true,
      start: wd(3),
      end: wd(6),
      pct: 50,
      effortTenths: 40,
      status: 'in-progress',
      auto: null,
      late: false,
    });
    expect(s1.durationDays).toBe(4);
    expect(s1.daysLeft).toBe(1); // wd(5) -> wd(6)
  });

  it('a container aggregates leaf descendants only', () => {
    const i2 = d.get('I2')!;
    expect(i2.start).toBe(wd(3));
    expect(i2.end).toBe(wd(6)); // S2 is undated and skipped for dates
    expect(i2.pct).toBe(25); // (50 + 0) / 2: the undated leaf still counts
    expect(i2.effortTenths).toBe(40);
    expect(i2.auto).toBe('in-progress'); // on-hold + in-progress, someone is working
    expect(i2.status).toBe('in-progress');
    const g = d.get('G')!;
    expect(g.start).toBe(wd(0));
    expect(g.end).toBe(wd(6));
    expect(g.pct).toBeCloseTo((100 + 50 + 0) / 3);
    expect(g.effortTenths).toBe(60);
    expect(g.durationDays).toBe(7);
  });

  it('a container with only undated leaves has null dates and no duration (RQ-0017 copy)', () => {
    const dd = deriveAll(
      buildTree([row({ id: 'G' }), leaf('a', 'G', null, null), leaf('b', 'G', null, null)]),
      TODAY,
    );
    expect(dd.get('G')).toMatchObject({ start: null, end: null, durationDays: null });
  });

  it('auto status: all same, on-hold without in-progress, otherwise in-progress', () => {
    const mk = (a: TlRow['status'], b: TlRow['status']) =>
      deriveAll(
        buildTree([
          row({ id: 'G' }),
          leaf('a', 'G', null, null, { status: a }),
          leaf('b', 'G', null, null, { status: b }),
        ]),
        TODAY,
      ).get('G')!;
    expect(mk('done', 'done').auto).toBe('done');
    expect(mk('not-started', 'not-started').auto).toBe('not-started');
    expect(mk('on-hold', 'on-hold').auto).toBe('on-hold');
    expect(mk('on-hold', 'done').auto).toBe('on-hold');
    expect(mk('on-hold', 'not-started').auto).toBe('on-hold');
    expect(mk('on-hold', 'in-progress').auto).toBe('in-progress');
    expect(mk('done', 'not-started').auto).toBe('in-progress');
  });

  it('an override sets the status but does not propagate', () => {
    const rows = board();
    rows[2] = { ...rows[2], statusOverride: 'on-hold' };
    const dd = deriveAll(buildTree(rows), TODAY);
    expect(dd.get('I2')!.status).toBe('on-hold');
    expect(dd.get('I2')!.auto).toBe('in-progress');
    // G reads leaves: I1 done, S1 in progress, S2 on hold -> in-progress
    expect(dd.get('G')!.status).toBe('in-progress');
    expect(dd.get('G')!.auto).toBe('in-progress');
  });

  it('effort is null when no leaf has a positive value, and 0 stays on the leaf', () => {
    const dd = deriveAll(
      buildTree([
        row({ id: 'G' }),
        leaf('a', 'G', null, null, { effortTenths: 0 }),
        leaf('b', 'G', null, null),
      ]),
      TODAY,
    );
    expect(dd.get('G')!.effortTenths).toBeNull();
    expect(dd.get('a')!.effortTenths).toBe(0);
  });

  it('late: end before today and not done, containers included', () => {
    const rows = [
      row({ id: 'G' }),
      leaf('a', 'G', 0, 1, { status: 'in-progress' }),
      leaf('b', 'G', 0, 1, { status: 'done' }),
      leaf('c', 'G', 4, 5, { status: 'in-progress' }),
    ];
    const dd = deriveAll(buildTree(rows), TODAY);
    expect(dd.get('a')!.late).toBe(true);
    expect(dd.get('b')!.late).toBe(false);
    expect(dd.get('c')!.late).toBe(false); // ends today
    expect(dd.get('G')!.late).toBe(false); // max end is today
    const dd2 = deriveAll(buildTree(rows.slice(0, 3)), TODAY);
    expect(dd2.get('G')!.late).toBe(true);
  });

  it('daysLeft is workdays(today, end): negative when late, null when done or undated', () => {
    const dd = deriveAll(
      buildTree([
        leaf('a', null, 0, 1),
        leaf('b', null, 0, 8, { status: 'done' }),
        leaf('c', null, 0, null),
        leaf('e', null, 6, 8),
      ]),
      TODAY,
    );
    expect(dd.get('a')!.daysLeft).toBe(-4);
    expect(dd.get('b')!.daysLeft).toBeNull();
    expect(dd.get('c')!.daysLeft).toBeNull();
    expect(dd.get('e')!.daysLeft).toBe(3);
    expect(dd.get('c')!.durationDays).toBeNull();
  });

  it('respects the working-week mask for duration', () => {
    const dd = deriveAll(buildTree([leaf('a', null, 0, 4)]), TODAY, 127);
    expect(dd.get('a')!.durationDays).toBe(toDay(wd(4)) - toDay(wd(0)) + 1);
  });

  it('filtered roll-ups aggregate only visible leaves', () => {
    const t = buildTree(board());
    const dd = deriveAll(t, TODAY, undefined, (r) => r.id === 'S1' || r.id === 'I1');
    expect(dd.get('I2')!.pct).toBe(50);
    expect(dd.get('I2')!.status).toBe('in-progress');
    expect(dd.get('G')!.pct).toBe(75);
    // The leaf itself is unchanged by the predicate.
    expect(dd.get('S2')!.status).toBe('on-hold');
    const none = deriveAll(t, TODAY, undefined, () => false);
    expect(none.get('G')).toMatchObject({
      start: null,
      end: null,
      pct: 0,
      effortTenths: null,
      status: 'not-started',
    });
  });
});

describe('summarizeBoard', () => {
  const one = (over: Partial<TlRow>) => [row({ id: 'G' }), leaf('a', 'G', 6, 8, over)];

  it('is null with no leaves', () => {
    expect(summarizeBoard([], TODAY).status).toBeNull();
    expect(summarizeBoard([], TODAY).pct).toBe(0);
  });
  it('late beats everything', () => {
    const s = summarizeBoard(
      [
        row({ id: 'G' }),
        leaf('a', 'G', 0, 1, { status: 'in-progress' }),
        leaf('b', 'G', 6, 7, { status: 'done' }),
      ],
      TODAY,
    );
    expect(s.status).toBe('late');
    expect(s.overdueCount).toBe(1);
  });
  it('done, not-started, on-hold, in-progress', () => {
    expect(summarizeBoard(one({ status: 'done' }), TODAY).status).toBe('done');
    expect(summarizeBoard(one({ status: 'not-started' }), TODAY).status).toBe('not-started');
    expect(summarizeBoard(one({ status: 'on-hold' }), TODAY).status).toBe('on-hold');
    expect(summarizeBoard(one({ status: 'in-progress' }), TODAY).status).toBe('in-progress');
    const mixed = summarizeBoard(
      [
        row({ id: 'G' }),
        leaf('a', 'G', 6, 8, { status: 'done' }),
        leaf('b', 'G', 6, 8, { status: 'on-hold' }),
      ],
      TODAY,
    );
    expect(mixed.status).toBe('on-hold');
    const other = summarizeBoard(
      [
        row({ id: 'G' }),
        leaf('a', 'G', 6, 8, { status: 'done' }),
        leaf('b', 'G', 6, 8, { status: 'not-started' }),
      ],
      TODAY,
    );
    expect(other.status).toBe('in-progress');
  });
  it('counts, span, average and the 14-day window', () => {
    const s = summarizeBoard(
      [
        row({ id: 'G' }),
        leaf('a', 'G', 0, 5, { status: 'in-progress', pct: 40 }), // ends today: due, not late
        leaf('b', 'G', 6, 15, { status: 'not-started' }), // wd(15) = 2026-03-23, 14 days ahead
        leaf('c', 'G', 6, 16, { status: 'not-started' }), // 2026-03-24: outside
        leaf('d', 'G', 6, 7, { status: 'done', pct: 100 }), // done: never due
        leaf('e', 'G', null, null),
      ],
      TODAY,
    );
    expect(s.leafCount).toBe(5);
    expect(s.doneCount).toBe(1);
    expect(s.overdueCount).toBe(0);
    expect(s.dueIn14Count).toBe(2);
    expect(s.start).toBe(wd(0));
    expect(s.end).toBe(wd(16));
    expect(s.pct).toBe(28);
    expect(s.status).toBe('in-progress');
  });
  it('ignores deleted rows', () => {
    const rows = [...one({}), leaf('z', 'G', 0, 0, { deletedAt: '2026-01-01T00:00:00Z' })];
    expect(summarizeBoard(rows, TODAY).leafCount).toBe(1);
  });
  it('sums leaf effort over every status, the same figure as effortOf', () => {
    const rows = [
      row({ id: 'G' }),
      leaf('a', 'G', 0, 2, { status: 'done', pct: 100, effortTenths: 20 }),
      leaf('b', 'G', 6, 8, { status: 'on-hold', effortTenths: 30 }),
      leaf('c', 'G', 6, 8, { status: 'in-progress', pct: 50, effortTenths: 70 }),
      leaf('d', 'G', 6, 8, { effortTenths: 5 }), // 0.5 MD
      leaf('e', 'G', 6, 8), // no estimate
      // A container with a stale stored effort: never counted.
      row({ id: 'C', parentId: 'G', level: 2, effortTenths: 999 }),
      leaf('f', 'C', 6, 8, { level: 3, effortTenths: 0 }), // a 0 is an estimate
      leaf('z', 'G', 6, 8, { effortTenths: 300, deletedAt: '2026-01-01T00:00:00Z' }),
    ];
    const s = summarizeBoard(rows, TODAY);
    expect(s.effortTenths).toBe(125);
    expect(s.missingEffortCount).toBe(1);
    const t = buildTree(rows);
    const e = effortOf(t, deriveAll(t, TODAY), TODAY);
    expect(s.effortTenths).toBe(e.plannedTenths);
    expect(s.missingEffortCount).toBe(e.missing);
    expect(s.leafCount).toBe(e.leafCount);
  });
  it('effort is null when no leaf has an estimate', () => {
    const s = summarizeBoard([row({ id: 'G' }), leaf('a', 'G', 6, 8), leaf('b', 'G', 6, 8)], TODAY);
    expect(s.effortTenths).toBeNull();
    expect(s.missingEffortCount).toBe(2);
    expect(summarizeBoard([], TODAY)).toMatchObject({ effortTenths: null, missingEffortCount: 0 });
  });
});

describe('effPct', () => {
  const d = (over: Partial<ReturnType<typeof base>>) => ({ ...base(), ...over });
  function base() {
    return {
      id: 'x',
      leaf: true,
      start: '2026-03-02' as string | null,
      end: '2026-03-12' as string | null,
      pct: 0,
      effortTenths: 10 as number | null,
      status: 'in-progress' as const,
      auto: null,
      late: false,
      daysLeft: null,
      durationDays: null,
    };
  }
  it('done is 100', () => {
    expect(effPct(d({ status: 'done' as never, pct: 10 }), '2026-03-09')).toEqual({
      v: 100,
      est: false,
    });
  });
  it('estimates in-progress at 0% from calendar days elapsed', () => {
    // (9-2)/(12-2) = 70%
    expect(effPct(d({}), '2026-03-09')).toEqual({ v: 70, est: true });
  });
  it('caps the estimate at 90', () => {
    expect(effPct(d({}), '2026-03-12')).toEqual({ v: 90, est: true });
    expect(effPct(d({}), '2026-04-12')).toEqual({ v: 90, est: true });
  });
  it('start equals end counts as ratio 1 once started', () => {
    expect(effPct(d({ end: '2026-03-02' }), '2026-03-02')).toEqual({ v: 90, est: true });
  });
  it('does not estimate before the start date', () => {
    expect(effPct(d({}), '2026-03-01')).toEqual({ v: 0, est: false });
  });
  it('does not estimate with a missing date or a reported pct', () => {
    expect(effPct(d({ end: null }), '2026-03-09')).toEqual({ v: 0, est: false });
    expect(effPct(d({ pct: 30 }), '2026-03-09')).toEqual({ v: 30, est: false });
    expect(effPct(d({ status: 'not-started' as never }), '2026-03-09')).toEqual({
      v: 0,
      est: false,
    });
  });
  it('clamps the reported pct', () => {
    expect(effPct(d({ pct: 140 }), '2026-03-09').v).toBe(100);
    expect(effPct(d({ pct: -5, status: 'on-hold' as never }), '2026-03-09').v).toBe(0);
  });
});

describe('effortOf', () => {
  it('works in tenths over leaves and counts the missing', () => {
    const t = buildTree(board());
    const dd = deriveAll(t, TODAY);
    // I1 done 20 -> 20; S1 in progress pct 50, 40 -> 20; S2 no effort -> missing.
    expect(effortOf(t, dd, TODAY)).toEqual({
      plannedTenths: 60,
      earnedTenths: 40,
      missing: 1,
      leafCount: 3,
    });
  });
  it('rounds once at the end, to a whole tenth', () => {
    const rows = [
      row({ id: 'G' }),
      leaf('a', 'G', 0, 1, { status: 'in-progress', pct: 33, effortTenths: 5 }), // 1.65
      leaf('b', 'G', 0, 1, { status: 'in-progress', pct: 33, effortTenths: 5 }), // 1.65
    ];
    const t = buildTree(rows);
    expect(effortOf(t, deriveAll(t, TODAY), TODAY).earnedTenths).toBe(3); // 3.3
  });
  it('a zero estimate is not missing', () => {
    const t = buildTree([leaf('a', null, 0, 1, { effortTenths: 0 })]);
    expect(effortOf(t, deriveAll(t, TODAY), TODAY)).toMatchObject({ plannedTenths: 0, missing: 0 });
  });
  it('uses the estimated % for an in-progress leaf at 0%', () => {
    const t = buildTree([
      leaf('a', null, 0, 9, { status: 'in-progress', pct: 0, effortTenths: 100 }),
    ]);
    // today = wd(5) = 03-09; start 03-02, end 03-13: 7/11 -> 64% -> 64 tenths
    expect(effortOf(t, deriveAll(t, TODAY), TODAY).earnedTenths).toBe(64);
  });
});
