// What differs between the disposable local store and the deployed preview, as
// a Playwright OPTION rather than an environment variable.
//
// IT WAS TWO OPTIONS UNTIL PHASE 6. The second was `signInPassword`, which the
// setup project typed into the app's own login form; there is no form and no
// password now -- Auth0 owns identity -- so the local run mints its sessions
// (e2e/auth.ts) and the deployed-preview run cannot sign in at all
// (playwright.preview.config.ts says so at length). One option left, and it is
// still an option rather than an env var for the reason below.
//
// WHY AN OPTION AND NOT `process.env`. The fact below is decided by which config
// you ran, and an option is the only way to say that so the two cannot disagree:
// `playwright.preview.config.ts` sets them in its `use` block, the local config
// leaves the defaults, and a fixture reads the value it was actually given. An
// env var read inside a fixture would be a second, independent source of truth
// for "which target is this" -- and the failure mode of the two disagreeing is
// the local config's write specs running against a config that thought it was
// remote, or the read-only guards being switched off against a real store.
// Neither is a failure you want to find out about afterwards.
//
// WHY A THIRD MODULE, between `@playwright/test` and e2e/fixtures.ts.
// e2e/auth.setup.ts deliberately does NOT import e2e/fixtures.ts -- that module's
// auto-fixtures reset the store over /api/state before every test, and the setup
// project is what CREATES the sessions those requests need, so it cannot depend
// on them existing. It still wants `storeIsDisposable`, because seeding four
// identities into a store is a write and must not happen against a deployment.
// So the option lives one layer below the fixtures: e2e/fixtures.ts extends
// this, and e2e/auth.setup.ts uses it directly and keeps its independence from
// the reset.
//
// THE DEFAULT IS THE LOCAL ONE, and that direction is deliberate. A config that
// forgets to set it gets the disposable-store behaviour, which is wrong remotely
// but harmless locally; the reverse default would mean a forgotten line in the
// local config silently switching off the reset that makes money.spec.ts
// deterministic. The preview config states it explicitly and there is only one
// of it.

import { test as base } from '@playwright/test';

export interface TargetOptions {
  /**
   * May a test WRITE to the store behind `baseURL`?
   *
   * True for the disposable in-memory PGlite database `playwright.config.ts`
   * starts, which is seeded from db/seed.sql and dies with the run. False for
   * the deployment, whose store is one Neon database holding 23 real client
   * projects and 15 real people.
   *
   * e2e/fixtures.ts is where this has teeth: `pristineStore` only performs its
   * reset when this is true, and `readOnlyStore` only installs its guards when
   * it is false.
   */
  storeIsDisposable: boolean;
}

/**
 * `base` plus the option. Extend THIS, not `@playwright/test`, anywhere the
 * target matters.
 *
 * The tuple form (`[value, { option: true }]`) is Playwright's declaration for a
 * settable option; e2e/fixtures.ts explains separately why every fixture in this
 * suite is written as a tuple regardless.
 */
export const test = base.extend<TargetOptions>({
  storeIsDisposable: [true, { option: true }],
});
