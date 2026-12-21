#!/usr/bin/env node
// check-live-fidelity — does the LIVE dataset survive SQLite -> Postgres intact?
//
//   npm run check:fidelity
//   npm run check:fidelity -- --from ./some-copy.db
//
// `npm run oracle:live` proves the ENGINE is unchanged, but it reads
// data/cockpit-state.json -- a frozen pre-SQLite snapshot -- so it says nothing
// about whether the live STORE round-trips. This does: it reads every row out of
// data/cockpit.db, writes the assembled snapshot into a throwaway in-memory
// Postgres through the real write path, reads every row back, and compares.
//
// WHAT COUNTS AS EQUAL. Row counts per table, and then every cell. Float columns
// are compared with Object.is -- bit equality, not a tolerance. A tolerance is
// precisely the answer a 4-byte `real` column would have given, and `real` is the
// single mistake this whole port had to avoid.
//
// Nothing is written to disk and nothing leaves the machine: the target is an
// in-memory database that is discarded when the process exits.
//
// NOT part of `npm test` and NOT run in CI -- both would need data/cockpit.db,
// which is gitignored because it holds real client data. See the privacy note in
// scripts/live-store.mjs for what this is allowed to print.

import {
  compareRows,
  compareSnapshots,
  describeBaselineDrift,
  describeNotCompared,
  loadDb,
  parseArgs,
  readAllRows,
  readLayout,
  requireLiveFile,
  summarise,
  LIVE_SQLITE_FILE,
  ROOT,
} from './live-store.mjs';
import path from 'node:path';

const flags = parseArgs(process.argv.slice(2));
const sourceFile = requireLiveFile(
  typeof flags.get('from') === 'string' ? path.resolve(flags.get('from')) : LIVE_SQLITE_FILE,
);

const { openMemoryDb, openSqliteSource, assembleSnapshot, writeSnapshot } = await loadDb();

const problems = [];
const note = (line) => console.log(line);

const source = openSqliteSource(sourceFile);
const target = await openMemoryDb();

try {
  const layout = await readLayout(target);

  // ---------------------------------------------------------------------
  // 1. the source, as rows and as a snapshot
  // ---------------------------------------------------------------------
  const before = await readAllRows(source, layout);
  const sourceSnapshot = await assembleSnapshot(source);
  const migrationRows = await source.query('SELECT * FROM schema_migrations');

  const { lines, total } = summarise(before);
  note(`source   ${path.relative(ROOT, sourceFile)}`);
  note(`revision ${sourceSnapshot.revision}   schema v${sourceSnapshot.data.schemaVersion}`);
  note('');
  note('ROWS PER TABLE (compared)');
  for (const line of lines) note(line);
  note(`  ${String(total).padStart(6)} = subtotal`);
  note('');
  note('NOT COMPARED');
  // `schema_migrations` is the one excluded table this script actually reads, so
  // it is the one that prints with a count -- and the count still lands in the
  // TOTAL below, because those rows ARE in the source.
  for (const line of describeNotCompared(new Map([['schema_migrations', migrationRows.length]]))) {
    note(line);
  }
  note('');
  note(`  ${String(total + migrationRows.length).padStart(6)} = TOTAL rows in the source`);

  // ---------------------------------------------------------------------
  // 2. against the Phase-0 baseline, so a MOVED source is caught too
  // ---------------------------------------------------------------------
  const drift = describeBaselineDrift(before, sourceSnapshot, migrationRows.length);
  problems.push(...drift.map((line) => `baseline: ${line}`));
  note('');
  note(
    drift.length === 0
      ? 'BASELINE  source matches data/rowcount-baseline.txt exactly'
      : 'BASELINE  source has MOVED since the baseline was taken (see below)',
  );

  // ---------------------------------------------------------------------
  // 3. the round trip
  // ---------------------------------------------------------------------
  await target.transact((tx) =>
    writeSnapshot(tx, sourceSnapshot.data, sourceSnapshot.revision, {
      monitor: 'replace',
    }),
  );
  const after = await readAllRows(target, layout);
  const targetSnapshot = await assembleSnapshot(target);

  problems.push(...compareRows(before, after, layout));
  problems.push(...compareSnapshots(sourceSnapshot.data, targetSnapshot.data));
  if (targetSnapshot.revision !== sourceSnapshot.revision) {
    problems.push(`revision: ${sourceSnapshot.revision} in, ${targetSnapshot.revision} out`);
  }

  const floats = [...layout.values()].reduce((n, t) => n + t.floats.size, 0);
  note('');
  note(
    `ROUND TRIP  ${layout.size} tables, ${floats} double-precision columns, compared cell by cell`,
  );
} finally {
  source.close();
  await target.close();
}

console.log('');
if (problems.length === 0) {
  console.log('OK — every row and every float survived SQLite -> Postgres -> AppState unchanged.');
  process.exit(0);
}
console.error(`FAILED — ${problems.length} difference(s):`);
for (const problem of problems.slice(0, 40)) console.error(`  ${problem}`);
if (problems.length > 40) console.error(`  ... and ${problems.length - 40} more`);
process.exit(1);
