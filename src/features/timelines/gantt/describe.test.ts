// The bar's words: accessible name (§11.12), tooltip lines (§11.10) and the
// editing announcements. Names are invented.

import { describe, expect, it } from 'vitest';
import {
  chipText,
  describeBar,
  formatDay,
  formatDayLong,
  movedText,
  resizedText,
  tooltipLines,
} from './describe';
import type { TooltipFacts } from './describe';

const TODAY = '2026-12-18';

const facts = (over: Partial<TooltipFacts> = {}): TooltipFacts => ({
  kind: 'bar',
  num: 4,
  name: 'Quay wall',
  start: '2026-12-07',
  end: '2026-12-11',
  workingDays: 5,
  status: 'in-progress',
  pct: 40,
  owner: 'Person A',
  coOwner: null,
  late: false,
  critical: false,
  lateBy: null,
  ghost: null,
  notMet: [],
  ...over,
});

describe('formatDay', () => {
  it('drops the year when it is this year', () => {
    expect(formatDay('2026-12-07', TODAY)).toBe('7 Dec');
    expect(formatDay('2027-03-01', TODAY)).toBe('1 Mar 2027');
    expect(formatDay('2027-03-01')).toBe('1 Mar 2027');
    expect(formatDayLong(TODAY)).toBe('18 December');
  });
});

describe('describeBar', () => {
  it('says every fact the tooltip shows', () => {
    expect(describeBar(facts({ late: true, critical: true }), TODAY)).toBe(
      '#4 Quay wall. 7 Dec to 11 Dec, 5 working days. In progress 40%. Owner Person A. Late. On the critical path.',
    );
  });

  it('omits % outside In progress and On hold, and the owner when there is none', () => {
    expect(describeBar(facts({ status: 'done', pct: 100, owner: null }), TODAY)).toBe(
      '#4 Quay wall. 7 Dec to 11 Dec, 5 working days. Completed.',
    );
  });

  it('describes milestones and summary bars', () => {
    expect(
      describeBar(facts({ kind: 'milestone', status: 'not-started', start: null }), TODAY),
    ).toBe('#4 Quay wall. Milestone on 11 Dec. To start. Owner Person A.');
    expect(
      describeBar(
        facts({ kind: 'summary', name: 'Harbour Intake', pct: 46, owner: null, workingDays: 20 }),
        TODAY,
      ),
    ).toBe('#4 Harbour Intake. 7 Dec to 11 Dec, 20 working days. 46% done.');
  });

  it('reads a one-day bar as one date', () => {
    expect(describeBar(facts({ end: '2026-12-07', workingDays: 1 }), TODAY)).toContain(
      '7 Dec, 1 working day.',
    );
  });
});

describe('tooltipLines', () => {
  it('lists dates, status, people, late, baseline, critical and unmet links', () => {
    const t = tooltipLines(
      facts({
        coOwner: 'Person B',
        late: true,
        lateBy: 5,
        ghost: { label: 'Baseline “Kick-off”', delta: 3 },
        critical: true,
        notMet: [{ pred: 2, days: 1 }],
      }),
      TODAY,
    );
    expect(t.title).toBe('#4 Quay wall');
    expect(t.lines.map((l) => l.text)).toEqual([
      '7 Dec – 11 Dec · 5 working days',
      'In progress · 40%',
      'Owner Person A · Co-owner Person B',
      'Late by 5 working days',
      'Baseline “Kick-off”: ends 3 working days later',
      'On the critical path',
      '1 dependency not met',
      'Not met: starts 1 working day before #2 allows',
    ]);
    expect(t.lines[3].tone).toBe('late');
  });

  it('says earlier for a baseline the row now beats, and nothing when equal', () => {
    const early = tooltipLines(
      facts({ ghost: { label: 'Baseline “Kick-off”', delta: -1 } }),
      TODAY,
    );
    expect(early.lines.map((l) => l.text)).toContain(
      'Baseline “Kick-off”: ends 1 working day earlier',
    );
    const same = tooltipLines(facts({ ghost: { label: 'Baseline “Kick-off”', delta: 0 } }), TODAY);
    expect(same.lines.some((l) => l.text.startsWith('Baseline'))).toBe(false);
  });

  it('names a version ghost', () => {
    const t = tooltipLines(facts({ ghost: { label: 'Version of Mon 15:10', delta: 3 } }), TODAY);
    expect(t.lines.map((l) => l.text)).toContain('Version of Mon 15:10: ends 3 working days later');
  });

  it('summary and milestone forms', () => {
    const s = tooltipLines(
      facts({ kind: 'summary', name: 'Discovery', pct: 46, done: 1, total: 3 }),
      TODAY,
    );
    expect(s.title).toBe('Discovery');
    expect(s.lines.map((l) => l.text)).toEqual([
      '7 Dec – 11 Dec · 5 working days',
      '46% done · 1 of 3 items completed',
    ]);
    const m = tooltipLines(facts({ kind: 'milestone', status: 'done', start: null }), TODAY);
    expect(m.lines.map((l) => l.text).slice(0, 2)).toEqual(['Milestone on 11 Dec', 'Completed']);
  });
});

describe('announcements', () => {
  it('words moves, resizes and the drag chip', () => {
    expect(movedText(4, '2026-12-08', '2026-12-14', TODAY)).toBe('Moved #4 to 8 Dec to 14 Dec.');
    expect(resizedText(4, '2026-12-14', 6, TODAY)).toBe('#4 now ends 14 Dec, 6 working days.');
    expect(chipText('2026-03-03', '2026-03-07', 5, '2026-01-01')).toBe('3 Mar – 7 Mar · 5 d');
    expect(chipText(null, null, null, TODAY)).toBe('');
  });
});
