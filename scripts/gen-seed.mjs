// The seed pipeline: db/seed.sql -> src/state/seed.generated.json
//
//   npm run gen:seed            regenerate the browser fixture from db/seed.sql
//   npm run gen:seed -- --check fail if the committed fixture is stale (CI)
//   npm run gen:seed -- --from-legacy-ts
//                               ONE-TIME authoring aid: read the old literal
//                               tables in src/state/seed.ts and emit db/seed.sql.
//                               Kept so the conversion is reproducible, not magic.
//
// Why two artefacts for one dataset: db/seed.sql is the source of record (it goes
// straight into a new database, alongside the same schema the live store uses),
// but the browser cannot execute SQL, so the fixture it imports is generated from
// that SQL rather than hand-maintained beside it. db/seed.test.ts fails if they
// ever disagree. Before this, seed.ts was a SECOND complete dataset -- and the
// only one committed, so a fresh clone reasonably concluded it was the data.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEED_SQL = path.join(ROOT, 'db', 'seed.sql');
const FIXTURE = path.join(ROOT, 'src', 'state', 'seed.generated.json');

const { openMemoryDb } = await import(pathToFileURL(path.join(ROOT, 'db', 'pg.ts')).href);
const { assembleSnapshot, writeSnapshot } = await import(
  pathToFileURL(path.join(ROOT, 'db', 'snapshot.ts')).href
);

// ---------------------------------------------------------------------------
// One-time: src/state/seed.ts -> db/seed.sql
// ---------------------------------------------------------------------------

const sqlString = (v) =>
  v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`;
const sqlNumber = (v) => (v === null || v === undefined ? 'NULL' : String(v));

/** One SQL literal for whatever the driver handed back. Booleans are booleans now. */
function sqlLiteral(value) {
  if (typeof value === 'number') return sqlNumber(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return sqlString(value);
}

/** Stable, readable ids replacing the nanoids seedState() used to mint per call. */
function slugIds(state) {
  const pad = (n) => String(n + 1).padStart(2, '0');
  const remap = new Map();
  state.skillProfiles.forEach((s, i) => remap.set(s.id, `sk-${pad(i)}`));
  state.resources.forEach((r, i) => remap.set(r.id, `res-${pad(i)}`));
  state.projects.forEach((p, i) => remap.set(p.id, `prj-${pad(i)}`));
  state.estimateRows.forEach((r, i) => remap.set(r.id, `row-${pad(i)}`));
  const id = (old) => remap.get(old) ?? old;
  return {
    ...state,
    skillProfiles: state.skillProfiles.map((s) => ({ ...s, id: id(s.id) })),
    resources: state.resources.map((r) => ({
      ...r,
      id: id(r.id),
      skillProfileId: id(r.skillProfileId),
    })),
    allocations: state.allocations.map((a) => ({ ...a, resourceId: id(a.resourceId) })),
    resourceQuarters: state.resourceQuarters.map((m) => ({ ...m, resourceId: id(m.resourceId) })),
    projects: state.projects.map((p) => ({ ...p, id: id(p.id) })),
    estimateRows: state.estimateRows.map((r) => ({
      ...r,
      id: id(r.id),
      projectId: id(r.projectId),
      skillProfileId: id(r.skillProfileId),
    })),
    estimates: state.estimates.map((e) => ({ ...e, rowId: id(e.rowId) })),
  };
}

/**
 * Dump every row of the populated in-memory database as INSERT statements.
 *
 * Every SELECT is ordered explicitly. SQLite handed rows back in rowid order,
 * which happened to be insert order; Postgres promises nothing without an
 * ORDER BY, and this file's row order is the seed's array order -- exactly the
 * thing db/snapshot.ts's header says not to let drift.
 */
async function dumpInserts(db) {
  const tables = (
    await db.query(
      `SELECT table_name AS name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
          AND table_name NOT IN ('schema_migrations', 'funding_source')
        ORDER BY table_name`,
    )
  ).map((r) => r.name);

  const columnsByTable = new Map();
  for (const c of await db.query(
    `SELECT table_name, column_name, ordinal_position FROM information_schema.columns
      WHERE table_schema = 'public' ORDER BY table_name, ordinal_position`,
  )) {
    if (!columnsByTable.has(c.table_name)) columnsByTable.set(c.table_name, []);
    columnsByTable.get(c.table_name).push(c.column_name);
  }

  /** `seq` is the array position; the two per-project children are grouped first. */
  const orderBy = (table) => {
    const columns = columnsByTable.get(table) ?? [];
    const keys = ['project_id', 'seq'].filter((k) => columns.includes(k));
    if (keys.length > 0) return ` ORDER BY ${keys.join(', ')}`;
    return columns.includes('id') ? ' ORDER BY id' : '';
  };

  // Insert order must satisfy the foreign keys.
  const ORDER = [
    'meta',
    'rate_config',
    'period_month',
    'estimate_month',
    'skill_profile',
    'resource',
    'allocation',
    'resource_quarter',
    'sow',
    'project',
    'project_estimate_month',
    'project_wo',
    'estimate_row',
    'estimate',
    'business_day_override',
  ].filter((t) => tables.includes(t));

  const out = [];
  for (const table of ORDER) {
    const rows = await db.query(`SELECT * FROM ${table}${orderBy(table)}`);
    if (rows.length === 0) continue;
    const columns = columnsByTable.get(table);
    out.push(`-- ${table} (${rows.length})`);
    out.push(`INSERT INTO ${table} (${columns.join(', ')}) VALUES`);
    out.push(
      rows
        .map((row) => '  (' + columns.map((c) => sqlLiteral(row[c])).join(', ') + ')')
        .join(',\n') + ';',
    );
    out.push('');
  }
  return out.join('\n');
}

async function fromLegacyTs() {
  const { createServer } = await import('vite');
  const { resolveAlias } = await import('../alias.config.mjs');
  const server = await createServer({
    root: ROOT,
    configFile: false,
    resolve: resolveAlias,
    server: { middlewareMode: true },
    logLevel: 'error',
  });
  let state;
  try {
    ({ seedState: state } = await server.ssrLoadModule('/src/state/seed.ts'));
    state = state();
  } finally {
    await server.close();
  }

  // The fixture is a fixed dataset, so its timestamps are fixed too. Project
  // createdAt values stay exactly as the literal tables computed them -- they
  // decide which flex rates apply (domain/rates.ts) and must not move.
  const frozen = slugIds({
    ...state,
    schemaVersion: 9,
    meta: { ...state.meta, createdAt: SEED_EPOCH, updatedAt: SEED_EPOCH },
  });

  const db = await openMemoryDb();
  await db.transact((tx) => writeSnapshot(tx, frozen, 0, { monitor: 'replace' }));
  const header = [
    '-- THE SEED DATASET: the demo data a fresh database starts from.',
    '--',
    '-- Loaded by db/store.ts into a new Postgres store, and by scripts/gen-seed.mjs',
    '-- to regenerate src/state/seed.generated.json (which is what the browser reads',
    '-- when there is no server, and what resetToSeed() restores). ONE dataset, two',
    '-- readers -- db/seed.test.ts fails if the fixture drifts from this file.',
    '--',
    '-- Ids are stable slugs, not nanoids: the same seed must produce the same store',
    '-- every time. Project created_at values are load-bearing (they select the flex',
    '-- rate tier -- see src/domain/rates.ts), so do not "tidy" them.',
    '--',
    '-- Generated once from the literal tables that used to live in src/state/seed.ts',
    '-- (`npm run gen:seed -- --from-legacy-ts`); hand-edit from here on.',
    '',
  ].join('\n');
  writeFileSync(SEED_SQL, `${header}\n${await dumpInserts(db)}`, 'utf8');
  await db.close();
  console.log(`wrote ${path.relative(ROOT, SEED_SQL)}`);
}

/** Fixed instant for the seed's own metadata. Not a project date. */
const SEED_EPOCH = '2026-07-07T00:00:00.000Z';

// ---------------------------------------------------------------------------
// db/seed.sql -> src/state/seed.generated.json
// ---------------------------------------------------------------------------

async function buildFixture() {
  const db = await openMemoryDb();
  await db.script(readFileSync(SEED_SQL, 'utf8'));
  const { data } = await assembleSnapshot(db);
  await db.close();
  return `${JSON.stringify(data, null, 2)}\n`;
}

if (process.argv.includes('--from-legacy-ts')) {
  await fromLegacyTs();
}

const text = await buildFixture();
let current = null;
try {
  current = readFileSync(FIXTURE, 'utf8');
} catch {
  /* first run */
}

if (current === text) {
  console.log('seed fixture is up to date');
} else if (process.argv.includes('--check')) {
  console.error('src/state/seed.generated.json is stale -- run `npm run gen:seed` and commit it');
  process.exit(1);
} else {
  writeFileSync(FIXTURE, text, 'utf8');
  console.log(`wrote ${path.relative(ROOT, FIXTURE)}`);
}
