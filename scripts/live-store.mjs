// Shared machinery for the two scripts that touch the REAL dataset:
// scripts/push-live-data.mjs (copy it into Postgres) and
// scripts/check-live-fidelity.mjs (prove the copy is exact).
//
// Neither is part of `npm test` and neither runs in CI: both need
// `data/cockpit.db`, which is gitignored because it holds 23 client projects
// with € contract values and 15 real people's names.
//
// PRIVACY IS A RULE HERE, NOT AN INTENTION. Nothing in this module prints a cell
// value except a `double precision` one, and then only the two numbers of an
// actual mismatch. Names, descriptions and Work Order labels are reported as
// `<differs>` and never echoed. Table names, column names and row counts are
// schema, not data, and are safe to print.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const LIVE_SQLITE_FILE = path.join(ROOT, 'data', 'cockpit.db');
export const ROWCOUNT_BASELINE = path.join(ROOT, 'data', 'rowcount-baseline.txt');

const dbModule = (name) => import(pathToFileURL(path.join(ROOT, 'db', `${name}.ts`)).href);

/** db/ modules, loaded lazily so `--help` needs neither driver. */
export async function loadDb() {
  const [pg, snapshot, sqliteSource] = await Promise.all([
    dbModule('pg'),
    dbModule('snapshot'),
    dbModule('sqliteSource'),
  ]);
  return { ...pg, ...snapshot, ...sqliteSource };
}

/**
 * TABLES THE COMPARISON SKIPS, each with the reason, because the source does not
 * own their contents.
 *
 * THE TEST THIS LIST HAS TO PASS is "would a difference here mean the copy is
 * wrong?". For every other table the answer is yes: data/cockpit.db holds the
 * rows, `writeSnapshot` writes them, and a cell that moved is a cell that moved.
 * For these the answer is no, and comparing them would report a difference
 * on every run -- which teaches the reader to ignore the output, and an ignored
 * check on THIS path is a wrong push of the real client dataset.
 *
 * OWNERSHIP, NOT CONVENIENCE, is the criterion, and `funding_source` is the case
 * that proves it: it is reference data owned by migration 0001, exactly like
 * `app_user`, and it IS compared -- because both stores hold the same rows and a
 * difference between them would be real. "Owned by the migrations" is not the
 * reason. "The source has no such table, or a different one by definition" is.
 *
 * ADDING A NAME HERE IS NARROWING THE FIDELITY CHECK. `readLayout` below reads
 * the catalogue precisely so a schema change cannot do that silently, and this
 * set is the one hole in it -- so scripts/live-store.test.mjs holds the hole
 * open no wider than this: every name must exist in the catalogue, must carry a
 * reason, and must NOT be in db/snapshot.ts's `CLEAR_ORDER`. A table the push
 * WRITES can never be silenced here, whatever it fails with.
 */
export const NOT_COMPARED = {
  schema_migrations: 'bookkeeping the migration runner writes; its timestamps differ by definition',
  // Added when Phase 6's migration 0003 put it in Postgres and `npm run push:live`
  // stopped working: `readAllRows` demanded `SELECT * FROM app_user` of the
  // SQLite source, which has never had the table, and the push died at the READ.
  //
  // NOT FIXED AT THE OTHER END, and the difference from `resource_quarter` --
  // which db/sqliteSource.ts DOES synthesise rather than exclude -- is the whole
  // argument. `resource_quarter` is snapshot content: it is in `CLEAR_ORDER`, the
  // push writes it, and the copy is wrong if it differs, so the source has to
  // grow it. `app_user` is not written by the push at all; the `CLEAR_ORDER`
  // header in db/snapshot.ts has why, and it is that this app autosaves, so a
  // role table in the write path empties every permission every few seconds.
  //
  // Synthesising an empty one would therefore make the source claim 0 rows for a
  // table the push never touches -- and the post-write verification in
  // scripts/push-live-data.mjs would compare that 0 against the live users in the
  // TARGET and report PUSHED, BUT THE VERIFICATION FAILED on every real push,
  // after committing. A `pglite:` dry run would not catch it: migration 0003
  // inserts no rows, so both sides are empty there and only the one target that
  // matters would break.
  app_user: 'owned by migration 0003; not in the source and not written by the push',
  // The same argument, word for word: `source_import` (migration 0008) is not in
  // `CLEAR_ORDER`, the push never writes it, and a synthesised empty one would be
  // compared against the TARGET's real imports and fail the verification after
  // committing. `plan_link` and `devops_tag_rule`, which ARE snapshot content, are grown on the source
  // instead (db/sqliteSource.ts).
  source_import:
    'owned by migration 0008; imported files are not in the source and not written by the push',
};

/**
 * A deterministic ORDER BY for a whole-table read.
 *
 * `seq` is the AppState array position, which is the order that has to survive
 * (db/snapshot.ts's header explains why a re-ordered array can move a euro).
 * Without an explicit order Postgres promises nothing, and the two sides of the
 * comparison would be comparing heap order against rowid order.
 */
function orderBy(columns) {
  const keys = ['project_id', 'seq'].filter((k) => columns.includes(k));
  if (keys.length > 0) return ` ORDER BY ${keys.join(', ')}`;
  if (columns.includes('id')) return ' ORDER BY id';
  if (columns.includes('code')) return ' ORDER BY code';
  if (columns.includes('month_key')) return ' ORDER BY month_key';
  return '';
}

/**
 * The shape of the Postgres store: which tables exist, which columns each has,
 * and which of those columns are 8-byte doubles. Read from the catalogue rather
 * than hardcoded, so a schema change cannot leave the check silently narrower
 * than the schema.
 */
export async function readLayout(pgDb) {
  const rows = await pgDb.query(
    `SELECT table_name, column_name, data_type FROM information_schema.columns
      WHERE table_schema = 'public' ORDER BY table_name, ordinal_position`,
  );
  const tables = new Map();
  for (const r of rows) {
    if (Object.hasOwn(NOT_COMPARED, r.table_name)) continue;
    if (!tables.has(r.table_name)) tables.set(r.table_name, { columns: [], floats: new Set() });
    const table = tables.get(r.table_name);
    table.columns.push(r.column_name);
    if (r.data_type === 'double precision') table.floats.add(r.column_name);
  }
  for (const table of tables.values()) table.order = orderBy(table.columns);
  return tables;
}

/** Every compared table's rows, in a deterministic order, from either store. */
export async function readAllRows(queryable, layout) {
  const names = [...layout.keys()];
  const results = await queryable.batch(
    names.map((t) => `SELECT * FROM ${t}${layout.get(t).order}`),
  );
  return new Map(names.map((t, i) => [t, results[i]]));
}

/**
 * How far apart two doubles are, as a ratio, so a mismatch can be DIAGNOSED
 * without being PRINTED.
 *
 * Every float column here is a euro figure, an FTE or a percentage, and half of
 * them are client contract values -- so the numbers themselves do not belong on
 * stdout even in a failure. The ratio answers the only question this check
 * actually asks: is this a rounding error that crept in (~1e-16, one ulp) or a
 * different value altogether?
 */
function relativeGap(x, y) {
  if (typeof x !== 'number' || typeof y !== 'number') return 'one side is not a number';
  if (Number.isNaN(x) !== Number.isNaN(y)) return 'one side is NaN';
  const scale = Math.max(Math.abs(x), Math.abs(y));
  if (scale === 0 || !Number.isFinite(scale)) return 'differs at or around zero/infinity';
  return `relative ${(Math.abs(x - y) / scale).toExponential(1)}`;
}

/**
 * Compare two whole-store row dumps.
 *
 * Floats are compared with `Object.is`, not a tolerance: the point of the port
 * was that `double precision` keeps all 53 bits, and "close enough" is exactly
 * the answer a 4-byte `real` column would have given. Returns a list of
 * differences, empty when the stores are identical.
 */
export function compareRows(before, after, layout) {
  const problems = [];
  for (const [table, { columns, floats }] of layout) {
    const a = before.get(table) ?? [];
    const b = after.get(table) ?? [];
    if (a.length !== b.length) {
      problems.push(`${table}: ${a.length} rows before, ${b.length} after`);
      continue;
    }
    for (let i = 0; i < a.length; i += 1) {
      for (const column of columns) {
        const x = a[i][column];
        const y = b[i][column];
        if (floats.has(column)) {
          if (!Object.is(x, y)) {
            problems.push(`${table}[${i}].${column}: <differs, ${relativeGap(x, y)}>`);
          }
        } else if (x !== y) {
          // Not echoed: this is where the client names and descriptions live.
          problems.push(`${table}[${i}].${column}: <differs>`);
        }
      }
    }
  }
  return problems;
}

/** Every numeric leaf of a snapshot, in a stable traversal order. */
export function numericLeaves(value, out = []) {
  if (typeof value === 'number') out.push(value);
  else if (Array.isArray(value)) for (const v of value) numericLeaves(v, out);
  else if (value && typeof value === 'object')
    for (const key of Object.keys(value).sort()) numericLeaves(value[key], out);
  return out;
}

/**
 * The AppState-level check, which the row-level one cannot make: that the ARRAYS
 * come back in the same order and every number is bit-identical. `JSON.stringify`
 * is order-sensitive, which is the property being tested.
 */
export function compareSnapshots(before, after) {
  const problems = [];
  const a = numericLeaves(before);
  const b = numericLeaves(after);
  if (a.length !== b.length) {
    problems.push(`numeric leaves: ${a.length} before, ${b.length} after`);
  } else {
    const drifted = a.filter((n, i) => !Object.is(n, b[i])).length;
    if (drifted > 0) problems.push(`${drifted} of ${a.length} numbers changed value`);
  }
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    problems.push('the snapshots are not identical (shape, key order or array order moved)');
  }
  return problems;
}

/**
 * `data/rowcount-baseline.txt`, as Phase 0 recorded it: one `<count> <table>`
 * per line, then a total, then a one-line `meta:` JSON. Parsed rather than
 * eyeballed so a drifting store is an exit code and not a squint.
 */
export function readRowcountBaseline() {
  if (!existsSync(ROWCOUNT_BASELINE)) return null;
  const text = readFileSync(ROWCOUNT_BASELINE, 'utf8');
  const counts = new Map();
  let total = null;
  let meta = null;
  for (const line of text.split('\n')) {
    const row = /^\s*(\d+)\s+([a-z_]+)\s*$/.exec(line);
    if (row) {
      counts.set(row[2], Number(row[1]));
      continue;
    }
    const sum = /^\s*(\d+)\s*=\s*TOTAL/.exec(line);
    if (sum) {
      total = Number(sum[1]);
      continue;
    }
    const metaLine = /^meta:\s*(\{.*\})\s*$/.exec(line);
    if (metaLine) meta = JSON.parse(metaLine[1]);
  }
  return { counts, total, meta };
}

/**
 * How the source differs from `data/rowcount-baseline.txt`. Empty when it does not.
 *
 * The reason both scripts need this, and the reason it lives here rather than in
 * either of them: a round-trip check compares what was written against what was
 * READ, so it cannot tell a good copy of the right data from a good copy of the
 * WRONG data. Only the baseline can. data/cockpit.db is a WAL database whose
 * -wal file is larger than its main file, so "did the read see everything" is a
 * real question rather than a formality.
 *
 * `migrationCount` is optional: the push path does not read `schema_migrations`,
 * so it is excluded from both the per-table and the total comparison there.
 */
export function describeBaselineDrift(rows, snapshot, migrationCount) {
  const baseline = readRowcountBaseline();
  if (!baseline) return ['data/rowcount-baseline.txt is absent -- source counts unverified'];

  const problems = [];
  let counted = 0;
  for (const [table, expected] of baseline.counts) {
    if (table === 'schema_migrations') {
      if (migrationCount === undefined) continue;
      counted += migrationCount;
      if (migrationCount !== expected) {
        problems.push(`${table} has ${migrationCount} rows, baseline says ${expected}`);
      }
      continue;
    }
    const actual = rows.get(table)?.length;
    if (actual === undefined) {
      problems.push(`table ${table} is missing from the source`);
      continue;
    }
    counted += actual;
    if (actual !== expected) {
      problems.push(`${table} has ${actual} rows, baseline says ${expected}`);
    }
  }

  const expectedTotal =
    migrationCount === undefined
      ? (baseline.total ?? 0) - (baseline.counts.get('schema_migrations') ?? 0)
      : baseline.total;
  if (baseline.total !== null && counted !== expectedTotal) {
    problems.push(`${counted} rows in total, baseline implies ${expectedTotal}`);
  }
  if (baseline.meta) {
    if (baseline.meta.revision !== snapshot.revision) {
      problems.push(`revision ${snapshot.revision}, baseline says ${baseline.meta.revision}`);
    }
    if (baseline.meta.schema_version !== snapshot.data.schemaVersion) {
      problems.push(
        `schema v${snapshot.data.schemaVersion}, baseline says v${baseline.meta.schema_version}`,
      );
    }
  }
  return problems;
}

/** An anonymised description of a store: table names and row counts only. */
export function summarise(rows) {
  const lines = [];
  let total = 0;
  for (const table of [...rows.keys()].toSorted()) {
    const n = rows.get(table).length;
    total += n;
    lines.push(`  ${String(n).padStart(6)} ${table}`);
  }
  return { lines, total };
}

/**
 * The footer both scripts print under their row counts: one line per skipped
 * table, with its reason.
 *
 * RENDERED FROM THE LIST rather than written out at each call site, because it
 * was written out -- "(schema_migrations is bookkeeping, not pushed)" -- and
 * then `app_user` joined the list and both scripts went on naming one exclusion
 * while skipping two. A reader counting the printed tables against the schema
 * would have come up one short and had no way to tell which.
 *
 * `counts` supplies a row count for any excluded table the caller actually read
 * (`check:fidelity` reads `schema_migrations`); the rest print without one,
 * which is the honest rendering of a table the source does not have.
 */
export function describeNotCompared(counts = new Map()) {
  return Object.keys(NOT_COMPARED)
    .sort()
    .map((table) => {
      const n = counts.has(table) ? String(counts.get(table)).padStart(6) : ' '.repeat(6);
      return `  ${n} ${table} — ${NOT_COMPARED[table]}`;
    });
}

/** A connection string with the credentials removed, for printing. */
export function redactUrl(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.hostname}${parsed.pathname}`;
  } catch {
    return '<unparseable connection string>';
  }
}

export function requireLiveFile(file = LIVE_SQLITE_FILE) {
  if (existsSync(file)) return file;
  console.error(
    `no store at ${path.relative(ROOT, file)}.\n` +
      `It is gitignored on purpose, and only exists on a machine that ran the ` +
      `pre-Postgres app. Pass --from <file> to point at a copy.`,
  );
  process.exit(1);
}

/** `--flag value` / `--flag=value` / `--flag`. No dependency, no cleverness. */
export function parseArgs(argv) {
  const flags = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq !== -1) {
      flags.set(arg.slice(2, eq), arg.slice(eq + 1));
      continue;
    }
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags.set(arg.slice(2), next);
      i += 1;
    } else {
      flags.set(arg.slice(2), true);
    }
  }
  return flags;
}
