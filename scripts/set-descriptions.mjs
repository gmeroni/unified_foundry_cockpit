#!/usr/bin/env node
// set-descriptions — bulk-set `project.description` on the LIVE store, from a
// file of text keyed by project name.
//
//   npm run set:descriptions              dry run: print the diff, write nothing
//   npm run set:descriptions -- --commit  actually write
//
// The text lives in data/descriptions.mjs, NOT in this file and not anywhere
// else under version control. It is proposal scope, euro envelopes and client
// project names; `/data/*` is gitignored for exactly that (.gitignore:38-47),
// and the same rule that keeps data/cockpit.db out of git keeps this out. A
// missing file is an error naming it, not an empty run.
//
// WHY A SCRIPT AND NOT THE UI. Fourteen projects, each a few paragraphs, is an
// afternoon of copy-paste into a popup and no record of what was pasted where.
//
// ---------------------------------------------------------------------------
// NOBODY MAY HAVE THE APP OPEN WHILE THIS RUNS.
//
// The write is a whole-snapshot write -- there is no per-field update path in
// this repo (db/snapshot.ts:441-445 says so, and means it). `writeSnapshot`
// DELETEs every table in CLEAR_ORDER and re-inserts from the object it is
// given, so the store after a write IS that object. This script therefore reads
// the snapshot and mutates it in place rather than building one, and passes the
// revision it read so a concurrent edit is REFUSED (StaleRevisionError) instead
// of silently overwritten.
//
// That is also why it goes through db/store.ts's `write` and never calls
// `writeSnapshot` itself: `write` is what holds the advisory lock, the revision
// check and the StaleSchemaError guard that exists because a tab stale on
// SCHEMA rather than revision emptied `resource_quarter` in production on
// 2026-09-10 (db/snapshot.ts:187-206).
// ---------------------------------------------------------------------------

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { env, argv, exit, stderr, stdout } from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEXT_FILE = path.join(ROOT, 'data', 'descriptions.mjs');

// The UI's own cap (src/views/Demand/ProjectDescriptionDialog.tsx). Nothing in
// the database enforces it -- `description` is `text` (db/schema.sql:176) -- so
// a longer string would store fine and then be UNEDITABLE in the popup that is
// the only place it can be changed. Refused here rather than discovered there.
const MAX_LEN = 2400;

const commit = argv.includes('--commit');

function die(message) {
  stderr.write(`${message}\n`);
  exit(1);
}

/** `.env.local` is not loaded by bare node, and this script is run by hand. */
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

// UNPOOLED first. The advisory lock db/store.ts takes is transaction-scoped and
// so pooler-safe in principle (db/snapshot.ts:146-149), but db/pg.ts:846-881
// still lists the PgBouncer endpoint as unverified, and this is a hand-run
// script against the real dataset -- not the place to find out.
const databaseUrl = env.DATABASE_URL_UNPOOLED ?? env.DATABASE_URL;
if (!databaseUrl) {
  die('no DATABASE_URL_UNPOOLED or DATABASE_URL — set one, or put it in .env.local');
}

if (!existsSync(TEXT_FILE)) {
  die(
    `no description text at data/descriptions.mjs.\n` +
      `It is gitignored on purpose (it carries client proposal scope and project ` +
      `names). Expected a module with a default export of { "<project name>": "<text>" }.`,
  );
}

const { default: descriptions } = await import(pathToFileURL(TEXT_FILE).href);
if (typeof descriptions !== 'object' || descriptions === null) {
  die('data/descriptions.mjs must default-export an object of project name -> string');
}

const { StateStore, isStaleRevisionError, isStaleSchemaError } = await import(
  pathToFileURL(path.join(ROOT, 'db', 'store.ts')).href
);
const { isLockUnavailableError } = await import(
  pathToFileURL(path.join(ROOT, 'db', 'locks.ts')).href
);
const { redactUrl } = await import(
  pathToFileURL(path.join(ROOT, 'scripts', 'live-store.mjs')).href
);

// WHICH DATABASE. `.env.local` can hold a dev branch and production at once, and
// the preference above picks one silently. Printed before anything else, because
// "revision 207, 30 projects" looks identical whichever one answered.
stdout.write(`target ${redactUrl(databaseUrl)}\n`);

let store;
try {
  store = await StateStore.open({ databaseUrl, log: () => {} });
} catch (e) {
  // Raised by `open`, outside the try below, so it would otherwise arrive as a
  // stack trace on a script that has not written anything.
  die(`could not open the store: ${e.message}`);
}
let newRevision = null;
try {
  const { data, revision } = await store.read();

  // Name -> projects, so a duplicated name is caught as ambiguous rather than
  // resolved to whichever one happened to sort first.
  const byName = new Map();
  for (const project of data.projects) {
    const list = byName.get(project.name) ?? [];
    list.push(project);
    byName.set(project.name, list);
  }

  const problems = [];
  const planned = [];
  for (const [name, entry] of Object.entries(descriptions)) {
    const matches = byName.get(name);
    if (matches === undefined) {
      problems.push(`no project named ${JSON.stringify(name)}`);
      continue;
    }
    if (matches.length > 1) {
      problems.push(`${matches.length} projects named ${JSON.stringify(name)} — ambiguous`);
      continue;
    }

    // Two shapes. A bare string is the description alone -- the common case, and
    // the one that cannot touch money. The object form also carries
    // `clientEstimate`, for the case where reading the quotation is what
    // revealed the stored figure was wrong. It is opt-in per project precisely
    // because a € figure is client-facing: changing one silently, as a side
    // effect of "filling in descriptions", is not something this should be able
    // to do by accident.
    const text = typeof entry === 'string' ? entry : entry?.description;
    const estimate = typeof entry === 'string' ? undefined : entry?.clientEstimate;

    // A MISSPELLED KEY MUST NOT BE SILENCE. `clientEstmate: 130000` would
    // otherwise leave `estimate` undefined, print no MONEY line and exit 0 --
    // the operator asked for a client-facing figure to move and got a
    // successful-looking run in which it did not. (A misspelled `description`
    // is already caught, by the typeof below; this closes the asymmetry.)
    if (typeof entry === 'object' && entry !== null) {
      for (const key of Object.keys(entry)) {
        if (key !== 'description' && key !== 'clientEstimate') {
          problems.push(`${name}: unknown key ${JSON.stringify(key)}`);
        }
      }
    }

    if (typeof text !== 'string') {
      problems.push(`${name}: expected a string or { description, clientEstimate }`);
      continue;
    }
    const trimmed = text.trim();
    if (trimmed.length > MAX_LEN) {
      problems.push(`${name}: ${trimmed.length} chars — over the ${MAX_LEN} the popup allows`);
      continue;
    }
    if (estimate !== undefined && estimate !== null) {
      if (!Number.isFinite(estimate)) {
        problems.push(
          `${name}: clientEstimate is ${JSON.stringify(estimate)}, not a number or null`,
        );
        continue;
      }
      // Mirrors db/schema.sql:184's CHECK. Without this a negative reaches the
      // transaction and aborts it with a raw constraint-violation stack; the
      // schema still protects the data, but the refusal should be named here
      // alongside the others rather than thrown from two layers down.
      if (estimate < 0) {
        problems.push(`${name}: clientEstimate ${estimate} is negative`);
        continue;
      }
    }
    planned.push({ project: matches[0], text: trimmed, estimate });
  }

  if (problems.length > 0) {
    stderr.write(`${problems.length} problem(s), nothing written:\n`);
    for (const p of problems) stderr.write(`  ${p}\n`);
    exit(1);
  }

  stdout.write(`store revision ${revision}, ${data.projects.length} projects\n`);
  stdout.write(`${planned.length} description(s) to set\n\n`);

  let changed = 0;
  for (const { project, text, estimate } of planned) {
    const before = project.description.trim();
    const moneyMoves = estimate !== undefined && estimate !== project.clientEstimate;
    if (before === text && !moneyMoves) {
      stdout.write(`  =  ${project.name} — unchanged\n`);
      continue;
    }
    changed += 1;

    if (before !== text) {
      const verb = before === '' ? 'fill ' : 'REPLACE';
      stdout.write(`  ${verb} ${project.name} — ${before.length} -> ${text.length} chars\n`);
      // Overwriting something a person wrote is the one destructive thing here,
      // so the old text is echoed before it goes, not merely counted.
      if (before !== '') {
        stdout.write(`         was: ${before.slice(0, 100).replace(/\s+/g, ' ')}…\n`);
      }
      project.description = text;
    }

    // Loud, and on its own line. This is the only number in the store that is
    // quoted to a client, and `report-pipeline` totals it.
    if (moneyMoves) {
      stdout.write(
        `  MONEY   ${project.name} — clientEstimate ${project.clientEstimate} -> ${estimate}\n`,
      );
      project.clientEstimate = estimate;
    }
  }

  stdout.write(`\n${changed} changed, ${planned.length - changed} already current\n`);

  if (!commit) {
    stdout.write('\nDRY RUN — nothing written. Re-run with --commit.\n');
  } else if (changed === 0) {
    stdout.write('\nnothing to write.\n');
  } else {
    // Every mutation the APP makes bumps this (src/state/slices/shared.ts:15),
    // and writeSnapshot stores it verbatim. Without this line the new revision
    // carries the old revision's timestamp, and `report:projects` prints that
    // as "Last updated" -- a field that is now a lie about the store it
    // describes.
    data.meta.updatedAt = new Date().toISOString();

    // `revision` is the one read above, a few milliseconds ago. If anyone
    // committed in between -- an open tab autosaving is enough -- this throws
    // rather than overwriting them.
    newRevision = await store.write(data, revision);
    stdout.write(`\nWROTE — revision ${revision} -> ${newRevision}\n`);
  }
} catch (e) {
  // THREE DIFFERENT REFUSALS, and the remedies are not the same -- so they are
  // not collapsed. Each of these means NOTHING WAS WRITTEN; the raw errors do
  // not say that, and StaleSchemaError's message in particular ("Writing it
  // would DELETE every table the client does not know about") reads like an
  // account of damage done rather than damage averted.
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
  // A rejecting close() would otherwise replace the write failure above, which
  // is the error actually worth reading.
  await store.close().catch(() => {});
}
