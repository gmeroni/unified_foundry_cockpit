# Test health audit, 31 Dec 2026

Scope: the e2e reload loop, coverage of the critical modules, flaky tests, dead code and CI time.
Measured on `main` at `801bd78` plus this branch. The laptop was running ten other sessions, so local
wall-clock times are 3–5× slower than CI and are quoted only as ratios.

## 1. The e2e "HMR hash mismatch" reload loop: fixed

**Cause.** `next dev` keeps its state in `.next/dev`. The e2e `webServer` was `npm run dev`, so it shared that
directory with a developer's own `next dev` and with `next build` in the same folder. When a second process
rewrites `.next/dev` under a running server, Next answers every HMR connect with `reloadPage`; the page
reloads, reconnects, is told to reload again, and `auth.setup.ts` never settles.

**Fix.** `playwright.config.ts` sets `COCKPIT_DIST_DIR=.next-e2e` for the `webServer` only, and
`next.config.ts` turns it into `distDir`. The e2e dev server now owns `.next-e2e/dev`; nothing else writes
there. Unset everywhere else, so dev, build and Vercel keep `.next`. `.next-e2e` is added to `.gitignore`,
`.prettierignore` and the ESLint ignores.

**Checked.** With the config in place the e2e server wrote `.next-e2e/dev` and left `.next` untouched.
`e2e/smoke.spec.ts` passed 12/12 and `e2e/frame.spec.ts` ran 8/9 against it, after a `next build` had
rewritten `.next` in the same checkout (see 5.1 for why that build stopped at its type check). The one
`frame.spec.ts` failure was `page.goto: net::ERR_ABORTED` on a cold `/data` compile, on a machine at full load; it
is a dev-compile reload, not the hash-mismatch loop (the loop hangs setup; this was one test). It is listed in 3.

**Not done.** A running `next dev` in the same folder still works, because it now writes `.next/dev` and the
e2e server writes `.next-e2e/dev`. `next dev` still allows one server per project directory, per
AGENTS.md; that check is on the directory, not on `distDir`, and was not re-tested here.

## 2. Coverage

`npm run coverage` (v8, whole suite): lines 88.4 %, branches 81.5 %, functions 90.7 %; 257 files, 4296 tests.
Critical areas, by what is left uncovered:

| Module                                          | Lines    | Branches | Verdict                                                   |
| ----------------------------------------------- | -------- | -------- | --------------------------------------------------------- |
| `db/pg.ts`                                      | 72.3     | 62.6     | was the weakest critical file                             |
| `src/state/persistence.ts`                      | 82.7     | 69.9     | below on branches                                         |
| `server/auth/page-guard.ts`                     | 64.3     | 75.0     | thin wiring, see below                                    |
| `server/auth/guard.ts`                          | 0        | n/a      | wiring only (`openStore`, `adminStore`)                   |
| `src/features/timelines/state/apply.ts`         | 81.9     | 63.8     | owned by tl-robustness                                    |
| `src/features/timelines/state/api.ts`           | 44.4     | 41.3     | owned by tl-robustness                                    |
| `db/snapshot.ts`, `db/store.ts`, `src/engine/*` | above 85 | above 80 | fine; `engine/rollup.ts` has 50 % branches on 100 % lines |

Every other file under `server/auth`, `db/` and `src/engine` is at or above 80 % lines.

**Tests added** (no production code touched):

- `db/pg.neon.test.ts` (16 tests): the Neon path against a scripted fake driver. The three startup refusals
  (`extra_float_digits < 1`, non-read-committed isolation, non-ISO `DateStyle`) and the Date-object refusal, each
  asserting the pool is closed; `sslmode=disable` on a non-local host refused before any connection; the
  transaction wrapper (commit, rollback with the original error rethrown, **a failed ROLLBACK destroys the
  connection**, a failed COMMIT is rolled back); the batch size check; the idle-client error handler.
- `src/state/persistence.paths.test.ts` (28 tests): malformed import JSON; the write-scope 403 (adopt the stored
  copy, announce, report `conflict`); a plain 403 and a non-JSON 403; the mirror purge on 401/403; network
  error, non-Error rejection and the save deadline (words, not "aborted"); `If-Match` carries the adopted
  revision and follows the server's; boot adoption and the one-shot first snapshot for an empty store; the
  autosave debounce, idempotent init, recovery event, unserialisable snapshot refused without sending, `saveNow`;
  `localStorage` that throws; unreadable import file.

`db/pg.ts` still has uncovered lines in the PGlite data-dir lock handling (stale/foreign holder messages, race
branches). Those need real processes and are covered by `db/pg.test.ts`'s spawn tests only in part; left alone.

`server/auth/guard.ts` and `page-guard.ts` are one-line wrappers over `access.ts`, which is covered. A test would
mock the store and assert the mock. Not worth it.

## 3. Flaky tests

- **Unit suite, three full runs** (`vitest run`, 262 files, 4397 tests, 264–280 s each): runs 1 and 3 green; run 2
  failed twice. Both are root-caused and fixed in this PR:
  1. `server/auth/auth0.test.ts` "accepts real random secrets": drew 200 random 16-byte hex secrets and required
     every one to clear the 96-bit entropy floor. A random 32-character hex string falls below it about once in
     10 000 (200 000 draws measured), so the test failed one run in fifty. Not a production bug (a real operator is
     refused with a clear message one time in 10 000), but the floor is a poor fit for the shortest secret it
     allows; sec-pass2 may want to lower it to ~88 bits or require 64 hex characters. Fix: the test uses two fixed
     16-byte hex secrets and keeps random draws for the 32-byte hex and base64 shapes (0 failures in 200 000).
  2. `PortfolioView.test.tsx` "the factory band shows its four": the view reads preferences for the user in the
     `/access` answer, and until it lands `useUserPrefs('')` returns a throwaway cell. `mount()` waited for the
     feed, not for `/access`, so on a loaded machine the Tabular click went to the throwaway cell and was lost
     when the real one arrived. Fix: `mount()` now waits until the access body has been read. **Product note:** a
     real user who clicks Tabular within a few milliseconds of load hits the same window and loses the click;
     ux-planning could disable the mode switch until access has loaded.
- **Load sensitivity, not flakes:** a fourth full run, made while ten sessions shared the laptop, timed out in
  `db/store.test.ts` ("does not re-bootstrap"), `archiveAndShift.test.tsx` ("still found by search") and the first
  test of this PR's new `persistence.paths.test.ts` (given a 30 s timeout). All pass alone and in CI. They fail on
  the 5 s default under CPU starvation, so a loaded local run is not a signal.
- **CI history** (`gh run list`, 12 most recent `ci.yml` runs): the only red runs are PR-specific (three on
  `sec/session`, two Dependabot bumps), each failing the same jobs on every attempt: real breakage, not flakes.
  `retries` is `0` in `playwright.config.ts`, so a flaky e2e spec would show as a red run; none did on `main`.
- **One local candidate:** `frame.spec.ts` "frame is identical on every route at 1280px" failed once with
  `page.goto: net::ERR_ABORTED; maybe frame was detached?` on `/data`. Next's dev server does a full reload when
  the first compile of a route finishes late; a `goto` that straddles it is aborted. It appeared under heavy
  machine load and not in CI. Fix if it ever reaches CI: warm the route (a `request.get`) in `auth.setup.ts`
  before the page tests, not a longer timeout.

## 4. Dead code

No dependency added. Method: a script over `src/`, `server/`, `db/`, `app/`, `scripts/` and `e2e/` listing every named
export with no importer outside its own file, split by whether a test imports it.

- **Dead (no reference anywhere):** `inTolerance` (`src/features/team/gap/cockpitModel.ts`), `RestoreIcon`
  (`src/features/timelines/board/boardIcons.tsx`), `BASELINE_H` (`src/features/timelines/gantt/geometry.ts`),
  `processIdentityEnv` (`server/auth/identity.ts`). Not removed: three of the four sit in files other sessions
  are editing. Safe deletions for whoever owns them.
- **Exported only to be used in the same file:** 491 names, almost all `type`/`interface`. Harmless; the
  `export` keyword is just noise.
- **Exported for tests only:** 238 names (`e2e` 39, `db` 36, `server/auth` 25, ...). Normal for seams; no action.
- **Orphan files** (a `src/`, `server/` or `db/` module whose name no import mentions): none.

## 5. Findings for others

1. **`next build` stops at the type check in this Windows worktree.** `app/api/csp-report/route.ts` exports
   `summarise` and `summariseAll`, and Next's generated route validator (`.next/types/app/api/csp-report/route.ts`)
   rejects a route module that exports anything but handlers and route config. CI's `npm run build` passes on Linux
   for the same commit, so this may be Windows-only or version-dependent; **not verified on Linux and not
   fixed here**, because the fix moves code another session may be editing (move both functions into a sibling
   module such as `server/csp.ts`; `route.test.ts` is their only importer). It matters because it breaks
   `npm run build` locally and `.next/types` then poisons `npm run typecheck` until `.next` is deleted.
2. **High-severity `npm audit` finding on a clean install:** `js-yaml` 4.0.0 – 4.3.2 (GHSA-2xrw-5p2q-h55j, high), plus
   two moderate `minimatch` advisories, all dev-tool transitive. Belongs to deps-triage.

## 6. CI time

Latest green run (PR `design/fill-tier`), job durations in seconds:

| Job                         | s                   |
| --------------------------- | ------------------- |
| e2e 1/4 · 2/4 · 3/4 · 4/4   | 241 · 269 · 82 · 47 |
| unit 1–4/4                  | 63 · 86 · 77 · 74   |
| unit (Postgres race proofs) | 58                  |
| static                      | 58                  |
| build + production gate     | 53                  |

Wall clock is the slowest e2e shard, about five minutes, and the shards are unbalanced 5:1. Ideas, in order of value:

1. **Rebalance the e2e shards.** Playwright shards by spec file when `fullyParallel` is off, and
   `timelines.spec.ts` (30 tests), `timelines-authz.spec.ts` (24), `authz.spec.ts` (16) and `page-access.spec.ts` (15)
   land together. Splitting the two Timelines files in half, or moving to five shards, should bring the slowest to
   about 150 s: **−90 s** on the critical path, at the cost of one more 40 s setup/browser install in parallel.
2. **Cache the Playwright browser.** `playwright install --with-deps chromium` costs 16–24 s in each of the
   four e2e jobs, 80 s of runner time per run. `actions/cache` on `~/.cache/ms-playwright` keyed on the
   Playwright version drops it to seconds. No wall-clock change today, but it is free.
3. **jsdom start-up.** The unit run reports jsdom created 69 times, 345 s of summed worker time, 32 % of tracked
   time (local numbers). Vitest suggests `isolate: false` or `pool: 'vmThreads'` for the jsdom project; either
   trades file isolation for speed, and this suite resets module state by hand in places, so try it behind a
   branch and watch for order-dependent failures before adopting it. Not changed.
4. **`build + production gate` repeats the typecheck** `static` already ran (17 s, noted in `ci.yml`). Deliberate;
   leave.

Not changed in this PR: CI configuration, because the sharding change needs a CI run to prove and test-health
should not edit `.github/workflows/ci.yml` without a green run to show for it.

## 7. Nothing enforces green

`main` went red when #103 merged a TS2783 in `src/features/demand/estimateGridCsv.test.ts`, and stayed red:
every later PR inherits a failing `static` and `build` job. The repo has no branch protection and
`allow_auto_merge` is off, so a merge on red is one command and nothing stops it.

Cheapest guard, in order:

1. **Branch protection on `main` with required checks** (`static`, `build + production gate`, the four `unit`
   shards, `unit (real Postgres race proofs)`, the four `e2e` shards, `e2e coverage floor`). Settings change, a
   decision for the user (this audit changes no GitHub settings). Without "require branches to be up to date" a PR
   can still pass against an older main, which is how #103 can have been green when it merged.
2. **A `merge_group`/`push` red alert**: the existing `push` run on `main` already fails; a workflow step that
   opens an issue or notifies on a red `main` makes the breakage visible within minutes rather than at the next PR.
3. **Session rule** (in force now): merge only when every job on the PR's latest head is green.

## 8. A concurrency test that failed on this PR's first CI run

`db/concurrency.test.ts` "two administrators demoting each other … 20 rounds" failed once with
`round 1 setup: expected 1 to be 2`, a file this PR does not touch. Recorded as a possible flake; see the
re-run result in the PR.
