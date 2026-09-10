// The signed-OUT half of the suite, pointed at the DEPLOYED PREVIEW.
// `npm run test:e2e:preview`.
//
// WHY THIS EXISTS. Everything the migration plan calls "verified" was verified
// against `next dev` and an in-memory PGlite database. The deployed artefact --
// a Next production build, on Vercel's runtime, talking to Neon over WebSocket,
// behind the production Content-Security-Policy -- had never been opened by a
// test. Those are four different things from the four the local suite
// exercises, and `npm run build` proves only that the code compiles.
//
// WHY A SECOND CONFIG FILE RATHER THAN A BRANCH INSIDE THE FIRST. A conditional
// config is a config that does the wrong thing when the condition is wrong, and
// the wrong thing here is a suite that edits cells and manufactures write
// conflicts running against 23 real client projects. Two files means
// `npm run test:e2e` is ALWAYS the disposable local store, `npm run
// test:e2e:preview` is ALWAYS the deployment, and neither can become the other
// because an environment variable happened to be exported in a shell.
//
// AT THE REPO ROOT, next to its sibling, and not in e2e/ where the rest of this
// machinery lives. Playwright resolves `testDir` relative to the config file
// but a `storageState` path relative to the working directory, so a config in
// e2e/ would have made those two disagree in a way that only shows up as a 401.
//
// ===========================================================================
// PHASE 6 TOOK THE SIGNED-IN HALF AWAY, AND IT IS NOT COMING BACK CHEAPLY
// ===========================================================================
//
// This config used to declare three projects. Two of them signed in:
// `setup` typed `COCKPIT_PREVIEW_PASSWORD` into the app's own login form, and
// `chromium` then ran e2e/smoke.spec.ts and one test from e2e/money.spec.ts
// against the deployment with that session.
//
// THERE IS NO PASSWORD. Auth0 owns identity and this deployment accepts only
// passkeys, so the credential is a private key inside an authenticator and the
// ceremony happens on Auth0's origin. Three ways out were considered and all
// three are worse than the honest gap:
//
//   * MINT A SESSION COOKIE, as e2e/auth.ts does locally. It needs the
//     deployment's `AUTH0_SECRET`, which is the key that encrypts every live
//     session -- giving it to a CI runner is strictly worse than the password
//     was, because it forges sessions rather than obtaining one.
//   * DRIVE A REAL PASSKEY SIGN-IN with Chromium's virtual authenticator, which
//     e2e/real-auth.spec.ts does have the machinery for. A virtual
//     authenticator can only use a credential IT created, so this means
//     registering a new passkey -- i.e. creating a new Auth0 user on the real
//     tenant on every CI run, each of whom lands in the client deployment's
//     approval queue as a `pending` row somebody then has to delete. And the
//     result would be a `pending` user, who can see nothing, so it would verify
//     no more than the signed-out tests below already do.
//   * PASTE A LIVE SESSION COOKIE from a human's browser into a secret. It is a
//     bearer token to real client contract values, sitting in a dotfile or a CI
//     secret, and `server/auth/auth0.ts` gives it an eight-hour absolute
//     lifetime -- so it is useless to a scheduled job and would be re-pasted by
//     hand, which is how a credential ends up in a shell history.
//
// SO THE GAP IS DECLARED INSTEAD. e2e/preview-coverage.ts carries one sentence
// in its `unavailable` list, printed on stderr at the start AND the end of
// every run, saying that nothing here checked the deployed app signed in. It
// does not fail the run -- a structural absence is not a regression, and a
// permanently red job is a job people stop reading -- and it cannot be mistaken
// for a tick either.
//
// WHAT IS LOST, PRECISELY, so nobody has to guess: that the deployed build can
// read Neon, render the five views, and format money in production. What is
// KEPT is the file this run always mattered most for.
//
// ---------------------------------------------------------------------------
// WHAT RUNS
// ---------------------------------------------------------------------------
//
// e2e/gate.spec.ts, entire. Signed out, so it asserts nothing about the dataset
// and could not write to it if it tried. With Vercel's protection bypassed, a
// 401 or a 303 to `/auth/login` can only have come from THIS app's gate -- and
// it newly proves three things no local run can:
//
//   * that the app's OWN gate is the thing refusing. Without the bypass secret
//     every request gets a 302 to vercel.com/sso-api and the deployment looks
//     protected whether `proxy.ts` runs or not.
//   * the PRODUCTION Content-Security-Policy, in a browser. The local suite runs
//     `next dev`, so the header it checks is the development policy; the
//     production one differs by three directives (`server/auth/gate.ts` names
//     them).
//   * that `proxy.ts` is wired up in a real Next build. It is a file convention,
//     so nothing imports it; a rename or a Next major that stopped reading it
//     would leave every unit test green. `scripts/check-gate.mjs` asks the same
//     question of a local production build, which is the faster loop; this asks
//     it of the artefact that is actually deployed.
//
// FOUR LAYERS STILL ENFORCE THE BOUNDARY, and they matter less than they did
// only because nothing signs in any more -- which is a reason to keep them
// rather than to relax them, since the day somebody restores a signed-in
// project is the day they all become load-bearing again:
//
//   1. `grep: PREVIEW_GREP` on the spec project. An untagged test cannot be
//      selected, so "local only" is what anything new gets by default.
//   2. `storeIsDisposable: false` in `use`. e2e/fixtures.ts reads it: the reset
//      every local test performs is switched OFF and `readOnlyStore` is switched
//      on. It covers the specs that IMPORT that module, which e2e/gate.spec.ts
//      deliberately does not -- so today it covers nothing that runs, and its
//      value is entirely against the next spec somebody adds here.
//   3. `refuseUnvettedFlags` below. An allowlist of command-line flags;
//      e2e/preview.ts has the reason for each.
//   4. `PreviewCoverage`, the reporter. Layers 1 to 3 all fail towards "runs
//      less", and the failure mode of running less is a GREEN run that verified
//      nothing. e2e/coverage-floor.ts has the argument.
//
// ---------------------------------------------------------------------------
// THE CREDENTIAL
// ---------------------------------------------------------------------------
//
// One, from the environment, absent from this file: the Vercel Protection
// Bypass secret. It gets past Vercel's front door and authenticates nobody to
// this app -- every request this run makes is a stranger's. e2e/preview.ts
// holds the whole story: why the header and not the query parameter, why no
// bypass cookie, why https is enforced, and why trace/video/screenshot being
// off is load-bearing rather than a leftover from the local config.

import { defineConfig, devices } from '@playwright/test';
import { previewTarget, refuseUnvettedFlags } from './e2e/preview';
import type { TargetOptions } from './e2e/options';
import { PREVIEW_GREP } from './e2e/tags';

refuseUnvettedFlags(process.argv);

// NEVER TAKE THE PAGE SNAPSHOT IN THE FIRST PLACE. Playwright attaches an ARIA
// snapshot of the whole page to every failing test; e2e/preview-artefacts.ts
// deletes it, and this stops it being produced at all. `_takePageSnapshot` in
// playwright/lib/index.js returns immediately when this is set, so the content
// never enters the runner's memory or reaches disk -- which is a better place to
// stand than deleting a file that briefly existed.
//
// STILL SET NOW THAT NOTHING SIGNS IN, and the reason is narrower than it was: a
// signed-out page carries no dataset, so the snapshot holds a redirect rather
// than the client's projects. What it would still hold is the request headers'
// worth of context around a failure, and the switch costs nothing.
//
// SET HERE AND NOT IN THE CI JOB'S `env:`, because the config is the one thing
// every invocation loads. Environment rather than an option because Playwright
// exposes no option -- the public `errorContext` type is a field you read off an
// error, not a setting.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = '1';

// Throws, here, if either variable is missing or the URL is not a bare https
// origin. Config evaluation is before the first browser starts, so a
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
  // the premise.
  retries: process.env.CI ? 2 : 0,
  forbidOnly: !!process.env.CI,
  // `list` for the run, plus the two things `list` cannot do: e2e/preview-coverage.ts
  // fails the run when the `@preview` filter selected almost nothing AND prints
  // what this run structurally could not check, and e2e/preview-artefacts.ts
  // deletes the page snapshot the runner writes next to every failure. Neither is
  // a formatting choice; both are load-bearing and their own headers say why.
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

    // The option from e2e/options.ts: what tells e2e/fixtures.ts that the thing
    // on the other end is a client's database and not a scratch one. Nothing
    // that runs today reads it -- e2e/gate.spec.ts imports `test` straight from
    // Playwright -- and it is set anyway, because the next spec added here will.
    storeIsDisposable: false,

    // OFF, and not merely inherited from the local config's preference for
    // assertion diffs over pictures. A trace records every request header
    // VERBATIM, which here means the bypass secret in a zip. There is no
    // `recordHar` either. `refuseUnvettedFlags` above is what stops `--trace on`
    // overriding this from a command line.
    screenshot: 'off',
    video: 'off',
    trace: 'off',
  },

  projects: [
    // ONE PROJECT. No `setup`, and therefore no signed-in project either --
    // the header works through why and what that costs.
    //
    // AND NO `setup` MEANS ONE HAZARD IS GONE. e2e/preview-coverage.ts was
    // written because the setup project deliberately carried no `grep`, so a
    // totally collapsed tag still left ONE test selected and the run reported
    // `1 passed` and exited 0. With one grepped project a collapse now selects
    // zero and Playwright's own "no tests found" guard fires too. The floor
    // stays: two guards for a failure that once shipped a "verified" summary is
    // the right number, and the floor is also what catches a PARTIAL collapse,
    // which "no tests found" never sees.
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
