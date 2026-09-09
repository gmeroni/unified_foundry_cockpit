// The same suite, pointed at the DEPLOYED PREVIEW. `npm run test:e2e:preview`.
//
// WHY THIS EXISTS. Everything the migration plan calls "verified" was verified
// against `next dev` and an in-memory PGlite database. The deployed artefact --
// a Next production build, on Vercel's runtime, talking to Neon over WebSocket,
// behind the production Content-Security-Policy -- had never been opened by a
// test. Those are four different things from the four the local suite exercises,
// and `npm run build` proves only that the code compiles.
//
// WHY A SECOND CONFIG FILE RATHER THAN A BRANCH INSIDE THE FIRST. A conditional
// config is a config that does the wrong thing when the condition is wrong, and
// the wrong thing here is a suite that edits cells and manufactures write
// conflicts running against 23 real client projects. Two files means
// `npm run test:e2e` is ALWAYS the disposable local store, `npm run
// test:e2e:preview` is ALWAYS the deployment, and neither can become the other
// because an environment variable happened to be exported in a shell. It also
// left playwright.config.ts untouched, so the local run is unchanged in what it
// asserts -- which was a requirement, not a nicety.
//
// AT THE REPO ROOT, next to its sibling, and not in e2e/ where the rest of this
// machinery lives. Playwright resolves `testDir` relative to the config file but
// `storageState` relative to the working directory, and `storedSessionCookie()`
// in e2e/auth.ts reads that same path with `readFileSync`. A config in e2e/
// would have made those two disagree in a way that only shows up as a 401.
//
// ---------------------------------------------------------------------------
// WHAT RUNS, AND WHY IT CANNOT BE MORE THAN THAT
// ---------------------------------------------------------------------------
//
// Only tests tagged `@preview` (e2e/tags.ts), which today is:
//
//   * e2e/gate.spec.ts, entire — signed out, so it asserts nothing about the
//     dataset and could not write to it if it tried. The highest-value file up
//     here: with Vercel's protection bypassed, a 401 or a 303 to /login can only
//     have come from THIS app's gate.
//   * e2e/smoke.spec.ts, entire — five landmarks and the top nav. Roles and
//     accessible names, so true of any dataset.
//   * one test in e2e/money.spec.ts — the euro FORMAT, with no value in it. The
//     pins beside it are seed figures and stay local; that file's header has the
//     argument.
//
// NOT e2e/estimate-edit.spec.ts (types into a cell and PUTs the result) and NOT
// e2e/concurrency.spec.ts (renames a project, then manufactures a 409 against
// it). Both are the right tests locally and both are data loss up here.
//
// FOUR LAYERS ENFORCE THAT, deliberately, because only the first is a decision
// somebody has to remember to make:
//
//   1. `grep: PREVIEW_GREP` on the two spec projects below. An untagged test
//      cannot be selected, so "local only" is what anything new gets by default.
//   2. `storeIsDisposable: false` in `use`. e2e/fixtures.ts reads it: the reset
//      that every local test performs is switched OFF, and `readOnlyStore` is
//      switched on -- it aborts every non-GET the page sends to /api/** and then
//      asserts the store's revision never moved. A tagged test that writes
//      fails; it does not succeed quietly.
//
//      THIS LAYER COVERS THE SPECS THAT IMPORT e2e/fixtures.ts, WHICH IS NOT ALL
//      OF THEM. e2e/gate.spec.ts imports `test` straight from `@playwright/test`
//      -- deliberately, and its header gives the reason -- so it gets neither
//      fixture, and that is ten of the tests this config selects. Nothing is
//      hidden by that: those ten run with NO SESSION, so the deployment refuses
//      them exactly as it refuses any stranger, and the one write among them is a
//      PUT that is SUPPOSED to be refused. Its body is deliberately not a
//      snapshot, so even a gate that let it through would meet db/wire.ts and be
//      refused a second time. Bolting `readOnlyStore` onto that file is not
//      available anyway: its revision check needs a signed-in `request`, and the
//      whole point of the file is that it has none.
//   3. `refuseLeakyFlags` below. It refuses the flags that would widen the
//      selection or write a credential to disk -- `--grep`, `--trace`, `--ui`.
//      e2e/preview.ts has the reason for each.
//   4. `PreviewCoverage`, the reporter in `reporter` below. Layers 1 to 3 all
//      fail towards "runs less", and the failure mode of running less is a GREEN
//      run that verified nothing -- the `setup` project carries no `grep`, so
//      even a totally broken tag leaves one test selected and the CI job then
//      writes "verified" to the run summary. The reporter floors the count per
//      project and fails the run when it is not met. e2e/preview-coverage.ts has
//      the argument.
//
// ---------------------------------------------------------------------------
// THE CREDENTIALS
// ---------------------------------------------------------------------------
//
// Two, both from the environment, both absent from this file: the Vercel
// Protection Bypass secret and the app's own login password. e2e/preview.ts
// holds the whole story -- why the header and not the query parameter, why no
// bypass cookie, why https is enforced, and why trace/video/screenshot being off
// is load-bearing rather than a leftover from the local config.

import { defineConfig, devices } from '@playwright/test';
import { previewTarget, refuseUnvettedFlags } from './e2e/preview';
import { STORAGE_STATE } from './e2e/auth';
import type { TargetOptions } from './e2e/options';
import { PREVIEW_GREP } from './e2e/tags';

refuseUnvettedFlags(process.argv);

// NEVER TAKE THE PAGE SNAPSHOT IN THE FIRST PLACE. Playwright attaches an ARIA
// snapshot of the whole page to every failing test, which here is the client's
// projects and people; e2e/preview-artefacts.ts deletes it, and this stops it
// being produced at all. `_takePageSnapshot` in playwright/lib/index.js returns
// immediately when this is set, so the content never enters the runner's memory
// or reaches disk -- which is a better place to stand than deleting a file that
// briefly existed.
//
// SET HERE AND NOT IN THE CI JOB'S `env:`, because the config is the one thing
// every invocation loads. A developer's `npm run test:e2e:preview` gets it too,
// and there is no second copy to fall out of step. Environment rather than an
// option because Playwright exposes no option -- the public `errorContext` type
// is a field you read off an error, not a setting.
//
// The reporter stays as the backstop: this is one undocumented environment
// variable in somebody else's package, and the failure mode if a release renames
// it is silent.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = '1';

// Throws, here, if any of the three variables is missing or the URL is not a
// bare https origin. Config evaluation is before the first browser starts, so a
// misconfigured run costs a second and prints the names it needs.
const target = previewTarget();

// `<TargetOptions>` IS REQUIRED, not stylistic. Without the type argument
// `defineConfig` accepts only Playwright's own options and rejects
// `storeIsDisposable` in `use` -- which is the compiler doing exactly the right
// thing, because a custom option silently ignored is how this config would end
// up running with the local write behaviour against the client's database.
export default defineConfig<TargetOptions>({
  testDir: './e2e',
  fullyParallel: false,
  // ONE WORKER, and for a different reason from the local config's. There the
  // reason is correctness -- every spec shares one store and several write to
  // it. Here nothing writes, so parallelism would be safe; it is still one,
  // because the thing being hammered is a deployment a client may be using and
  // eight tests at once buys a few seconds of wall clock for a spike of load and
  // cold function invocations on somebody else's afternoon.
  workers: 1,
  // RETRIES ARE ON HERE AND OFF LOCALLY, and the difference is exactly the store.
  // Locally a retry restarts from a store the failed attempt may have dirtied, so
  // a green retry hides rather than fixes. Here the reset never runs, so a retried
  // test starts from the same place the first attempt did -- and the failures this
  // run is exposed to that the local one is not (a cold Vercel function, a Neon
  // connection, the public internet) are exactly the kind worth retrying. Only in
  // CI: locally a flake should be watched, not papered over.
  //
  // "NOTHING IN THIS RUN WRITES" IS NOT THE REASON, though it is what this comment
  // used to say. That is the premise `readOnlyStore` in e2e/fixtures.ts exists
  // BECAUSE it refuses to assume, and a retry would hand a test that does write
  // three attempts at it. What makes retries safe is the order of the guards, not
  // the premise: the browser-side abort stops the write on every attempt, and the
  // revision check fails every attempt too, so three attempts produce three
  // failures rather than three writes.
  retries: process.env.CI ? 2 : 0,
  forbidOnly: !!process.env.CI,
  // `list` for the run, plus the two things `list` cannot do: e2e/preview-coverage.ts
  // fails the run when the `@preview` filter selected almost nothing, and
  // e2e/preview-artefacts.ts deletes the page snapshot the runner writes next to
  // every failure. Neither is a formatting choice; both are load-bearing and
  // their own headers say why.
  //
  // REFERENCES BY PATH, because that is the only form Playwright's `reporter`
  // takes -- and a typo in one is not quiet, the config fails to load with
  // "Cannot find module". The classes are type-checked as `Reporter` where they
  // are declared; `e2e/` is in tsconfig.node.json.
  reporter: [['list'], ['./e2e/preview-coverage.ts'], ['./e2e/preview-artefacts.ts']],

  // Roomier than the local 90s/15s. A Vercel function that has scaled to zero
  // pays a cold start, Neon's compute may also be waking, and the round trip is
  // the public internet rather than loopback.
  timeout: 120_000,
  expect: { timeout: 20_000 },

  use: {
    baseURL: target.baseURL,
    extraHTTPHeaders: target.extraHTTPHeaders,

    // The two options from e2e/options.ts. `storeIsDisposable: false` is the one
    // that matters: it is what tells e2e/fixtures.ts that the thing on the other
    // end is a client's database and not a scratch one.
    storeIsDisposable: false,
    signInPassword: target.password,

    // OFF, and not merely inherited from the local config's preference for
    // assertion diffs over pictures. A trace records every request header
    // VERBATIM, which here means the bypass secret in a zip; a screenshot or a
    // video of a signed-in page is a picture of client contract values. There is
    // no `recordHar` either, for both reasons at once. `refuseUnvettedFlags` above
    // is what stops `--trace on` overriding this from a command line.
    screenshot: 'off',
    video: 'off',
    trace: 'off',
  },

  projects: [
    // NO `grep` ON THE SETUP PROJECT, on purpose. Playwright applies grep to
    // setup projects like any other, so a top-level `grep: /@preview/` would
    // filter this one out and every dependent project would run signed out --
    // failing at a landmark, with nothing pointing at the tag as the cause. The
    // filter therefore lives on the two projects it is about.
    { name: 'setup', testMatch: /auth\.setup\.ts$/, use: { ...devices['Desktop Chrome'] } },

    // AN ALLOWLIST OF FILES, not `testIgnore: /gate\.spec\.ts$/` as this had.
    // This is the only remote project that runs SIGNED IN, so it is the only one
    // whose tests could write to the client's store at all -- and an ignore-list
    // admitted every present and future `*.spec.ts` on the strength of the tag
    // alone. That was enough for the five files that exist and not for the sixth:
    // a new `@preview` spec that imported `test` from `@playwright/test` rather
    // than from e2e/fixtures.ts would run here with a live session and NEITHER
    // read-only guard. That is not a hypothetical slip -- e2e/gate.spec.ts does
    // exactly that import, deliberately, with a comment endorsing it, and the
    // reason it is safe there (no session) is the one thing that would not be true
    // here.
    //
    // So the tag decides which TESTS in these files run, and this decides which
    // FILES are eligible at all. Adding a third is a line in this config, which is
    // a decision somebody writes down rather than one they inherit by naming a
    // file `*.spec.ts`. e2e/preview-coverage.ts's floor covers the other
    // direction: removing a file here cannot quietly shrink the run.
    {
      name: 'chromium',
      dependencies: ['setup'],
      testMatch: [/smoke\.spec\.ts$/, /money\.spec\.ts$/],
      grep: PREVIEW_GREP,
      use: { ...devices['Desktop Chrome'], storageState: STORAGE_STATE },
    },

    // The counter-project, exactly as locally: no cookie, no dependency on
    // `setup`, so it cannot inherit one. Up here it is also the only thing that
    // has ever asked the deployment what it does with a request that has no
    // session.
    {
      name: 'chromium-unauthenticated',
      testMatch: /gate\.spec\.ts$/,
      grep: PREVIEW_GREP,
      use: { ...devices['Desktop Chrome'], storageState: { cookies: [], origins: [] } },
    },
  ],

  // NO `webServer`. The deployment is the server, and this is the difference that
  // makes the run worth having: the local config's disposable `next dev` is the
  // thing whose absence is being tested for.
});
