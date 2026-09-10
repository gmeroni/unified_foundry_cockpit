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
// WHY IT IS A TEST RATHER THAN A NOTE IN THE BACKLOG
// ---------------------------------------------------------------------------
//
// Because the backlog is where the last version of this went, as a comment,
// and it was wrong for months. A claim about what a public URL exposes has to
// be executable or it is decoration. This one is, and it is red until somebody
// makes it true.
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
// public chunk and costs a few pinned strings.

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
    it(`shares no ${label} with the live dataset`, () => {
      const overlap = overlapOf(pick(seed()), pick(dataset()));
      expect(
        { [label]: overlap.length, sample: overlap.slice(0, 3).map(redact) },
        `${overlap.length} ${label} in the committed seed are the REAL ones. ` +
          'src/state/store.ts imports the seed at module scope, so it is in a client chunk, ' +
          "and server/auth/gate.ts's PUBLIC_PREFIXES serves /_next/static/ with no session. " +
          'See this file’s header for what fixing it costs -- renaming is numerically inert.',
      ).toEqual({ [label]: 0, sample: [] });
    });
  }

  it('shares no rate-card value with the live dataset', () => {
    // The expensive half. Every one of these feeds `src/engine/cost.ts`, so
    // changing them moves the oracle -- which is exactly why it is a separate
    // change and why this assertion is last.
    const seedRates = seed().rateConfig as unknown as Record<string, unknown>;
    const liveRates = dataset().rateConfig as unknown as Record<string, unknown>;
    const identical = Object.keys(seedRates).filter((k) => {
      const a = seedRates[k];
      return typeof a === 'number' && a === liveRates[k];
    });
    expect(
      identical.length,
      `${identical.length} rate-card values in the committed seed are the REAL day rates. ` +
        'Changing these moves every euro figure in the suite and the 587-line oracle ' +
        'baseline, so do it deliberately and diff the oracle.',
    ).toBe(0);
  });

  it('carries no email address at all', () => {
    // Nothing puts one there today. This is the cheap guard against the next
    // person adding a contact field to `resource` and regenerating.
    const found = JSON.stringify(seed()).match(/[\w.+-]+@[\w.-]+\.\w+/g) ?? [];
    expect(found.map(redact)).toEqual([]);
  });
});
