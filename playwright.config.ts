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
//   * FIXED AUTH CREDENTIALS, and the real gate in front of every request.
//     Phase 3 put a password on every path, so this suite has to sign in; the
//     hash and secret come from e2e/auth.ts and are handed to the disposable
//     server below. There is no test-mode bypass and there must not be one --
//     the gate is the thing under test, and a bypass is exactly the kind of code
//     that survives into a deployment. `setup` signs in once through the real
//     form and every other project reuses the cookie; e2e/auth.setup.ts has why.
//
// NO SCREENSHOTS, NO VIDEO, NO TRACE. The UI is built on backdrop-filter glass
// panels, which hang headless capture on this stack; a screenshot also only
// proves whatever it happens to frame. Failures report as assertion diffs on
// accessible names and text, which is what the specs assert on anyway.

import { defineConfig, devices } from '@playwright/test';
import { E2E_AUTH_SECRET, passwordHashForServer, STORAGE_STATE } from './e2e/auth';

// Deliberately NOT package.json's `config.devPort`. That port is shared by
// start-cockpit.cmd and scripts/dev.mjs so the launcher and the server cannot
// disagree; the e2e server is a second, disposable one and must not land on top
// of a cockpit someone is using.
const E2E_PORT = 5273;
const BASE_URL = `http://127.0.0.1:${E2E_PORT}`;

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
 * past it -- by configuring the gate, not by disabling it. e2e/auth.ts explains
 * why committing a real hash for this server is safe.
 */
const DISPOSABLE_AUTH = {
  AUTH_SECRET: E2E_AUTH_SECRET,
  // Not E2E_PASSWORD_HASH directly. `next dev` loads `.env.local`, and a
  // `.env.local` that defines AUTH_PASSWORD_HASH both mangles the value (dotenv
  // expands the `$`s out of a scrypt hash) and OVERRIDES what is passed here --
  // so this suite would either get a malformed hash or the developer's own one,
  // and `auth.setup.ts` can sign in with neither. e2e/auth.ts carries the four
  // measured cases and why no single static form serves both CI and a
  // developer's machine. AUTH_SECRET needs no such care: it carries no `$`.
  AUTH_PASSWORD_HASH: passwordHashForServer('development'),
};

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: 'list',

  // Next compiles a route on first request, and Demand alone is ~2,500 lines, so
  // the first navigation in a cold run is seconds slower than every one after it.
  timeout: 90_000,
  expect: { timeout: 15_000 },

  use: {
    baseURL: BASE_URL,
    screenshot: 'off',
    video: 'off',
    trace: 'off',
  },

  projects: [
    // Signs in once, through the real form, and writes the cookie jar. Named
    // `setup` and matched by filename rather than by directory so it sits beside
    // the specs it serves.
    { name: 'setup', testMatch: /auth\.setup\.ts$/, use: { ...devices['Desktop Chrome'] } },

    // Everything else runs signed in. `storageState` reaches BOTH fixtures that
    // need it: `page` gets the cookie in its browser context, and Playwright's
    // `request` context is built from the same `use` options -- which is what
    // makes `readState` / `writeState` in e2e/fixtures.ts work against a gated
    // /api/state without any of the specs knowing about auth.
    //
    // `chromium-unauthenticated` below is the counter-project, and it is the
    // reason this one cannot pass for the wrong reason: if `storageState` were
    // ignored, that project's assertions would still pass while these ones
    // failed, and if the GATE were off, that project would fail while these
    // passed. Neither is quiet.
    {
      name: 'chromium',
      dependencies: ['setup'],
      testIgnore: /gate\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'], storageState: STORAGE_STATE },
    },

    // No cookie, on purpose, and no dependency on `setup` -- so this project
    // cannot accidentally inherit one. It runs the refusal spec.
    {
      name: 'chromium-unauthenticated',
      testMatch: /gate\.spec\.ts$/,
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
    url: `${BASE_URL}/`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      PORT: String(E2E_PORT),
      ...DISPOSABLE_STORE,
      ...DISPOSABLE_AUTH,
    },
  },
});
