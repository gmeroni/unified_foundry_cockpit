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
// the questions whose answers would change if the proxy were not invoked.
//
// NOT PART OF `npm test`, and not part of `test:e2e`. It needs a `.next` that a
// fresh checkout does not have, and it starts a second server -- so it is a gate
// step of its own, after `npm run build`. README.md lists it in that order.
//
// A SCRIPT AND NOT A PLAYWRIGHT PROJECT, because there is no browser in any of
// this: a handful of `fetch` calls and their status codes. A Playwright project
// would have coupled the check to a suite that cannot run before a build.
//
// THE STORE IS DISPOSABLE, for the same reason playwright.config.ts's is:
// `DATABASE_URL` and `COCKPIT_PGDATA` are blanked, so this is an in-memory
// PGlite database seeded from db/seed.sql that dies with the process. A
// developer's exported DATABASE_URL cannot redirect it at anything real.
//
// ---------------------------------------------------------------------------
// WHAT PHASE 6 CHANGED, AND THE ONE THING THIS CAN NO LONGER CHECK
// ---------------------------------------------------------------------------
//
// It used to POST a password to `/api/login` and follow the cookie. There is no
// password and no such endpoint. The two checks that replaced those are
// stronger, because the thing they exercise is the decision rather than a
// credential comparison:
//
//   * A PASSKEY SESSION IS ACCEPTED and the store answers. The cookie is minted
//     by the SDK's own `generateSessionCookie` with the secret this script hands
//     the server, so a 200 proves the production build decrypted a real JWE,
//     read `amr` off it, upserted an `app_user` row, applied
//     `COCKPIT_BOOTSTRAP_SUB` and served the snapshot -- five things that are
//     each a separate file, in one request.
//   * A NON-PASSKEY SESSION IS REFUSED, with the SAME secret and the SAME `sub`,
//     differing in exactly one claim. Without this the check above would pass
//     for a build whose `amr` test had been deleted, which is precisely the
//     regression `server/auth/passkey.ts` exists against.
//
// WHAT CANNOT BE CHECKED HERE, and it is not a small thing: THE AUTH0 ROUND
// TRIP. `/auth/login` hands over to the SDK, which does OIDC discovery against
// `AUTH0_DOMAIN` -- and the domain below is invented, on a `.invalid` name, so
// discovery fails by design. So this script never learns whether a real tenant
// would issue a session it accepts. Nothing local can: that needs a tenant, a
// passkey and a browser, which is e2e/real-auth.spec.ts, and that has never run
// (its header says so). What IS checked below is that the login route is
// reachable and filtered; where it leads is out of scope by construction. A
// signed-out page request never reaches it directly any more: the gate sends it
// to /sign-in, a public page, and that page's two links are the way in.
//
// THE TENANT IS ALWAYS THE INVENTED ONE, deliberately, even for a developer who
// has `COCKPIT_E2E_AUTH0_*` exported for the real-auth spec. `E2E_AUTH0_ENV` is
// imported rather than `e2eAuth0Env()` so this script cannot be pointed at a
// tenant by an environment variable: it would create `pending` users in it on
// every run, and the checks below would start depending on somebody else's
// dashboard.

import { spawn } from 'node:child_process';
import { connect, createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { E2E_AUTH0_ENV, E2E_AUTH0_SECRET, E2E_SUBS } from '../e2e/auth.ts';
import { fixtureSessionCookie } from '../server/auth/fixture.ts';
import { SESSION_COOKIE } from '../server/auth/auth0.ts';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

/** Its own port. Not the dev port and not the e2e port: this may run beside either. */
const PORT = 5373;
const BASE = `http://127.0.0.1:${PORT}`;

/** Next's own CLI entry, so the server is a direct child rather than a shell's grandchild. */
const NEXT_BIN = join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');

const say = (line = '') => process.stdout.write(`${line}\n`);

/** A `Cookie:` header for one `amr`, encrypted with the secret this server gets. */
async function cookieFor(amr, sub = E2E_SUBS.admin) {
  const value = await fixtureSessionCookie(amr, sub, E2E_AUTH0_SECRET);
  return `${SESSION_COOKIE}=${value}`;
}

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
  // FIRST, TRY TO CONNECT. This is the check that actually works on Windows,
  // and the bind below is the one that used to be here alone.
  //
  // BINDING IS NOT ENOUGH ON WINDOWS, measured rather than reasoned: a run of
  // this script found the port "free", started its own server, and then got
  // `/login?next=%2Fdemand` back -- the PHASE 3 gate, from a `next start` an
  // earlier run had left behind. Windows does not refuse a second bind to a
  // listening port the way Linux does unless SO_EXCLUSIVEADDRUSE is set, so
  // `createServer().listen()` succeeded next to a live listener and the probe
  // reported an empty port that was not empty.
  //
  // The direction of that failure was safe by luck -- three checks FAILED
  // against the stale build rather than passing -- but the header above
  // records the same orphan producing a false PASS, which is the outcome this
  // whole function exists to prevent. A connection attempt asks the question
  // directly: is anything answering on this port?
  await new Promise((resolve, reject) => {
    const socket = connect({ port: PORT, host: '127.0.0.1' });
    const done = (err) => {
      socket.destroy();
      if (err) reject(err);
      else resolve();
    };
    socket.setTimeout(1500);
    socket.once('connect', () =>
      done(
        new Error(
          `port ${PORT} is already answering, so this check would test THAT server ` +
            `and not the build you just made. Stop it and run again.`,
        ),
      ),
    );
    // ECONNREFUSED is the answer we want: nothing is listening.
    socket.once('error', () => done());
    socket.once('timeout', () => done());
  });

  // AND STILL BIND, because the two fail differently: a connect check cannot
  // see a socket that is bound but not accepting, and a bind check cannot see
  // a listener Windows will happily share the port with.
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
    name: 'a gated page redirects to the sign-in page',
    // `redirect: 'manual'` THROUGHOUT, and it is load-bearing rather than tidy:
    // the gate's refusal lands on /sign-in, whose doors lead to `/auth/login`,
    // and with an invented tenant that route cannot complete discovery -- so
    // anything that FOLLOWS ends on the SDK's 500. e2e/gate.spec.ts has the
    // same note.
    run: () => fetch(`${BASE}/demand`, { redirect: 'manual' }),
    expect: (res) => {
      // 303 AND NOT 307 IS THE WHOLE SIGNAL. A 307 is what
      // app/(cockpit)/layout.tsx's own `redirect()` produces, so seeing one here
      // means the proxy did not run and the second check caught the request
      // instead. The advice printed at the bottom turns that into a sentence.
      if (res.status !== 303) return `expected 303, got ${res.status}`;
      const location = res.headers.get('location');
      if (location === null || !location.includes('/sign-in')) {
        return `expected a Location naming /sign-in, got ${String(location)}`;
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
    name: 'the login route refuses an authorization parameter this app never sends',
    // `handleLogin` in the SDK forwards every parameter but `returnTo` into
    // Auth0's /authorize call, on a route that HAS to be public -- so without
    // `hasOnlyAllowedAuthParams` the login endpoint is an open proxy for
    // authorization parameters. Only a running server shows that the proxy sees
    // the query string on a route the SDK also claims. `screen_hint=login` is
    // the probe because `screen_hint=signup` is the one value /sign-in sends.
    run: () => fetch(`${BASE}/auth/login?screen_hint=login`, { redirect: 'manual' }),
    expect: (res) => {
      if (res.status !== 303) return `expected 303, got ${res.status}`;
      const location = res.headers.get('location') ?? '';
      if (location.includes('screen_hint')) return 'the parameter was carried onwards';
      if (!location.includes('/sign-in'))
        return `expected a Location naming /sign-in, got ${location}`;
      return null;
    },
  },
  {
    name: 'the login route admits screen_hint=signup, which the sign-in page sends',
    // The other half of the filter: if the allowlist pin were dropped to nothing
    // the check above would still pass, and if it were too tight the sign-up
    // door would be dead in production with every test green. Admitted means the
    // gate did not refuse -- with the invented tenant the SDK answers its own
    // 500, so the assertion is "no 303 to /sign-in".
    run: () => fetch(`${BASE}/auth/login?screen_hint=signup`, { redirect: 'manual' }),
    expect: (res) => {
      const location = res.headers.get('location') ?? '';
      if (res.status === 303 && location.includes('/sign-in')) {
        return 'the gate refused screen_hint=signup';
      }
      return null;
    },
  },
  {
    name: 'the sign-in page is public and carries the gate headers',
    run: () => fetch(`${BASE}/sign-in`, { redirect: 'manual' }),
    expect: (res) => {
      if (res.status !== 200) return `expected 200, got ${res.status}`;
      const missing = ['x-robots-tag', 'content-security-policy'].filter(
        (h) => res.headers.get(h) === null,
      );
      return missing.length === 0 ? null : `missing ${missing.join(', ')}`;
    },
  },
  {
    name: 'a passkey session is accepted and the store answers',
    // The end-to-end one, and the reason it is here rather than left to the
    // browser suite: it proves the production build's JWE decryption, `amr`
    // read, `app_user` upsert and bootstrap promotion all agree with each other,
    // not merely that the refusals happen.
    run: async () => fetch(`${BASE}/api/state`, { headers: { cookie: await cookieFor(['swk']) } }),
    expect: async (res) => {
      if (res.status !== 200) return `expected 200, got ${res.status}`;
      const body = await res.text();
      if (!body.includes('projects')) return 'the authenticated 200 carried no snapshot';
      return null;
    },
  },
  {
    name: 'a password session is refused, by the API and by the page',
    // THE SAME SECRET AND THE SAME `sub` AS THE CHECK ABOVE, differing in one
    // claim. That is what makes this a test of the decision rather than of the
    // cookie: a build that had lost `isPasskeyAuthentication` would pass the
    // previous check and fail this one.
    run: async () => {
      const cookie = await cookieFor(['pwd']);
      return {
        api: await fetch(`${BASE}/api/state`, { headers: { cookie } }),
        page: await fetch(`${BASE}/demand`, { headers: { cookie }, redirect: 'manual' }),
      };
    },
    expect: async ({ api, page }) => {
      // 403 AND NOT 401: the session EXISTS and is not good enough. A 401 would
      // tell a browser to sign in again, which for a session Auth0 is perfectly
      // happy with is an infinite loop.
      if (api.status !== 403) return `/api/state expected 403, got ${api.status}`;
      if ((await api.text()).includes('projects')) return 'the refusal carried snapshot data';
      if (page.status !== 303) return `/demand expected 303, got ${page.status}`;
      const location = page.headers.get('location') ?? '';
      // `/denied` and NOT the login route, for the same reason: the terminal
      // page is the only exit that does not loop back through a tenant that
      // still holds its own session.
      if (!location.includes('/denied')) {
        return `expected a Location naming /denied, got ${location}`;
      }
      return null;
    },
  },
  {
    name: 'a Timelines page redirects to the sign-in page',
    // The gate is deny-by-default, so /timelines needs no allowlist entry. This
    // check is what proves that stays true for the new route group.
    run: () => fetch(`${BASE}/timelines`, { redirect: 'manual' }),
    expect: (res) => {
      if (res.status !== 303) return `expected 303, got ${res.status}`;
      const location = res.headers.get('location');
      if (location === null || !location.includes('/sign-in')) {
        return `expected a Location naming /sign-in, got ${String(location)}`;
      }
      return null;
    },
  },
  {
    name: 'the Timelines API answers 401 and hands over nothing',
    run: () => fetch(`${BASE}/api/timelines/boards`),
    expect: async (res) => {
      if (res.status !== 401) return `expected 401, got ${res.status}`;
      if ((await res.text()).includes('boards')) return 'the response carried board data';
      return null;
    },
  },
  {
    name: 'a passkey session with no Timelines grant is refused by its API',
    // A fresh identity: the first request creates it as `pending` with no
    // module grant, so the Timelines API must answer 403 -- a session that is
    // real and not good enough, never a 401 and never data.
    run: async () =>
      fetch(`${BASE}/api/timelines/boards`, {
        headers: { cookie: await cookieFor(['swk'], 'auth0|gate-no-grant') },
      }),
    expect: async (res) => {
      if (res.status !== 403) return `expected 403, got ${res.status}`;
      if ((await res.text()).includes('boards')) return 'the refusal carried board data';
      return null;
    },
  },
  {
    name: 'an admin passkey session reaches the Timelines API',
    // Admin implies write on every module, with no grant row at all.
    run: async () =>
      fetch(`${BASE}/api/timelines/boards`, { headers: { cookie: await cookieFor(['swk']) } }),
    expect: async (res) => {
      if (res.status !== 200) return `expected 200, got ${res.status}`;
      if (!(await res.text()).includes('boards')) return 'the 200 carried no board list';
      return null;
    },
  },
];

/** Wait until the server answers anything at all, or give up. */
async function waitForServer(deadlineMs) {
  const until = Date.now() + deadlineMs;
  while (Date.now() < until) {
    try {
      // `/robots.txt`, which is public and answered BEFORE the Auth0
      // configuration is even read, so this probe cannot be confused by a
      // refusal or by the login route's redirect loop.
      await fetch(`${BASE}/robots.txt`, { redirect: 'manual' });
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
    AUTH0_DOMAIN: E2E_AUTH0_ENV.AUTH0_DOMAIN,
    AUTH0_CLIENT_ID: E2E_AUTH0_ENV.AUTH0_CLIENT_ID,
    AUTH0_CLIENT_SECRET: E2E_AUTH0_ENV.AUTH0_CLIENT_SECRET,
    AUTH0_SECRET: E2E_AUTH0_SECRET,
    // THIS SCRIPT'S OWN ORIGIN, not e2e/auth.ts's. `APP_BASE_URL` is what the
    // SDK builds callback URLs from and what it validates `returnTo` against,
    // and this server is on a different port from the e2e one.
    APP_BASE_URL: BASE,
    // Makes the minted identity an admin at row creation, which is what turns
    // the passkey check below into a 200 rather than the 403 a `pending`
    // first sign-in correctly gets.
    COCKPIT_BOOTSTRAP_SUB: E2E_SUBS.admin,
    // Blanked for the reason DATABASE_URL is: nothing here should be able to
    // reach a real tenant's Management API because a shell had it exported.
    AUTH0_MANAGEMENT_CLIENT_ID: '',
    AUTH0_MANAGEMENT_CLIENT_SECRET: '',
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
      // MEASURED under the password gate, by deleting proxy.ts, rebuilding, and
      // running this. Recorded because "2 of 5" is otherwise a puzzling result,
      // and because what the other checks prove is the point of having two
      // layers at all. The shape survives Phase 6: the first two checks are the
      // proxy's, and the rest hold without it because app/(cockpit)/layout.tsx
      // and app/api/state/route.ts each re-derive the decision.
      say('  If the first TWO failed and the rest passed -- a 307 where a 303 belonged,');
      say('  and no security headers -- then Next did not run proxy.ts. The others');
      say('  still pass in that case, because the second check holds without it:');
      say('  app/(cockpit)/layout.tsx redirects (307) and /api/state answers its own 403.');
      say('  That is the defence in depth working, and it is why this exits non-zero');
      say('  anyway: one of the two layers is gone.');
      say('');
    }
    process.exitCode = failures > 0 ? 1 : 0;
    if (failures === 0) {
      say(`  ${CHECKS.length}/${CHECKS.length} — the production build is gated.`);
      say('  NOT CHECKED HERE: the Auth0 round trip. The tenant is invented and unreachable');
      say('  by design, so nothing above proves a real tenant issues a session this app');
      say('  accepts. e2e/real-auth.spec.ts is the only thing that could, and it has not run.');
      say('');
    }
  }
} finally {
  server.kill();
}
