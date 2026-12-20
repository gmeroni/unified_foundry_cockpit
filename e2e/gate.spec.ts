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
// read-only guards, and against the deployed preview these are ALL of the tests
// that run. e2e/tags.ts has the argument for why it is safe here and not merely
// unguarded. `request` below is still the config's, though -- Playwright fills
// `baseURL` and `extraHTTPHeaders` into any request context that does not name
// them, so the Vercel bypass header rides on these without this file mentioning
// it.
//
// ---------------------------------------------------------------------------
// WHAT PHASE 6 CHANGED HERE, AND THE MEASUREMENT THAT FORCED IT
// ---------------------------------------------------------------------------
//
// There is no `/login` page and no `/api/login`. An unauthenticated browser is
// sent to `/sign-in`, this app's own public page, whose two links lead to
// `/auth/login` -- the Auth0 SDK's own route, which redirects OFF THIS ORIGIN
// to Universal Login. So the old shape of these tests -- follow the 303 and
// assert a password field on the page it lands on -- has nothing local to land
// on past that second hop. e2e/sign-in.spec.ts covers the page itself.
//
// THE ASSERTIONS THEREFORE STOP AT THE REFUSAL ITSELF: `maxRedirects: 0`, the
// status, and the `Location`. That is not a weakening. The old test could only
// see the login page's 200; this one sees the 303 the gate actually produced,
// its exact status, where it points, and the four security headers ON THE
// REFUSAL -- which is the response an unauthenticated crawler receives and the
// one `server/auth/gate.ts` sets those headers on.
//
// AND FOLLOWING THE LOGIN ROUTE LOCALLY LANDS ON A 500, WHICH IS WORTH KNOWING
// BEFORE READING THE BROWSER TEST BELOW. (The gate's own 303 now ends on
// `/sign-in`, which renders; the 500 is what one click further produces, and
// what a request to `/auth/login` itself gets.) playwright.config.ts gives the
// disposable server an INVENTED tenant on a `.invalid` name, so OIDC discovery
// cannot complete. Measured on this stack rather than reasoned about, because
// the first draft of this paragraph guessed a redirect loop and was wrong:
//
//     [gate-spike] status=500 url=http://127.0.0.1:5273/auth/login?returnTo=%2Fcontract
//     [gate-spike] bodyLen=212 mentionsTenant=false mentionsDiscovery=false
//     <pre>An error occurred while trying to initiate the login request.</pre>
//
// Three things follow. `page.goto` RESOLVES -- there is no loop and no
// ERR_TOO_MANY_REDIRECTS, just one 303 and then a terminal 500, about eight
// seconds of DNS timeout later. The 500 is the SDK's OWN error page, not this
// app's: `client.middleware` RETURNS it rather than throwing, so `gate()`'s
// catch around that call is not what handles an unreachable tenant, whatever
// server/auth/gate.ts's comment there implies. And the page carries one generic
// sentence -- no tenant name, no stack -- with the gate's security headers on
// it, because `withHeaders` decorates whatever the SDK returned.
//
// THAT LAST POINT IS AN OBSERVATION AND NOT A GUARANTEE. Nothing in this file
// asserts it, so nothing would notice if an SDK release made that page
// verbose. It is written down because it was measured, not because it is safe.

import { expect, test } from '@playwright/test';
import {
  ADMIN_USERS_URL,
  LOGIN_PATH,
  NO_ACCESS_PATH,
  ROUTE_NAMES,
  routeUrl,
  SIGN_IN_PATH,
  STATE_URL,
} from './routes';
import { PREVIEW } from './tags';

/** Never follow a refusal. The whole subject of this file is the response the gate itself wrote. */
const UNFOLLOWED = { maxRedirects: 0 } as const;

for (const route of ROUTE_NAMES) {
  test(
    `${route} is refused with a 303 to the sign-in page`,
    { tag: PREVIEW },
    async ({ request }) => {
      const res = await request.get(routeUrl(route), UNFOLLOWED);

      // 303 and not 307: "the thing you asked for is not here, GET this instead".
      // A 307 would re-issue the method at the login route, and it is also the
      // status app/(cockpit)/layout.tsx's own `redirect()` produces -- so pinning
      // 303 is what distinguishes "the proxy refused" from "the proxy did not run
      // and the second check caught it". scripts/check-gate.mjs turns that same
      // distinction into its failure advice.
      expect(res.status()).toBe(303);
      expect(res.headers()['location']).toContain(SIGN_IN_PATH);

      // Nothing of the page came with the refusal. A 303 with a body would be
      // legal HTTP and a disaster here.
      expect(await res.text()).not.toContain('rateConfig');
    },
  );
}

test(
  'an unauthenticated browser never sees the cockpit, wherever the redirect ends',
  { tag: PREVIEW },
  async ({ page }) => {
    // WHERE THIS NAVIGATION ENDS IS DELIBERATELY NOT ASSERTED, because it
    // depends on something outside the app. Against the deployed preview the
    // browser leaves this origin for Universal Login; locally it stops on the
    // SDK's 500, for the reason the header measures. Pinning either would put
    // the tenant's reachability inside a test about this app's gate.
    //
    // THE ERROR IS SWALLOWED FOR THE SAME REASON and not because one is
    // expected -- measured, it does not throw today. A future SDK that returned
    // a net-level failure instead should not turn this test red, because the
    // claim below holds either way.
    //
    // WHAT WOULD OTHERWISE BE HIDDEN IS COVERED ABOVE. A 200, or a 303 pointing
    // somewhere other than the login route, is a hard failure in the six
    // status-code tests, which follow nothing. This one adds the claim those
    // cannot make: no chrome, no nav, no dataset ever reached a real browser.
    await page.goto(routeUrl('contract')).catch(() => undefined);

    await expect(page.getByRole('navigation')).toHaveCount(0);
    await expect(
      page.getByRole('table', { name: 'Supply minus demand gap, by skill and month' }),
    ).toHaveCount(0);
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
  // And no money, in either notation the app can render. A body that leaked a
  // figure while omitting both keys above is the failure the two of them alone
  // would miss.
  expect(text).not.toMatch(/€|EUR/);

  // And the body says only that we are not signed in. Not whether a cookie
  // arrived, not whether one was expired rather than forged, not whether the
  // login used the wrong method, and not whether this deployment is configured
  // at all -- that last one is an explicit requirement of the phase, and
  // `server/auth/auth0.ts`'s UNAUTHENTICATED_ERROR is the one sentence allowed.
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
    // the load-bearing part of this test rather than a detail. This is one of two
    // `@preview` tests that send a write to a store of real client data, and it is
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

test(
  'the admin surface is refused without a session, on every method',
  { tag: PREVIEW },
  async ({ request }) => {
    // NEW IN PHASE 6, and it belongs in the counter-project rather than in
    // e2e/authz.spec.ts for the same reason everything else here does: the
    // authz spec proves a VIEWER cannot reach this, which is a role decision,
    // and would pass identically if the gate had been switched off in front of
    // it. This is the stranger's version.
    //
    // THE TWO WRITES ARE SAFE AGAINST THE DEPLOYMENT for the reason the PUT
    // above is, and the barrier is even shorter: db/adminWire.ts refuses a body
    // that is not `{"sub": …}` plus exactly one change key BEFORE the store is
    // touched, so an empty body is a 400 from a deployment with no gate at all.
    const page = await request.get(ADMIN_USERS_URL);
    expect(page.status()).toBe(401);
    expect(await page.text()).not.toContain('"users"');

    for (const res of [
      await request.patch(ADMIN_USERS_URL, { data: '' }),
      await request.delete(ADMIN_USERS_URL, { data: '' }),
    ]) {
      expect(res.status()).toBe(401);
      // NOT 400: a 400 would prove the body reached db/adminWire.ts's parser,
      // which is one layer further in than a stranger should ever reach. Same
      // assertion shape as the PUT above.
      expect(res.status()).not.toBe(400);
    }
  },
);

test(
  'the approval page is NOT public, so nothing advertises the approval queue',
  { tag: PREVIEW },
  async ({ request }) => {
    // `/denied` is in the gate's public allowlist and `/no-access` deliberately
    // is not -- server/auth/auth0.ts's NO_ACCESS_PATH carries the argument: the
    // browser that lands on `/denied` holds a session the gate refuses outright,
    // so a page needing one could not be shown to it, whereas a pending user's
    // session is one the gate ACCEPTS and only the role check turns away.
    //
    // The consequence is the property worth pinning: an anonymous request gets
    // the ordinary refusal rather than a page telling the internet that this
    // deployment has an approval queue somebody could join.
    const res = await request.get(NO_ACCESS_PATH, UNFOLLOWED);

    expect(res.status()).toBe(303);
    expect(res.headers()['location']).toContain(SIGN_IN_PATH);
    expect(await res.text()).not.toContain('Awaiting approval');
  },
);

test(
  'the terminal page for a refused session answers without one',
  { tag: PREVIEW },
  async ({ page }) => {
    // The other half of the pair above, and the one that stops the gate looping:
    // a browser whose session this app refuses is sent here, so this page has to
    // render for a caller with no usable session at all.
    const response = await page.goto('/denied');
    expect(response?.status()).toBe(200);

    await expect(page.getByRole('link', { name: 'Sign out' })).toBeVisible();

    // It reads NOTHING -- not the session, not the store. If it were inside
    // app/(cockpit)/, this page would carry either the app shell or the boot
    // error panel, and the whole point of it is that a broken deployment can
    // still show it.
    //
    // `locator('body')` AND NOT `getByRole('main')`, which is what the version
    // of this test aimed at the old login page used. Measured: this page has no
    // `<main>` at all -- it is a centred `<section class="card">` and nothing
    // else -- so the role query waited the full 90-second timeout and the test
    // failed on a landmark rather than on its subject. A page with no chrome is
    // the correct shape for a terminal refusal; the assertion is what had to
    // move.
    await expect(page.getByRole('navigation')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('push:live');
    await expect(page.locator('body')).not.toContainText('Reference');
  },
);

test(
  'the login route refuses authorization parameters this app never sends',
  { tag: PREVIEW },
  async ({ request }) => {
    // `handleLogin` in the SDK forwards every query parameter except `returnTo`
    // straight into Auth0's `/authorize` call, and `/auth/login` HAS to be
    // public -- so without `hasOnlyAllowedAuthParams` the login endpoint is an
    // open proxy for authorization parameters: `screen_hint=signup` asks for the
    // registration screen and `connection=…` asks for a different connection,
    // from anyone on the internet. `screen_hint=signup` alone is admitted, because
    // /sign-in's "Create your account" link sends it; `screen_hint=login` is not.
    //
    // ONLY A RUNNING SERVER CAN SHOW THAT THE GATE SEES THE QUERY AT ALL.
    // server/auth/gate.test.ts enumerates the predicate against a `NextRequest`;
    // what it cannot show is that Next hands the proxy the search string on a
    // route the SDK also claims.
    for (const query of ['?screen_hint=login', '?connection=Username-Password-Authentication']) {
      const res = await request.get(`${LOGIN_PATH}${query}`, UNFOLLOWED);

      expect(res.status(), `${query} must be refused`).toBe(303);
      const location = res.headers()['location'] ?? '';
      // The refusal points at the sign-in page, carrying neither parameter
      // onwards. The refusal is what matters; that the `Location` is clean is
      // what says the parameter was dropped rather than passed along.
      expect(location).toContain(SIGN_IN_PATH);
      expect(location).not.toContain('screen_hint');
      expect(location).not.toContain('connection=');
    }
  },
);

test(
  'the login route admits screen_hint=signup, once, and nothing else',
  { tag: PREVIEW },
  async ({ request }) => {
    // The positive half of the filter above. With the invented `.invalid` tenant
    // the SDK cannot complete discovery and answers its own 500 (see the header),
    // so "admitted" is asserted as "the gate did not refuse it": no 303 to the
    // sign-in page. Against a real tenant the same request is the SDK's redirect
    // to Universal Login, which also is not a refusal.
    const admitted = await request.get(`${LOGIN_PATH}?screen_hint=signup&returnTo=%2F`, UNFOLLOWED);
    const admittedLocation = admitted.headers()['location'] ?? '';
    expect(
      admitted.status() === 303 && admittedLocation.includes(SIGN_IN_PATH),
      'screen_hint=signup must reach the SDK',
    ).toBe(false);

    // A doubled `screen_hint` is a request whose meaning depends on which
    // component reads it, so it is refused even though the value is `signup`.
    const doubled = await request.get(
      `${LOGIN_PATH}?screen_hint=signup&screen_hint=signup`,
      UNFOLLOWED,
    );
    expect(doubled.status()).toBe(303);
    expect(doubled.headers()['location'] ?? '').toContain(SIGN_IN_PATH);
  },
);

test(
  'every refused response tells crawlers to stay away',
  { tag: PREVIEW },
  async ({ request }) => {
    // ON THE 303 ITSELF, which the version of this test that followed the redirect
    // could not see. `server/auth/gate.ts` sets these on every response it
    // produces rather than in next.config.ts, precisely because a redirect it
    // produces itself is what an unauthenticated crawler receives -- and until
    // now the assertion was made about the login page instead, which is a
    // filesystem route Next would have decorated anyway.
    const res = await request.get(routeUrl('contract'), UNFOLLOWED);
    const headers = res.headers();

    expect(headers['x-robots-tag']).toContain('noindex');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  },
);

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
