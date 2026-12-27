#!/usr/bin/env node
// `npm run role` -- read and set roles directly, from a terminal that already
// holds the database credentials.
//
// WHAT THIS IS FOR, AND WHAT IT IS NOT. It is the BREAK-GLASS path, not the
// normal one. Roles are changed in the admin panel by an administrator; this
// exists for the one situation the panel cannot fix, which is having no
// administrator at all:
//
//   * `COCKPIT_BOOTSTRAP_SUB` was never set, so the first person to sign in
//     landed in `pending` like everybody else and nobody can approve anybody.
//   * It was set to the wrong value -- a typo, or the `sub` from a different
//     tenant -- which behaves exactly like unset.
//   * It was set AFTER the intended admin had already signed in. The bootstrap
//     is applied at ROW CREATION only, deliberately (otherwise the variable
//     would silently re-promote anyone an admin had demoted), so a row that
//     already exists is not affected by setting it later.
//
// All three have the same symptom -- `npm run role list` shows every user as
// `pending` -- and the same remedy, which is the `set` command below.
//
// WHY BOTH THIS AND THE ENVIRONMENT VARIABLE. They fail in different
// directions, and neither covers the other:
//
//   * The env var is the zero-touch path. It works on a deployment nobody has
//     a shell against, it is set before anyone signs in, and it cannot be
//     RACED -- which "the first user becomes admin" can, on a public URL with
//     open registration, by anyone who registers before the intended owner.
//   * This script needs `DATABASE_URL` and a terminal, which is a higher bar,
//     and it can act on a row that already exists -- which the env var, by
//     design, cannot.
//
// IT DOES NOT AUTHENTICATE ANYBODY. Whoever runs it already holds the
// production database credentials, so a permission check here would be
// theatre: they can run the UPDATE by hand. What it does instead is refuse the
// operations that are easy to get wrong -- see `set` below.
//
// EVERY WRITE (set, revoke, restore, backfill-pages) first prints the target
// host and database and needs a `y` at the prompt, or `--yes` when scripted:
// `vercel env pull` leaves the production URL in .env.local. `list` is a read
// and never prompts. See scripts/confirm-write.mjs.

import { readFileSync } from 'node:fs';
import { argv, env, exit, stderr, stdout } from 'node:process';
// STATIC, RELATIVE, WITH THE `.ts` EXTENSION -- the same shape everything else
// under db/ uses, and the reason is not style. A dynamic `import()` of a path
// from `require.resolve` hands the ESM loader a bare `C:\...` string, which
// Node refuses with ERR_UNSUPPORTED_ESM_URL_SCHEME because an absolute path on
// Windows must be a `file://` URL. Measured, not guessed: that is what the
// first version of this script did and it never opened the database at all.
// A relative specifier is resolved against this module's own URL and works
// from any working directory.
import { StateStore } from '../db/store.ts';
import { confirmWrite } from './confirm-write.mjs';
import {
  ALL_EDIT,
  backfillPageGrants,
  isPageId,
  isPageLevel,
  listPageGrants,
  NO_GRANTS,
  PAGE_LEVELS,
  PAGES,
  setPageLevel,
} from '../db/pageAccess.ts';
import {
  countAdmins,
  listAppUsers,
  readAppUser,
  setAppUserRevoked,
  setAppUserRole,
} from '../db/roles.ts';

const USAGE = `Usage:
  npm run role list
  npm run role set -- --sub "<auth0 sub>" --admin true|false
  npm run role set -- --sub "<auth0 sub>" --page <page> --level none|view|edit
  npm run role revoke -- --sub "<auth0 sub>"
  npm run role restore -- --sub "<auth0 sub>"
  npm run role backfill-pages

Reads DATABASE_URL from the environment (or .env.local). The \`sub\` is the
opaque identifier Auth0 minted for a person; the signed-in user can read their
own on the /no-access page, and \`list\` shows every one this store knows.

Pages: ${PAGES.join(', ')}.
An admin opens and edits every page whatever is stored, so --page refuses an
admin's row; set --admin false first. set takes --admin or --page/--level, not
both, for the reason the panel's PATCH does: one change, one guard.

Every write prints its target and asks for y (or pass --yes).

backfill-pages re-runs migration 0012's backfill: old viewer/editor roles and
Timelines grants become page grants for anyone who has none for that page. It
never narrows an existing grant. Run it once after the per-page release ships,
to pick up role changes made on the old panel in between.
`;

/** `.env.local` is not loaded by bare node, and this script is run by hand. */
function loadEnvLocal() {
  let text;
  try {
    text = readFileSync('.env.local', 'utf8');
  } catch {
    return;
  }
  for (const line of text.split('\n')) {
    const match = /^([A-Za-z0-9_]+)=(.*)$/.exec(line.trim());
    if (match === null) continue;
    // Never overwrite something the caller set deliberately.
    if (env[match[1]] === undefined) env[match[1]] = match[2].replace(/^"|"$/g, '');
  }
}

/**
 * The value after `--name`, or `undefined`.
 *
 * IT REFUSES A VALUE THAT IS ITSELF A FLAG. `npm run role set -- --role admin
 * --sub` would otherwise give a `sub` of `'--role'`: a well-formed lookup that
 * matches nothing, reported as "there is no user with that identifier", which
 * is a true sentence about the wrong question. This is a break-glass tool used
 * exactly when somebody is already confused about who has access.
 */
function flag(name) {
  const at = argv.indexOf(`--${name}`);
  if (at === -1) return undefined;
  const value = argv[at + 1];
  return value === undefined || value.startsWith('--') ? undefined : value;
}

function die(message) {
  stderr.write(`${message}\n`);
  exit(1);
}

/**
 * The store, opened the way the app opens it.
 *
 * THROUGH `db/store.ts` RATHER THAN A RAW DRIVER, so this script cannot see a
 * schema the app has not migrated to, and so `autoSeed` obeys the same rule
 * (an empty CONFIGURED database is an error naming a Neon restore, not
 * something to quietly fill with the demo dataset).
 */
async function open({ write = false } = {}) {
  const databaseUrl = env.DATABASE_URL || undefined;
  if (databaseUrl === undefined) {
    stderr.write(
      'DATABASE_URL is not set, so this would open a throwaway in-memory database and ' +
        'change nothing anybody can see. Set it (it is in .env.local for local work, and in ' +
        'Vercel for the deployment) and run this again.\n',
    );
    exit(1);
  }
  // Writes need the target on screen and a yes (see confirm-write.mjs): a pulled
  // .env.local holds the production URL. Reads stay unprompted.
  if (write && !(await confirmWrite({ url: databaseUrl, yes: argv.includes('--yes') }))) exit(1);
  return StateStore.open({ databaseUrl });
}

/** One letter per page, in PAGES order: `-` none, `v` view, `E` edit. */
const LETTER = { none: '-', view: 'v', edit: 'E' };

function formatRow(user, pages) {
  const status = user.revokedAt === null ? 'active' : `revoked ${user.revokedAt}`;
  const grid = PAGES.map((page) => LETTER[pages[page]]).join('');
  return [
    (user.role === 'admin' ? 'admin' : '').padEnd(5),
    grid.padEnd(PAGES.length),
    status.padEnd(34),
    (user.lastSeenAt ?? 'never').padEnd(26),
    user.sub,
  ].join('  ');
}

async function main() {
  loadEnvLocal();
  const command = argv[2];
  if (command === undefined || command === '--help' || command === '-h') {
    stdout.write(USAGE);
    return;
  }

  const store = await open({
    write: ['set', 'revoke', 'restore', 'backfill-pages'].includes(command),
  });
  try {
    if (command === 'list') {
      const users = await listAppUsers(store.db);
      if (users.length === 0) {
        stdout.write('No users yet. Nobody has signed in.\n');
        return;
      }
      const grants = await listPageGrants(store.db);
      stdout.write(`Pages, one letter each: ${PAGES.join(', ')}\n\n`);
      stdout.write(
        `${'ADMIN'.padEnd(5)}  ${'PAGES'.padEnd(PAGES.length)}  ${'STATUS'.padEnd(34)}  ${'LAST SEEN'.padEnd(26)}  SUB\n`,
      );
      for (const user of users) {
        // What the user HOLDS: an admin edits every page whatever is stored.
        const held = user.role === 'admin' ? ALL_EDIT : (grants.get(user.sub) ?? NO_GRANTS);
        stdout.write(`${formatRow(user, held)}\n`);
      }
      stdout.write(`\n${await countAdmins(store.db)} usable administrator(s).\n`);
      return;
    }

    if (command === 'backfill-pages') {
      const added = await backfillPageGrants(store.db);
      stdout.write(`${added} page grant(s) added. Existing grants were left as they were.\n`);
      return;
    }

    const sub = flag('sub');
    if (sub === undefined || sub.trim() === '') die('--sub is required.\n\n' + USAGE);

    if (command === 'set') {
      const admin = flag('admin');
      const page = flag('page');
      const level = flag('level');
      const pageEdit = page !== undefined || level !== undefined;
      if ((admin === undefined) === !pageEdit) {
        die('set needs either --admin, or --page with --level.\n\n' + USAGE);
      }
      // `updatedBy` records that this was a console action rather than an
      // admin in the panel. It is not a `sub`, and it is deliberately not
      // shaped like one, so the panel's "who granted this" column cannot be
      // misread as naming a person.
      if (admin !== undefined) {
        if (admin !== 'true' && admin !== 'false') die('--admin must be true or false.');
        const role = (await readAppUser(store.db, sub.trim()))?.role ?? null;
        if (role === null) report({ ok: false, reason: 'no-such-user' }, '');
        // The panel's rule: `--admin false` on somebody who is not one leaves
        // their old role value alone.
        if (admin === 'false' && role !== 'admin') {
          stdout.write(`${sub} is not an admin. Nothing was changed.\n`);
          return;
        }
        const change = await setAppUserRole(
          store.db,
          sub.trim(),
          admin === 'true' ? 'admin' : 'pending',
          'console:npm run role',
        );
        report(
          change,
          admin === 'true' ? `${sub} is now an admin.` : `${sub} is no longer an admin.`,
        );
        return;
      }
      if (!isPageId(page)) die(`--page must be one of ${PAGES.join(', ')}.`);
      if (!isPageLevel(level)) die(`--level must be one of ${PAGE_LEVELS.join(', ')}.`);
      const role = (await readAppUser(store.db, sub.trim()))?.role ?? null;
      if (role === null) report({ ok: false, reason: 'no-such-user' }, '');
      if (role === 'admin') {
        die(`${sub} is an admin and edits every page already. Run set --admin false first.`);
      }
      const change = await setPageLevel(store.db, sub.trim(), page, level, 'console:npm run role');
      report(change, `${sub} now has ${level} on ${page}.`);
      return;
    }

    if (command === 'revoke' || command === 'restore') {
      const change = await setAppUserRevoked(
        store.db,
        sub.trim(),
        command === 'revoke',
        'console:npm run role',
      );
      report(change, `${sub} is now ${command === 'revoke' ? 'revoked' : 'active'}.`);
      return;
    }

    die(`Unknown command "${command}".\n\n${USAGE}`);
  } finally {
    await store.close();
  }
}

/**
 * The same three outcomes the panel gets, and the same refusals.
 *
 * IT DOES NOT BYPASS THE LAST-ADMIN GUARD, even though whoever runs this could
 * write the UPDATE by hand. The guard exists because removing the last admin
 * locks everyone out of the panel, and that is exactly as true from a
 * terminal. Refusing here means the mistake has to be made deliberately, in
 * SQL, rather than by typing the wrong `--sub`.
 */
function report(change, success) {
  if (change.ok) {
    stdout.write(`${success}\n`);
    return;
  }
  if (change.reason === 'no-such-user') {
    die(
      'There is no user with that identifier. Nothing was created -- a row appears when its ' +
        'owner first signs in. Run `npm run role list` to see the identifiers this store knows.',
    );
  }
  die(
    'Refused: that change would leave this deployment with no administrator. ' +
      'Promote somebody else first.',
  );
}

await main();
