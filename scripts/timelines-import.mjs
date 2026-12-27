#!/usr/bin/env node
// `node scripts/timelines-import.mjs --file <projects.json>` -- the one-off
// import of the planning tool's data into the Timelines tables.
//
// WHAT THIS IS FOR. The plan lives in UF_Projects' `data/projects.json` today.
// This loads it once into tl_board / tl_row / tl_dependency and friends so the
// Timelines module starts with the real plan. The mapping and every judgement
// call live in db/timelinesImport.ts (portable, unit-tested); this file is only
// the terminal around it.
//
// A DRY RUN IS THE REAL RUN, ROLLED BACK. `--dry-run` executes the whole import
// inside a transaction against the target and rolls it back, so a constraint the
// data would trip is found in the dry run and not halfway through the real one,
// and the printed counts are the counts of a run that actually happened. With
// DATABASE_URL blank it runs against a throwaway in-memory database, so it can be
// tried on a laptop with nothing configured.
//
// A REAL RUN NEEDS DATABASE_URL, ON PURPOSE. With neither DATABASE_URL nor
// COCKPIT_PGDATA set, the store would be an in-memory database that vanishes at
// exit: the import would "succeed" and change nothing anybody can see. So a real
// run without DATABASE_URL is refused, and the host it is about to write to is
// printed first (the host only, never the credentials) so the wrong environment
// is noticed before the write, not after.
//
// IT DOES NOT READ .env.local. A script that quietly picks up whichever database
// the working directory points at is how a one-off import lands in the wrong
// place. Pass the environment explicitly, or name a file with `--env-file`
// (for example the one `vercel env pull` wrote); it fills only variables that
// are unset or blank, and its values are never printed.
//
// MODES. Default: INSERT-MISSING, which skips boards already imported (matched
// by the planning tool's project id), so a second run changes nothing.
// `--replace` deletes every imported board first and re-imports; it is refused
// when anyone edited one of those boards in the app, because that would destroy
// their work, unless `--force`. `--force` also waives the "is this the live
// export" check (>= 16 projects, changeLog and budgetGroups present).
//
// EMAILS. `--emails-only` skips the boards and only fills in work emails
// (db/personEmail.ts) for people the store already holds, matched by name the
// way the import matches owners. It never overwrites an address that is
// already stored -- the People page may have corrected it -- and it prints
// names and counts, never an address. Production was imported before emails
// were kept; this is how its 36 addresses get there. Same dry-run, env-file
// and DATABASE_URL rules as the import.
//
// EXIT CODES. 0 done (or a dry run that would succeed); 1 refused or invalid
// input (stale file, replace over edited boards, missing DATABASE_URL, bad
// flags); 2 an error while running.

import { readFileSync } from 'node:fs';
import { argv, env, exit, stderr, stdout } from 'node:process';
// STATIC, RELATIVE, WITH THE `.ts` EXTENSION, as scripts/role.mjs does: an
// absolute Windows path handed to the ESM loader is refused.
import { openDb } from '../db/pg.ts';
import { confirmWrite } from './confirm-write.mjs';
import { executeEmailTopUp, planEmailTopUp } from '../db/personEmail.ts';
import {
  buildReport,
  executeImport,
  formatReport,
  parseUfExport,
  planImport,
} from '../db/timelinesImport.ts';

const USAGE = `Usage:
  node scripts/timelines-import.mjs --file <projects.json> [--dry-run] [--replace] [--force]
                                    [--env-file <path>] [--verbose] [--yes]
  node scripts/timelines-import.mjs --file <projects.json> --emails-only [--dry-run]
                                    [--env-file <path>] [--verbose]

  --dry-run   run everything in a transaction and roll it back; print the report
  --replace   delete the boards imported earlier, then import again
  --force     accept a file that does not look like the live export; in replace
              mode, delete boards even if someone edited them in the app
  --env-file  read DATABASE_URL (and friends) from this file; never printed
  --yes       skip the y/N prompt before a real write (the target is still printed)
  --verbose   print every warning, not only the counts per category
  --emails-only  import only owners' work emails, for people already in the store;
              never overwrites a stored address, never prints one

A real run prints its target database and needs a y at the prompt (or --yes).
A real run needs DATABASE_URL. Without it, only --dry-run works, against a
throwaway in-memory database.
`;

function flagValue(name) {
  const at = argv.indexOf(`--${name}`);
  if (at === -1) return undefined;
  const value = argv[at + 1];
  return value === undefined || value.startsWith('--') ? undefined : value;
}

const hasFlag = (name) => argv.includes(`--${name}`);

function refuse(message) {
  stderr.write(`${message}\n`);
  exit(1);
}

/** Fill unset or blank variables from a KEY=VALUE file the caller named. */
function loadEnvFile(file) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    refuse(`Cannot read the env file ${file}.`);
  }
  for (const line of text.split(/\r?\n/)) {
    const match = /^([A-Za-z0-9_]+)=(.*)$/.exec(line.trim());
    if (match === null) continue;
    if (env[match[1]] === undefined || env[match[1]] === '') {
      env[match[1]] = match[2].replace(/^"|"$/g, '');
    }
  }
}

/** The host a connection string points at, or a generic label. Never credentials. */
function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return '(unparseable connection string)';
  }
}

async function main() {
  if (hasFlag('help') || hasFlag('h') || argv.length <= 2) {
    stdout.write(USAGE);
    return;
  }
  const file = flagValue('file');
  if (file === undefined) refuse(`--file is required.\n\n${USAGE}`);
  const envFile = flagValue('env-file');
  if (envFile !== undefined) loadEnvFile(envFile);

  const dryRun = hasFlag('dry-run');
  const force = hasFlag('force');
  const mode = hasFlag('replace') ? 'replace' : 'insert-missing';
  const databaseUrl = env.DATABASE_URL || undefined;
  const dataDir = env.COCKPIT_PGDATA || undefined;

  if (!dryRun && databaseUrl === undefined) {
    refuse(
      'DATABASE_URL is not set, so a real run would write to a throwaway in-memory database ' +
        'and change nothing anybody can see. Set DATABASE_URL (or pass --env-file), or use ' +
        '--dry-run to see the report.',
    );
  }

  let json;
  try {
    json = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    refuse(`Cannot read ${file} as JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  const parsed = parseUfExport(json, { force });
  if (!parsed.ok) {
    refuse(`Refused: ${file} is not a usable export.\n  - ${parsed.errors.join('\n  - ')}`);
  }

  const target =
    databaseUrl !== undefined
      ? `database at ${hostOf(databaseUrl)}`
      : dataDir !== undefined
        ? 'the local PGlite directory'
        : 'a throwaway in-memory database';
  if (hasFlag('emails-only')) {
    await importEmails(parsed.data, { dryRun, target, databaseUrl, dataDir });
    return;
  }

  const plan = planImport(parsed.data);
  stdout.write(
    `${dryRun ? 'DRY RUN (rolled back)' : 'REAL RUN'} -- ${mode} -- target: ${target}\n\n`,
  );
  stdout.write(`${formatReport(buildReport(plan), { messages: hasFlag('verbose') })}\n\n`);

  if (!dryRun && databaseUrl !== undefined) {
    // A real run against a configured database: show the target, need a yes.
    if (!(await confirmWrite({ url: databaseUrl, yes: hasFlag('yes') }))) exit(1);
  }
  const db = await openDb({ databaseUrl, dataDir });
  try {
    const result = await executeImport(db, plan, {
      mode,
      force,
      dryRun,
      now: new Date().toISOString(),
      actor: null,
    });
    if (!result.ok) {
      refuse(
        `Refused: ${result.boards.length} imported board(s) were edited in the app, and ` +
          '--replace would delete that work. Pass --force to delete them anyway.',
      );
    }
    const n = result.inserted;
    stdout.write(
      `${dryRun ? 'Would write' : 'Wrote'}: ${n.boards} boards, ${n.rows} rows, ` +
        `${n.dependencies} dependencies, ${n.people} new people, ${n.areas} new areas, ` +
        `${n.budgetGroups} new budget groups.\n`,
    );
    if (result.deletedBoards > 0) stdout.write(`Replaced ${result.deletedBoards} board(s).\n`);
    if (result.skippedBoards.length > 0) {
      stdout.write(
        `Skipped ${result.skippedBoards.length} board(s) already imported (use --replace to redo them).\n`,
      );
    }
    stdout.write(dryRun ? 'Nothing was changed.\n' : 'Done.\n');
  } finally {
    await db.close();
  }
}

/** `--emails-only`: the top-up, reported by name and count, never by address. */
async function importEmails(data, { dryRun, target, databaseUrl, dataDir }) {
  if (hasFlag('replace') || hasFlag('force')) {
    refuse('--emails-only takes neither --replace nor --force: it never overwrites anything.');
  }
  const plan = planEmailTopUp(data.owners);
  stdout.write(
    `${dryRun ? 'DRY RUN (rolled back)' : 'REAL RUN'} -- emails only -- target: ${target}\n\n`,
  );
  stdout.write(
    `Owners with an email: ${plan.entries.length}; without one: ${plan.withoutEmail}; ` +
      `warnings: ${plan.warnings.length}.\n`,
  );
  if (hasFlag('verbose')) for (const w of plan.warnings) stdout.write(`  - ${w.message}\n`);
  if (!dryRun && databaseUrl !== undefined) {
    // A real run against a configured database: show the target, need a yes.
    if (!(await confirmWrite({ url: databaseUrl, yes: hasFlag('yes') }))) exit(1);
  }
  const db = await openDb({ databaseUrl, dataDir });
  try {
    const out = await executeEmailTopUp(db, plan, { now: new Date().toISOString(), dryRun });
    stdout.write(
      `\n${dryRun ? 'Would add' : 'Added'}: ${out.added.length}. Already set: ${out.unchanged}. ` +
        `Kept a different stored address: ${out.kept.length}. No such person: ${out.unmatched.length}.\n`,
    );
    if (out.kept.length > 0) stdout.write(`  kept (stored address wins): ${out.kept.join(', ')}\n`);
    if (out.unmatched.length > 0) stdout.write(`  no such person: ${out.unmatched.join(', ')}\n`);
    stdout.write(dryRun ? 'Nothing was changed.\n' : 'Done.\n');
  } finally {
    await db.close();
  }
}

try {
  await main();
} catch (e) {
  stderr.write(`Import failed; the transaction was rolled back and nothing was written.\n`);
  stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
  exit(2);
}
