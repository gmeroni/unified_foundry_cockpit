// The time machine model: day groups, the words for a version, the summary
// sentences and the confirm. Invented data.

import { describe, expect, it } from 'vitest';
import type { TlBoardVersionMeta, TlVersionSummary } from '@/domain/timelines';
import {
  ROW_NAMES_SHOWN,
  confirmMessage,
  groupVersions,
  refusalText,
  restoreUrl,
  summaryParts,
  timeMachineHref,
  versionDetail,
  versionTitle,
  versionWhen,
} from './timeMachineModel';

const v = (over: Partial<TlBoardVersionMeta>): TlBoardVersionMeta => ({
  id: 'v1',
  boardId: 'b1',
  rev: 3,
  takenAt: '2026-03-04T08:30:00.000Z',
  actor: 'u1',
  actorName: 'Person A',
  reason: 'session',
  rowCount: 42,
  ...over,
});

const summary = (over: Partial<TlVersionSummary> = {}): TlVersionSummary => ({
  version: v({}),
  rows: { added: [], removed: [], changed: [] },
  deps: { added: 0, removed: 0, changed: 0 },
  links: { added: [], removed: [] },
  boardFields: [],
  ...over,
});

describe('groupVersions', () => {
  it('groups by day in the workspace zone, newest first', () => {
    const days = groupVersions(
      [
        v({ id: 'c', takenAt: '2026-03-04T23:30:00.000Z' }),
        v({ id: 'b', takenAt: '2026-03-04T10:00:00.000Z' }),
        v({ id: 'a', takenAt: '2026-03-03T10:00:00.000Z' }),
      ],
      'Europe/Rome',
    );
    expect(days.map((d) => [d.day, d.versions.map((x) => x.id)])).toEqual([
      ['2026-03-05', ['c']],
      ['2026-03-04', ['b']],
      ['2026-03-03', ['a']],
    ]);
    expect(days[1]!.heading).toBe('Wednesday 4 March');
  });
});

describe('the words for a version', () => {
  it('names whose session or restore followed it', () => {
    expect(versionTitle(v({}))).toBe("Before Person A's edits");
    expect(versionTitle(v({ reason: 'restore' }))).toBe("Before Person A's restore");
    expect(versionTitle(v({ actorName: null }))).toBe("Before Former user's edits");
  });

  it("gives the time and row count, and a full date in the person's format", () => {
    expect(versionDetail(v({}), 'Europe/Rome')).toBe('09:30 \u00b7 42 rows');
    expect(versionDetail(v({ rowCount: 1 }), 'Europe/Rome')).toBe('09:30 \u00b7 1 row');
    expect(versionWhen(v({}), 'Europe/Rome', 'dmy2')).toBe('04/03/26 09:30');
  });
});

describe('summaryParts', () => {
  it('is empty when the version matches the board', () => {
    expect(summaryParts(summary())).toEqual([]);
  });

  it('says what comes back, goes and changes, naming rows up to a cap', () => {
    const many = Array.from({ length: ROW_NAMES_SHOWN + 3 }, (_, i) => ({
      id: `r${i}`,
      num: i + 1,
      name: `Row ${i + 1}`,
    }));
    const parts = summaryParts(
      summary({
        rows: { added: [{ id: 'a', num: 4, name: 'Quay wall' }], removed: many, changed: [] },
        deps: { added: 1, removed: 2, changed: 0 },
        links: { added: ['p1'], removed: [] },
        boardFields: ['name', 'leadId'],
      }),
    );
    expect(parts.map((p) => p.sentence)).toEqual([
      'Brings back 1 row',
      `Removes ${ROW_NAMES_SHOWN + 3} rows`,
      'Brings back 1 dependency, removes 2 dependencies',
      'Relinks 1 quotation',
      "Sets the board's name, lead back",
    ]);
    expect(parts[1]!.rows).toHaveLength(ROW_NAMES_SHOWN);
    expect(parts[1]!.more).toBe(3);
  });
});

describe('confirm and refusals', () => {
  it("names the date and says later edits, other people's too, are reverted", () => {
    const text = confirmMessage('04/03/26 09:30');
    expect(text).toContain('04/03/26 09:30');
    expect(text).toContain("including other people's");
    expect(text).toContain('undo it');
  });

  it('writes a refusal as "what: reason"', () => {
    expect(refusalText({ what: 'Board lead', reason: 'Gone.' })).toBe('Board lead: Gone.');
  });

  it('builds the restore URL with encoded ids', () => {
    expect(restoreUrl('b 1', 'v/1')).toBe('/api/timelines/boards/b%201/versions/v%2F1/restore');
  });

  it('keeps the Portfolio origin on the page link, and only that one', () => {
    expect(timeMachineHref('b 1', 'list')).toBe('/timelines/b%201/time-machine');
    expect(timeMachineHref('b 1', 'portfolio')).toBe(
      '/timelines/b%201/time-machine?from=portfolio',
    );
  });
});
