// THE BROWSER ORACLE. Pins every euro figure the six routes render off db/seed.sql.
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
  // A `.` or `,` belongs to the figure only when a digit follows it. The class
  // was widened to `[\w.,]` so `€NaN` could be FOUND and then rejected, and its
  // header reasoned that was safe because "a euro figure is never immediately
  // followed by a letter". True while no euro figure appeared in prose — the
  // Contract captions now quote their own arithmetic, so the greedy class
  // swallowed the sentence's full stop and `€618,480.` arrived at
  // WELL_FORMED_MONEY as a malformed amount. Six of them, all from punctuation.
  // Measured against the rendered page: 53 matches before and after, 6
  // malformed before, 0 after. Still finds `€NaN` (letters are `\w`), still
  // finds `€643594.3` for WELL_FORMED_MONEY to reject, still accepts `€381.7k`.
  return text.match(/[-+]?€(?:\w|[.,](?=\w))+/g) ?? [];
}

// Ordered, not a set: money moving from one block of a view to another is a
// change worth a deliberate re-pin, and this is the assertion that would see it.
const MONEY: Record<RouteName, string[]> = {
  cockpit: [],
  roster: [],
  // The screen now names its BASIS everywhere a figure appears, for the reason
  // Contract's pin below records: the app holds two euro figures for the same
  // work and this page printed both with nothing between them saying they were
  // different measurements. The old strip read "Estimate €0 · Actual €618,480
  // · Variance -€618,480", which over two bases reads as a catastrophic
  // overrun. It is a quarter nobody has quoted.
  //
  // EVERY VALUE IN THE PREVIOUS PIN STILL APPEARS HERE, UNCHANGED, and none of
  // the three moved: `€0` is the client-estimate basis, `€618,480` the cost
  // basis, `-€618,480` their difference — the same three the quarter summary
  // carried. The sixteen additions are the cost basis's two halves and the
  // repeats of the four in the hero and in the footing caption; all four are
  // already pinned in src/engine/oracle.test.ts (contractedValue 523,480,
  // pipelineValue 95,000, and 523,480 + 95,000 = 618,480) and in
  // src/features/demand/demandModel.test.ts, which asserts this view's split
  // reproduces the engine's rather than computing a second one.
  //
  // The count rises from 3 to 19 because the hero quotes the cost in its lede
  // and its figure strip and the band's caption quotes its own arithmetic, and
  // `moneyOn` scans all of <main>. That is deliberate: this array holds
  // TOKENS, not words, so rewording a caption is free and only adding,
  // removing or reordering a FIGURE moves it.
  demand: [
    // Hero: the lede quotes the cost and its two halves…
    '€618,480',
    '€523,480',
    '€95,000',
    // …then the four figures: estimate, cost, on a WO, on none.
    '€0',
    '€618,480',
    '€523,480',
    '€95,000',
    // The band's claim.
    '€618,480',
    // The ledger: the two bases, the cost's two halves indented under it, and
    // the variance in the foot.
    '€0',
    '€618,480',
    '€523,480',
    '€95,000',
    '-€618,480',
    // Its footing caption, which quotes both identities in full.
    '€523,480',
    '€95,000',
    '€618,480',
    '€0',
    '€618,480',
    '-€618,480',
    // AND NOTHING FROM THE CARDS, which is a property of the seed rather than
    // of the view: every `clientEstimate` is null, so every collapsed card
    // renders an em dash where its estimate would be, and no seed project
    // carries a `fundingSplit` to print a `€…k` chip. Give one an estimate and
    // this array grows in the middle, card order first.
  ],
  // Empty because the committed seed carries no client estimates, and the
  // Roadmap prints `Project.clientEstimate` rather than the engine's computed
  // cost. Not "the page is unwired": every gutter shows an em dash. Give any
  // seed project an estimate and this pin has to grow, row order first.
  roadmap: [],
  // Man-days only, by design: the plans page reads DevOps effort, never money.
  plans: [],
  contract: [
    // The screen names its BASIS everywhere a figure appears, because the app
    // holds two euro figures for the same work and the old page printed both
    // with nothing between them saying they were different measurements.
    // OFFICIAL is the client estimate; COST is FTE x rate. On the committed seed
    // every clientEstimate is null, so the official ledger is zero end to end
    // and the cost is EUR 618,480 -- which is not an edge case of this screen,
    // it is the whole of it.
    //
    // EVERY NON-ZERO VALUE HERE IS ALREADY PINNED in src/engine/oracle.test.ts:
    // sowEffective SOW-A1 157,350 + SOW-B2 366,130 = 523,480 = contractedValue,
    // and Fathom 54,450 + Girder 40,550 = 95,000 = pipelineValue. Nothing on this
    // screen computes a figure of its own.
    //
    // THE PAGE IS REORDERED, NOT RE-PRICED: banner, funding, portfolio, Work
    // Orders, rail. The cost ledger and the Work Order table's cost column and
    // Unassigned row are gone, which is what shortens the middle of this array;
    // the funding amounts moved UP, from after the Work Order table to directly
    // under the banner. This array holds TOKENS, not words, so rewording a
    // caption is free and only adding, removing or reordering a FIGURE moves it
    // -- which is exactly the decision this spec exists to force somebody to
    // re-state.

    // Banner: the lede quotes the official zero and then the cost; then the
    // portfolio, the two halves of its bar (contracted, pipeline), and the
    // internal cost under it.
    '€0',
    '€618,480',
    '€0',
    '€0',
    '€0',
    '€618,480',
    // Funding: the head's total, the four sources, then the caption's sum.
    '€618,480',
    '€300,080',
    '€95,000',
    '€66,050',
    '€157,350',
    '€300,080',
    '€95,000',
    '€66,050',
    '€157,350',
    '€618,480',
    // The year band, NEW and deliberately re-pinned: it sits between funding and
    // the quarter ledger it sums. Its claim and note quote no figure on the seed
    // (nothing is priced, so it says so in words). Then the one year row
    // (contracted, pipeline, total), the footer's same three, and the caption's
    // identity: FY26, the portfolio, contracted, pipeline, and the closing "all
    // of it is €0". Full euro rather than thousands, so every cell carries a
    // symbol. No No year row and no No quarter column: the seed has no lump sum.
    '€0',
    '€0',
    '€0',
    '€0',
    '€0',
    '€0',
    '€0',
    '€0',
    '€0',
    '€0',
    '€0',
    // The portfolio band's caution: the official total, then the cost and its
    // two halves.
    '€0',
    '€618,480',
    '€523,480',
    '€95,000',
    // The portfolio ledger. Quarter cells are bare thousands under a "Thousands
    // of euro" caption, so only the footer carries a symbol, then the caption's
    // three-term identity and its closing sentence.
    '€0',
    '€0',
    '€0',
    '€0',
    '€0',
    // The Work Order table. The head's contracted total; the one OPEN row's
    // value (SOW-A1 is closed on the seed and its row is in the collapsed
    // archive, so its own figure is not on screen -- the archive row's subtotal
    // is); then both footer rows; then the caption's two.
    '€0',
    '€0',
    '€0',
    '€0',
    '€0',
    '€0',
    '€0',
    // The rail: the claim, the two asks, the footing line, two cross-refs.
    '€95,000',
    '€54,450',
    '€54,450',
    '€40,550',
    '€95,000',
    '€95,000',
    '€95,000',
  ],
  // THE REFERENCE SCREEN PRINTS MONEY NOW, AND NOTHING MOVED TO GET HERE.
  // This pinned `[]` while the view was a settings form; `b051b26` rebuilt it
  // around the rate card and the two cost tiers. So these are ADDITIONS to an
  // empty array, never changes to a filled one -- which is the one distinction
  // an ordered array of tokens cannot make on its own, and the reason every
  // line below names where its figure is computed and already pinned:
  //
  //   * the five day rates, €380 to €1,100 -- src/features/data/dataModel.test.ts
  //     ('counts five distinct day rates', rateSpan { min: 380, max: 1100 })
  //   * €300,080 = cost.baselineValue, 375.1 MD × €800 -- src/engine/oracle.test.ts
  //   * €318,400 = cost.flexValue,     636.8 MD × €500 -- src/engine/oracle.test.ts
  //
  // This screen therefore computes no euro figure of its own, which is the
  // property actually worth pinning about a reference screen. Found by the
  // first serial gate run, 2026-10-02.
  //
  // €318,400 IS THE SEED, NOT THE DEPLOYMENT. dataModel.ts branches on
  // `flexValue === 0` and the live store takes that branch — no quarter there
  // has ever crossed the man-day pool. The seed crosses it, so the else-branch
  // prose is what renders here, and only here.
  data: [
    // The band's claim: the span of the ladder, low then high.
    '€380',
    '€1,100',
    // The ladder itself: every distinct rate the card can charge, ascending.
    '€380',
    '€500',
    '€800',
    '€900',
    '€1,100',
    // The rate-card prose: the two tiers, baseline then flex.
    '€300,080',
    '€318,400',
  ],
};

for (const route of ROUTE_NAMES) {
  test(`${route} renders exactly the money it renders today`, async ({ page }) => {
    await gotoRoute(page, route);
    // Financials settings opens with every panel folded to its header, and a
    // closed panel names a state, never money (DESIGN rule 13). The figures
    // live in the bodies, so open them: the pin is about what the page holds.
    if (route === 'data') {
      await page.getByRole('button', { name: 'Expand all' }).click();
      await expect(page.getByRole('spinbutton').first()).toBeVisible();
    }
    expect(await moneyOn(page)).toEqual(MONEY[route]);
  });
}

test('the funding band pins each source to its share', async ({ page }) => {
  await gotoRoute(page, 'contract');
  // THE TABLE IS A BAND NOW: four tiles under one segmented bar, in the list
  // named "Funding by source". EVERY AMOUNT, SHARE AND PROJECT COUNT BELOW IS
  // UNCHANGED from the pin this replaces; only the shape of the row did. Each
  // tile reads source, code, amount, then share and count -- the code is the
  // other channel beside the swatch, which is the one place in this product a
  // funding source is allowed to be a colour, alone and legended.
  const tiles = page.getByRole('list', { name: 'Funding by source' }).getByRole('listitem');
  await expect(tiles).toHaveCount(4);
  expect(await tiles.allInnerTexts()).toEqual([
    'EOS Core\nCO\n€300,080\n48.5% · 4 projects',
    'EOS Growth\nGR\n€95,000\n15.4% · 2 projects',
    'EOS Value\nVA\n€66,050\n10.7% · 1 project',
    'D&A\nDA\n€157,350\n25.4% · 1 project',
  ]);
});

test('the contract banner is one number, a split bar, and a cost bar on the same scale', async ({
  page,
}) => {
  await gotoRoute(page, 'contract');
  // READING ORDER, NOT A NAMED REGION, for the reason this test has always been
  // one: the guarantee worth protecting is that a screen-reader user hears the
  // same figures in the same order a sighted one reads, and adjacent text in
  // source order is a plainer way to hold it than a synthetic name somebody has
  // to keep in step with the visible one. Do not "restore" regions to make this
  // look stronger.
  //
  // THE BANNER USED TO BE FOUR FIGURES AND IS ONE: the portfolio, then the
  // legend of its bar (contracted, pipeline), then the cost under the thinner
  // bar. The seed prices nothing, so the portfolio and both halves are a real
  // zero and the cost bar is the only one with length -- stated in words
  // because there is no portfolio to be a percentage of.
  const main = await page.getByRole('main').innerText();
  expect(main).toContain(
    'Total portfolio\n€0\nClient estimate · 8 projects\nContracted\n€0\nPipeline\n€0',
  );
  // The cost label is one line, after the bars, whatever blank lines the layout
  // puts between the two blocks.
  expect(main.indexOf('Pipeline\n€0')).toBeLessThan(
    main.indexOf('Internal cost €618,480 · no client estimate to set it against'),
  );
  expect(main).toContain('Internal cost €618,480 · no client estimate to set it against');
});

test('the demand band states both bases, in reading order, and foots', async ({ page }) => {
  await gotoRoute(page, 'demand');
  // A READING-ORDER SUBSTRING OF `main`, NOT A NAMED REGION, and the change
  // is forced rather than a capitulation. This band is the shared `Band`
  // primitive, whose <section> is named by its own claim — and the claim is
  // computed from the data, so there is no stable accessible name to select
  // on. Contract's hero test made the same move for the same reason: the
  // guarantee worth protecting is that a screen-reader user hears the same
  // figures in the same order a sighted one reads, and adjacent text in
  // source order is a plainer way to hold it than a synthetic name somebody
  // has to keep in step with the visible one.
  //
  // THE ROW LABELS ARE THE POINT. "Client estimate" and "Internal cost" are
  // what the previous version of this screen did not say, and saying them is
  // the difference between a €618,480 overrun and a quarter nobody has
  // quoted. The tabs are the table's cell boundaries in `innerText`.
  const main = await page.getByRole('main').innerText();
  expect(main).toContain(
    'Basis\tQ3.26\tShare of the internal cost\n' +
      'Client estimate\t€0\tNot split by Work Order\n' +
      'Internal cost\t€618,480\t\n' +
      '85% on a Work Order\n15% on none\n\n' +
      'On a Work Order\t€523,480\n' +
      'On none\t€95,000\n' +
      'Variance\t-€618,480\tEstimate − cost',
  );
  // And the identity underneath it, computed in demandModel.ts beside the
  // figures it claims about. Pinned WHOLE: a substring pin is how "€0 ahead
  // of contract" passes.
  expect(main).toContain(
    '€523,480 on a Work Order + €95,000 on none = €618,480 of cost. ' +
      '€0 of estimate − €618,480 of cost = -€618,480. No project on the page is quoted, ' +
      'so the estimate column counts nothing and the cost column counts all of them.',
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

// `demand` and `contract` specifically, not all six: those two ALWAYS render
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
