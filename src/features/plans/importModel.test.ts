// The review an editor reads before storing an import: what was read, what the
// cleaning changed, what matched. Invented data only.

import { describe, expect, it } from 'vitest';
import type { DevopsCleaning, NameRef } from '@/domain/plan';
import { PlanImportError } from '@/importers/errors';
import { cleanDevopsCsv } from '@/importers/parseDevopsCsv';
import { PlanSourcesFailure } from '@/features/plans/state/planSources';
import { IMPORT_COPY, devopsReview, importErrorMessage, importFile } from './importModel';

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

// A minimal valid extract, for the file-level cases.
const CSV = [
  'ID;Work Item Type;Title;Effort;State;Parent;Tags',
  '1;User Story;Harbour form;3;Active;;HARBOUR',
].join('\n');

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

describe('import messages', () => {
  it('has a sentence for every parse refusal, naming the column and never a value', () => {
    expect(importErrorMessage(new PlanImportError('not-a-devops-extract'))).toMatch(/not a DevOps/);
    expect(importErrorMessage(new PlanImportError('missing-column', 'Effort'))).toMatch(/"Effort"/);
    expect(importErrorMessage(new PlanImportError('missing-column'))).toMatch(/missing a required/);
  });

  it('has a plain sentence for every upload failure', () => {
    const say = (code: ConstructorParameters<typeof PlanSourcesFailure>[0]) =>
      importErrorMessage(new PlanSourcesFailure(code, null, 'server words, never shown'));
    expect(say('forbidden')).toMatch(/Only editors/);
    expect(say('too-large')).toMatch(/2 MB/);
    expect(say('unauthenticated')).toMatch(/Sign in/);
    expect(say('invalid')).toMatch(/refused/);
    expect(say('unavailable')).toMatch(/unreachable/);
    expect(say('network')).toMatch(/did not reach/);
    expect(say('server')).toMatch(/could not store/);
    expect(say('server')).not.toMatch(/server words/);
  });

  it('turns a file that is not an extract into an error result and never uploads it', async () => {
    let called = false;
    const result = await importFile('devops', new File(['<html></html>'], 'x.csv'), async () => {
      called = true;
      return 'imported';
    });
    expect(result).toEqual({
      tone: 'error',
      message: expect.stringMatching(/not a DevOps extract/),
    });
    expect(called).toBe(false);
  });

  it('reports imported and duplicate outcomes', async () => {
    const file = new File([CSV], 'extract.csv');
    expect((await importFile('devops', file, async () => 'imported')).message).toMatch(
      /imported from extract\.csv/,
    );
    expect(await importFile('devops', file, async () => 'duplicate')).toEqual({
      tone: 'info',
      message:
        'DevOps extract already imported with this content. It is dated today now; nothing else changed.',
    });
  });

  it('turns an upload failure into its sentence', async () => {
    const result = await importFile('devops', new File([CSV], 'e.csv'), async () => {
      throw new PlanSourcesFailure('forbidden', 403, '');
    });
    expect(result.tone).toBe('error');
    expect(result.message).toMatch(/Only editors/);
  });
});
