// The export route's WIRING: the module gate, the format check and the two
// files a board leaves as -- Excel-ready CSV (BOM, ';', CRLF, formulas
// defused) and the versioned JSON naming only the people the board uses.
//
// Same seam as app/api/plans/route.test.ts: server/auth/guard.ts is replaced,
// which leaves the real `timelinesGate`, `moduleLevelOf` and handler in the
// path. The database behind it is a real PGlite one; names are invented.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { backfillPageGrants } from '../../../../../../db/pageAccess.ts';
import { NextRequest } from 'next/server';
import type { Access } from '../../../../../../server/auth/access.ts';
import { UNAUTHENTICATED_ERROR } from '../../../../../../server/auth/auth0.ts';
import type { AppUser } from '../../../../../../db/roles.ts';
import { openMemoryDb, type PgDatabase } from '../../../../../../db/pg.ts';

import {
  createBoard,
  applyBoardOps,
  applyWorkspaceOps,
} from '../../../../../../db/timelinesOps.ts';
import type { TlBoardOp, TlRow, TlWorkspaceOp } from '../../../../../../src/domain/timelines.ts';

const access = vi.fn<() => Promise<Access>>();
const store = vi.fn();

vi.mock('../../../../../../server/auth/guard.ts', () => ({
  apiAccess: () => access(),
  openStore: () => store(),
  adminStore: async () => (await store()).db,
}));

import { XLSX_MIME } from '../../../../../../server/timelines/xlsx.ts';
import { readZip } from '../../../../../../server/timelines/zipTestkit.ts';

const { GET } = await import('./route.ts');

const NOW = '2026-12-18T10:00:00.000Z';
const ACTOR = 'auth0|reader';
let opSeq = 0;
const nextOpId = () => `op-route-${String(++opSeq).padStart(6, '0')}`;

async function newBoard(name = 'Harbour Intake'): Promise<string> {
  const out = await createBoard(db, {
    opId: nextOpId(),
    name,
    from: null,
    actor: ACTOR,
    now: NOW,
  });
  if (out.status !== 'ok') throw new Error('board not created');
  return out.board.id;
}

async function apply(boardId: string, ops: TlBoardOp[], actor: string = ACTOR): Promise<void> {
  const rows = await db.query<{ rev: number }>('SELECT rev FROM tl_board WHERE id = $1', [boardId]);
  const out = await applyBoardOps(db, {
    boardId,
    batch: { opId: nextOpId(), baseRev: rows[0]!.rev, ops },
    actor,
    canLinkQuotations: false,
    now: NOW,
  });
  if (out.status !== 'ok' || out.result.rejected.length > 0) {
    throw new Error(`ops not applied: ${JSON.stringify(out)}`);
  }
}

async function applyWs(ops: TlWorkspaceOp[]): Promise<void> {
  const out = await applyWorkspaceOps(db, {
    batch: { opId: nextOpId(), baseRev: 0, ops },
    actor: ACTOR,
    isAdmin: true,
    now: NOW,
  });
  if (out.status !== 'ok' || out.result.rejected.length > 0) {
    throw new Error(`ws ops not applied: ${JSON.stringify(out)}`);
  }
}

const group = (id: string, position = 1000, extra: Partial<TlRow> = {}): TlBoardOp => ({
  kind: 'row.create',
  row: { id, parentId: null, level: 1, position, name: `Group ${id}`, ...extra },
});
const item = (id: string, parentId: string, extra: Partial<TlRow> = {}): TlBoardOp => ({
  kind: 'row.create',
  row: { id, parentId, level: 2, position: 1000, name: `Item ${id}`, ...extra },
});

const call = (boardId = 'board-gate-0001', query = '') =>
  GET(new NextRequest(`https://cockpit.test/api/timelines/boards/${boardId}/export${query}`), {
    params: Promise.resolve({ boardId }),
  });

async function okCall(): Promise<Response> {
  return call(await newBoard());
}

/** People A and B are named by rows; person C is in the workspace but on no row. */
async function boardWithPeople(): Promise<string> {
  await applyWs([
    { kind: 'person.create', person: { id: 'person-aa', name: 'Person A' } },
    { kind: 'person.create', person: { id: 'person-bb', name: 'Person B' } },
    { kind: 'person.create', person: { id: 'person-cc', name: 'Person C' } },
  ]);
  const id = await newBoard();
  await apply(id, [
    group('group-g1', 1000, { name: '=SUM(A1)', ownerId: 'person-aa' }),
    item('item-aaa', 'group-g1', { name: 'Berth survey', coOwnerId: 'person-bb' }),
  ]);
  return id;
}

const ADMIN: AppUser = {
  sub: 'auth0|admin',
  email: 'admin@example.test',
  role: 'admin',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: null,
  lastSeenAt: '2026-01-01T00:00:00.000Z',
  revokedAt: null,
};
const person = (sub: string, role: AppUser['role']): AppUser => ({
  ...ADMIN,
  sub,
  email: `${sub.split('|')[1]}@example.test`,
  role,
});
const READER = person('auth0|reader', 'viewer');
const PENDING_READER = person('auth0|pending-reader', 'pending');
const VIEWER_NONE = person('auth0|viewer-none', 'viewer');
const PENDING_NONE = person('auth0|pending-none', 'pending');

let db: PgDatabase;
beforeAll(async () => {
  db = await openMemoryDb();
  for (const [u, grant] of [
    [READER, true],
    [PENDING_READER, true],
    [VIEWER_NONE, false],
    [PENDING_NONE, false],
  ] as const) {
    await db.query(
      'INSERT INTO app_user (sub, email, role, created_at, updated_at) VALUES ($1, $2, $3, $4, $4)',
      [u.sub, u.email, u.role, '2026-01-01T00:00:00.000Z'],
    );
    if (grant) {
      await db.query(
        `INSERT INTO user_module_permission (sub, module, level, updated_at, updated_by)
         VALUES ($1, 'timelines', 'read', $2, NULL)`,
        [u.sub, '2026-01-01T00:00:00.000Z'],
      );
      // The old Timelines row, mirrored into page grants the way migration 0012 does.
      await backfillPageGrants(db);
    }
  }
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.script(`
    DELETE FROM tl_change; DELETE FROM tl_op; DELETE FROM tl_board;
    DELETE FROM tl_person; DELETE FROM tl_area; DELETE FROM tl_budget_group;
    UPDATE tl_workspace SET rev = 0, timezone = 'Europe/Rome', ado_base_url = NULL, ado_iteration_pattern = NULL;
  `);
  access.mockReset();
  store.mockReset();
  store.mockResolvedValue({ db });
});

describe('the module gate refuses before anything is read', () => {
  const REFUSED: Array<[string, Access, number]> = [
    ['no session', { status: 'anonymous' }, 401],
    ['a wrong-method sign-in', { status: 'wrong-method' }, 403],
    ['a revoked user', { status: 'revoked', user: READER }, 403],
    ['an unreachable store', { status: 'unavailable' }, 503],
  ];
  for (const [who, decision, status] of REFUSED) {
    it(`refuses ${who} with ${status}, store untouched`, async () => {
      access.mockResolvedValue(decision);
      const res = await call();
      expect(res.status).toBe(status);
      expect(await res.json()).toEqual({ error: UNAUTHENTICATED_ERROR });
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      if (status === 503) expect(res.headers.get('Retry-After')).not.toBeNull();
      expect(store).not.toHaveBeenCalled();
    });
  }

  for (const [who, user] of [
    ['a pending user without a grant', PENDING_NONE],
    ['a viewer without a grant', VIEWER_NONE],
  ] as const) {
    it(`refuses ${who} with 403`, async () => {
      access.mockResolvedValue({ status: 'signed-in', user });
      const res = await call();
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: UNAUTHENTICATED_ERROR });
      expect(res.headers.get('Cache-Control')).toBe('no-store');
    });
  }

  it('lets a pending user with a read grant in: module access needs no cockpit role', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: PENDING_READER });
    const res = await okCall();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('GET export', () => {
  beforeEach(() => {
    access.mockResolvedValue({ status: 'signed-in', user: READER });
  });

  it('is an Excel-ready CSV by default, with formulas defused', async () => {
    const id = await boardWithPeople();
    const res = await call(id);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toMatch(/^text\/csv/);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Content-Disposition')).toMatch(
      /^attachment; filename="timelines-Harbour-Intake-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    // Response.text() drops a BOM, so look at the bytes.
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
    expect(text.startsWith('\uFEFF')).toBe(true);
    const lines = text.slice(1).split('\r\n');
    expect(lines.at(-1)).toBe('');
    expect(lines[0]!.startsWith('ID;Level;Name;')).toBe(true);
    expect(lines).toHaveLength(4);
    expect(text).toContain("'=SUM(A1)");
    expect(text).not.toMatch(/(^|;)=SUM\(A1\)/m);
    expect(text).toContain('Berth survey');
  });

  it("ends with Sprint and Iteration Path, filled from the row's start and the workspace pattern", async () => {
    await applyWs([
      {
        kind: 'settings.update',
        fields: { adoIterationPattern: { from: null, to: 'Programme\\{yyyy}\\{pp}\\{sprint}' } },
      },
    ]);
    const id = await newBoard();
    await apply(id, [
      group('group-g1', 1000, { name: 'Year end' }),
      // Starts in ISO week 53 of 2026 and ends in 2027: the sprint it starts in.
      item('item-aaa', 'group-g1', { name: 'Cutover', start: '2026-12-28', end: '2027-01-08' }),
      item('item-bbb', 'group-g1', { name: 'Undated', position: 2000 }),
    ]);
    const text = (await (await call(id)).text()).replace(/^\uFEFF/, '');
    const lines = text.split('\r\n').map((l) => l.split(';'));
    expect(lines[0]!.slice(-2)).toEqual(['Sprint', 'Iteration Path']);
    expect(lines[2]!.slice(-2)).toEqual(['P13.W5', 'Programme\\2026\\P13\\P13.W5']);
    expect(lines[3]!.slice(-2)).toEqual(['', '']);
  });

  it('is the same CSV for format=csv', async () => {
    const id = await boardWithPeople();
    const res = await call(id, '?format=csv');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toMatch(/^text\/csv/);
  });

  it('is the versioned board JSON with only the people the board names', async () => {
    const id = await boardWithPeople();
    // A key contact who owns no row is still named, through the board.
    await applyWs([{ kind: 'person.create', person: { id: 'person-dd', name: 'Person D' } }]);
    await apply(id, [
      { kind: 'board.update', fields: { frontendContactId: { from: null, to: 'person-dd' } } },
    ]);
    const res = await call(id, '?format=json');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toMatch(/^application\/json/);
    expect(res.headers.get('Content-Disposition')).toMatch(
      /^attachment; filename="timelines-Harbour-Intake-\d{4}-\d{2}-\d{2}\.json"$/,
    );
    const body = await res.json();
    expect(body).toMatchObject({ format: 'timelines-board', version: 2 });
    expect(body.exportedAt).toEqual(expect.any(String));
    expect(body.board).toMatchObject({
      id,
      name: 'Harbour Intake',
      functionalContactId: null,
      backendContactId: null,
      frontendContactId: 'person-dd',
    });
    expect(body.board).not.toHaveProperty('leadId');
    expect(body.rows.map((r: TlRow) => r.id).sort()).toEqual(['group-g1', 'item-aaa']);
    expect(body.people.map((p: { id: string }) => p.id).sort()).toEqual([
      'person-aa',
      'person-bb',
      'person-dd',
    ]);
    expect(JSON.stringify(body)).not.toContain('Person C');
  });

  it('is a workbook for format=xlsx: one row per item, one shaded column per week', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: READER });
    const id = await newBoard();
    await apply(id, [
      group('group-g1', 1000),
      item('item-aaa', 'group-g1', {
        name: 'Berth survey',
        start: '2026-12-01',
        end: '2026-12-16',
      }),
      item('item-bbb', 'group-g1', { name: '=HYPERLINK(1)', position: 2000 }),
    ]);
    const res = await call(id, '?format=xlsx');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe(XLSX_MIME);
    expect(res.headers.get('Content-Disposition')).toMatch(/filename="timelines-.*\.xlsx"/);
    const sheet = readZip(Buffer.from(await res.arrayBuffer())).get('xl/worksheets/sheet1.xml')!;
    expect(sheet).toContain('Berth survey');
    expect(sheet).toContain('>2026-11-30<'); // the Monday the bar starts in
    expect(sheet).toContain('>=HYPERLINK(1)<'); // text, never a formula: no <f> element
    expect(sheet).not.toContain('<f>');
    // 2026-12-01 .. 2026-12-16 touches the weeks of Nov 30, Dec 7 and Dec 14: three shaded cells.
    const row = /<row r="3">.*?<\/row>/.exec(sheet)![0];
    expect(row.match(/ s="2"/g)).toHaveLength(3);
  });

  it('is 400 for a format it does not know', async () => {
    const id = await newBoard();
    const res = await call(id, '?format=ods');
    expect(res.status).toBe(400);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: expect.stringContaining('format') });
  });
});

describe('a board that cannot be exported', () => {
  beforeEach(() => {
    access.mockResolvedValue({ status: 'signed-in', user: READER });
  });

  it('is 404 for an id no board has', async () => {
    expect((await call('board-missing-1')).status).toBe(404);
  });

  it('is 404 for a soft-deleted board', async () => {
    const id = await newBoard();
    await apply(id, [{ kind: 'board.delete' }]);
    expect((await call(id)).status).toBe(404);
  });

  it('is 404 for an id not shaped like one, without querying', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: ADMIN });
    expect((await call('x')).status).toBe(404);
    expect(store).not.toHaveBeenCalled();
  });
});
