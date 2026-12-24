// server/timelines/export.ts: the CSV a person opens in Excel (BOM, `;`,
// CRLF, dd/mm/yyyy, decimal comma, derived container values, predecessors)
// and its formula-injection guard; the versioned JSON; the ASCII filename.
// Pure: the input is built by hand, no database. Names are invented.

import { describe, expect, it } from 'vitest';
import type { TlBoardExportData } from '../../db/timelines.ts';
import type { TlBoard, TlRow } from '../../src/domain/timelines.ts';
import { boardCsv, boardJson, csvCell, defuse, dmy, exportFilename } from './export.ts';

const BOARD: TlBoard = {
  id: 'board-0001',
  name: 'Harbour Intake',
  functionalContactId: null,
  backendContactId: null,
  frontendContactId: null,
  plannedMdTenths: null,
  budgetGroupId: null,
  dependencyMode: 'flexible',
  workingDays: 31,
  adoFeatureId: null,
  adoAreaPath: null,
  position: 1000,
  rev: 4,
  legacyId: null,
  archivedAt: null,
  deletedAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

function row(over: Partial<TlRow> & Pick<TlRow, 'id' | 'num' | 'level'>): TlRow {
  return {
    boardId: BOARD.id,
    parentId: null,
    position: over.num * 1000,
    name: `Row ${over.num}`,
    color: null,
    ownerId: null,
    coOwnerId: null,
    status: 'not-started',
    statusOverride: null,
    start: null,
    end: null,
    pct: 0,
    effortTenths: null,
    milestone: false,
    tags: [],
    adoId: null,
    adoSnapshot: null,
    legacyId: null,
    updatedRev: 1,
    deletedAt: null,
    ...over,
  };
}

const ROWS: TlRow[] = [
  row({ id: 'group-0001', num: 1, level: 1, name: 'Build', status: 'done' }),
  row({
    id: 'item-00002',
    num: 2,
    level: 2,
    parentId: 'group-0001',
    name: '=HYPERLINK("http://evil.test")',
    ownerId: 'person-aa',
    coOwnerId: 'person-bb',
    status: 'in-progress',
    start: '2026-03-02',
    end: '2026-03-06',
    pct: 40,
    effortTenths: 5,
    tags: ['infra', 'q3'],
    adoId: 4321,
  }),
  row({
    id: 'item-00003',
    num: 3,
    level: 2,
    parentId: 'group-0001',
    name: 'Test; then "ship"',
    status: 'done',
    start: '2026-03-09',
    end: '2026-03-13',
    pct: 100,
    effortTenths: 20,
  }),
];

const DATA: TlBoardExportData = {
  payload: {
    board: BOARD,
    rows: ROWS,
    deps: [
      {
        id: 'dep-00001',
        boardId: BOARD.id,
        predId: 'item-00002',
        succId: 'item-00003',
        type: 'FS',
        lagDays: 2,
        strictness: null,
      },
      {
        id: 'dep-00002',
        boardId: BOARD.id,
        predId: 'group-0001',
        succId: 'item-00003',
        type: 'SS',
        lagDays: 0,
        strictness: null,
      },
    ].map((d) => ({ ...d, type: d.type as 'FS' | 'SS', updatedRev: 1 })),
    baselines: [],
    links: [{ projectId: 'prj-01', position: 0, linkedAt: '2026-12-01T00:00:00.000Z' }],
    rev: 4,
  },
  people: [
    {
      id: 'person-aa',
      name: 'Person A',
      fullName: null,
      areaId: 'area-0001',
      role: null,
      kind: 'member',
      color: null,
      active: true,
    },
    {
      id: 'person-bb',
      name: '-Person B',
      fullName: null,
      areaId: null,
      role: null,
      kind: 'vendor',
      color: null,
      active: true,
    },
  ],
  areas: [{ id: 'area-0001', name: 'Data', position: 0 }],
  settings: { timezone: 'Europe/Rome', adoBaseUrl: null, adoIterationPattern: null },
};

describe('cells', () => {
  it('defuses anything a spreadsheet would run', () => {
    for (const lead of ['=', '+', '-', '@', '\t', '\r']) {
      expect(defuse(`${lead}1+1`)).toBe(`'${lead}1+1`);
    }
    expect(defuse('#12 FS+2')).toBe('#12 FS+2');
    expect(defuse('Plain')).toBe('Plain');
  });

  it('quotes a cell holding the separator, a quote or a line break', () => {
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(7)).toBe('7');
  });

  it('writes dates day first', () => {
    expect(dmy('2026-03-02')).toBe('02/03/2026');
    expect(dmy(null)).toBe('');
  });
});

describe('boardCsv', () => {
  const csv = boardCsv(DATA, '2026-12-18');
  const lines = csv.slice(1).split('\r\n');

  it('starts with a BOM, uses CRLF and ends with one', () => {
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(csv.slice(1).replace(/\r\n/g, '')).not.toMatch(/\n/);
  });

  it('has the agreed header', () => {
    expect(lines[0]).toBe(
      'ID;Level;Name;Owner;Co-owner;Status;Start;End;Duration;% done;Effort MD;Predecessors;Tags;ADO;Sprint;Iteration Path',
    );
  });

  it('derives a container from its leaves, not its stored values', () => {
    // Stored status 'done' is ignored: one leaf in progress, one done.
    expect(lines[1]).toBe('#1;1;Build;;;In progress;02/03/2026;13/03/2026;10;70;2,5;;;;P03.W1W2;');
  });

  it('defuses a formula name and a person name, and lists predecessors by number', () => {
    expect(lines[2]).toBe(
      `#2;2;"'=HYPERLINK(""http://evil.test"")";Person A;'-Person B;In progress;02/03/2026;06/03/2026;5;40;0,5;;"infra; q3";4321;P03.W1W2;`,
    );
    expect(lines[3]).toBe(
      '#3;2;"Test; then ""ship""";;;Completed;09/03/2026;13/03/2026;5;100;2;"#1 SS; #2 FS+2";;;P03.W3W4;',
    );
  });
});

describe('boardCsv sprint columns', () => {
  const PATTERN = 'Programme\\{yyyy}\\{pp}\\{sprint}';
  const withPattern = { ...DATA, settings: { ...DATA.settings, adoIterationPattern: PATTERN } };
  const cells = (csv: string, i: number) => csv.slice(1).split('\r\n')[i]!.split(';').slice(-2);

  it('fills the Iteration Path from the pattern, matching the Sprint column', () => {
    const csv = boardCsv(withPattern, '2026-12-18');
    expect(cells(csv, 1)).toEqual(['P03.W1W2', 'Programme\\2026\\P03\\P03.W1W2']);
    expect(cells(csv, 3)).toEqual(['P03.W3W4', 'Programme\\2026\\P03\\P03.W3W4']);
  });

  it('leaves the Iteration Path blank without a pattern, and both blank on an undated row', () => {
    expect(cells(boardCsv(DATA, '2026-12-18'), 1)).toEqual(['P03.W1W2', '']);
    const undated = {
      ...withPattern,
      payload: {
        ...DATA.payload,
        rows: DATA.payload.rows.map((r) => ({ ...r, start: null, end: null })),
        deps: [],
      },
    };
    expect(cells(boardCsv(undated, '2026-12-18'), 2)).toEqual(['', '']);
  });
});

describe('boardJson', () => {
  it('is versioned and carries the payload with its people and areas', () => {
    const out = boardJson(DATA, '2026-12-18T10:00:00.000Z');
    expect(out).toMatchObject({
      format: 'timelines-board',
      version: 2,
      exportedAt: '2026-12-18T10:00:00.000Z',
      board: { id: BOARD.id },
      links: [{ projectId: 'prj-01' }],
    });
    expect(out.rows).toHaveLength(3);
    expect(out.people.map((p) => p.id)).toEqual(['person-aa', 'person-bb']);
    expect(out.areas).toEqual([{ id: 'area-0001', name: 'Data', position: 0 }]);
  });
});

describe('exportFilename', () => {
  it('folds accents and strips everything a header could choke on', () => {
    expect(exportFilename('Harbour Intake', 'csv', '2026-12-18')).toBe(
      'timelines-Harbour-Intake-2026-12-18.csv',
    );
    expect(exportFilename('Città "nuova"/fase 2;', 'json', '2026-12-18')).toBe(
      'timelines-Citta-nuova-fase-2-2026-12-18.json',
    );
    expect(exportFilename('日本', 'csv', '2026-12-18')).toBe('timelines-board-2026-12-18.csv');
  });
});
