#!/usr/bin/env node
// rename-projects — bulk-rename projects on the LIVE store, from a map of
// current name -> new name.
//
//   npm run rename:projects              dry run: print the diff, write nothing
//   npm run rename:projects -- --commit  actually write
//
// The map lives in data/project-names.mjs (`export default { "<current>":
// "<new>" }`), NOT in this file: it is client project names, and `/data/*` is
// gitignored for exactly that. A missing file is an error naming it.
//
// WHY IT EXISTS. 2026-12-15 standardised project names against the DevOps
// board: one standard name per project, no tranche suffix ("Upload Hub", not
// "Upload HUB - Q4.26") -- the project's own quarters say which one it is.
// Thirty-one renames by hand is thirty-one chances to type "Upload HUB" again.
// What may be renamed, and what is refused, is decided in scripts/rename-plan.mjs.
//
// ---------------------------------------------------------------------------
// NOBODY MAY HAVE THE APP OPEN WHILE THIS RUNS, for the reason
// scripts/set-descriptions.mjs gives at length: the write is a whole-snapshot
// write through db/store.ts's `write`, which takes the advisory lock and
// REFUSES (StaleRevisionError) if anyone committed since the read. Refused is
// safe; it is just not done.
//
// AND NEVER RUN IT FROM A BRANCH THAT CARRIES A NEW MIGRATION. Opening the
// store runs pending migrations (db/pg.ts), so this script would migrate the
// database it points at before renaming anything.
// ---------------------------------------------------------------------------

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { env, argv, exit, stderr, stdout } from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { planRenames } from './rename-plan.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAP_FILE = path.join(ROOT, 'data', 'project-names.mjs');

const commit = argv.includes('--commit');

function die(message) {
  stderr.write(`${message}\n`);
  exit(1);
}

/** `.env.local` is not loaded by bare node. A worktree has none: pass `node --env-file=…`. */
function loadEnvLocal() {
  let text;
  try {
    text = readFileSync(path.join(ROOT, '.env.local'), 'utf8');
  } catch {
    return;
  }
  for (const line of text.split('\n')) {
    const match = /^([A-Za-z0-9_]+)=(.*)$/.exec(line.trim());
    if (match === null) continue;
    if (env[match[1]] === undefined) env[match[1]] = match[2].replace(/^["']|["']$/g, '');
  }
}

loadEnvLocal();

// UNPOOLED first, as in set-descriptions: a hand-run write against the real
// dataset is not the place to find out whether the pooler endpoint behaves.
const databaseUrl = env.DATABASE_URL_UNPOOLED ?? env.DATABASE_URL;
if (!databaseUrl) {
  die('no DATABASE_URL_UNPOOLED or DATABASE_URL — set one, or put it in .env.local');
}

if (!existsSync(MAP_FILE)) {
  die(
    `no rename list at data/project-names.mjs.\n` +
      `It is gitignored on purpose (client project names). Expected a module with a ` +
      `default export of { "<current name>": "<new name>" }.`,
  );
}

const { default: renames } = await import(pathToFileURL(MAP_FILE).href);

const { StateStore, isStaleRevisionError, isStaleSchemaError } = await import(
  pathToFileURL(path.join(ROOT, 'db', 'store.ts')).href
);
const { isLockUnavailableError } = await import(
  pathToFileURL(path.join(ROOT, 'db', 'locks.ts')).href
);
const { redactUrl } = await import(
  pathToFileURL(path.join(ROOT, 'scripts', 'live-store.mjs')).href
);

// Which database answered, before anything else: a dev branch and production
// print identical-looking revisions.
stdout.write(`target ${redactUrl(databaseUrl)}\n`);

let store;
try {
  store = await StateStore.open({ databaseUrl, log: () => {} });
} catch (e) {
  die(`could not open the store: ${e.message}`);
}
try {
  const { data, revision } = await store.read();
  const plan = planRenames(data.projects, renames);

  if (plan.problems.length > 0) {
    stderr.write(`${plan.problems.length} problem(s), nothing written:\n`);
    for (const p of plan.problems) stderr.write(`  ${p}\n`);
    exit(1);
  }

  stdout.write(`store revision ${revision}, ${data.projects.length} projects\n\n`);
  for (const { from, to } of plan.changes) stdout.write(`  RENAME  ${from}  ->  ${to}\n`);
  for (const name of plan.unchanged) stdout.write(`  =       ${name} — already named so\n`);

  // What the store will look like: the names that end up shared, and by how
  // many. Shared names are the intended outcome here, but they should be SEEN.
  const byId = new Map(plan.changes.map((c) => [c.id, c.to]));
  const after = new Map();
  for (const p of data.projects) {
    const name = byId.get(p.id) ?? p.name;
    after.set(name, (after.get(name) ?? 0) + 1);
  }
  const shared = [...after].filter(([, n]) => n > 1).sort(([a], [b]) => a.localeCompare(b));
  stdout.write(
    `\n${plan.changes.length} rename(s); ${after.size} distinct names afterwards` +
      (shared.length > 0 ? `, shared: ${shared.map(([n, c]) => `${n} ×${c}`).join(', ')}\n` : '\n'),
  );

  if (!commit) {
    stdout.write('\nDRY RUN — nothing written. Re-run with --commit.\n');
  } else if (plan.changes.length === 0) {
    stdout.write('\nnothing to write.\n');
  } else {
    for (const p of data.projects) {
      const to = byId.get(p.id);
      if (to !== undefined) p.name = to;
    }
    // The app bumps this on every mutation; `report:projects` prints it.
    data.meta.updatedAt = new Date().toISOString();
    const newRevision = await store.write(data, revision);
    stdout.write(`\nWROTE — revision ${revision} -> ${newRevision}\n`);
  }
} catch (e) {
  // Each of these means NOTHING WAS WRITTEN, which the raw errors do not say.
  if (isStaleRevisionError(e)) {
    die(
      `\nREFUSED, nothing written: the store moved while this ran (${e.message}).\n` +
        `Someone has the app open. Close it and run again — do not force.`,
    );
  }
  if (isStaleSchemaError(e)) {
    die(
      `\nREFUSED, nothing written: this checkout is behind the database's schema (${e.message}).\n` +
        `Pull, run the migrations, and try again.`,
    );
  }
  if (isLockUnavailableError(e)) {
    die(
      `\nREFUSED, nothing written: could not take the write lock in time (${e.message}).\n` +
        `Something else is writing. Wait and retry — this one is safe to repeat.`,
    );
  }
  throw e;
} finally {
  await store.close().catch(() => {});
}
