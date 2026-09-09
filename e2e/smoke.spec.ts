// The floor: every route paints, and the top nav actually reaches all five.
//
// Before this file the repo had no component or browser test of any kind -- the
// jsdom Vitest project matched nothing -- so a view could throw on mount and the
// whole suite stayed green. The console assertion in the `consoleErrors` fixture
// is half the value here: "the landmark is visible" says little if React logged
// an error getting there.

import { expect, gotoRoute, landmark, test } from './fixtures';
import { NAV_LABEL, ROUTE_NAMES, routeUrl } from './routes';

for (const route of ROUTE_NAMES) {
  test(`${route} renders its landmark`, async ({ page }) => {
    await gotoRoute(page, route);
  });
}

test('the top nav reaches every route from the cockpit', async ({ page }) => {
  // Clicking the app's own links rather than typing five URLs: this is the one
  // test that would notice the nav and the router disagreeing, and it keeps
  // working whatever the URLs become.
  await gotoRoute(page, 'cockpit');

  for (const route of ROUTE_NAMES) {
    await page.getByRole('link', { name: NAV_LABEL[route], exact: true }).click();
    await expect(landmark(page, route)).toBeVisible();
    expect(page.url().endsWith(routeUrl(route))).toBe(true);
  }
});
