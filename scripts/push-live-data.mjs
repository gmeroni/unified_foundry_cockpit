#!/usr/bin/env node
// push-live-data — the ONE-TIME copy of the real dataset into Postgres.
//
//   npm run push:live -- --to "$DATABASE_URL"              # DRY RUN. Reads, reports, writes nothing.
//   npm run push:live -- --to "$DATABASE_URL" --confirm    # actually writes
//   npm run push:live -- --to pglite:data/pgdata --confirm # into a LOCAL store; nothing leaves the machine
//
// THIS IS THE STEP WHERE REAL CLIENT DATA LEAVES THE MACHINE. data/cockpit.db
// holds 23 client projects with € contract values and 15 real people's names,
// and a `postgres://` target is somebody else's server. So:
//
//   * --dry-run is the DEFAULT. Without --confirm this reads the file, prints an
//     anonymised summary and exits without opening a write transaction.
//   * --confirm is required, explicitly, at the moment of the push. It is not
//     implied by anything else and there is no environment variable for it.
//   * a target that already holds a snapshot is REFUSED unless --overwrite. The
//     accident this prevents is pushing a stale export over live edits.
//
// WHAT IT WRITES. The whole snapshot, through db/snapshot.ts's normal write
// path, inside one transaction, at the SOURCE's revision -- so the pushed store
// reports the same revision the file did and a client that had it stays in step.
// It then reads every row back and compares, floats bit for bit, before
// reporting success. `npm run check:fidelity` runs that same comparison against
// a throwaway in-memory database, which is how this path is exercised without a
// Neon account.
//
// See the privacy note in scripts/live-store.mjs for what this may print.

import path from 'node:path';
import {
  compareRows,
  compareSnapshots,
  describeBaselineDrift,
  describeNotCompared,
  loadDb,
  parseArgs,
  readAllRows,
  readLayout,
  redactUrl,
  requireLiveFile,
  summarise,
  LIVE_SQLITE_FILE,
  ROOT,
} from './live-store.mjs';

const flags = parseArgs(process.argv.slice(2));

if (flags.has('help')) {
  console.log(
    [
      'push-live-data — copy data/cockpit.db into a Postgres store.',
      '',
      '  --to <target>   postgres://... , or pglite:<directory> for a local store.',
      '                  Defaults to DATABASE_URL.',
      '  --from <file>   source SQLite store. Defaults to data/cockpit.db.',
      '  --confirm       actually write. Without it this is a dry run.',
      '  --overwrite     allow writing over a target that already holds a snapshot.',
      '  --force         push even though the source has drifted from the baseline.',
    ].join('\n'),
  );
  process.exit(0);
}

/** A flag given without a value. Every one of them here fails CLOSED. */
function valueOf(name) {
  const raw = flags.get(name);
  if (raw === true) {
    console.error(`--${name} needs a value. Refusing to guess on this command.`);
    process.exit(1);
  }
  return typeof raw === 'string' ? raw : undefined;
}

const sourceFile = requireLiveFile(
  valueOf('from') === undefined ? LIVE_SQLITE_FILE : path.resolve(valueOf('from')),
);
// `--to` with no value used to fall through to DATABASE_URL, which meant one
// dropped shell argument turned `--to pglite:data/pgdata` -- a local copy -- into
// a push to the REMOTE default. On this command that is the whole risk, so it
// errors instead (valueOf above).
const rawTarget = valueOf('to') ?? process.env.DATABASE_URL ?? '';
const confirmed = flags.get('confirm') === true;
const overwrite = flags.get('overwrite') === true;
const force = flags.get('force') === true;

if (rawTarget === '') {
  console.error(
    'no target. Pass --to "postgres://..." (or set DATABASE_URL), or --to pglite:<dir> for a local store.',
  );
  process.exit(1);
}

/** `pglite:<dir>` opens a local embedded store; anything else is a connection string. */
const target = rawTarget.startsWith('pglite:')
  ? { kind: 'pglite', dataDir: path.resolve(ROOT, rawTarget.slice('pglite:'.length)) }
  : { kind: 'postgres', databaseUrl: rawTarget };

const describeTarget =
  target.kind === 'pglite'
    ? `pglite ${path.relative(ROOT, target.dataDir)} (local, on this machine)`
    : `${redactUrl(target.databaseUrl)} (REMOTE — data leaves this machine)`;

const { openDb, openSqliteSource, assembleSnapshot, writeSnapshot, hasSnapshot } = await loadDb();

// ---------------------------------------------------------------------------
// Read the source. No target is opened until the summary has been printed.
// ---------------------------------------------------------------------------
const source = openSqliteSource(sourceFile);
let snapshot;
let sourceRows;
let layoutForSummary;
try {
  const probe = await openDb();
  try {
    layoutForSummary = await readLayout(probe);
  } finally {
    await probe.close();
  }
  sourceRows = await readAllRows(source, layoutForSummary);
  snapshot = await assembleSnapshot(source);
} finally {
  source.close();
}

const { lines, total } = summarise(sourceRows);
console.log(`source   ${path.relative(ROOT, sourceFile)}`);
console.log(`target   ${describeTarget}`);
console.log(`revision ${snapshot.revision}   schema v${snapshot.data.schemaVersion}`);
console.log('');
console.log('ROWS TO PUSH');
for (const line of lines) console.log(line);
console.log(`  ${String(total).padStart(6)} = TOTAL`);
console.log('');
console.log('NOT PUSHED');
for (const line of describeNotCompared()) console.log(line);
console.log('');

// Is this the store the baseline was taken from? The verification below compares
// what was written against what was READ, so it cannot tell a good push of the
// wrong data from a good push of the right data. Only the baseline can.
// data/cockpit.db is a WAL database whose -wal file is larger than its main file,
// so "did the read see everything" is a real question and not a formality.
const drift = describeBaselineDrift(sourceRows, snapshot);
if (drift.length > 0) {
  console.error('THE SOURCE DOES NOT MATCH data/rowcount-baseline.txt:');
  for (const line of drift) console.error(`  ${line}`);
  if (!force) {
    console.error('');
    console.error(
      'Refusing to push a store that has moved since the baseline was taken. ' +
        'Re-run `npm run check:fidelity` to see the whole picture, or pass --force ' +
        'if the source is right and the baseline is stale.',
    );
    process.exit(1);
  }
  console.error('--force given; continuing anyway.');
  console.error('');
}

if (!confirmed) {
  console.log('DRY RUN — nothing was written and no target connection was opened.');
  console.log('Re-run with --confirm to push. That is an irreversible, outward-facing step.');
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Write. One transaction; verified before it reports success.
// ---------------------------------------------------------------------------
// A `pglite:<dir>` target is EXCLUSIVE, so this is where a push meets a dev
// server already serving from that directory. db/pg.ts refuses it with a
// sentence naming the directory and the pid, and an unhandled rejection would
// bury that under a stack trace — every other refusal in this file exits with
// the message and 1.
//
// ONLY THE LOCAL TARGET'S FAILURE IS PRINTED, and the discriminator is the
// target rather than the error class on purpose. A `postgres://` failure names
// the endpoint or the role it could not reach, and this file redacts URLs
// everywhere else (`redactUrl`); those rethrow and land exactly as they always
// have. Asking "is there a URL in play?" is also the question that actually
// decides it, which asking "which error is this?" is not — and it keeps db/pg.ts
// free of the error guard it argues against having.
let db;
try {
  db = await openDb(
    target.kind === 'pglite' ? { dataDir: target.dataDir } : { databaseUrl: target.databaseUrl },
  );
} catch (e) {
  if (target.kind !== 'pglite') throw e;
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}

// Collected rather than exited on, so the connection is closed either way:
// `process.exit` inside the try would skip the `finally` and leave the pool open.
let problems = null;
try {
  if ((await hasSnapshot(db)) && !overwrite) {
    problems = [
      'the target already holds a snapshot. Pass --overwrite if replacing it is what you mean.',
    ];
  } else {
    await db.transact((tx) =>
      writeSnapshot(tx, snapshot.data, snapshot.revision, { monitor: 'replace' }),
    );

    const layout = await readLayout(db);
    const after = await readAllRows(db, layout);
    const written = await assembleSnapshot(db);
    const differences = [
      ...compareRows(sourceRows, after, layout),
      ...compareSnapshots(snapshot.data, written.data),
    ];
    if (written.revision !== snapshot.revision) {
      differences.push(`revision: ${snapshot.revision} in, ${written.revision} out`);
    }
    if (differences.length > 0) {
      problems = [
        `PUSHED, BUT THE VERIFICATION FAILED — ${differences.length} difference(s):`,
        ...differences.slice(0, 40).map((d) => `  ${d}`),
      ];
    } else {
      console.log(`pushed ${total} rows at revision ${written.revision}, verified cell by cell.`);
    }
  }
} finally {
  await db.close();
}

if (problems !== null) {
  for (const line of problems) console.error(line);
  process.exit(1);
}
