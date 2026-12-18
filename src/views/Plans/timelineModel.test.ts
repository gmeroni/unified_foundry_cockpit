import { describe, expect, it } from 'vitest';
import type { PlanProject, PlanTask } from '@/domain/plan';
import {
  buildAxis,
  buildRows,
  formatDay,
  isLate,
  mondayOf,
  summarisePlan,
  timelineHead,
  todayPosition,
  weekIndex,
} from './timelineModel';

let n = 0;
function task(over: Partial<PlanTask>): PlanTask {
  n += 1;
  return {
    id: `t${n}`,
    level: 2,
    name: `Task ${n}`,
    owner: '',
    start: null,
    end: null,
    status: 'not-started',
    pct: 0,
    leaf: true,
    deps: [],
    ...over,
  };
}

const TODAY = '2026-12-17';

function harbour(): PlanProject {
  return {
    id: 'p1',
    name: 'Harbour',
    lead: '',
    closed: false,
    tasks: [
      task({
        id: 'ph1',
        level: 1,
        name: 'Build',
        leaf: false,
        start: '2026-10-05',
        end: '2027-03-12',
      }),
      task({ id: 'a', start: '2026-10-05', end: '2026-11-13', status: 'done', pct: 100 }),
      task({ id: 'b', start: '2026-11-16', end: '2026-12-11', status: 'in-progress', pct: 60 }),
      task({ id: 'c', start: '2026-12-14', end: '2027-03-12' }),
      task({ id: 'ph2', level: 1, name: 'Launch', leaf: false }),
      task({ id: 'd', start: '2027-02-01', end: '2027-02-12', status: 'on-hold' }),
      task({ id: 'e' }),
    ],
  };
}

describe('dates', () => {
  it('finds the Monday on or before a date', () => {
    expect(mondayOf('2026-10-05')).toBe('2026-10-05');
    expect(mondayOf('2026-10-11')).toBe('2026-10-05');
    expect(mondayOf('2026-12-17')).toBe('2026-12-14');
  });
  it('omits the year only for the current one', () => {
    expect(formatDay('2026-03-12', TODAY)).toBe('12 Mar');
    expect(formatDay('2027-03-12', TODAY)).toBe('12 Mar 2027');
    expect(formatDay('2026-03-12')).toBe('12 Mar 2026');
  });
});

describe('axis', () => {
  it('pads to whole weeks over every task', () => {
    const axis = buildAxis(harbour().tasks)!;
    expect(axis.weeks[0]).toBe('2026-10-05');
    expect(axis.weeks[axis.weeks.length - 1]).toBe('2027-03-08');
    expect(axis.weeks).toHaveLength(23);
    expect(axis.months[0]).toMatchObject({ label: 'Oct 2026', startIndex: 0 });
    expect(axis.months.find((m) => m.key === '2027-01')?.label).toBe('Jan 2027');
    expect(axis.months.reduce((s, m) => s + m.span, 0)).toBe(axis.weeks.length);
  });
  it('prints the opening year on the first band wide enough to hold it', () => {
    // 31 Aug 2026 is a Monday: August gets one week column, September the year.
    const axis = buildAxis([task({ start: '2026-08-31', end: '2026-10-20' })])!;
    expect(axis.months[0]).toMatchObject({ key: '2026-08', label: 'Aug', span: 1 });
    expect(axis.months[1]).toMatchObject({ key: '2026-09', label: 'Sep 2026' });
    expect(axis.months[2]?.label).toBe('Oct');
  });
  it('is null when nothing has a date', () => {
    expect(buildAxis([task({}), task({})])).toBeNull();
  });
  it('places today by week and day, and not at all off the axis', () => {
    const axis = buildAxis(harbour().tasks)!;
    expect(weekIndex(axis, '2026-12-17')).toBe(10);
    expect(todayPosition(axis, TODAY)).toEqual({ index: 10, fraction: 3 / 7 });
    expect(todayPosition(axis, '2026-01-01')).toBeNull();
    expect(todayPosition(axis, '2028-01-01')).toBeNull();
  });
});

describe('late', () => {
  it('is a leaf past its end and not done', () => {
    expect(isLate(task({ end: '2026-12-11', status: 'in-progress' }), TODAY)).toBe(true);
    expect(isLate(task({ end: '2026-12-11', status: 'done' }), TODAY)).toBe(false);
    expect(isLate(task({ end: '2026-12-17' }), TODAY)).toBe(false);
    expect(isLate(task({}), TODAY)).toBe(false);
    expect(isLate(task({ end: '2026-12-11', leaf: false }), TODAY)).toBe(false);
  });
});

describe('rows', () => {
  const opts = { hideDone: false, collapsed: new Set<string>(), today: TODAY };
  it('lists phases and tasks with counts, and tags the late one', () => {
    const rows = buildRows(harbour().tasks, opts);
    expect(rows.map((r) => r.task.id)).toEqual(['ph1', 'a', 'b', 'c', 'ph2', 'd', 'e']);
    expect(rows[0]).toMatchObject({ kind: 'phase', collapsible: true, leafTotal: 3, leafDone: 1 });
    expect(rows.filter((r) => r.late).map((r) => r.task.id)).toEqual(['b']);
    expect(rows[6].span).toBeNull();
  });
  it('gives a phase without dates its tasks extent', () => {
    const rows = buildRows(harbour().tasks, opts);
    expect(rows[4].span).toEqual({ start: '2027-02-01', end: '2027-02-12' });
  });
  it('hides the children of a collapsed phase', () => {
    const rows = buildRows(harbour().tasks, { ...opts, collapsed: new Set(['ph1']) });
    expect(rows.map((r) => r.task.id)).toEqual(['ph1', 'ph2', 'd', 'e']);
    expect(rows[0].collapsed).toBe(true);
  });
  it('hides done tasks only when everything under them is done', () => {
    const tasks = [
      task({ id: 'p', level: 1, leaf: false, status: 'done' }),
      task({ id: 'x', status: 'done', start: '2026-10-05', end: '2026-10-09' }),
      task({ id: 'q', level: 1, leaf: false, status: 'done' }),
      task({ id: 'y', status: 'in-progress' }),
    ];
    const rows = buildRows(tasks, { ...opts, hideDone: true });
    expect(rows.map((r) => r.task.id)).toEqual(['q', 'y']);
  });
});

describe('timelineHead', () => {
  it('asserts the end date and the late count', () => {
    const head = timelineHead({ plans: [harbour()] }, 'p1', TODAY);
    expect(head.title).toBe('Plan Harbour ends 12 Mar 2027 with 1 task late');
    expect(head.note).toBe('5 tasks: 1 done, 1 in progress, 1 on hold, 2 not started');
  });
  it('says on schedule when nothing is late', () => {
    const plan = harbour();
    plan.tasks = plan.tasks.filter((t) => t.id !== 'b');
    expect(timelineHead({ plans: [plan] }, 'p1', TODAY).title).toBe(
      'Plan Harbour ends 12 Mar 2027 and is on schedule',
    );
  });
  it('handles no plans, undated plans and finished plans', () => {
    expect(timelineHead({ plans: [] }, null, TODAY).title).toBe('No plan export imported');
    const bare: PlanProject = {
      id: 'z',
      name: 'Quarry',
      lead: '',
      closed: false,
      tasks: [task({})],
    };
    expect(timelineHead({ plans: [bare] }, 'z', TODAY).title).toBe(
      'Plan Quarry has no dated tasks',
    );
    const done: PlanProject = {
      ...bare,
      tasks: [task({ start: '2026-10-05', end: '2026-10-09', status: 'done' })],
    };
    expect(timelineHead({ plans: [done] }, 'z', TODAY).title).toBe(
      'Plan Quarry is complete, all 1 task done',
    );
  });
  it('summarises leaf tasks only', () => {
    const s = summarisePlan(harbour(), TODAY);
    expect(s).toMatchObject({
      tasks: 5,
      phases: 2,
      late: 1,
      start: '2026-10-05',
      end: '2027-03-12',
    });
  });
});
