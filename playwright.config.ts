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
//
// NO SCREENSHOTS, NO VIDEO, NO TRACE. The UI is built on backdrop-filter glass
// panels, which hang headless capture on this stack; a screenshot also only
// proves whatever it happens to frame. Failures report as assertion diffs on
// accessible names and text, which is what the specs assert on anyway.

import { defineConfig, devices } from '@playwright/test';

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

  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],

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
    },
  },
});
