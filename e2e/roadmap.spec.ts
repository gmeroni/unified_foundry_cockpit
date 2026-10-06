// The Roadmap, in a real browser.
//
// The jsdom test pins the geometry as an inline `grid-column` string, the read
// test pins every figure and sentence, and the model test pins the arithmetic
// behind both. Only a layout engine can say whether those strings BECOME a
// field in the right place, and only a real navigation can say whether the
// deep link lands on a card rather than on a page that scrolled nowhere.
//
// SELECTED BY data-* AND NOT BY CLASS, which is the change this rebuild forced
// and should have made anyway. Every selector below is a `data-rm` the
// components set deliberately — `grid`, `bar`, `seg`, `hit`, `head-fy`,
// `head-quarter`, `head-month`, `cover`, `cut`, `today`. A class is a styling
// decision; this suite asserts the app's MEANING, and the previous version
// failed on a rename that broke nothing a user could see.
//
// THE SECOND TEST IS THE PAGE'S WHOLE POINT and the seed cannot express it: a
// single quarter draws one flat colour per bar AND leaves the horizon entirely
// inside its own cover, so there is no contract rule at all. So it widens a
// horizon through the app's own control first, and then asks whether the bar
// changed at the quarter boundary and whether the rule and the cover cliff
// landed on the same column.
//
// NOT `@preview`. All of these read the seed's shape — eight projects, one
// quarter — and the deployment has 23 real ones across seven. e2e/tags.ts
// argues the general case; this file is an instance of it.

import { expect, gotoRoute, test, waitForStatePut } from './fixtures';

test('draws one bar per project, inside the month columns it claims', async ({ page }) => {
  await gotoRoute(page, 'roadmap');

  const bars = page.locator('[data-rm="bar"]');
  await expect(bars.first()).toBeVisible();
  const count = await bars.count();
  expect(count).toBeGreaterThan(0);

  // The seed is a single quarter, so every bar spans its three month columns
  // and they all start together. If auto-placement ever crept back in, two of
  // these would share a `y` — the failure the explicit grid-row prevents, and
  // the only one a layout engine can actually demonstrate.
  //
  // boundingBox() rather than evaluateAll(): tsconfig.node.json gives e2e/ no
  // DOM lib on purpose, and its header names reaching into the page as the
  // mistake that rule is there to stop.
  const boxes: { x: number; y: number; w: number }[] = [];
  for (let i = 0; i < count; i += 1) {
    const box = await bars.nth(i).boundingBox();
    expect(box).not.toBeNull();
    boxes.push({ x: Math.round(box!.x), y: Math.round(box!.y), w: Math.round(box!.width) });
  }
  expect(new Set(boxes.map((b) => b.y)).size).toBe(boxes.length);
  expect(new Set(boxes.map((b) => b.x)).size).toBe(1);
  expect(boxes.every((b) => b.w > 0)).toBe(true);

  // A bar ends inside the last month column, never past the axis.
  const axis = await page.locator('[data-rm="grid"]').boundingBox();
  expect(axis).not.toBeNull();
  const right = Math.round(axis!.x + axis!.width);
  expect(Math.max(...boxes.map((b) => b.x + b.w))).toBeLessThanOrEqual(right + 1);

  // THREE HEADER ROWS, EACH ON ITS OWN LINE, AND THE CLAIM STILL HOLDS. They
  // were sticky against the horizontal scroller once, and all three stacked at
  // the same y with only the month labels legible. The Stripi mockup draws
  // only two — quarter and month — and the fiscal-year row is kept anyway: FY
  // is the calendar year here, the live fifteen-month horizon crosses one, and
  // a reader who works in fiscal years should not have to derive the turn from
  // two quarter labels.
  const heads = ['head-fy', 'head-quarter', 'head-month'];
  const ys: number[] = [];
  for (const name of heads) {
    const box = await page.locator(`[data-rm="${name}"]`).first().boundingBox();
    expect(box).not.toBeNull();
    ys.push(Math.round(box!.y));
  }
  expect(new Set(ys).size).toBe(heads.length);
  expect(ys).toEqual([...ys].sort((a, b) => a - b));
});

test('puts a bar label above its own rule, not inside it', async ({ page }) => {
  await gotoRoute(page, 'roadmap');

  // THE ONE STRUCTURAL BET, ASSERTED AS GEOMETRY. The label is above the track
  // and bound to it by spacing: the gap under the label is several times
  // smaller than the gap under the rule, which is what makes "this label owns
  // the rule beneath it" unambiguous. A label floating midway between two
  // rules binds to neither, and that is the version this one replaced.
  const bar = page.locator('[data-rm="bar"]').first();
  const label = await bar.locator('[data-rm="label"]').boundingBox();
  const track = await bar.locator('[data-rm="track"]').boundingBox();
  const whole = await bar.boundingBox();
  expect(label).not.toBeNull();
  expect(track).not.toBeNull();
  expect(whole).not.toBeNull();

  // Above, and on the same left edge — the label starts where the rule starts.
  expect(label!.y + label!.height).toBeLessThanOrEqual(track!.y + 1);
  expect(Math.round(label!.x)).toBe(Math.round(track!.x));

  const under = track!.y + track!.height;
  const gapBelowLabel = track!.y - (label!.y + label!.height);
  const gapBelowRule = whole!.y + whole!.height - under;
  expect(gapBelowRule).toBeGreaterThan(gapBelowLabel * 2);

  // And the rule is thin. The whole reason the label could leave the bar is
  // that the bar stopped needing to be tall enough to hold text.
  expect(track!.height).toBeLessThanOrEqual(10);
});

test('a bar changes where the Work Order runs out', async ({ page }) => {
  await gotoRoute(page, 'demand');

  // Widen the first project by two quarters, through the app's own horizon
  // control. Its cells stay in Q3.26, so the new quarters carry no effort and
  // are on no Work Order.
  const expand = page.getByRole('button', { name: /^Expand / }).first();
  if ((await expand.count()) > 0) await expand.first().click();
  const horizon = page.getByRole('group', { name: /estimate horizon$/ }).first();
  await horizon.waitFor();
  for (let i = 0; i < 2; i += 1) {
    // `gotoRoute` is a full page load, so the change has to be in the STORE by
    // the time it happens, not merely in the tab. Awaiting the PUT rather than
    // a timer, for the reason `waitForStatePut` exists.
    const saved = waitForStatePut(page);
    await horizon.getByRole('button', { name: 'quarter ▸' }).click();
    await saved;
  }

  await gotoRoute(page, 'roadmap');

  // The axis grew with it: three months became nine.
  await expect(page.locator('[data-rm="head-month"]')).toHaveCount(9);
  await expect(page.locator('[data-rm="head-quarter"]')).toHaveCount(3);

  const widened = page.locator('[data-rm="bar"]').first();
  const segments = widened.locator('[data-rm="seg"]');
  await expect(segments).toHaveCount(3);
  await expect(segments.nth(0)).toHaveAttribute('data-kind', 'contracted');
  await expect(segments.nth(0)).toHaveAttribute('data-wo', /\S/);
  // Priced effort never left Q3.26, so the two new quarters sit in the horizon
  // carrying nothing — 'unpriced', which is not the same claim as 'pipeline'.
  // It DRAWS the same as a pause now, because "nothing is deliverable here" is
  // one fact; it stays two facts in the DOM, and this is the one that selects.
  await expect(segments.nth(1)).toHaveAttribute('data-kind', 'unpriced');
  await expect(segments.nth(2)).toHaveAttribute('data-kind', 'unpriced');

  // And the contracted piece really is a third of the bar, not just a class.
  const whole = await widened.locator('[data-rm="track"]').boundingBox();
  const first = await segments.nth(0).boundingBox();
  expect(whole).not.toBeNull();
  expect(first).not.toBeNull();
  expect(first!.width / whole!.width).toBeCloseTo(1 / 3, 1);
});

test('the contract rule and the cover cliff are the same vertical line', async ({ page }) => {
  await gotoRoute(page, 'demand');

  const expand = page.getByRole('button', { name: /^Expand / }).first();
  if ((await expand.count()) > 0) await expand.first().click();
  const horizon = page.getByRole('group', { name: /estimate horizon$/ }).first();
  await horizon.waitFor();
  const saved = waitForStatePut(page);
  await horizon.getByRole('button', { name: 'quarter ▸' }).click();
  await saved;

  await gotoRoute(page, 'roadmap');

  // THE SECOND STRUCTURAL BET. The predecessor drew the cover cliff as a
  // separate stacked bar chart above the gantt, so a reader had to carry a
  // shape from one picture to another. On the shared axis the step to zero and
  // the red rule are one line — which is only true if they are, so it is
  // measured rather than asserted in a comment.
  const cut = page.locator('[data-rm="cut"]');
  await expect(cut).toHaveCount(1);
  const cutBox = await cut.boundingBox();
  expect(cutBox).not.toBeNull();

  const covers = page.locator('[data-rm="cover"]');
  const months = await covers.count();
  expect(months).toBe(6);

  // The first column whose signed count is zero starts where the rule is.
  let firstZero = -1;
  for (let i = 0; i < months; i += 1) {
    if ((await covers.nth(i).getAttribute('data-signed')) === '0') {
      firstZero = i;
      break;
    }
  }
  expect(firstZero).toBeGreaterThan(0);
  const zeroBox = await covers.nth(firstZero).boundingBox();
  expect(zeroBox).not.toBeNull();
  expect(Math.abs(zeroBox!.x - cutBox!.x)).toBeLessThanOrEqual(3);

  // And the rule runs past the bars, through the strip: that is what putting
  // the strip on this axis buys.
  const lastLane = page.locator('[data-rm="bar"]').last();
  const laneBox = await lastLane.boundingBox();
  expect(laneBox).not.toBeNull();
  expect(cutBox!.y + cutBox!.height).toBeGreaterThan(zeroBox!.y);
  expect(cutBox!.y).toBeLessThan(laneBox!.y);
});

test('a bar opens that project on Project Estimates', async ({ page }) => {
  await gotoRoute(page, 'roadmap');

  const first = page.locator('[data-rm="bar"]').first();
  const projectId = await first.getAttribute('data-project');
  expect(projectId).toBeTruthy();

  // The hit zone, not the bar: the bar is a container and the anchor is the
  // region of it that decides WHICH project a click opens.
  await first.locator('[data-rm="hit"]').first().click();
  await expect(page).toHaveURL(new RegExp(`/demand#project-card-${projectId}$`));
  // The card itself, not merely the route: the whole point of setting the
  // quarter on the way out is that this element exists when we arrive.
  await expect(page.locator(`#project-card-${projectId}`)).toBeVisible();
});

test('exports a PNG of what is on screen', async ({ page }) => {
  await gotoRoute(page, 'roadmap');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PNG' }).click();
  const file = await download;

  // Named for the axis it drew, so two exports of different windows do not
  // overwrite each other in a downloads folder.
  expect(file.suggestedFilename()).toMatch(/^roadmap-\d{4}-\d{2}-to-\d{4}-\d{2}\.png$/);
  expect(await file.path()).toBeTruthy();
});
