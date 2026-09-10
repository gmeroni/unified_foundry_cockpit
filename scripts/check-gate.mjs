#!/usr/bin/env node
// `npm run check:gate` — does the PRODUCTION build still have a gate?
//
//   npm run build && npm run check:gate
//
// WHY THIS EXISTS, and it is the narrowest possible script for one reason.
// `proxy.ts` is a FILE CONVENTION: Next discovers it by name, nothing imports
// it, and so nothing can call it. `server/auth/gate.test.ts` pins every branch
// of the decision it delegates to, and `e2e/gate.spec.ts` drives a real server
// -- but that server is `next dev`, and dev and build resolve the proxy through
// different code paths. So the one deviation this phase made whose stated
// justification is "the failure mode of a convention Next stops reading is a
// deployment with NO GATE and no error" was verified only in the mode a
// deployment never runs in.
//
// This closes that: it starts `next start` against the built output and asks
// the four questions whose answers would change if the proxy were not invoked.
//
// NOT PART OF `npm test`, and not part of `test:e2e`. It needs a `.next` that a
// fresh checkout does not have, and it starts a second server -- so it is a gate
// step of its own, after `npm run build`. README.md lists it in that order.
//
// A SCRIPT AND NOT A PLAYWRIGHT PROJECT, because there is no browser in any of
// this: four `fetch` calls and their status codes. A Playwright project would
// have coupled the check to a suite that cannot run before a build.
//
// THE STORE IS DISPOSABLE, for the same reason playwright.config.ts's is:
// `DATABASE_URL` and `COCKPIT_PGDATA` are blanked, so this is an in-memory
// PGlite database seeded from db/seed.sql that dies with the process. A
// developer's exported DATABASE_URL cannot redirect it at anything real. The
// auth credentials are e2e/auth.ts's, which are for a disposable 127.0.0.1
// server and protect nothing.

import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { E2E_AUTH_SECRET, E2E_PASSWORD, passwordHashForServer } from '../e2e/auth.ts';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

/** Its own port. Not the dev port and not the e2e port: this may run beside either. */
const PORT = 5373;
const BASE = `http://127.0.0.1:${PORT}`;

/** Next's own CLI entry, so the server is a direct child rather than a shell's grandchild. */
const NEXT_BIN = join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');

const say = (line = '') => process.stdout.write(`${line}\n`);

/**
 * REFUSE TO RUN AGAINST A SERVER THIS SCRIPT DID NOT START, and this is not
 * defensive tidiness -- it is the fix for a defect in the first version of this
 * file that made the whole check worthless.
 *
 * That version spawned `next start` with `shell: true`, so `server.kill()`
 * killed the SHELL and left `next start` holding the port. The next run's own
 * server then failed with EADDRINUSE, every `fetch` hit the SURVIVOR, and all
 * five checks passed -- against a build made before the change under test. It
 * was caught by deleting `proxy.ts` entirely, rebuilding, and watching the check
 * still pass: the manifest said `middleware: []` and the script said "the
 * production build is gated".
 *
 * Two changes closed it. `next` is spawned WITHOUT a shell (see below), so the
 * kill reaches it; and the port is probed here, so if a kill ever fails again
 * the next run errors instead of lying. `scripts/dev.mjs` makes the same probe
 * for the same reason.
 */
async function refuseIfPortTaken() {
  await new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', (e) =>
      reject(
        e.code === 'EADDRINUSE'
          ? new Error(
              `port ${PORT} is already in use, so this check would test THAT server ` +
                `and not the build you just made. Stop it and run again.`,
            )
          : e,
      ),
    );
    probe.listen(PORT, '127.0.0.1', () => probe.close(resolve));
  });
}

/** Every check: a name, the request, and what the answer has to be. */
const CHECKS = [
  {
    name: 'a gated page redirects to /login',
    // `redirect: 'manual'` throughout, because following the 303 would report
    // the login page's 200 and hide the refusal entirely.
    run: () => fetch(`${BASE}/demand`, { redirect: 'manual' }),
    expect: (res) => {
      if (res.status !== 303) return `expected 303, got ${res.status}`;
      const location = res.headers.get('location');
      if (location === null || !location.includes('/login')) {
        return `expected a Location naming /login, got ${String(location)}`;
      }
      return null;
    },
  },
  {
    name: 'the gate sets its security headers on that refusal',
    run: () => fetch(`${BASE}/demand`, { redirect: 'manual' }),
    expect: (res) => {
      // Only the proxy sets these, so they are the second, independent signal
      // that it ran -- a 303 alone could in principle come from somewhere else.
      const missing = ['x-robots-tag', 'x-content-type-options', 'content-security-policy'].filter(
        (h) => res.headers.get(h) === null,
      );
      return missing.length === 0 ? null : `missing ${missing.join(', ')}`;
    },
  },
  {
    name: '/api/state answers 401 and hands over nothing',
    run: () => fetch(`${BASE}/api/state`),
    expect: async (res) => {
      if (res.status !== 401) return `expected 401, got ${res.status}`;
      const text = await res.text();
      // The dataset is what this endpoint exists to serve. `projects` is the
      // first key the 200 would have carried.
      if (text.includes('projects')) return 'the response carried snapshot data';
      return null;
    },
  },
  {
    name: 'the correct password is accepted and the session then works',
    // The end-to-end one, and the reason it is here rather than left to the
    // browser suite: it proves the production build's scrypt, HMAC and cookie
    // agree with each other, not merely that the refusals happen.
    run: async () => {
      const login = await fetch(`${BASE}/api/login`, {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Sec-Fetch-Site': 'same-origin',
        },
        body: new URLSearchParams({ password: E2E_PASSWORD }).toString(),
      });
      const cookie = login.headers.get('set-cookie');
      if (cookie === null) return { login, state: null };
      const state = await fetch(`${BASE}/api/state`, {
        headers: { cookie: cookie.split(';')[0] ?? '' },
      });
      return { login, state };
    },
    expect: async ({ login, state }) => {
      if (login.status !== 303) return `login expected 303, got ${login.status}`;
      if (state === null) return 'login set no cookie';
      if (state.status !== 200) return `/api/state expected 200, got ${state.status}`;
      const body = await state.text();
      if (!body.includes('projects')) return 'the authenticated 200 carried no snapshot';
      return null;
    },
  },
  {
    name: 'a wrong password is refused with no cookie',
    run: () =>
      fetch(`${BASE}/api/login`, {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Sec-Fetch-Site': 'same-origin',
        },
        body: new URLSearchParams({ password: 'not-the-password-at-all' }).toString(),
      }),
    expect: (res) => {
      if (res.status !== 303) return `expected 303, got ${res.status}`;
      if (res.headers.get('set-cookie') !== null) return 'a failed login set a cookie';
      const location = res.headers.get('location');
      if (location !== '/login?retry=1') return `expected /login?retry=1, got ${String(location)}`;
      return null;
    },
  },
];

/** Wait until the server answers anything at all, or give up. */
async function waitForServer(deadlineMs) {
  const until = Date.now() + deadlineMs;
  while (Date.now() < until) {
    try {
      await fetch(`${BASE}/login`, { redirect: 'manual' });
      return true;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  return false;
}

// BEFORE ANYTHING ELSE. If something is already on the port, this check would
// test that server instead of the build just made -- which it did, once, and
// reported five green checks against a build with no proxy in it at all.
await refuseIfPortTaken().catch((e) => {
  say(`\n  ${e.message}\n`);
  process.exit(1);
});

// NO SHELL, and `next`'s own JS entry rather than its `.cmd` shim: with
// `shell: true` the child is cmd.exe, `kill()` reaches only that, and
// `next start` survives to be tested by the NEXT run. `refuseIfPortTaken` above
// carries the full story. Spawning `process.execPath` against the bin script
// makes the server a direct child that a kill actually stops, on Windows and
// everywhere else.
const server = spawn(process.execPath, [NEXT_BIN, 'start', '-H', '127.0.0.1', '-p', String(PORT)], {
  cwd: ROOT,
  stdio: ['ignore', 'ignore', 'inherit'],
  env: {
    ...process.env,
    // Blanked, not deleted: db/pg.ts treats an empty DATABASE_URL as unset, and
    // an absent key would inherit from the shell.
    DATABASE_URL: '',
    COCKPIT_PGDATA: '',
    AUTH_SECRET: E2E_AUTH_SECRET,
    // Escaped when it has to be. `next start` loads `.env.local` the same way
    // `next dev` does, so a `.env.local` that defines AUTH_PASSWORD_HASH both
    // expands the `$`s out of a scrypt hash AND overrides what is set here --
    // which made this check report "1 of 5 failed" on a developer's machine
    // while the gate it was checking was fine. 'production', because that is
    // what `next start` runs as and the file list @next/env loads depends on it.
    // e2e/auth.ts has the four measured cases.
    AUTH_PASSWORD_HASH: passwordHashForServer('production'),
  },
});

let failures = 0;
try {
  if (!(await waitForServer(90_000))) {
    say(`\n  next start did not answer on ${BASE} within 90s. Did \`npm run build\` run?\n`);
    process.exitCode = 1;
  } else {
    say('');
    for (const check of CHECKS) {
      let problem;
      try {
        problem = await check.expect(await check.run());
      } catch (e) {
        problem = `threw: ${e instanceof Error ? e.message : String(e)}`;
      }
      if (problem === null || problem === undefined) {
        say(`  ok    ${check.name}`);
      } else {
        failures += 1;
        say(`  FAIL  ${check.name}`);
        say(`          ${problem}`);
      }
    }
    say('');
    if (failures > 0) {
      say(`  ${failures} of ${CHECKS.length} checks failed against the production build.`);
      say('');
      // MEASURED, by deleting proxy.ts, rebuilding, and running this. Recorded
      // because "2 of 5" is otherwise a puzzling result, and because what the
      // other three prove is the point of having two checks at all.
      say('  If the first TWO failed and the rest passed -- a 307 where a 303 belonged,');
      say('  and no security headers -- then Next did not run proxy.ts. The other three');
      say('  still pass in that case, because the second check holds without it:');
      say('  app/(cockpit)/layout.tsx redirects (307) and /api/state answers its own 401.');
      say('  That is the defence in depth working, and it is why this exits non-zero');
      say('  anyway: one of the two layers is gone.');
      say('');
      process.exitCode = 1;
    } else {
      say(`  ${CHECKS.length}/${CHECKS.length} — the production build is gated.`);
      say('');
    }
  }
} finally {
  server.kill();
}
