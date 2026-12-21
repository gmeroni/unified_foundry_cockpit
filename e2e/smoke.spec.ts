// The floor: every route paints, and the top nav actually reaches all six.
//
// Before this file the repo had no component or browser test of any kind -- the
// jsdom Vitest project matched nothing -- so a view could throw on mount and the
// whole suite stayed green. The console assertion in the `consoleErrors` fixture
// is half the value here: "the landmark is visible" says little if React logged
// an error getting there.

// EVERY TEST HERE IS `@preview`. Both assertions are about the APP, not about
// the data: a landmark is a role and an accessible name that the view renders
// whatever is in the store, and the nav is six links. So they hold identically
// against 23 real projects, and neither can print a client's anything into a CI
// log. That makes this the one file that answers "did the deployed artefact
// actually boot" -- which, until the preview run existed, nothing did. `npm run
// build` proves it COMPILES; six landmarks on the deployment prove it RUNS,
// against Neon rather than PGlite, on Vercel's runtime rather than `next dev`,
// with the production CSP the local suite never sees. The console assertion in
// `consoleErrors` carries most of that weight: a route that painted its landmark
// while React logged an error is a route that is broken in production only.

import { clickNavTo, expect, gotoRoute, landmark, test } from './fixtures';
import { NAV_LABEL, NAV_ROUTE_NAMES, ROUTE_NAMES, routeUrl } from './routes';
import { PREVIEW } from './tags';

for (const route of ROUTE_NAMES) {
  test(`${route} renders its landmark`, { tag: PREVIEW }, async ({ page }) => {
    await gotoRoute(page, route);
  });
}

test('the top nav reaches every route from the cockpit', { tag: PREVIEW }, async ({ page }) => {
  // Clicking the app's own links rather than typing six URLs: this is the one
  // test that would notice the nav and the router disagreeing, and it keeps
  // working whatever the URLs become.
  await gotoRoute(page, 'cockpit');

  for (const route of NAV_ROUTE_NAMES) {
    // Delivery Monitor is in the Planning workspace: the helper switches first.
    await clickNavTo(page, route, NAV_LABEL[route]);
    await expect(landmark(page, route)).toBeVisible();
    expect(page.url().endsWith(routeUrl(route))).toBe(true);
  }
});

test(
  'the Team page switches to the roster and keeps the view in the address',
  { tag: PREVIEW },
  async ({ page }) => {
    await gotoRoute(page, 'cockpit');
    await page.getByRole('tab', { name: 'Weekly roster' }).click();
    await expect(landmark(page, 'roster')).toBeVisible();
    await expect(page).toHaveURL(/[?&]view=roster/);

    await page.getByRole('tab', { name: 'Gap by skill' }).click();
    await expect(
      page.getByRole('table', { name: 'Supply minus demand gap, by skill and month' }),
    ).toBeVisible();
    await expect(page).not.toHaveURL(/view=/);
  },
);

test('the old /capacity address lands on the roster view', { tag: PREVIEW }, async ({ page }) => {
  await page.goto('/capacity');
  await expect(landmark(page, 'roster')).toBeVisible();
  await expect(page).toHaveURL(/[?&]view=roster/);
});
