// The gate, from the outside, with no cookie at all.
//
// EVERY OTHER SPEC IN THIS SUITE RUNS SIGNED IN, which is what makes this file
// necessary rather than redundant: a suite whose every test authenticates first
// would pass identically with the gate switched off. This one is the counter-
// project (playwright.config.ts, `chromium-unauthenticated`), it depends on no
// setup, and its `storageState` is explicitly an empty jar so it cannot inherit
// one.
//
// AND IT IS THE ONLY PLACE THE GATE IS TESTED IN A BROWSER. server/auth/gate.test.ts
// pins the decision -- the allowlist, the 303, the 401, the fail-closed
// behaviour -- against a `NextRequest` in Node, which is where the branches are.
// What it cannot show is that the running Next server actually invokes
// `proxy.ts`: that is a file convention, so nothing imports it, and a rename or
// a Next major that stopped reading it would leave every unit test green and the
// deployment wide open. These tests are the ones that would fail.
//
// NO `./fixtures` HERE, deliberately, and the import list is the proof. That
// module's auto-fixtures reset the store over /api/state before every test,
// which is (a) impossible without a session -- it is the thing being refused --
// and (b) not something a test about refusal should need. `test` comes straight
// from Playwright.
//
// THE COST OF THAT, STATED ONCE: this file also gets neither of that module's
// read-only guards, and against the deployed preview these are ten of the
// nineteen tests that run. e2e/tags.ts has the argument for why it is safe here
// and not merely unguarded. `request` below is still the config's, though --
// Playwright fills `baseURL` and `extraHTTPHeaders` into any request context that
// does not name them, so the Vercel bypass header rides on these without this
// file mentioning it.
//
// EVERY TEST HERE IS `@preview`, and this file is the single strongest reason
// the deployed run exists at all. Signed out, it asserts nothing about the
// dataset -- status codes, a redirect, an absent nav landmark, four response
// headers -- so it is as true of 23 real projects as of the eight-project seed,
// and it can no more write to the store than any other stranger can.
//
// WHAT IT NEWLY PROVES UP THERE, which no local run can:
//
//   * That the app's OWN gate is the thing refusing. Without Vercel's bypass
//     secret every one of these requests gets a 302 to vercel.com/sso-api and
//     the deployment looks protected whether `proxy.ts` runs or not. With the
//     bypass, Vercel steps aside and a 401 or a 303 to /login can only have come
//     from this app -- which is the claim, and it has never been tested.
//   * The PRODUCTION Content-Security-Policy, in a browser. The local suite runs
//     `next dev`, so the header it checks is the development policy; the
//     production one differs by three directives (`server/auth/gate.ts` names
//     them) and until now was verified by hand.
//   * That `proxy.ts` is wired up in a real Next build. It is a file convention,
//     so nothing imports it; a rename or a Next major that stopped reading it
//     would leave every unit test green.

import { expect, test } from '@playwright/test';
import { LOGIN_URL } from './auth';
import { ROUTE_NAMES, routeUrl, STATE_URL } from './routes';
import { PREVIEW } from './tags';

for (const route of ROUTE_NAMES) {
  test(`${route} redirects to the login page`, { tag: PREVIEW }, async ({ page }) => {
    const response = await page.goto(routeUrl(route));

    // The final URL, because the browser follows the 303 -- so this asserts both
    // that the gate refused and that the refusal lands somewhere usable.
    await expect(page).toHaveURL(new RegExp(`${LOGIN_URL}(\\?|$)`));
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();

    // And the cockpit did NOT render. `toHaveURL` alone would pass if the login
    // page were somehow rendered INSIDE the app shell, which is exactly what the
    // app/(cockpit)/ route group exists to prevent -- the login page must not be
    // wrapped in a layout that reads the store.
    await expect(page.getByRole('navigation')).toHaveCount(0);

    // 200 for the login page the redirect ended at. Asserted so that a future
    // 500 on the login page -- which would still satisfy the URL check, because
    // Next renders an error page at the same URL -- fails here.
    expect(response?.status()).toBe(200);
  });
}

test(
  'the login page is served without a session, and says nothing about the store',
  { tag: PREVIEW },
  async ({ page }) => {
    await page.goto(LOGIN_URL);
    await expect(page.getByLabel('Password')).toBeVisible();

    // The whole reason /login lives outside app/(cockpit)/: it must render without
    // the store being read. If it were inside, this page would carry either the
    // app shell or the boot error panel.
    const body = await page.getByRole('main').innerText();
    expect(body).not.toContain('push:live');
    expect(body).not.toContain('Reference');
  },
);

test('/api/state answers 401 and hands over nothing', { tag: PREVIEW }, async ({ request }) => {
  const res = await request.get(STATE_URL);

  expect(res.status()).toBe(401);
  const text = await res.text();

  // The dataset is what this endpoint exists to serve, so the assertion is that
  // NONE of it arrived -- not merely that the status was right. `projects` is the
  // first key of the snapshot the 200 would have carried.
  expect(text).not.toContain('projects');
  expect(text).not.toContain('rateConfig');

  // And the body says only that we are not signed in. Not whether a cookie
  // arrived, not whether one was expired rather than forged, and not whether
  // this deployment has a password configured -- that last one is an explicit
  // requirement of the phase, and `server/auth/session.ts`'s
  // UNAUTHENTICATED_ERROR is the one sentence allowed.
  expect((JSON.parse(text) as { error: string }).error).toContain('Not signed in');
});

test(
  'a PUT to /api/state is refused before it reaches the store',
  { tag: PREVIEW },
  async ({ request }) => {
    // The write path, separately from the read path: `saveToServer` PUTs a whole
    // snapshot, and a gate that refused GET but not PUT would let an outsider
    // REPLACE the client dataset while being unable to read it.
    //
    // THE BODY IS DELIBERATELY NOT A SNAPSHOT, and against the deployment that is
    // the load-bearing part of this test rather than a detail. This is the only
    // `@preview` test that sends a write to a store of real client data, and it is
    // outside `readOnlyStore` (e2e/tags.ts explains why it has to be). So its
    // safety cannot rest on the gate refusing it -- the gate is the thing under
    // test, and a test that assumes its subject works is not a test. It rests on a
    // SECOND, independent refusal: `parseSnapshot` in db/wire.ts requires
    // `period`, `estimateMonths` and `meta` before `writeSnapshot` is reached, so
    // this body is rejected at the API edge even by a deployment with no gate at
    // all. Two barriers, and the assertions below only exercise the first.
    const res = await request.put(STATE_URL, {
      headers: { 'Content-Type': 'application/json' },
      data: JSON.stringify({ schemaVersion: 1 }),
    });

    expect(res.status()).toBe(401);
    // Specifically NOT 400. A 400 would mean the body was parsed -- that the
    // request got as far as db/wire.ts -- which is one layer further in than an
    // unauthenticated request should ever reach.
    expect(res.status()).not.toBe(400);
  },
);

test('every refused response tells crawlers to stay away', { tag: PREVIEW }, async ({ page }) => {
  const response = await page.goto(routeUrl('contract'));
  const headers = response?.headers() ?? {};

  // On the LOGIN page the redirect landed on, which is the one page a crawler
  // can actually reach. `server/auth/gate.ts` sets these on every response it
  // produces rather than in next.config.ts, because a redirect it produces
  // itself is exactly what an unauthenticated crawler receives.
  expect(headers['x-robots-tag']).toContain('noindex');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('no-referrer');
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
});

test(
  'robots.txt is readable without a session, and disallows everything',
  { tag: PREVIEW },
  async ({ request }) => {
    // Public on purpose: a crawler redirected to a login page never reads the rule
    // telling it to go away. It carries no information -- two lines, no paths.
    const res = await request.get('/robots.txt');

    expect(res.status()).toBe(200);
    const text = await res.text();
    expect(text).toContain('User-agent: *');
    expect(text).toContain('Disallow: /');
  },
);
