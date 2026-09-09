// Browser-level regression net. `npm run test:e2e`.
//
// Everything here exists to make the run DETERMINISTIC and to keep it away from
// the real dataset:
//
//   * COCKPIT_DB points the dev server's store at a throwaway file, wiped on
//     every run. StateStore.bootstrap then finds no snapshot and no legacy JSON
//     (vite-plugin-state.ts suppresses that import for a non-default path on
//     purpose) and seeds from db/seed.sql -- committed, deterministic, and free
//     of the 23 client projects and 15 real names in data/cockpit.db. The euro
//     figures the specs pin are therefore publishable, and CI, which has no
//     data/ directory at all, has something to open.
//   * A dedicated port, and `reuseExistingServer: false` even locally. Reusing a
//     server would be worse than slow: a `npm run dev` already running on 5173
//     is attached to the REAL store, so the suite would pin client numbers and
//     -- because one spec edits a cell -- write to it.
//   * One worker, no parallelism, no retries. Every spec shares one SQLite store
//     and several of them write to it; parallel workers would race each other's
//     revisions, and the conflict spec manufactures a 409 deliberately. Retries
//     are off for the same reason: a retry would start from a store the failed
//     attempt may have dirtied, so a green retry would be hiding, not fixing.
//
// NO SCREENSHOTS, NO VIDEO, NO TRACE. The UI is built on backdrop-filter glass
// panels, which hang headless capture on this stack; a screenshot also only
// proves whatever it happens to frame. Failures report as assertion diffs on
// accessible names and text, which is what the specs assert on anyway.

import { defineConfig, devices } from '@playwright/test';
import { mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = import.meta.dirname;

// Deliberately NOT package.json's `config.devPort`. That port is shared by
// start-cockpit.cmd and vite.config.ts so the launcher and the server cannot
// disagree; the e2e server is a second, disposable one and must not land on top
// of a cockpit someone is using. Far enough from 5173 that Vite's own
// "port in use, trying another one" walk cannot reach it either.
const E2E_PORT = 5273;
const BASE_URL = `http://127.0.0.1:${E2E_PORT}`;

// One fixed directory, wiped once per run: that wipe is what guarantees the euro
// figures money.spec.ts pins are computed from db/seed.sql and not from whatever
// the previous run's edits left behind.
//
// "Once" needs the guard. The runner imports this file, then every worker process
// re-imports it, and by then the dev server holds the database open -- Windows
// answers EPERM to the second wipe. Workers inherit the runner's environment, so
// an unset UFRM_E2E_DB is a reliable "you are the runner, nothing is open yet",
// and setting it hands the same path down instead of letting each worker mint one.
const E2E_DB_DIR = path.join(tmpdir(), 'ufrm-e2e');
let e2eDb = process.env.UFRM_E2E_DB;
if (e2eDb === undefined) {
  rmSync(E2E_DB_DIR, { recursive: true, force: true });
  mkdirSync(E2E_DB_DIR, { recursive: true });
  e2eDb = path.join(E2E_DB_DIR, 'cockpit.db');
  process.env.UFRM_E2E_DB = e2eDb;
}

// Belt and braces. Everything above is built so this cannot happen, but the
// consequence if it ever did -- a suite that edits cells and manufactures write
// conflicts, pointed at 23 live client projects and 15 real names -- is bad
// enough to be worth one explicit refusal rather than an argument about whether
// the path is reachable.
if (path.resolve(ROOT, e2eDb) === path.resolve(ROOT, 'data', 'cockpit.db')) {
  throw new Error('the e2e suite writes; it must never be pointed at data/cockpit.db');
}

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: 'list',

  // Vite transforms on first request, and Demand alone is ~2,500 lines, so the
  // first navigation in a cold run is seconds slower than every one after it.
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
    // --strictPort so a taken port is an error rather than Vite quietly binding
    // the next one and Playwright waiting three minutes on an address nothing
    // will ever answer. --host 127.0.0.1 for the matching reason: Vite defaults
    // to `localhost`, and on a host that resolves that to ::1 first it binds
    // IPv6-only while everything below asks for IPv4.
    command: 'npm run dev -- --strictPort --host 127.0.0.1',
    url: `${BASE_URL}/`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      PORT: String(E2E_PORT),
      COCKPIT_DB: e2eDb,
    },
  },
});
