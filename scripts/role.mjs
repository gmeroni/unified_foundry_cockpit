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
import { isModuleLevel, listModuleGrants, MODULE_LEVELS, setModuleLevel } from '../db/modules.ts';
import {
  countAdmins,
  isRole,
  listAppUsers,
  ROLES,
  setAppUserRevoked,
  setAppUserRole,
} from '../db/roles.ts';

const USAGE = `Usage:
  npm run role list
  npm run role set -- --sub "<auth0 sub>" --role admin|editor|viewer|pending
  npm run role set -- --sub "<auth0 sub>" --timelines none|read|write
  npm run role set -- --sub "<auth0 sub>" --role viewer --timelines write
  npm run role revoke -- --sub "<auth0 sub>"
  npm run role restore -- --sub "<auth0 sub>"

Reads DATABASE_URL from the environment (or .env.local). The \`sub\` is the
opaque identifier Auth0 minted for a person; the signed-in user can read their
own on the /no-access page, and \`list\` shows every one this store knows.

--timelines sets the Timelines level, a separate axis from the cockpit
role (an admin holds write on Timelines whatever is stored). set takes --role,
--timelines or both; both are applied role first.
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
 * (an empty CONFIGURED database is an error naming `npm run push:live`, not
 * something to quietly fill with the demo dataset).
 */
async function open() {
  const databaseUrl = env.DATABASE_URL || undefined;
  if (databaseUrl === undefined) {
    stderr.write(
      'DATABASE_URL is not set, so this would open a throwaway in-memory database and ' +
        'change nothing anybody can see. Set it (it is in .env.local for local work, and in ' +
        'Vercel for the deployment) and run this again.\n',
    );
    exit(1);
  }
  return StateStore.open({ databaseUrl });
}

function formatRow(user, timelines) {
  const status = user.revokedAt === null ? 'active' : `revoked ${user.revokedAt}`;
  return [
    user.role.padEnd(8),
    timelines.padEnd(9),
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

  const store = await open();
  try {
    if (command === 'list') {
      const users = await listAppUsers(store.db);
      if (users.length === 0) {
        stdout.write('No users yet. Nobody has signed in.\n');
        return;
      }
      const grants = await listModuleGrants(store.db, 'timelines');
      stdout.write(
        `${'ROLE'.padEnd(8)}  ${'TIMELINES'.padEnd(9)}  ${'STATUS'.padEnd(34)}  ${'LAST SEEN'.padEnd(26)}  SUB\n`,
      );
      for (const user of users) {
        // What the user HOLDS: an admin is write on every module whatever is stored.
        const held = user.role === 'admin' ? 'write' : (grants.get(user.sub) ?? 'none');
        stdout.write(`${formatRow(user, held)}\n`);
      }
      stdout.write(`\n${await countAdmins(store.db)} usable administrator(s).\n`);
      return;
    }

    const sub = flag('sub');
    if (sub === undefined || sub.trim() === '') die('--sub is required.\n\n' + USAGE);

    if (command === 'set') {
      const role = flag('role');
      const timelines = flag('timelines');
      if (role === undefined && timelines === undefined) {
        die('set needs --role, --timelines or both.\n\n' + USAGE);
      }
      // Both validated BEFORE either is applied, so a typo in the second flag
      // cannot leave the first one half-done.
      if (role !== undefined && !isRole(role)) die(`--role must be one of ${ROLES.join(', ')}.`);
      if (timelines !== undefined && !isModuleLevel(timelines)) {
        die(`--timelines must be one of ${MODULE_LEVELS.join(', ')}.`);
      }
      // `updatedBy` records that this was a console action rather than an
      // admin in the panel. It is not a `sub`, and it is deliberately not
      // shaped like one, so the panel's "who granted this" column cannot be
      // misread as naming a person.
      if (role !== undefined) {
        const change = await setAppUserRole(store.db, sub.trim(), role, 'console:npm run role');
        report(change, `${sub} is now ${role}.`);
      }
      if (timelines !== undefined) {
        const change = await setModuleLevel(
          store.db,
          sub.trim(),
          'timelines',
          timelines,
          'console:npm run role',
        );
        report(change, `${sub} now has Timelines level ${timelines}.`);
      }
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
