// The two things that differ between the disposable local store and the deployed
// preview, as Playwright OPTIONS rather than as environment variables.
//
// WHY OPTIONS AND NOT `process.env`. Both facts below are decided by which config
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
// auto-fixtures reset the store over /api/state before every test, which cannot
// work before anyone has signed in. But the setup project is exactly where
// `signInPassword` is needed. So the options live one layer below the fixtures:
// e2e/fixtures.ts extends this, and e2e/auth.setup.ts uses it directly and keeps
// its independence from the reset.
//
// THE DEFAULTS ARE THE LOCAL ONES, and that direction is deliberate. A config
// that forgets to set these gets the disposable-store behaviour, which is wrong
// remotely but harmless locally; the reverse default would mean a forgotten line
// in the local config silently switching off the reset that makes money.spec.ts
// deterministic. The preview config states both explicitly and there is only one
// of it.

import { test as base } from '@playwright/test';
import { E2E_PASSWORD } from './auth';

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

  /**
   * The password e2e/auth.setup.ts types into the app's own login form.
   *
   * Defaults to the committed disposable one in e2e/auth.ts, which is safe for
   * the reasons that file gives at length -- it authenticates against a server
   * on 127.0.0.1 with nothing behind it but the eight-project demo dataset. The
   * preview config replaces it with the deployment's real password, read from
   * an environment variable and never written down.
   */
  signInPassword: string;
}

/**
 * `base` plus the two options. Extend THIS, not `@playwright/test`, anywhere the
 * target matters.
 *
 * The tuple form (`[value, { option: true }]`) is Playwright's declaration for a
 * settable option; e2e/fixtures.ts explains separately why every fixture in this
 * suite is written as a tuple regardless.
 */
export const test = base.extend<TargetOptions>({
  storeIsDisposable: [true, { option: true }],
  signInPassword: [E2E_PASSWORD, { option: true }],
});
