// The floor: every route paints, and the top nav actually reaches all five.
//
// Before this file the repo had no component or browser test of any kind -- the
// jsdom Vitest project matched nothing -- so a view could throw on mount and the
// whole suite stayed green. The console assertion in the `consoleErrors` fixture
// is half the value here: "the landmark is visible" says little if React logged
// an error getting there.

// EVERY TEST HERE IS `@preview`. Both assertions are about the APP, not about
// the data: a landmark is a role and an accessible name that the view renders
// whatever is in the store, and the nav is five links. So they hold identically
// against 23 real projects, and neither can print a client's anything into a CI
// log. That makes this the one file that answers "did the deployed artefact
// actually boot" -- which, until the preview run existed, nothing did. `npm run
// build` proves it COMPILES; five landmarks on the deployment prove it RUNS,
// against Neon rather than PGlite, on Vercel's runtime rather than `next dev`,
// with the production CSP the local suite never sees. The console assertion in
// `consoleErrors` carries most of that weight: a route that painted its landmark
// while React logged an error is a route that is broken in production only.

import { expect, gotoRoute, landmark, test } from './fixtures';
import { NAV_LABEL, ROUTE_NAMES, routeUrl } from './routes';
import { PREVIEW } from './tags';

for (const route of ROUTE_NAMES) {
  test(`${route} renders its landmark`, { tag: PREVIEW }, async ({ page }) => {
    await gotoRoute(page, route);
  });
}

test('the top nav reaches every route from the cockpit', { tag: PREVIEW }, async ({ page }) => {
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
