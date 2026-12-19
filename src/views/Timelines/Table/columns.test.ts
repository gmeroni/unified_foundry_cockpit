// Column visibility and fitting, value text, the effort scale, and the small
// parsers the editors use.

import { describe, expect, it } from 'vitest';
import {
  adoUrl,
  columnWidth,
  dependencyText,
  effortOptions,
  fitColumns,
  formatDaysLeft,
  formatDuration,
  formatEffort,
  formatPct,
  formatSpan,
  highlightSegments,
  nameOnly,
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
});

describe('columnWidth', () => {
  it('uses the default, the stored width, and clamps to the minimum', () => {
    expect(columnWidth('owner', {})).toBe(136);
    expect(columnWidth('owner', { owner: 200 })).toBe(200);
    expect(columnWidth('owner', { owner: 10 })).toBe(104);
    expect(columnWidth('owner', { owner: 5000 })).toBe(800);
  });
});

describe('fitColumns', () => {
  const wanted = visibleColumns(['coOwner', 'sprint', 'devops', 'ado'], { cockpit: false });

  it('keeps every column when the pane is wide enough', () => {
    const r = fitColumns(wanted, {}, 5000);
    expect(r.shown).toEqual(wanted);
    expect(r.hiddenCount).toBe(0);
  });

  it('drops trailing columns, in order, and counts them', () => {
    const r = fitColumns(wanted, {}, 700);
    expect(r.shown.slice(0, 2)).toEqual(['num', 'name']);
    expect(r.hiddenCount).toBeGreaterThan(0);
    expect(r.shown.length + r.hiddenCount).toBe(wanted.length);
    expect(r.total).toBeLessThanOrEqual(700);
  });

  it('gives Owner, Status and End their place before Start', () => {
    const r = fitColumns(wanted, { ...SPLIT_COMPACT }, 640);
    expect(r.shown).toEqual(['num', 'name', 'owner', 'status', 'end']);
    const r2 = fitColumns(wanted, { ...SPLIT_COMPACT }, 576);
    expect(r2.shown).toEqual(['num', 'name', 'owner', 'status']);
  });

  it('stops at the first column that does not fit', () => {
    const r = fitColumns(wanted, { owner: 500 }, 700);
    expect(r.shown).toEqual(['num', 'name']);
  });

  it('shrinks Name to its minimum before dropping anything frozen', () => {
    const r = fitColumns(wanted, {}, 250);
    expect(r.shown).toEqual(['num', 'name']);
    expect(r.nameWidth).toBe(160);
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
