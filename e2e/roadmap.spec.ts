// The Roadmap, in a real browser.
//
// The jsdom test pins the geometry as an inline `grid-column` string, and the
// model test pins the arithmetic behind it. Only a layout engine can say
// whether that string BECOMES a bar in the right place, and only a real
// navigation can say whether the deep link lands on a card rather than on a
// page that scrolled nowhere. Those are what is here.
//
// THE SECOND TEST IS THE PAGE'S WHOLE POINT and the seed cannot express it: a
// single quarter draws one flat colour per bar. So it widens a horizon through
// the app's own control first, and then asks whether the bar changed at the
// quarter boundary. That is the picture this view exists to draw.
//
// NOT `@preview`. All three read the seed's shape — eight projects, one quarter
// — and the deployment has 23 real ones across seven. e2e/tags.ts argues the
// general case; this file is an instance of it.

import { expect, gotoRoute, test, waitForStatePut } from './fixtures';

test('draws one bar per project, inside the month columns it claims', async ({ page }) => {
  await gotoRoute(page, 'roadmap');

  const bars = page.locator('.rm-bar');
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
  const axis = await page.locator('.rm-grid').boundingBox();
  expect(axis).not.toBeNull();
  const right = Math.round(axis!.x + axis!.width);
  expect(Math.max(...boxes.map((b) => b.x + b.w))).toBeLessThanOrEqual(right + 1);

  // Three header rows, each on its own line. They were sticky against the
  // horizontal scroller once, and all three stacked at the same y with only
  // the month labels legible.
  const heads = ['.rm-head--fy', '.rm-head--quarter', '.rm-head--month'];
  const ys: number[] = [];
  for (const sel of heads) {
    const box = await page.locator(sel).first().boundingBox();
    expect(box).not.toBeNull();
    ys.push(Math.round(box!.y));
  }
  expect(new Set(ys).size).toBe(heads.length);
  expect(ys).toEqual([...ys].sort((a, b) => a - b));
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
  await expect(page.locator('.rm-head--month')).toHaveCount(9);
  await expect(page.locator('.rm-head--quarter')).toHaveCount(3);

  const widened = page.locator('.rm-bar').first();
  const segments = widened.locator('[data-quarter]');
  await expect(segments).toHaveCount(3);
  await expect(segments.nth(0)).toHaveAttribute('data-kind', 'contracted');
  await expect(segments.nth(0)).toHaveAttribute('data-wo', /\S/);
  // Priced effort never left Q3.26, so the two new quarters sit in the horizon
  // carrying nothing — 'unpriced', which is not the same claim as 'pipeline'.
  await expect(segments.nth(1)).toHaveAttribute('data-kind', 'unpriced');
  await expect(segments.nth(2)).toHaveAttribute('data-kind', 'unpriced');

  // And the contracted piece really is a third of the bar, not just a class.
  const whole = await widened.boundingBox();
  const first = await segments.nth(0).boundingBox();
  expect(whole).not.toBeNull();
  expect(first).not.toBeNull();
  expect(first!.width / whole!.width).toBeCloseTo(1 / 3, 1);
});

test('a bar opens that project on Project Estimates', async ({ page }) => {
  await gotoRoute(page, 'roadmap');

  const first = page.locator('.rm-bar').first();
  const projectId = await first.getAttribute('data-project');
  expect(projectId).toBeTruthy();

  await first.click();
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
