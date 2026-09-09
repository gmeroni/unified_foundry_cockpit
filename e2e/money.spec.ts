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
//   312,458 + 98,800 + 68,692 + 163,644 = 643,594  (funding sources -> total)
//   oracle baselineValue 312,458.3 -> the EOS Core row
//   oracle pipelineValue  98,800   -> the EOS Growth row
//   oracle sowEffective WO05 163,644 -> the D&A row
//   oracle contracted 544,794.3 + pipeline 98,800 = 643,594.3 -> €643,594 rounded
//
// The zeroes on Contract are real and worth pinning precisely BECAUSE they are
// surprising. deriveOfficialContract works in the CLIENT ESTIMATE, not the
// engine's computed cost, and the committed seed carries no client estimates --
// so every official figure is legitimately €0 while the cost-derived funding
// breakdown on the same page is not. A non-zero here would mean the seed gained
// estimates or the roll-up started reading the wrong source.

import type { Page } from '@playwright/test';
import { expect, gotoRoute, test } from './fixtures';
import { ROUTE_NAMES, type RouteName } from './routes';

// innerText, not textContent, throughout: it is what the user actually reads --
// laid out, uppercased by text-transform, hidden blocks omitted -- and the
// blank-line structure below is the real visual grouping. `toHaveText` would
// collapse that whitespace and undo the text-transform, so these read the string
// and compare it. gotoRoute has already waited for the route's landmark, so
// there is nothing left to retry for.
/** Every euro amount the route renders, in document order. `main` only, so the top bar is out. */
async function moneyOn(page: Page): Promise<string[]> {
  const text = await page.getByRole('main').innerText();
  return text.match(/[-+]?€[\d.,]+k?/g) ?? [];
}

// Ordered, not a set: money moving from one block of a view to another is a
// change worth a deliberate re-pin, and this is the assertion that would see it.
const MONEY: Record<RouteName, string[]> = {
  cockpit: [],
  capacity: [],
  demand: ['€0', '€643,594', '-€643,594'],
  contract: [
    // Hero: total portfolio, the two split parts, the split bar, the Q3.26 chip.
    '€0',
    '€0',
    '€0',
    '€0',
    '€0',
    // Funding breakdown: the four sources, then the total.
    '€312,458',
    '€98,800',
    '€68,692',
    '€163,644',
    '€643,594',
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
    ['EOS Core', 'EOS Core\n€312,458\n48.5%'],
    ['EOS Growth', 'EOS Growth\n€98,800\n15.4%'],
    ['EOS Value', 'EOS Value\n€68,692\n10.7%'],
    ['D&A', 'D&A\n€163,644\n25.4%'],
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
    'Q3.26\nacross 8 projects in view\nESTIMATE\n€0\nACTUAL\n€643,594\nVARIANCE\n-€643,594',
  );
});
