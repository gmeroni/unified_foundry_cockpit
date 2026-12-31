// Browser-level regression net. `npm run test:e2e`.
//
// Everything here exists to make the run DETERMINISTIC and to keep it away from
// the real dataset:
//
//   * DATABASE_URL and COCKPIT_PGDATA are both blanked for the dev server, so
//     its store is an in-memory PGlite database that exists only for this run.
//     StateStore.bootstrap finds it empty and seeds from db/seed.sql --
//     committed, deterministic, and free of the 23 client projects and 15 real
//     names in the live store. The euro figures the specs pin are therefore
//     publishable, and CI, which has no data/ directory at all, needs nothing to
//     open. Blanking DATABASE_URL is the important one: this suite EDITS cells
//     and manufactures write conflicts, and a Neon URL exported in the shell is
//     otherwise all it would take to point that at production. e2e/fixtures.ts
//     independently refuses to run unless the store is the committed seed.
//   * A dedicated port, and `reuseExistingServer: false` even locally. Reusing a
//     server would be worse than slow: a `npm run dev` already running on 5173
//     may be attached to a real store, so the suite would pin client numbers and
//     -- because one spec edits a cell -- write to it. A fresh process is also
//     what makes the in-memory store pristine, with no file to wipe.
//     NOTE, because the failure is opaque otherwise: `next dev` allows ONE dev
//     server per project directory, whatever port each asks for. So this suite
//     will not start while `npm run dev` is running, and says
//     "Another next dev server is already running" with the PID to kill. Stop
//     the dev server and run it again. Erring rather than reusing is the
//     behaviour this config wanted anyway; only the message is unhelpful.
//   * One worker, no parallelism, no retries. Every spec shares one store and
//     several of them write to it; parallel workers would race each other's
//     revisions, and the conflict spec manufactures a 409 deliberately. Retries
//     are off for the same reason: a retry would start from a store the failed
//     attempt may have dirtied, so a green retry would be hiding, not fixing.
//     e2e/authz.spec.ts adds a third reason: it revokes a live editor and puts
//     the role back in a `finally`, which is only safe while nothing else is
//     running as that editor at the same moment.
//
// ---------------------------------------------------------------------------
// AUTH, AFTER PHASE 6: FOUR SEEDED SESSIONS AND NO BYPASS
// ---------------------------------------------------------------------------
//
// The shared password is gone. There is no `/login`, no `/api/login`, and no
// credential a config file could type into a form -- Auth0 owns identity and
// this deployment accepts only passkeys, whose ceremony happens on another
// origin inside an authenticator.
//
// So `setup` MINTS four session cookies instead, one per role, with the SDK's
// own `generateSessionCookie` and the `AUTH0_SECRET` this file hands the
// disposable server below. e2e/auth.ts's header carries the argument for why
// that is a credential rather than a test-mode bypass; the short version is
// that there is no branch anywhere in `app/` or `server/` that behaves
// differently for a test, and the gate decrypts and validates these exactly as
// it would a cookie Auth0 minted -- `server/auth/gate.test.ts` mints one with
// the wrong `amr` from the same helper and watches the gate refuse it.
//
// THE FOUR ROLES ARE SEEDED THROUGH THE APP'S OWN ADMIN API. `COCKPIT_BOOTSTRAP_SUB`
// below makes the first identity an admin at row creation; the setup project
// then PATCHes `/api/admin/users` as that admin to promote two of the other
// three. e2e/auth.setup.ts explains why no shortcut was taken.
//
// THE TENANT IS INVENTED AND UNREACHABLE, on a `.invalid` name, which has one
// consequence worth knowing before reading e2e/gate.spec.ts: `/auth/login`
// cannot complete (the SDK answers its own 500), so the one hop a signed-out
// page request makes past the gate's 303 to the public `/sign-in` page --
// clicking one of its two doors -- ends nowhere local. That spec therefore
// asserts on unfollowed responses, and e2e/sign-in.spec.ts on the page. Set
// the `COCKPIT_E2E_AUTH0_*` variables (e2e/auth.ts) and the server gets a real
// tenant instead -- the seeded specs are unaffected either way, because the
// secret they mint with follows whichever environment the server got.
//
// SCREENSHOTS ON FAILURE, BECAUSE THE REASON NOT TO IS GONE. This read "NO
// SCREENSHOTS, NO VIDEO, NO TRACE. The UI is built on backdrop-filter glass
// panels, which hang headless capture on this stack." That premise was removed
// when the frost was deleted — nothing in this app is translucent now, and
// design/shoot-alt.mjs has been screenshotting the same engine all week
// without hanging. A comment that justifies a policy by a fact that stopped
// being true is worse than no comment, because the policy outlives the reason.
//
// Still no video and no trace by default: both are expensive and a failing
// assertion on an accessible name is usually self-explanatory. A screenshot on
// failure is the cheap half, and it is the half that answers "the name was
// right, so what did the page actually look like" — which is precisely the
// class of failure this redesign has spent its whole week on.

import { defineConfig, devices } from '@playwright/test';
import {
  E2E_ORIGIN,
  e2eAuth0Env,
  E2E_SUBS,
  missingRealAuthVars,
  REAL_AUTH_VARS,
  STORAGE_STATE,
  DEFAULT_SPEC_ROLE,
} from './e2e/auth';

const BASE_URL = E2E_ORIGIN;

// The store this suite is allowed to have: none of the ones a developer's shell
// might be pointing at. Empty strings rather than `delete`, because Playwright
// MERGES `webServer.env` over process.env and an absent key would inherit.
// db/pg.ts treats an empty DATABASE_URL as unset and opens PGlite in memory.
const DISPOSABLE_STORE = { DATABASE_URL: '', COCKPIT_PGDATA: '' };

/**
 * The gate's configuration for the disposable server.
 *
 * NOT OPTIONAL, and there is no fallback: `server/auth/gate.ts` fails CLOSED, so
 * without these the server refuses every request and the whole suite fails at
 * the setup step. That is the correct behaviour and this is how the suite gets
 * past it -- by configuring the gate, not by disabling it.
 *
 * `?? ''` ON EVERY FIELD because `Auth0Env`'s properties are optional and
 * `webServer.env` takes strings. Never reached: `E2E_AUTH0_ENV` is complete and
 * `realAuth0Env` returns null unless all five variables are present. Spelled out
 * rather than asserted because a `!` here would be the one non-null assertion in
 * the file that configures authentication.
 */
const auth0 = e2eAuth0Env();
const DISPOSABLE_AUTH = {
  AUTH0_DOMAIN: auth0.AUTH0_DOMAIN ?? '',
  AUTH0_CLIENT_ID: auth0.AUTH0_CLIENT_ID ?? '',
  AUTH0_CLIENT_SECRET: auth0.AUTH0_CLIENT_SECRET ?? '',
  AUTH0_SECRET: auth0.AUTH0_SECRET ?? '',
  APP_BASE_URL: auth0.APP_BASE_URL ?? '',

  // The one identity that becomes an admin, checked by `ensureAppUser` in the
  // `VALUES` list of its upsert and therefore only at row creation. Without it
  // every seeded identity is `pending`, nobody can promote anybody, and the
  // setup project fails at its first assertion naming this variable.
  COCKPIT_BOOTSTRAP_SUB: E2E_SUBS.admin,

  // BLANKED ON PURPOSE, exactly like DATABASE_URL above and for the same
  // reason: Playwright merges over process.env, so a developer who has these
  // exported would give the disposable server a route to a real tenant's
  // Management API -- and `DELETE /api/admin/users` would then try to delete an
  // Auth0 user. Blank means `readManagementConfig` answers `not-configured`, the
  // endpoint answers 503, and e2e/authz.spec.ts asserts exactly that. It is also
  // what the real deployment does today (server/auth/management.ts records the
  // measured 403 `access_denied`), so the suite matches production rather than
  // a hypothetical.
  AUTH0_MANAGEMENT_CLIENT_ID: '',
  AUTH0_MANAGEMENT_CLIENT_SECRET: '',
};

/**
 * The least each project may select, AND execute. e2e/coverage-floor.ts carries
 * the whole argument for the mechanism.
 *
 * Read off a run, not calculated. Raise one when a whole file joins a project;
 * do not lower one to make a run go green.
 *
 * `real-auth` IS 1, NOT 2, and the difference is the point: the capability check
 * runs everywhere, the tenant round trip skips without a tenant, and a floor is
 * applied to what RAN. Flooring it at 2 would make every ordinary run red, which
 * teaches people to ignore the reporter; the round trip's absence is declared
 * below instead.
 */
const FLOORS: Readonly<Record<string, number>> = {
  setup: 1,
  chromium: 50,
  'chromium-authz': 46,
  'chromium-unauthenticated': 15,
  'real-auth': 1,
};

/**
 * What this run structurally could not check, printed loudly whatever the tests
 * did.
 *
 * ONLY ONE ENTRY, AND ONLY WHEN IT IS TRUE. With the `COCKPIT_E2E_AUTH0_*`
 * variables set, the round trip runs and this list is empty -- so the banner is
 * evidence about THIS run rather than a permanent disclaimer people stop
 * reading.
 */
const missingTenant = missingRealAuthVars();
const UNAVAILABLE =
  missingTenant.length === 0
    ? []
    : [
        "the Auth0 round trip. server/auth/passkey.ts's PASSKEY_AMR is a GUESS about what " +
          'Auth0 emits for a passkey, and no run in this repository has ever checked it against ' +
          `a tenant. Set ${REAL_AUTH_VARS.join(', ')} to run e2e/real-auth.spec.ts.`,
      ];

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,

  // `list` for the run, plus the floor. e2e/coverage-floor.ts is not a
  // formatting choice: without it, a `testMatch` that stopped covering
  // e2e/authz.spec.ts would take the entire authorisation suite out of the run
  // and the remaining tests would still print a green tick. It guarded only the
  // preview config until Phase 6.
  //
  // REFERENCED BY PATH, because that is the only form Playwright's `reporter`
  // takes -- and a typo is not quiet, the config fails to load with "Cannot find
  // module". The class is type-checked as a `Reporter` where it is declared;
  // `e2e/` is in tsconfig.node.json.
  reporter: [
    ['list'],
    [
      './e2e/coverage-floor.ts',
      {
        label: 'local selection',
        floors: FLOORS,
        // A CLI `--reporter` REPLACES this list rather than appending to it, so
        // one flag switches the floor off. The local run has no
        // `refuseUnvettedFlags` to stop that -- there is no client data here to
        // protect -- so this self-check is the only lock on the door.
        requiredReporters: ['coverage-floor'],
        unavailable: UNAVAILABLE,
      },
    ],
  ],

  // Next compiles a route on first request, and Demand alone is ~2,500 lines, so
  // the first navigation in a cold run is seconds slower than every one after it.
  timeout: 90_000,
  expect: { timeout: 15_000 },

  use: {
    baseURL: BASE_URL,
    screenshot: 'only-on-failure',
    video: 'off',
    trace: 'off',
  },

  projects: [
    // Mints four sessions and seeds four roles. Named `setup` and matched by
    // filename rather than by directory so it sits beside the specs it serves.
    { name: 'setup', testMatch: /auth\.setup\.ts$/, use: { ...devices['Desktop Chrome'] } },

    // The ordinary suite, signed in as an EDITOR -- the weakest role that can do
    // what these specs do (e2e/auth.ts says why not `admin`). `storageState`
    // reaches BOTH fixtures that need it: `page` gets the cookie in its browser
    // context, and e2e/fixtures.ts's `request` override reads the same jar for
    // its `Cookie` header, which is what makes `readState`/`writeState` work
    // against a gated /api/state without any of the specs knowing about auth.
    //
    // `chromium-unauthenticated` below is the counter-project, and it is the
    // reason this one cannot pass for the wrong reason: if `storageState` were
    // ignored, that project's assertions would still pass while these ones
    // failed, and if the GATE were off, that project would fail while these
    // passed. Neither is quiet.
    {
      name: 'chromium',
      dependencies: ['setup'],
      testIgnore: [
        /gate\.spec\.ts$/,
        /sign-in\.spec\.ts$/,
        /authz\.spec\.ts$/,
        /real-auth\.spec\.ts$/,
      ],
      use: { ...devices['Desktop Chrome'], storageState: STORAGE_STATE[DEFAULT_SPEC_ROLE] },
    },

    // The four roles. A PROJECT OF ITS OWN, and its default `storageState` is an
    // EMPTY JAR rather than any of the four -- so a describe block in that file
    // that forgets its `test.use({ storageState })` runs anonymous and fails as
    // an unauthenticated request, instead of quietly inheriting the editor's
    // session and passing for the wrong reason. That is the same fail-closed
    // direction the counter-project takes.
    //
    // It still `dependencies` on `setup`, because the jars have to exist and
    // because the roles have to have been seeded.
    {
      name: 'chromium-authz',
      dependencies: ['setup'],
      testMatch: /authz\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'], storageState: { cookies: [], origins: [] } },
    },

    // No cookie, on purpose, and no dependency on `setup` -- so this project
    // cannot accidentally inherit one. It runs the refusal spec, and the front
    // door's: /sign-in is what a refusal now points at, and its audience is the
    // same stranger with an empty jar.
    {
      name: 'chromium-unauthenticated',
      testMatch: [/gate\.spec\.ts$/, /sign-in\.spec\.ts$/],
      use: { ...devices['Desktop Chrome'], storageState: { cookies: [], origins: [] } },
    },

    // The real Auth0 round trip, and the CDP capability it needs. NO dependency
    // on `setup` and an empty jar for the same reason as the project above: this
    // one is supposed to obtain its own session, from a tenant, with a passkey.
    // Everything in it but the capability check skips without
    // `COCKPIT_E2E_AUTH0_*`, and `UNAVAILABLE` above is what stops that reading
    // as a pass.
    {
      name: 'real-auth',
      testMatch: /real-auth\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'], storageState: { cookies: [], origins: [] } },
    },
  ],

  webServer: {
    // -H 127.0.0.1 because Next binds `localhost` by default, and on a host that
    // resolves that to ::1 first it binds IPv6-only while everything below asks
    // for IPv4. A taken port is an error either way -- Next refuses an explicit
    // one rather than walking to the next, and scripts/dev.mjs probes it first
    // and says so -- which is what stops Playwright waiting three minutes on an
    // address nothing will ever answer.
    command: 'npm run dev -- -H 127.0.0.1',

    // `/robots.txt` AND NOT `/`, WHICH IS NEW AND IS NOT COSMETIC. `/` is gated,
    // so an unauthenticated readiness probe gets a 303 to `/sign-in`. That page
    // is public and does render, but it is a redirect target, not a signal: a
    // probe that follows it is answered by a page whose health says nothing
    // about the rest, and `/robots.txt` stays the probe. It is in `server/auth/gate.ts`'s
    // public allowlist, is answered before the Auth0 configuration is even read,
    // and returns a plain 200 -- which is a stronger readiness signal than a
    // redirect anyway.
    url: `${BASE_URL}/robots.txt`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      PORT: String(new URL(BASE_URL).port),
      // Own Next build directory (see next.config.ts): a developer's `next dev`
      // or `next build` in this folder can no longer corrupt the e2e server's
      // HMR state. Gitignored, and safe to delete.
      COCKPIT_DIST_DIR: '.next-e2e',
      ...DISPOSABLE_STORE,
      ...DISPOSABLE_AUTH,
    },
  },
});
