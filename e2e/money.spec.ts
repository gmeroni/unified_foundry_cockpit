// THE BROWSER ORACLE. Pins every euro figure the five routes render off db/seed.sql.
//
// Nothing here describes intent. Every string below was READ OUT OF THE RUNNING
// APP and written down; none of it was calculated, and none of it was copied
// from the migration plan (whose figures come from the live client store, which
// is a different dataset and must never appear in a tracked file). If a number
// moves, that is either a bug or a deliberate decision that has to be re-pinned
// here in the same commit. Same discipline as src/engine/oracle.test.ts, one
// layer out: the oracle pins what the engine COMPUTES, this pins what the DOM
// actually SHOWS -- the formatter, the roll-up wiring and the view are all
// between the two, and Phase 2 rewrites the boot path that connects them.
//
// The figures reconcile with the engine oracle, which is the point of pinning
// them at all:
//   300,080 + 95,000 + 66,050 + 157,350 = 618,480  (funding sources -> total)
//   oracle baselineValue 300,080 -> the EOS Core row
//   oracle pipelineValue  95,000   -> the EOS Growth row
//   oracle sowEffective SOW-A1 157,350 -> the D&A row
//   oracle contracted 523,480 + pipeline 95,000 = 618,480 -> €618,480 rounded
//
// The zeroes on Contract are real and worth pinning precisely BECAUSE they are
// surprising. deriveOfficialContract works in the CLIENT ESTIMATE, not the
// engine's computed cost, and the committed seed carries no client estimates --
// so every official figure is legitimately €0 while the cost-derived funding
// breakdown on the same page is not. A non-zero here would mean the seed gained
// estimates or the roll-up started reading the wrong source.
//
// ---------------------------------------------------------------------------
// NONE OF THE PINS ABOVE IS `@preview`, AND THE LAST TEST IN THIS FILE IS
// ---------------------------------------------------------------------------
//
// The pins are seed values. Every string in MONEY below was read out of the app
// running on db/seed.sql, which is an eight-project invented dataset; the
// deployment's store holds 23 real client projects. Pointed at that, these
// assertions are not flaky, they are WRONG BY CONSTRUCTION -- there is no
// dataset for which both €618,480 and the client's real total are correct.
//
// So they are excluded, and by the tag rather than by a note asking someone not
// to. The exclusion is the whole handling: nothing here is "made tolerant" of the
// real dataset, because a money assertion that passes against two different
// datasets is not pinning anything.
//
// THE SECOND REASON, WHICH IS THE ONE THAT DECIDED IT. `toEqual` on a mismatched
// array prints both arrays. Running these remotely would not merely fail -- it
// would print the client's portfolio total, their four funding-source
// subtotals and their quarter roll-up into a CI log, on a repository, for a
// failure that told nobody anything. e2e/fixtures.ts's header already names this
// as the thing its store check exists to prevent locally.
//
// WHAT SURVIVES THE EXCLUSION is the last test: the money FORMAT, with no value
// in it and no value in its failure message either. That is a real property of
// the deployed app -- `formatMoney` is `Intl.NumberFormat('en-IE')` at zero
// fraction digits, and a server-rendered page that got a locale or an undefined
// amount wrong renders `€643594.3` or `€NaN` and fails there. A wrong CURRENCY
// fails it too, but by a different assertion; `WELL_FORMED_MONEY` below is exact
// about which does what. It lives in THIS file rather than in a `remote.spec.ts`
// because it is the same subject: how this app renders money, asserted at the
// only altitude that is true of every dataset.

import type { Page } from '@playwright/test';
import { expect, gotoRoute, test } from './fixtures';
import { ROUTE_NAMES, type RouteName } from './routes';
import { PREVIEW } from './tags';

// innerText, not textContent, throughout: it is what the user actually reads --
// laid out, uppercased by text-transform, hidden blocks omitted -- and the
// blank-line structure below is the real visual grouping. `toHaveText` would
// collapse that whitespace and undo the text-transform, so these read the string
// and compare it. gotoRoute has already waited for the route's landmark, so
// there is nothing left to retry for.
/**
 * Every euro amount the route renders, in document order. `main` only, so the top
 * bar is out.
 *
 * `[\w.,]` AND NOT `[\d.,]`, which is the difference between a scanner that finds
 * malformed figures and one that only finds well-formed ones. `€NaN` is what
 * `formatMoney` renders for an undefined amount -- the single most likely way the
 * deployed app breaks money -- and a digits-only body class does not match it, so
 * it never reached the `figures` array and the `@preview` test below could not
 * see it. Letters in the body are exactly what "malformed" looks like.
 *
 * The four PINNED tests above are unaffected: on the seed pages both classes
 * match the same seven strings, because a euro figure is never immediately
 * followed by a letter (`k` is the only one, and `\w` covers it).
 */
async function moneyOn(page: Page): Promise<string[]> {
  const text = await page.getByRole('main').innerText();
  return text.match(/[-+]?€[\w.,]+/g) ?? [];
}

// Ordered, not a set: money moving from one block of a view to another is a
// change worth a deliberate re-pin, and this is the assertion that would see it.
const MONEY: Record<RouteName, string[]> = {
  cockpit: [],
  capacity: [],
  demand: ['€0', '€618,480', '-€618,480'],
  // Empty because the committed seed carries no client estimates, and the
  // Roadmap prints `Project.clientEstimate` rather than the engine's computed
  // cost. Not "the page is unwired": every gutter shows an em dash. Give any
  // seed project an estimate and this pin has to grow, row order first.
  roadmap: [],
  contract: [
    // Hero: total portfolio, the two split parts, the split bar, the Q3.26 chip.
    '€0',
    '€0',
    '€0',
    '€0',
    '€0',
    // Funding breakdown: the four sources, then the total.
    '€300,080',
    '€95,000',
    '€66,050',
    '€157,350',
    '€618,480',
  ],
  data: [],
};

for (const route of ROUTE_NAMES) {
  test(`${route} renders exactly the money it renders today`, async ({ page }) => {
    await gotoRoute(page, route);
    expect(await moneyOn(page)).toEqual(MONEY[route]);
  });
}

test('the funding breakdown pins each source to its share', async ({ page }) => {
  await gotoRoute(page, 'contract');
  // The row is a button whose accessible name is its expand action, so the
  // amount is read off the visible text rather than the name. Selecting on the
  // action keeps working when the amount changes; asserting the text is what
  // makes the amount pinned.
  for (const [source, row] of [
    ['EOS Core', 'EOS Core\n€300,080\n48.5%'],
    ['EOS Growth', 'EOS Growth\n€95,000\n15.4%'],
    ['EOS Value', 'EOS Value\n€66,050\n10.7%'],
    ['D&A', 'D&A\n€157,350\n25.4%'],
  ]) {
    const button = page.getByRole('button', { name: `Expand ${source} projects` });
    expect(await button.innerText()).toBe(row);
  }
});

test('the contract hero announces the portfolio total in its accessible name', async ({ page }) => {
  await gotoRoute(page, 'contract');
  // The euro figure is IN the accessible name, so a screen-reader user hears the
  // same number a sighted one reads. Pinning the name pins both.
  await expect(page.getByRole('region', { name: 'Total portfolio €0' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show contracted Work Orders, €0' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show pipeline breakdown, €0' })).toBeVisible();
});

test('the demand quarter summary reconciles estimate, actual and variance', async ({ page }) => {
  await gotoRoute(page, 'demand');
  const summary = page.getByRole('region', { name: /estimate summary/ });
  expect(await summary.innerText()).toBe(
    'Q3.26\nacross 8 projects in view\nESTIMATE\n€0\nACTUAL\n€618,480\nVARIANCE\n-€618,480',
  );
});

/**
 * The two shapes `src/lib/format.ts` can produce, and nothing else.
 *
 *   * `formatMoney` — `Intl.NumberFormat('en-IE', { currency: 'EUR',
 *     maximumFractionDigits: 0 })`, so `€618,480`, `€0`, `-€618,480`.
 *     `formatSignedMoney` prefixes a `+` on the non-negative side.
 *   * `formatMoneyK` — the compact form above €1,000: `€596k`, `€381.7k`,
 *     `-€1.2k`. One decimal at most, trailing `.0` trimmed, no thousands
 *     separator (the magnitude is in the `k`). Under €1,000 it defers to
 *     `formatMoney`, which is why that branch needs no case of its own.
 *
 * Written out rather than derived so that a change to the formatter has to be
 * re-stated here deliberately. It is the mirror of `moneyOn`'s scanner regex,
 * which is loose on purpose (it has to FIND candidates, including malformed
 * ones); this one is strict, because its job is to judge them.
 *
 * WHAT THIS PAIR CATCHES, AND THE ONE THING IT DOES NOT, because the distinction
 * was asserted wrongly here once and is worth being exact about:
 *
 *   * `€NaN` — found by the scanner (see `moneyOn`), rejected here. An undefined
 *     amount reaching `formatMoney`.
 *   * `€643594.3` — found, rejected: no thousands separator and no `k`, so the
 *     locale or the fraction-digit option was lost.
 *   * `$618,480` — NOT found, and cannot be: the scanner is anchored on `€`, and
 *     widening it to other currency symbols would change what the four pinned
 *     tests above scan. A wrong currency is caught one line up instead, by
 *     `figures.length` going to zero — which is why that assertion is not the
 *     belt-and-braces it looks like.
 */
const WELL_FORMED_MONEY = /^[-+]?€(\d{1,3}(,\d{3})*|\d+(\.\d)?k)$/;

/**
 * Every digit replaced by `#`, so a failure message is publishable.
 *
 * The whole point of running this against the deployment is that the figures are
 * a client's. `€618,480` becomes `€###,###`, which is all the assertion was ever
 * about — and the interesting failures survive it intact, because what is wrong
 * about `€NaN` and `€###.#####` is not in the digits. Which of them the test
 * actually REACHES is a separate question, and `WELL_FORMED_MONEY` above answers
 * it; this function only promises not to destroy the evidence.
 */
function redactMoney(formatted: string): string {
  // `\w`, NOT `\d`, and the two changed in the same pass for opposite reasons:
  // `moneyOn`'s scanner was widened to ADMIT letters so `€NaN` could be found, so
  // anything alphabetic it now swallows would print verbatim if this only took
  // digits. The cost is that `€NaN` redacts to `€###` and stops naming itself;
  // what the assertion is about either way is "the formatter could not have
  // produced this", and the way to see which one it was is to reproduce it
  // locally against db/seed.sql, where the figures are publishable.
  return formatted.replace(/\w/g, '#');
}

// `demand` and `contract` specifically, not all five: those two ALWAYS render
// money whatever is in the store -- the quarter summary's estimate/actual/
// variance triple and the portfolio hero are structural, not data-dependent --
// so `toBeGreaterThan(0)` below is a real assertion there and would be a
// coin-toss on Cockpit, which renders euro tiles only once there is capacity.
for (const route of ['demand', 'contract'] as const) {
  test(
    `${route} renders every euro figure in a shape the formatter can produce`,
    { tag: PREVIEW },
    async ({ page }) => {
      await gotoRoute(page, route);
      const figures = await moneyOn(page);

      // The page rendered money at all. Without this the assertion below passes
      // vacuously on a view that failed to render its numbers -- which is the
      // most likely way a deployment breaks money, and the least likely to be
      // noticed by a check for malformed strings.
      expect(figures.length, `${route} renders no euro figures at all`).toBeGreaterThan(0);

      const malformed = figures.filter((f) => !WELL_FORMED_MONEY.test(f)).map(redactMoney);
      expect(malformed, 'euro figures the formatter could not have produced').toEqual([]);
    },
  );
}
