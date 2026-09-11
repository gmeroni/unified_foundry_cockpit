// DOES THE COMMITTED DEMO SEED CARRY REAL CLIENT DATA?
//
// It does. This file is the measurement, and it FAILS on purpose.
//
// ---------------------------------------------------------------------------
// WHY THIS EXISTS
// ---------------------------------------------------------------------------
//
// `src/state/seed.generated.json` is imported at module scope by
// `src/state/store.ts`, so it is in a CLIENT CHUNK -- and
// `server/auth/gate.ts`'s `PUBLIC_PREFIXES` serves `/_next/static/` with no
// session, no role and no `X-Robots-Tag`. Whatever is in the seed is readable
// by anyone who can reach the deployment.
//
// That prefix's docblock used to certify the seed was safe: "its euro figures,
// project names and role labels are invented throughout; nothing in it
// identifies the engagement" -- two lines under a sentence instructing the
// reader to check rather than assume. Nobody had. A security review of Phase 6
// checked, and every clause was false.
//
// ---------------------------------------------------------------------------
// A RATCHET, NOT A PERMANENT RED. THIS WAS ARGUED AND CHANGED.
// ---------------------------------------------------------------------------
//
// The first version of this file failed outright, on the reasoning that a
// green suite over a measured disclosure is the false green this project keeps
// being bitten by. A code review pushed back with this repository's own words,
// and was right: `.github/workflows/ci.yml` says "a permanently red repository
// trains people to ignore red", and `e2e/coverage-floor.ts` says "a
// permanently red job teaches people to ignore it". The principle had been
// applied to the CI job and the reporter and then broken here.
//
// The concrete harm was specific, not stylistic. `data/` exists on exactly one
// machine, so a permanent failure would make `npm test` exit 1 for the only
// person who can fix it -- and the phase gate is a single `&&` chain, so from
// then on every OTHER failure in 900-odd tests would be behind a red they had
// been taught to expect.
//
// So: the overlap is PINNED at what it measures today, and the assertion is
// that it does not GROW. Regenerating the seed carelessly, or adding a new
// real name, goes red immediately. Removing them ratchets the numbers down.
// And `console.warn` fires on EVERY run, green or not, so the open blocker
// cannot be forgotten by being quiet -- which is the property the failing
// version was really buying.
//
// THE ZERO-TOLERANCE VERSION STILL EXISTS, where the blocker actually bites:
// `npm run check:seed` asserts a flat zero and is a pre-deploy step, beside
// `npm run check:gate`. README.md's runbook has the order. A disclosure that
// only matters on a public URL is checked before there is one.
//
// IT SKIPS WHERE THE ANSWER CANNOT BE KNOWN. `data/` is gitignored and does
// not exist in CI, so there is nothing to compare against there and this file
// skips -- LOUDLY, with a warning, on the pattern db/concurrency.test.ts
// established. That is deliberate and it is the right way round: the person
// who can see the failure is exactly the person holding the real dataset, and
// they are the only person who can fix it.
//
// ---------------------------------------------------------------------------
// WHAT FIXING IT MEANS, so the next reader does not start and stop
// ---------------------------------------------------------------------------
//
// Regenerate `db/seed.sql` with synthetic values, then `npm run gen:seed`.
// Two halves, with very different costs:
//
//   * NAMES ARE NUMERICALLY INERT. Renaming resources, projects, skill
//     profiles and SOW codes changes no euro figure at all, as long as the ids
//     and every number stay exactly as they are. What it does move is the
//     handful of ACCESSIBLE NAMES `e2e/money.spec.ts` and
//     `e2e/estimate-edit.spec.ts` pin, which the suite will name for you.
//     This is the half that carries the PII, and it is the cheap half.
//   * THE RATE CARD IS NOT INERT. Four of its seven values are the live ones,
//     and changing them moves every figure in `e2e/money.spec.ts`, the whole
//     of `src/engine/oracle.test.ts`, and the 587-line oracle baseline. Do it
//     as its own change, with the oracle diffed deliberately.
//
// Do the first half first. It removes twelve real colleagues' names from a
// public chunk and costs a few pinned strings -- and every number below it
// ratchets down to zero as you go.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { seedState } from '../src/state/seed';
import type { AppState } from '../src/domain/types';

// UNDER `db/` AND NOT `src/state/`, which is where this started. `src/` is
// type-checked a second time by tsconfig.browser.json with NO node types --
// that is the guard rail stopping `node:fs` reaching a component -- so a test
// that has to read `data/cockpit-state.json` off disk cannot live there. `db/`
// is the node project, and `db/seed.test.ts` next door already imports
// `seedState` for the same reason: the seed is db/seed.sql's output.
//
// `seedState()` RATHER THAN THE JSON DIRECTLY, so this compares the same value
// the client store actually receives, and so the literal type of a committed
// JSON file does not have to unify with `AppState` for the comparison to
// type-check.

const LIVE_FILE = path.resolve(process.cwd(), 'data', 'cockpit-state.json');

function readLive(): AppState | null {
  try {
    return JSON.parse(readFileSync(LIVE_FILE, 'utf8')) as AppState;
  } catch {
    return null;
  }
}

const live = readLive();

const SKIP_NOTE =
  'no data/cockpit-state.json, so NOTHING here checked whether the committed demo seed ' +
  'carries real client names, project names, role labels or day rates -- and that seed is ' +
  'served to anyone at all under /_next/static/. Run this where the live dataset is.';

if (live === null) {
  // A skipped describe is easy to miss in a 900-test summary, and a false green
  // on this particular question is the whole thing the file exists to prevent.
  console.warn(`[seed-overlap] SKIPPED: ${SKIP_NOTE}`);
}

const norm = (value: unknown): string =>
  String(value ?? '')
    .trim()
    .toLowerCase();

/**
 * The overlapping values, as a COUNT and a redacted sample.
 *
 * NEVER THE VALUES THEMSELVES. This file's whole subject is client and
 * personnel data escaping into a public artefact, and a test failure that
 * printed the names would put them in CI logs, terminal scrollback and
 * whatever captures those -- reproducing the leak in the course of reporting
 * it. `redact` keeps the shape (so "12 of 12" is legible as real rather than
 * as a bug in the comparison) and nothing else.
 */
function redact(value: string): string {
  return value.replace(/[^\s|-]/g, '#');
}

function overlapOf(seedValues: readonly unknown[], liveValues: readonly unknown[]): string[] {
  const live = new Set(liveValues.map(norm).filter(Boolean));
  return [...new Set(seedValues.map(norm).filter(Boolean))].filter((value) => live.has(value));
}

/**
 * WHAT THE OVERLAP IS TODAY, measured on 2026-09-10.
 *
 * A CEILING, NOT A TARGET. The assertions below are `<=`, so the suite is
 * green at these numbers, red the moment any of them grows, and green again
 * when they are lowered. Lower them as the fix lands; never raise one to make
 * a run pass -- raising one is the act this file exists to make visible.
 *
 * Zero is the goal and `npm run check:seed` is where zero is enforced.
 */
const BASELINE: Readonly<Record<string, number>> = {
  // Scrubbed 2026-09-10 by `scripts/scrub-seed.mjs`: every identifier in the
  // demo seed is now invented. Lowered from 12/7/9/2 the moment that landed --
  // a ratchet left at the old numbers is not a ratchet, it is permission to put
  // them back.
  'resource names': 0,
  'project names': 0,
  'skill labels': 0,
  'SOW codes': 0,
  // Scrubbed 2026-09-11: the card is 400/800/500/1100/380/900, every value a
  // round hundred so it reads as illustrative. Lowered from 4 for the same
  // reason as the row above -- and note it was 4 of SIX real values, not four:
  // the newFlex pair was 395/840 against a live 394/841, which this check calls
  // clean because it tests equality, and which is a rounding rather than a
  // scrub. All six were replaced. This was the last row keeping
  // `npm run check:seed` non-zero; it now exits 0.
  'rate-card values': 0,
};

/**
 * Printed on EVERY run where the comparison is possible, green or not.
 *
 * This is the half the failing version was really buying, and it is kept
 * without the cost: a green suite must not be the same thing as "no open
 * disclosure". `console.warn` rather than an assertion, because the assertions
 * are ratchets now and a ratchet at its ceiling is quiet by design.
 */
if (live !== null) {
  const total = Object.values(BASELINE).reduce((a, b) => a + b, 0);
  console.warn(
    `[seed-disclosure] OPEN BLOCKER: ${total} values in the committed demo seed are still the ` +
      'REAL ones, and that seed ships in an unauthenticated /_next/static/ chunk. ' +
      'docs/backlog.md has the fix; `npm run check:seed` is the zero-tolerance version.',
  );
}

describe.skipIf(live === null)('the committed demo seed is served to the internet', () => {
  /**
   * Everything is computed INSIDE an `it`, and that is not a style choice.
   *
   * `describe.skipIf` skips the TESTS; the callback body still runs at
   * collection time. A first version of this file did the comparison there,
   * against `live as AppState` -- which is `null` in CI, where `data/` does
   * not exist. The result was not a skip: it was a collection failure,
   * `Cannot read properties of null`, on the one machine the file was
   * supposed to stay quiet on.
   *
   * Measured, not reasoned: `mv data/cockpit-state.json ...` and re-run gave
   * `Test Files 1 failed | Tests no tests`. Now it gives a clean skip.
   */
  const dataset = (): AppState => live as AppState;
  const seed = (): AppState => seedState();

  // Each case picks the VALUES rather than the rows, so the four collections
  // -- which share no common row type -- do not have to be unified into one.
  const CASES: ReadonlyArray<readonly [string, (state: AppState) => readonly unknown[]]> = [
    ['resource names', (s) => s.resources.map((r) => r.name)],
    ['project names', (s) => s.projects.map((p) => p.name)],
    ['skill labels', (s) => s.skillProfiles.map((p) => p.name)],
    ['SOW codes', (s) => s.sows.map((w) => w.code)],
  ];

  for (const [label, pick] of CASES) {
    it(`shares no MORE ${label} with the live dataset than it did`, () => {
      const overlap = overlapOf(pick(seed()), pick(dataset()));
      expect(
        overlap.length,
        `${overlap.length} ${label} in the committed seed are the REAL ones, and the pinned ` +
          `baseline is ${BASELINE[label]}. Going UP means the seed was regenerated from live ` +
          'data or a real value was added -- fix that. Going DOWN means somebody is doing the ' +
          'work; lower the number in BASELINE. src/state/store.ts imports the seed at module ' +
          "scope, so it is in a client chunk, and server/auth/gate.ts's PUBLIC_PREFIXES " +
          'serves /_next/static/ with no session.' +
          (overlap.length > 0
            ? ` Redacted sample: ${overlap.slice(0, 3).map(redact).join(', ')}`
            : ''),
      ).toBeLessThanOrEqual(BASELINE[label]);
    });
  }

  it(`shares no more rate-card values with the live dataset than it did`, () => {
    // Titled like its four siblings above, which say "no MORE ... than it did".
    // It used to read 'shares no rate-card value', which claimed zero while
    // asserting `<= 4` -- the one title in this file that had drifted out of
    // the convention the rest of it keeps.
    //
    // Every one of these feeds `src/engine/cost.ts`. Changing them moves the
    // seed's pinned euro assertions (src/state/seed.test.ts,
    // src/engine/oracle.test.ts) -- but NOT data/oracle-baseline.txt, which
    // scripts/oracle-live.mjs builds from data/cockpit-state.json, the live
    // store. The claim in this file's failure message that it moves the
    // 587-line oracle baseline was wrong, and is corrected below.
    const seedRates = seed().rateConfig as unknown as Record<string, unknown>;
    const liveRates = dataset().rateConfig as unknown as Record<string, unknown>;
    const identical = Object.keys(seedRates).filter((k) => {
      const a = seedRates[k];
      return typeof a === 'number' && a === liveRates[k];
    });
    expect(
      identical.length,
      `${identical.length} rate-card values in the committed seed are the REAL day rates, ` +
        `and the pinned baseline is ${BASELINE['rate-card values']}. Changing these moves ` +
        'every euro figure the suite pins against the seed, so re-derive each one as ' +
        'MD x rate rather than copying the new output -- the man-days and the tier ' +
        'assignments must not move at all. data/oracle-baseline.txt is NOT affected: ' +
        'it is built from the live store, not from the seed.',
    ).toBeLessThanOrEqual(BASELINE['rate-card values']);
  });

  it('carries no email address at all', () => {
    // Nothing puts one there today. This is the cheap guard against the next
    // person adding a contact field to `resource` and regenerating.
    const found = JSON.stringify(seed()).match(/[\w.+-]+@[\w.-]+\.\w+/g) ?? [];
    expect(found.map(redact)).toEqual([]);
  });
});
