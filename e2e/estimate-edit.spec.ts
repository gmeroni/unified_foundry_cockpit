// One cell edited by hand, all the way to the database and back.
//
// This is the path that carries every euro in the app: an FteCell commits on
// blur, the store notifies, autosave debounces 500ms, serializes once and PUTs
// to /api/state, and the store writes ~660 rows in one transaction. Nothing
// tested it end to end -- db/api.test.ts covers the server, src/state covers the
// reducer, and between them sat the part a user touches.
//
// The FTE cells are `type="text"` with `inputMode="decimal"`, so their role is
// textbox and their accessible name is `${roleLabel} — ${monthLabel}`. That name
// is built from the project's own role label, which is user-editable data, so the
// spec expands exactly ONE card and keeps the names unambiguous that way rather
// than reaching for a positional selector.

import { DEFAULT_SPEC_ROLE, STORAGE_STATE } from './auth';
import { expect, gotoRoute, landmark, test, waitForStatePut } from './fixtures';
import { routeUrl } from './routes';

const PROJECT = 'Atlas Consolidation';
const CELL = 'Junior Engineer — Aug 26';

/**
 * The quarter roll-up before and after: proves the edit reached the cost engine,
 * not just the input.
 *
 * THE TOTAL GOES DOWN, AND THAT IS THE MODEL WORKING. Raising this cell adds
 * 31.5 MD to Atlas (1.5 FTE x 21 August business days), which takes the running
 * baseline total from 375.1 to 406.6 -- past `baselineThresholdMD` (400). The
 * hard cutoff then drops Delta Reporting, the project that used to fit, entirely
 * into flex: its 108.9 MD reprice from the baseline rate to the flex simple
 * rate, losing more than Atlas's extra effort adds. Atlas +EUR 25,200, Delta
 * -EUR 32,670, net -EUR 7,470.
 *
 * It is counter-intuitive because the baseline rate is HIGHER than flex simple
 * (a blended committed rate against a role-specific overflow one), which is true
 * of the real rate card too -- not an artefact of the invented one.
 *
 * Before the rate card was scrubbed on 2026-09-11 this edit did NOT cross the
 * threshold (the budget was 420 MD, and 406.6 fits), so the total went up and
 * nothing here exercised the cutoff. It does now, which makes this spec a better
 * test and the demo a more confusing story; db/seed.sql's rate_config is where
 * to change it if the story matters more.
 */
/*
 * THE LABEL CHANGED AND THE FIGURES DID NOT. These were
 * `'ACTUAL\n€618,480'` and `'ACTUAL\n€611,010'`, read out of a strip that
 * said 'Estimate €0 · Actual €618,480 · Variance -€618,480'. `9a01276`
 * deleted that wording as a defect: it is correct arithmetic across two
 * different measurement bases, and it reads as a catastrophic overrun on a
 * quarter nobody has quoted. The band says `Client estimate` and `Internal
 * cost` now, which is the whole point of the rebuild.
 *
 * So this spec was pinning the bug by its copy. The two euro figures are
 * unchanged, and the threshold story above is still why the total goes DOWN.
 */
const COST_BEFORE = 'Internal cost\t€618,480';
const COST_AFTER = 'Internal cost\t€611,010';

test('an estimate edit reaches the database and survives a reload', async ({
  page,
  browser,
  baseURL,
}) => {
  await gotoRoute(page, 'demand');
  await page.getByRole('button', { name: `Details for ${PROJECT}`, expanded: false }).click();

  const cell = page.getByRole('textbox', { name: CELL });
  await expect(cell).toHaveValue('1');
  // THE NAMED REGION IS GONE, AND `main` IS THE MOVE BOTH SIBLING TESTS
  // ALREADY MADE. This read `getByRole('region', { name: /estimate summary/ })`
  // until `9a01276` rebuilt the drawer into the page's closing band. That band
  // is the shared `Band` primitive, whose <section> is named by its own COMPUTED
  // claim, so there is no stable accessible name left to select on --
  // money.spec.ts's demand-band and contract-hero tests record the same
  // reasoning, and the same instruction not to "restore" a synthetic name to
  // make a locator look stronger.
  //
  // Nothing was asserted away: the guarantee is that the roll-up on screen
  // moved when the cell did, and a reading-order substring of `main` holds it.
  const rollup = () => page.getByRole('main').innerText();
  expect(await rollup()).toContain(COST_BEFORE);

  const saved = waitForStatePut(page);
  await cell.fill('2.5');
  await cell.press('Enter'); // Enter commits and blurs; blur alone would do it too.
  expect((await saved).status()).toBe(200);
  expect(await rollup()).toContain(COST_AFTER);

  await page.reload();
  await page.getByRole('button', { name: `Details for ${PROJECT}`, expanded: false }).click();
  await expect(cell).toHaveValue('2.5');
  expect(await rollup()).toContain(COST_AFTER);

  // A reload alone does NOT prove the database took it: persistence.ts writes
  // localStorage on every save too, and a reload can be served from that cache.
  // A second browser shares nothing with the first except /api/state, so if it
  // sees 2.5 the write really did land in the database.
  //
  // `storageState` IS PASSED EXPLICITLY, and it has to be. A fresh context has
  // no cookies, so this second browser would be refused by the gate and the
  // assertion below would fail on a locator that does not exist -- reporting
  // "the write did not land" about a write that did. The file the setup project
  // wrote is the same one the `chromium` project's `use` supplies;
  // `browser.newContext` does not inherit it.
  //
  // `DEFAULT_SPEC_ROLE` NAMES WHICH OF THE FOUR. Phase 6 turned one jar into one
  // per role, and this second browser has to be an EDITOR like the first: a
  // viewer would render the page and read the value perfectly well, so the test
  // would still pass -- while quietly no longer being about two writers.
  //
  // SHARING THE COOKIE DOES NOT WEAKEN WHAT THIS TEST ASSERTS. The claim is that
  // the two browsers share NO LOCAL STATE -- separate localStorage, separate
  // BroadcastChannel, separate store -- so the only way the second can see 2.5
  // is through /api/state. A session cookie is not local state about the
  // snapshot; it is the credential that makes the request legal at all, which is
  // exactly what a second real person opening the deployment would also have.
  const other = await browser.newContext({
    baseURL,
    storageState: STORAGE_STATE[DEFAULT_SPEC_ROLE],
  });
  try {
    // Its own page, so the `consoleErrors` fixture — which watches `page` — does
    // not cover it. Waiting on the landmark is what stands in for that here.
    const fresh = await other.newPage();
    await fresh.goto(routeUrl('demand'));
    await expect(landmark(fresh, 'demand')).toBeVisible();
    await fresh.getByRole('button', { name: `Details for ${PROJECT}`, expanded: false }).click();
    await expect(fresh.getByRole('textbox', { name: CELL })).toHaveValue('2.5');
  } finally {
    await other.close();
  }
});
