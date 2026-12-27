// Column visibility and fitting, value text (and columnText, the plain text of
// any column), the effort scale, and the small parsers the editors use.

import { describe, expect, it } from 'vitest';
import type { TlDerived } from '@/features/timelines/engine';
import { person, row } from '@/features/timelines/engine/testkit';
import { COLUMN_KEYS, DEFAULT_HIDDEN_COLUMNS } from '@/features/timelines/state/viewPrefs';
import type { ColumnKey } from '@/features/timelines/state';
import {
  adoUrl,
  COLUMN_BY_KEY,
  COLUMNS,
  columnText,
  columnWidth,
  dependencyText,
  effortOptions,
  formatDaysLeft,
  formatDuration,
  formatEffort,
  formatPct,
  formatSpan,
  highlightSegments,
  autoFitWidth,
  bandWidth,
  portfolioColumns,
  nameOnly,
  revealDelta,
  splitLayout,
  SPLIT_COMPACT,
  parseAdo,
  parseEffortValue,
  parseTags,
  predecessorSummary,
  snapPct,
  stepPct,
  toggleableColumns,
  totalWidth,
  visibleColumns,
} from './columns';

describe('visibleColumns', () => {
  it('always keeps ID and Name, in catalogue order', () => {
    const cols = visibleColumns(['num', 'name', 'owner'], { cockpit: false });
    expect(cols.slice(0, 2)).toEqual(['num', 'name']);
    expect(cols).not.toContain('owner');
  });

  it("follows the person's order after ID and Name; an empty order is the catalogue", () => {
    expect(
      visibleColumns(['ado', 'devops', 'successors', 'coOwner'], {
        cockpit: false,
        order: ['tags', 'owner', 'devops'],
      }).slice(0, 5),
    ).toEqual(['num', 'name', 'tags', 'owner', 'status']);
    expect(visibleColumns([], { cockpit: true, order: [] })).toEqual(
      visibleColumns([], { cockpit: true }),
    );
  });

  it('drops DevOps for a viewer outside the cockpit, whatever the prefs say', () => {
    expect(visibleColumns([], { cockpit: false })).not.toContain('devops');
    expect(visibleColumns([], { cockpit: true })).toContain('devops');
    expect(visibleColumns(['devops'], { cockpit: true })).not.toContain('devops');
  });

  it('offers the Columns menu everything but the frozen pair', () => {
    const keys = toggleableColumns({ cockpit: false }).map((c) => c.key);
    expect(keys).not.toContain('num');
    expect(keys).not.toContain('name');
    expect(keys).not.toContain('devops');
    expect(toggleableColumns({ cockpit: true }).map((c) => c.key)).toContain('devops');
  });

  it('offers Successors, right after Dependencies, read-only and unsortable', () => {
    const keys = toggleableColumns({ cockpit: false }).map((c) => c.key);
    expect(keys).toEqual([
      'owner',
      'status',
      'start',
      'end',
      'pct',
      'effort',
      'duration',
      'daysLeft',
      'coOwner',
      'predecessors',
      'successors',
      'tags',
      'ado',
      'sprint',
    ]);
    expect(COLUMN_BY_KEY.get('successors')).toMatchObject({ label: 'Successors', sortable: false });
  });

  it('hides Successors with the default prefs', () => {
    const cols = visibleColumns(DEFAULT_HIDDEN_COLUMNS, { cockpit: true });
    expect(cols).not.toContain('successors');
    expect(cols).toContain('predecessors');
    expect(visibleColumns([], { cockpit: true })).toContain('successors');
  });

  it('catalogues every stored column key exactly once', () => {
    expect(COLUMNS.map((c) => c.key).sort()).toEqual([...COLUMN_KEYS].sort());
  });
});

describe('columnWidth', () => {
  it('uses the default, the stored width, and clamps to the minimum', () => {
    expect(columnWidth('owner', {})).toBe(136);
    expect(columnWidth('owner', { owner: 200 })).toBe(200);
    expect(columnWidth('owner', { owner: 10 })).toBe(104);
    expect(columnWidth('owner', { owner: 5000 })).toBe(800);
  });
});

describe('splitLayout', () => {
  const wanted = visibleColumns(['coOwner', 'sprint', 'devops', 'ado'], { cockpit: false });
  const widths = { ...SPLIT_COMPACT };

  it('fills the pane and travels nowhere when every column fits', () => {
    const r = splitLayout(wanted, widths, 5000);
    expect(r.maxTx).toBe(0);
    expect(r.fills).toBe(true);
    expect(r.nameWidth).toBe(232);
  });

  it('keeps every column and lets the scrolling ones travel when the pane is narrow', () => {
    const r = splitLayout(wanted, widths, 640);
    // gutter 48 + ID 56 + Name 232 frozen; the rest is the scrolling block.
    expect(r.frozenW).toBe(48 + 56 + 232);
    expect(r.viewW).toBe(640 - r.frozenW);
    expect(r.scrollW).toBe(
      32 +
        wanted
          .filter((k) => k !== 'num' && k !== 'name')
          .reduce((s, k) => s + columnWidth(k, widths), 0),
    );
    expect(r.maxTx).toBe(r.scrollW - r.viewW);
    expect(r.fills).toBe(false);
  });

  it('holds Name back so the scrolling columns keep a window', () => {
    const r = splitLayout(wanted, widths, 300);
    expect(r.nameWidth).toBe(160);
    expect(r.viewW).toBeGreaterThanOrEqual(0);
  });

  it('follows a resized ID column', () => {
    const r = splitLayout(wanted, { ...widths, num: 100 }, 640);
    expect(r.frozenW).toBe(48 + 100 + 232);
  });
});

describe('revealDelta and autoFitWidth', () => {
  it('moves left to show a cell under the frozen block, right for one past the pane', () => {
    expect(revealDelta(300, 400, 336, 640)).toBe(-36);
    expect(revealDelta(560, 700, 336, 640)).toBe(60);
    expect(revealDelta(400, 500, 336, 640)).toBe(0);
  });

  it('never scrolls a too-wide cell past its own left edge', () => {
    expect(revealDelta(400, 900, 336, 640)).toBe(64);
  });

  it('clamps a measured width to the column bounds', () => {
    expect(autoFitWidth('owner', 10)).toBe(104);
    expect(autoFitWidth('owner', 150.2)).toBe(153);
    expect(autoFitWidth('owner', 99999)).toBe(800);
  });
});

describe('nameOnly and totalWidth', () => {
  it('fills the pane with Name in the Gantt-only layout', () => {
    const r = nameOnly(400);
    expect(r.shown).toEqual(['name']);
    expect(r.nameWidth).toBe(400 - 48 - 32);
  });

  it('sums gutter, columns and menu', () => {
    expect(totalWidth(['num', 'name'], {})).toBe(48 + 56 + 280 + 32);
  });
});

describe('value text', () => {
  it('formats duration, days left (negative in the late flag) and percent', () => {
    expect(formatDuration(5)).toBe('5 d');
    expect(formatDuration(null)).toBe('');
    expect(formatDaysLeft(12)).toEqual({ text: '12 d', late: false });
    expect(formatDaysLeft(-3)).toEqual({ text: '\u22123 d', late: true });
    expect(formatDaysLeft(null)).toEqual({ text: '', late: false });
    expect(formatPct(39.6)).toBe('40%');
  });

  it('formats effort from tenths', () => {
    expect(formatEffort(null)).toBe('');
    expect(formatEffort(0)).toBe('0');
    expect(formatEffort(5)).toBe('0.5');
    expect(formatEffort(30)).toBe('3');
    expect(formatEffort(300)).toBe('30');
  });

  it('writes the dependency text with lag and the predecessor overflow', () => {
    expect(dependencyText({ num: 4, type: 'FS', lagDays: 0 })).toBe('#4 FS');
    expect(dependencyText({ num: 4, type: 'SS', lagDays: 2 })).toBe('#4 SS +2');
    expect(dependencyText({ num: 7, type: 'FF', lagDays: -1 })).toBe('#7 FF \u22121');
    const items = [1, 2, 3, 4].map((n) => ({
      num: n,
      type: 'FS' as const,
      lagDays: 0,
      violated: false,
      strict: false,
    }));
    const s = predecessorSummary(items);
    expect(s.shown).toHaveLength(2);
    expect(s.more).toBe(2);
  });

  it('writes the roll-up span, adding years only when they differ', () => {
    expect(formatSpan('2026-01-12', '2026-04-30')).toBe('12 Jan \u2013 30 Apr');
    expect(formatSpan('2026-12-14', '2027-01-15')).toBe('14 Dec 2026 \u2013 15 Jan 2027');
    expect(formatSpan(null, null)).toBe('');
    expect(formatSpan('2026-03-02', null)).toBe('2 Mar');
  });

  it('builds the ADO link only with a base URL', () => {
    expect(adoUrl('https://dev.example.test/org/proj/', 4521)).toBe(
      'https://dev.example.test/org/proj/_workitems/edit/4521',
    );
    expect(adoUrl(null, 4521)).toBeNull();
    expect(adoUrl('https://dev.example.test', null)).toBeNull();
  });
});

describe('effort scale', () => {
  it('offers No estimate, 0, 0.5, then 1 to 30', () => {
    const o = effortOptions(null);
    expect(o[0]).toEqual({ value: '', label: 'No estimate' });
    expect(o.slice(1, 4).map((x) => x.label)).toEqual(['0', '0.5', '1']);
    expect(o[o.length - 1].label).toBe('30');
    expect(o).toHaveLength(1 + 32);
  });

  it('keeps a stored value that is off the scale so it can display', () => {
    const o = effortOptions(25);
    expect(o.map((x) => x.value)).toContain('25');
  });

  it('parses a select value back to tenths', () => {
    expect(parseEffortValue('')).toBeNull();
    expect(parseEffortValue('5')).toBe(5);
    expect(parseEffortValue('0')).toBe(0);
  });
});

describe('percent stepper', () => {
  it('snaps typed values to the nearest 5 and clamps', () => {
    expect(snapPct(42)).toBe(40);
    expect(snapPct(43)).toBe(45);
    expect(snapPct(-20)).toBe(0);
    expect(snapPct(180)).toBe(100);
    expect(snapPct(Number.NaN)).toBeNull();
  });

  it('steps by 5 and 25 within range', () => {
    expect(stepPct(40, 5)).toBe(45);
    expect(stepPct(95, 25)).toBe(100);
    expect(stepPct(10, -25)).toBe(0);
  });
});

describe('parsers', () => {
  it('parses tags from a semicolon list, dropping empties and duplicates', () => {
    expect(parseTags('alpha; Beta;; alpha ;gamma')).toEqual(['alpha', 'Beta', 'gamma']);
    expect(parseTags('')).toEqual([]);
  });

  it('parses ADO ids: empty clears, digits set, anything else is refused', () => {
    expect(parseAdo('')).toBeNull();
    expect(parseAdo(' 4521 ')).toBe(4521);
    expect(parseAdo('45x')).toBeUndefined();
    expect(parseAdo('-3')).toBeUndefined();
    expect(parseAdo('1.5')).toBeUndefined();
  });

  it('splits text into highlight segments, case-insensitively', () => {
    expect(highlightSegments('Quay wall survey', 'WALL')).toEqual([
      { text: 'Quay ', hit: false },
      { text: 'wall', hit: true },
      { text: ' survey', hit: false },
    ]);
    expect(highlightSegments('Quay wall', '')).toEqual([{ text: 'Quay wall', hit: false }]);
    expect(highlightSegments('aa', 'a')).toHaveLength(2);
  });
});

describe('columnText', () => {
  const people = new Map([['p1', person('p1', 'Person A')]]);
  const preds = [
    { num: 4, type: 'FS' as const, lagDays: 0, violated: false, strict: false },
    { num: 7, type: 'SS' as const, lagDays: 2, violated: true, strict: true },
    { num: 9, type: 'FF' as const, lagDays: -1, violated: false, strict: false },
  ];
  const succs = [{ num: 12, type: 'SS' as const, lagDays: 1, violated: false, strict: false }];
  const ctx = {
    people,
    dateFormat: 'iso' as const,
    predsOf: new Map([['a', preds]]),
    succsOf: new Map([['a', succs]]),
  };
  const derived = (over: Partial<TlDerived> = {}): TlDerived => ({
    id: 'a',
    leaf: true,
    start: '2026-03-02',
    end: '2026-03-13',
    pct: 40,
    effortTenths: 25,
    status: 'in-progress',
    auto: null,
    late: false,
    daysLeft: 5,
    durationDays: 10,
    ...over,
  });
  const full = {
    row: row({
      id: 'a',
      num: 3,
      name: 'Quay wall',
      ownerId: 'p1',
      coOwnerId: 'gone',
      tags: ['harbour', 'phase 2'],
      adoId: 4521,
    }),
    d: derived(),
  };
  const empty = {
    row: row({ id: 'z', num: 8, name: 'Blank' }),
    d: derived({
      start: null,
      end: null,
      pct: 0,
      effortTenths: null,
      status: 'not-started',
      daysLeft: null,
      durationDays: null,
    }),
  };

  const expected: Record<ColumnKey, [string, string]> = {
    num: ['#3', '#8'],
    name: ['Quay wall', 'Blank'],
    owner: ['Person A', ''],
    coOwner: ['Former user', ''],
    status: ['In progress', 'To start'],
    start: ['2026-03-02', ''],
    end: ['2026-03-13', ''],
    duration: ['10 d', ''],
    daysLeft: ['5 d', ''],
    pct: ['40%', '0%'],
    effort: ['2.5', ''],
    predecessors: ['#4 FS, #7 SS +2, #9 FF \u22121', ''],
    successors: ['#12 SS +1', ''],
    tags: ['harbour; phase 2', ''],
    ado: ['4521', ''],
    sprint: ['P03.W3W4', ''],
    devops: ['', ''],
  };

  it.each(COLUMN_KEYS.map((k) => [k]))('writes %s for a full row and an empty one', (key) => {
    const [whenFull, whenEmpty] = expected[key];
    expect(columnText(key, full, ctx)).toBe(whenFull);
    expect(columnText(key, empty, ctx)).toBe(whenEmpty);
  });

  it('marks late status and late days left the way the cells do; done has no days left', () => {
    const late = { ...full, d: derived({ late: true, daysLeft: -3 }) };
    expect(columnText('status', late, ctx)).toBe('In progress \u00b7 Late');
    expect(columnText('daysLeft', late, ctx)).toBe('\u22123 d late');
    const done = { ...full, d: derived({ status: 'done', pct: 100, daysLeft: 2 }) };
    expect(columnText('daysLeft', done, ctx)).toBe('');
    expect(columnText('status', done, ctx)).toBe('Completed');
  });

  it("prints a container's derived values, not its own stored ones", () => {
    const group = {
      row: row({ id: 'g', level: 1, num: 1, name: 'Phase', pct: 0, effortTenths: null }),
      d: derived({ id: 'g', leaf: false, pct: 55, effortTenths: 120, auto: 'in-progress' }),
    };
    expect(columnText('pct', group, ctx)).toBe('55%');
    expect(columnText('effort', group, ctx)).toBe('12');
    expect(columnText('start', group, ctx)).toBe('2026-03-02');
  });

  it("follows the person's date format", () => {
    expect(columnText('end', full, { ...ctx, dateFormat: 'dmy' })).toBe('13/03/2026');
  });
});

describe('portfolioColumns and bandWidth (RQ-0020)', () => {
  it('offers the six Portfolio columns, in the order of the menu', () => {
    expect(portfolioColumns().map((c) => c.key)).toEqual([
      'owner',
      'coOwner',
      'status',
      'start',
      'end',
      'pct',
    ]);
  });

  it('reuses the board catalogue definitions', () => {
    for (const c of portfolioColumns()) expect(c).toBe(COLUMN_BY_KEY.get(c.key));
  });

  it('the band is as wide as the sum of the shown columns, and empty is 0', () => {
    const all = portfolioColumns();
    const pick = (...k: string[]) => all.filter((c) => k.includes(c.key));
    expect(bandWidth([])).toBe(0);
    expect(bandWidth(pick('owner', 'end'))).toBe(136 + 96);
    expect(bandWidth(all)).toBe(136 + 144 + 176 + 96 + 96 + 104);
  });
});
