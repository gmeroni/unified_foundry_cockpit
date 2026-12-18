// The review an editor reads before storing an import: what was read, what the
// cleaning changed, what matched. Invented data only.

import { describe, expect, it } from 'vitest';
import type { DevopsCleaning, NameRef, PlanExport } from '@/domain/plan';
import { cleanDevopsCsv } from '@/plans/parseDevopsCsv';
import { IMPORT_COPY, devopsReview, planReview } from './importModel';

const NAMES: NameRef[] = [
  { key: 'harbour', name: 'Harbour' },
  { key: 'lumen', name: 'Lumen' },
];

const CLEAN: DevopsCleaning = {
  rowsRead: 0,
  duplicatesDropped: 0,
  repaired: [],
  skipped: [],
  notRead: [],
  emailsRemoved: 0,
  dateOrder: 'month-first',
  datesRead: 0,
  datesUnreadable: 0,
};

const line = (lines: ReturnType<typeof devopsReview>, key: string) =>
  lines.find((l) => l.key === key);

describe('devopsReview', () => {
  const csv = [
    'ID;Work Item Type;Title;Effort;State;Closed Date;Parent;Tags',
    '1;User Story;Harbour intake form;3;Closed;8/10/2026;;HARBOUR',
    '2;User Story;Lumen dashboard;;New;;;LUMEN',
    '3;User Story;Lumen export;;Active;;;Lumen; Pilot',
    '4;User Story;Orphan story;;New;;;Change desk',
    '5;User Story;Untagged story;;New;;;',
    '6;User Story;Dropped story;2;Removed;;;HARBOUR',
    '7;Epic;Harbour epic;40000;Active;;;HARBOUR',
  ].join('\n');
  const { payload, cleaning } = cleanDevopsCsv(csv);
  const lines = devopsReview(payload, cleaning, NAMES);

  it('counts live user stories only and says how many were removed', () => {
    expect(line(lines, 'rows')?.value).toBe('7');
    expect(line(lines, 'stories')?.value).toMatch(/^5, 1 removed left out\./);
  });

  it('warns when under half the stories carry an effort', () => {
    expect(line(lines, 'sized')).toMatchObject({
      value: '3 SP of effort on 1 sized story (of 5 stories)',
      tone: 'warn',
    });
  });

  it('speaks story points, never man-days: the review describes the file', () => {
    const text = lines.map((l) => `${l.label} ${l.value}`).join('\n');
    expect(text).toContain('SP');
    expect(text).not.toMatch(/\bMD\b/);
    expect(text).not.toMatch(/man-days/i);
    expect(IMPORT_COPY.devops.says).toContain('story points');
    expect(IMPORT_COPY.devops.says).not.toMatch(/man-days/i);
  });

  it('points the unmatched stories at the Mapping view', () => {
    expect(line(lines, 'unmatched')?.value).toContain('The Mapping view lists them');
  });

  it('says how the dates were read', () => {
    expect(line(lines, 'dates')).toMatchObject({ value: '1 read as month/day', tone: 'plain' });
  });

  it('reports matches and splits the unmatched into tagged and untagged', () => {
    expect(line(lines, 'matched')?.value).toBe('3 stories to 2 projects');
    expect(line(lines, 'unmatched')).toMatchObject({ tone: 'warn' });
    expect(line(lines, 'unmatched')?.value).toMatch(
      /^1 tagged with no project name, 1 with no tag\./,
    );
  });

  it('adds no repaired or left-out line when the cleaning changed nothing', () => {
    expect(line(lines, 'repaired')).toBeUndefined();
    expect(line(lines, 'skipped')).toBeUndefined();
  });

  it('names the repaired and left-out rows, the people columns and removed emails', () => {
    const l = devopsReview(
      payload,
      {
        ...CLEAN,
        repaired: ['202', '203'],
        skipped: ['204'],
        notRead: ['Assigned To'],
        emailsRemoved: 2,
      },
      NAMES,
    );
    expect(line(l, 'repaired')).toMatchObject({ tone: 'warn' });
    expect(line(l, 'repaired')?.value).toContain('202');
    expect(line(l, 'skipped')?.value).toMatch(/^1 could not be read safely \(204\)/);
    expect(line(l, 'people')?.value).toBe(
      'Not read: Assigned To. 2 email addresses removed from titles and tags.',
    );
  });

  it('matches with the tag rules in force and says what they did', () => {
    const l = devopsReview(payload, cleaning, NAMES, [
      { tag: 'Change desk', projectName: 'Lumen' },
      { tag: 'Pilot', projectName: null },
    ]);
    expect(line(l, 'matched')?.value).toBe('4 stories to 2 projects, 1 of them by your tag rules');
    expect(line(l, 'aside')).toBeUndefined();
    const aside = devopsReview(payload, cleaning, NAMES, [
      { tag: 'Change desk', projectName: null },
    ]);
    expect(line(aside, 'aside')?.value).toBe('1 story your tag rules call not project work');
    expect(line(aside, 'unmatched')?.value).toMatch(/^1 with no tag\./);
  });

  it('warns when the file has no closed dates', () => {
    const l = devopsReview(payload, { ...CLEAN, dateOrder: null }, NAMES);
    expect(line(l, 'dates')).toMatchObject({ tone: 'warn' });
  });
});

describe('planReview', () => {
  const plan: PlanExport = {
    kind: 'plan',
    savedAt: '2026-12-01T09:00:00Z',
    rev: 3,
    projects: [
      {
        id: 'p1',
        name: 'Harbour rollout',
        lead: '',
        closed: false,
        tasks: [
          {
            id: 't1',
            level: 2,
            name: 'Build',
            owner: '',
            start: '2026-11-02',
            end: '2026-12-18',
            status: 'in-progress',
            pct: 40,
            leaf: true,
            deps: [],
          },
        ],
      },
    ],
  };

  it('counts plans and tasks and says owners are not stored', () => {
    const l = planReview(plan);
    expect(l.find((x) => x.key === 'plans')?.value).toBe('1, with 1 task');
    expect(l.find((x) => x.key === 'people')?.value).toBe('Owners and leads are not stored.');
    expect(l.find((x) => x.key === 'saved')).toBeDefined();
    expect(l.find((x) => x.key === 'empty')).toBeUndefined();
  });

  it('warns on an export with no plans', () => {
    const l = planReview({ ...plan, projects: [] });
    expect(l.find((x) => x.key === 'empty')).toMatchObject({ tone: 'warn' });
  });
});
