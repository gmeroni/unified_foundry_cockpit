import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PlanImportError } from './errors';
import { cleanDevopsCsv, parseDevopsCsv } from './parseDevopsCsv';

const fixture = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`./__fixtures__/${name}`, import.meta.url)), 'utf8');

const HEAD = 'ID;Work Item Type;Title;State;Effort;Parent;Tags';

describe('parseDevopsCsv: the fixture', () => {
  const out = parseDevopsCsv(fixture('devops-extract.csv'));
  const byId = (id: string) => out.items.find((i) => i.id === id)!;

  it('strips the BOM, reads every row and reports the header names', () => {
    expect(out.kind).toBe('devops');
    expect(out.columns[0]).toBe('ID');
    expect(out.columns.filter((c) => c === 'Tags')).toHaveLength(4);
    expect(out.items).toHaveLength(23);
  });

  it('spills tags across columns, de-duplicates and keeps order', () => {
    expect(byId('200').tags).toEqual(['ALPHA', 'Sprint 3', 'Release 1.2']);
  });

  it('unquotes "" escapes in titles and tag cells, and splits ;-joined tags', () => {
    expect(byId('270').title).toBe('Fix "login"; retry');
    expect(byId('270').tags).toEqual(['ALPHA', 'Q3 extra', 'Supply Chain']);
  });

  it('reads effort with either decimal mark, and blank as null', () => {
    expect(byId('202').effort).toBe(2.5);
    expect(byId('221').effort).toBeNull();
    expect(byId('100').effort).toBe(250000);
  });

  it('keeps parents as strings and blank as null', () => {
    expect(byId('200').parent).toBe('101');
    expect(byId('100').parent).toBeNull();
  });

  it('has no date columns, so every date is null', () => {
    expect(out.columns).not.toContain('Closed Date');
    expect(out.items.every((i) => i.closedDate === null && i.activatedDate === null)).toBe(true);
  });

  it('never carries Assigned To anywhere in the output', () => {
    const json = JSON.stringify(out);
    expect(json).not.toMatch(/jane|rick|x\.test|Doe|Roe/i);
  });
});

describe('parseDevopsCsv: the closed-date fixture', () => {
  const out = parseDevopsCsv(fixture('devops-extract-closed.csv'));
  const byId = (id: string) => out.items.find((i) => i.id === id)!;

  it('resolves M/D/YYYY h:mm AM per column and drops the time', () => {
    // 12/15/2026 proves the column is M/D, so 12/2 is 2 December, not 12 February.
    expect(byId('200').closedDate).toBe('2026-12-02');
    expect(byId('210').closedDate).toBe('2026-12-09');
    expect(byId('220').closedDate).toBe('2026-12-15');
    expect(byId('200').activatedDate).toBe('2026-11-20');
    expect(byId('201').activatedDate).toBe('2026-12-10');
    expect(byId('201').closedDate).toBeNull();
  });

  it('still finds the tags when the date columns follow them', () => {
    expect(byId('200').tags).toEqual(['ALPHA', 'Sprint 3', 'Release 1.2']);
    expect(out.items).toHaveLength(23);
  });
});

describe('parseDevopsCsv: an extract saved by European Excel', () => {
  // devops-extract-excel.csv reproduces what one round trip through Excel in a
  // European locale did to a real extract (2026-12-18): spill columns with no
  // header, two date spellings in one column, rows a ";" in the title split
  // with Assigned To inside the comma-joined tail, and addresses in free text.
  const { payload, cleaning } = cleanDevopsCsv(fixture('devops-extract-excel.csv'));
  const byId = (id: string) => payload.items.find((i) => i.id === id);

  it('reads tags from the blank-headed spill columns', () => {
    expect(byId('200')?.tags).toEqual(['ALPHA', 'Sprint 3', 'Release 1.2']);
  });

  it('reads both date spellings in their US order: 08/10 is 10 August', () => {
    expect(byId('101')?.closedDate).toBe('2026-08-10');
    expect(byId('200')?.closedDate).toBe('2026-07-27');
    expect(byId('201')?.closedDate).toBe('2026-08-10');
    expect(cleaning.dateOrder).toBe('month-first');
  });

  it('rebuilds a split row and never reads its Assigned To', () => {
    expect(byId('202')).toEqual({
      id: '202',
      type: 'User Story',
      title: 'Split title part one; part two',
      effort: null,
      state: 'In Progress',
      parent: '101',
      tags: ['ALPHA'],
      closedDate: null,
      activatedDate: null,
    });
    expect(byId('203')).toMatchObject({
      title: 'Another split; tail here',
      effort: 3,
      state: 'Completed',
      parent: '101',
      tags: ['ALPHA', 'BETA PORTAL'],
      closedDate: '2026-12-15',
    });
    expect(cleaning.repaired).toEqual(['202', '203']);
  });

  it('leaves out a stateless row it cannot place, and says so', () => {
    expect(byId('204')).toBeUndefined();
    expect(cleaning.skipped).toEqual(['204']);
  });

  it('stores no email address and no name from Assigned To, anywhere', () => {
    const json = JSON.stringify(payload.items);
    expect(json).not.toMatch(/@/);
    expect(json).not.toMatch(/Doe|Roe|Jane|Rick/);
    expect(byId('205')?.tags).toEqual(['ALPHA']);
    expect(byId('206')?.title).toBe('Contact about it');
    expect(cleaning.emailsRemoved).toBe(2);
    expect(cleaning.notRead).toEqual(['Assigned To']);
  });

  it('counts what it read', () => {
    expect(cleaning).toMatchObject({
      rowsRead: 9,
      duplicatesDropped: 0,
      datesRead: 4,
      datesUnreadable: 0,
    });
    expect(payload.items).toHaveLength(8);
  });
});

describe('parseDevopsCsv: format handling', () => {
  it('reads a comma-delimited, CRLF extract with no BOM', () => {
    const text = ['ID,Work Item Type,Title,State,Tags', '1,User Story,"A, B",New,X', ''].join(
      '\r\n',
    );
    const out = parseDevopsCsv(text);
    expect(out.items).toEqual([
      {
        id: '1',
        type: 'User Story',
        title: 'A, B',
        effort: null,
        state: 'New',
        parent: null,
        tags: ['X'],
        closedDate: null,
        activatedDate: null,
      },
    ]);
  });

  it('finds columns by trimmed, case-insensitive name in any order', () => {
    const out = parseDevopsCsv(' state ;TITLE; work item type ; id ;EFFORT\nNew;T;Epic;9;1,5\n');
    expect(out.items[0]).toMatchObject({
      id: '9',
      type: 'Epic',
      title: 'T',
      state: 'New',
      effort: 1.5,
    });
  });

  it('treats non-numeric effort as null', () => {
    const out = parseDevopsCsv(
      `${HEAD}\n1;Task;T;New;abc;;\n2;Task;T;New;1.234,5;;\n3;Task;T;New;4.25;;\n`,
    );
    expect(out.items.map((i) => i.effort)).toEqual([null, null, 4.25]);
  });

  it('keeps a newline inside a quoted cell and skips blank lines', () => {
    const out = parseDevopsCsv(`${HEAD}\n\n1;Task;"two\nlines";New;;;\n\n`);
    expect(out.items).toHaveLength(1);
    expect(out.items[0].title).toBe('two\nlines');
  });
});

describe('parseDevopsCsv: hygiene', () => {
  const csv = (rows: string[]) => ['ID;Work Item Type;Title;Effort;State', ...rows].join('\n');

  it('reads a negative effort as unsized, never as a subtraction', () => {
    expect(parseDevopsCsv(csv(['1;User Story;A;-3;New'])).items[0].effort).toBeNull();
  });

  it('keeps one row per id, the first', () => {
    const out = parseDevopsCsv(
      csv(['1;User Story;A;2;New', '1;User Story;A again;5;New', '2;Task;B;;New']),
    );
    expect(out.items.map((i) => [i.id, i.effort])).toEqual([
      ['1', 2],
      ['2', null],
    ]);
  });

  it('drops NUL characters, which Postgres refuses in jsonb', () => {
    expect(parseDevopsCsv(csv(['1;User Story;A\u0000B;1;New'])).items[0].title).toBe('AB');
  });
});

describe('parseDevopsCsv: dates', () => {
  const dates = (rows: string[]) =>
    parseDevopsCsv(
      `${HEAD};Closed Date\n${rows.map((d, i) => `${i + 1};Task;T;Closed;;;;${d}`).join('\n')}\n`,
    ).items.map((i) => i.closedDate);

  it('accepts ISO, with or without a time', () => {
    expect(dates(['2026-03-04', '2026-03-05T10:20:30Z', '2026-03-06 08:00'])).toEqual([
      '2026-03-04',
      '2026-03-05',
      '2026-03-06',
    ]);
  });

  it('reads the column D/M when any first part exceeds 12', () => {
    expect(dates(['25/12/2026 3:04 PM', '2/3/2026'])).toEqual(['2026-12-25', '2026-03-02']);
  });

  it('reads the column M/D when any second part exceeds 12', () => {
    expect(dates(['12/25/2026', '2/3/2026'])).toEqual(['2026-12-25', '2026-02-03']);
  });

  it('defaults to M/D when nothing in the column says otherwise', () => {
    expect(dates(['2/3/2026 1:05 AM'])).toEqual(['2026-02-03']);
  });

  it('gives null for blanks, junk and impossible dates', () => {
    expect(dates(['', 'soon', '2/30/2026', '13/13/2026'])).toEqual([null, null, null, null]);
  });
});

describe('parseDevopsCsv: refusals', () => {
  const refusal = (text: string): PlanImportError => {
    try {
      parseDevopsCsv(text);
    } catch (e) {
      return e as PlanImportError;
    }
    throw new Error('did not throw');
  };

  it('refuses a file with none of the identifying columns', () => {
    expect(refusal('Name;Age\nA;1\n')).toMatchObject({
      name: 'PlanImportError',
      code: 'not-a-devops-extract',
    });
    expect(refusal('').code).toBe('not-a-devops-extract');
    expect(refusal('<html></html>').code).toBe('not-a-devops-extract');
  });

  it('names the missing required column, never a value', () => {
    const e = refusal('ID;Work Item Type;State\n1;Task;New\n');
    expect(e.code).toBe('missing-column');
    expect(e.detail).toBe('Title');
    expect(refusal('Work Item Type;Title;State\nTask;T;New\n').detail).toBe('ID');
  });
});
