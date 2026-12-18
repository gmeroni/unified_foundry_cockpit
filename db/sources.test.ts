// db/sources.ts against a real (PGlite) store: the upload validator, the hash,
// the append-only insert and the read. The route's wiring is
// app/api/plans/route.test.ts; this is everything under it.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openMemoryDb, type PgDatabase } from './pg.ts';
import {
  canonicalJson,
  hashPayload,
  HISTORY_LIMIT,
  insertSourceImport,
  parsePlanSourceUpload,
  readPlanSources,
} from './sources.ts';
import type { DevopsExport, PlanExport, PlanSourceUpload } from '../src/domain/plan.ts';

const planPayload = (rev = 1): PlanExport => ({
  kind: 'plan',
  savedAt: '2026-12-01T09:00:00.000Z',
  rev,
  projects: [{ id: 'p1', name: 'Harbour Intake', lead: '', closed: false, tasks: [] }],
});

const devopsPayload = (effort = 5): DevopsExport => ({
  kind: 'devops',
  columns: ['ID', 'Work Item Type', 'State', 'Effort'],
  items: [
    {
      id: '1',
      type: 'User Story',
      title: 'Story',
      effort,
      state: 'Active',
      parent: null,
      tags: ['Harbour Intake'],
      closedDate: null,
      activatedDate: null,
    },
  ],
});

const planUpload = (rev = 1): PlanSourceUpload => ({
  kind: 'plan',
  sourceLabel: 'plans.html',
  payload: planPayload(rev),
});
const devopsUpload = (effort = 5): PlanSourceUpload => ({
  kind: 'devops',
  sourceLabel: 'extract.csv',
  payload: devopsPayload(effort),
});

describe('parsePlanSourceUpload', () => {
  it('accepts both kinds', () => {
    expect(parsePlanSourceUpload(planUpload()).ok).toBe(true);
    expect(parsePlanSourceUpload(devopsUpload()).ok).toBe(true);
  });

  it('stores only the declared fields, and no people, whatever the body carries', () => {
    const task = {
      id: 't1',
      level: 1,
      name: 'Discovery',
      owner: 'Ada Example',
      start: null,
      end: null,
      status: 'done',
      pct: 100,
      leaf: true,
      deps: [],
      email: 'ada@example.test',
    };
    const plan = {
      kind: 'plan',
      sourceLabel: 'plans.html',
      extra: 'dropped',
      payload: {
        ...planPayload(),
        owners: ['ada@example.test'],
        projects: [
          {
            id: 'p1',
            name: 'Harbour Intake',
            lead: 'Ada Example',
            closed: false,
            tasks: [task],
            ado: {},
          },
        ],
      },
    };
    const r = parsePlanSourceUpload(plan);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const text = JSON.stringify(r.upload);
    expect(text).not.toContain('@');
    expect(text).not.toContain('Ada');
    expect(text).not.toContain('dropped');
    expect(Object.keys(r.upload).sort()).toEqual(['kind', 'payload', 'sourceLabel']);

    const devops = devopsUpload();
    const item = {
      ...(devops.payload as DevopsExport).items[0],
      assignedTo: 'Ada Example <ada@example.test>',
    };
    const d = parsePlanSourceUpload({ ...devops, payload: { ...devops.payload, items: [item] } });
    expect(d.ok && JSON.stringify(d.upload)).not.toContain('Ada');
  });

  it('stores no email address in a declared field either: titles, tags, task and plan names', () => {
    const devops = devopsUpload();
    const item = {
      ...(devops.payload as DevopsExport).items[0],
      title: 'Ask Ada <ada@example.test> for the sign-off',
      tags: ['HARBOUR', 'Ada Example <ada@example.test>'],
    };
    const d = parsePlanSourceUpload({ ...devops, payload: { ...devops.payload, items: [item] } });
    expect(d.ok).toBe(true);
    if (!d.ok) return;
    expect(JSON.stringify(d.upload)).not.toContain('@');
    const [stored] = (d.upload.payload as DevopsExport).items;
    expect(stored.title).toBe('Ask Ada for the sign-off');
    expect(stored.tags).toEqual(['HARBOUR']);

    const plan = planUpload();
    const named = {
      ...plan,
      payload: {
        ...(plan.payload as PlanExport),
        projects: [
          {
            id: 'p1',
            name: 'Harbour ada@example.test',
            lead: '',
            closed: false,
            tasks: [
              {
                id: 't1',
                level: 1,
                name: 'Mail ada@example.test',
                owner: '',
                start: null,
                end: null,
                status: 'done',
                pct: 100,
                leaf: true,
                deps: [],
              },
            ],
          },
        ],
      },
    };
    const r = parsePlanSourceUpload(named);
    expect(r.ok && JSON.stringify(r.upload)).not.toContain('@');
  });

  const errorsOf = (body: unknown): readonly string[] => {
    const r = parsePlanSourceUpload(body);
    return r.ok ? [] : r.errors;
  };

  it('refuses what is not an object, a bad kind, an empty or huge label', () => {
    expect(errorsOf(null)).toEqual(['body is not a JSON object']);
    expect(errorsOf([])).toEqual(['body is not a JSON object']);
    expect(errorsOf({ ...planUpload(), kind: 'csv' })[0]).toMatch(/^kind must be/);
    expect(errorsOf({ ...planUpload(), sourceLabel: '  ' })[0]).toMatch(/^sourceLabel/);
    expect(errorsOf({ ...planUpload(), sourceLabel: 'x'.repeat(201) })[0]).toMatch(/^sourceLabel/);
  });

  it('refuses a payload whose kind differs from the upload kind', () => {
    expect(errorsOf({ ...planUpload(), payload: devopsPayload() })).toEqual([
      'payload.kind must equal kind',
    ]);
  });

  it('names the path of a bad plan task, and never the value', () => {
    const p = planPayload();
    p.projects[0]!.tasks.push({
      id: 't',
      level: 9 as unknown as 1,
      name: 'n',
      owner: '',
      start: '2026-02-30',
      end: null,
      status: 'SECRET' as unknown as 'done',
      pct: 140,
      leaf: true,
      deps: [],
    });
    const errors = errorsOf({ kind: 'plan', sourceLabel: 'f', payload: p });
    expect(errors).toEqual(
      expect.arrayContaining([
        'payload.projects[0].tasks[0].level must be 1, 2 or 3',
        'payload.projects[0].tasks[0].start must be null or a date YYYY-MM-DD',
        'payload.projects[0].tasks[0].status is not a known status',
        'payload.projects[0].tasks[0].pct must be a number in [0, 100]',
      ]),
    );
    expect(errors.join('\n')).not.toContain('SECRET');
  });

  it('refuses an unlinkable plan id and a non-finite effort', () => {
    const p = planPayload();
    p.projects[0]!.id = ' p1';
    expect(errorsOf({ kind: 'plan', sourceLabel: 'f', payload: p })[0]).toMatch(
      /^payload\.projects\[0\]\.id/,
    );
    const d = devopsPayload(Infinity);
    expect(errorsOf({ kind: 'devops', sourceLabel: 'f', payload: d })).toEqual([
      'payload.items[0].effort must be null or a finite number',
    ]);
  });

  it('caps the messages it returns', () => {
    const d = devopsPayload();
    d.items = Array.from({ length: 50 }, () => ({ ...d.items[0]!, state: 1 as unknown as string }));
    expect(errorsOf({ kind: 'devops', sourceLabel: 'f', payload: d })).toHaveLength(20);
  });
});

describe('hashPayload', () => {
  it('ignores key order at every depth but keeps array order', () => {
    expect(canonicalJson({ b: 1, a: { d: 1, c: [2, 1] } })).toBe('{"a":{"c":[2,1],"d":1},"b":1}');
    const a = planPayload();
    const b = JSON.parse(JSON.stringify(a)) as PlanExport;
    expect(hashPayload(a)).toBe(hashPayload({ ...b, projects: b.projects }));
    expect(hashPayload(planPayload(1))).not.toBe(hashPayload(planPayload(2)));
    expect(hashPayload(planPayload())).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('insertSourceImport and readPlanSources', () => {
  let db: PgDatabase;
  beforeAll(async () => {
    db = await openMemoryDb();
  });
  afterAll(async () => {
    await db.close();
  });
  beforeEach(async () => {
    await db.query('DELETE FROM source_import');
  });

  const at = (n: number): string => new Date(Date.UTC(2026, 11, 1, 0, n)).toISOString();

  it('stores the import with the app-written timestamp, byte for byte', async () => {
    const r = await insertSourceImport(db, planUpload(), {
      importedBy: 'auth0|u',
      importedAt: '2026-12-17T10:00:00.123Z',
      id: 'i1',
    });
    expect(r).toMatchObject({ duplicate: false, import: { id: 'i1', importedBy: 'auth0|u' } });
    const rows = await db.query<{ imported_at: string }>('SELECT imported_at FROM source_import');
    expect(rows[0]!.imported_at).toBe('2026-12-17T10:00:00.123Z');
  });

  it('reports a duplicate payload instead of storing a second row, whatever the file is called', async () => {
    await insertSourceImport(db, planUpload(), { importedBy: null });
    const again = await insertSourceImport(
      db,
      { ...planUpload(), sourceLabel: 'other.html' },
      { importedBy: 'x' },
    );
    expect(again).toEqual({ duplicate: true });
    expect(await db.query('SELECT 1 FROM source_import')).toHaveLength(1);
  });

  it('moves a duplicate to the front: the same content re-imported is the latest again', async () => {
    await insertSourceImport(db, planUpload(1), {
      importedBy: null,
      importedAt: '2026-12-01T09:00:00.000Z',
    });
    await insertSourceImport(db, planUpload(2), {
      importedBy: null,
      importedAt: '2026-12-08T09:00:00.000Z',
    });
    await insertSourceImport(
      db,
      { ...planUpload(1), sourceLabel: 'again.html' },
      { importedBy: 'x', importedAt: '2026-12-15T09:00:00.000Z' },
    );
    const sources = await readPlanSources(db);
    expect(sources.plan?.payload.rev).toBe(1);
    expect(sources.plan?.importedAt).toBe('2026-12-15T09:00:00.000Z');
    expect(sources.plan?.sourceLabel).toBe('again.html');
    expect(sources.history.plan).toHaveLength(2);
    // Never backwards: an older timestamp leaves the row where it is.
    await insertSourceImport(db, planUpload(1), {
      importedBy: null,
      importedAt: '2026-11-01T09:00:00.000Z',
    });
    expect((await readPlanSources(db)).plan?.importedAt).toBe('2026-12-15T09:00:00.000Z');
  });

  it('reads an empty store as nulls and empty histories', async () => {
    expect(await readPlanSources(db)).toEqual({
      plan: null,
      devops: null,
      history: { plan: [], devops: [] },
    });
  });

  it('returns the latest of each kind, round-tripping the payload', async () => {
    await insertSourceImport(db, planUpload(1), {
      importedBy: null,
      importedAt: at(1),
      id: 'p-old',
    });
    await insertSourceImport(db, planUpload(2), {
      importedBy: null,
      importedAt: at(2),
      id: 'p-new',
    });
    await insertSourceImport(db, devopsUpload(), { importedBy: null, importedAt: at(3), id: 'd1' });
    const s = await readPlanSources(db);
    expect(s.plan?.id).toBe('p-new');
    expect(s.plan?.payload).toEqual(planPayload(2));
    expect(s.devops?.id).toBe('d1');
    expect(s.devops?.payload).toEqual(devopsPayload());
    expect(s.history.plan.map((i) => i.id)).toEqual(['p-new', 'p-old']);
    expect(s.history.devops.map((i) => i.id)).toEqual(['d1']);
  });

  it(`keeps ${HISTORY_LIMIT} of each kind, newest first, and drops the oldest`, async () => {
    for (let i = 0; i < HISTORY_LIMIT + 4; i++) {
      await insertSourceImport(db, planUpload(i), {
        importedBy: null,
        importedAt: at(i),
        id: `p${i}`,
      });
    }
    const { history } = await readPlanSources(db);
    expect(history.plan).toHaveLength(HISTORY_LIMIT);
    expect(history.plan[0]!.id).toBe(`p${HISTORY_LIMIT + 3}`);
    expect(history.plan.at(-1)!.id).toBe('p4');
    expect(history.devops).toEqual([]);
  });
});
