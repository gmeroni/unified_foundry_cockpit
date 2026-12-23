// FOUR ROLES, FROM THE OUTSIDE. What each of them can actually reach.
//
// THIS IS THE FILE THAT SAYS THE PHASE WORKED. Everything else in this suite
// asks whether the app renders and computes; e2e/gate.spec.ts asks whether a
// STRANGER is refused. Neither touches the question Phase 6 exists for:
// registration is OPEN and production is a PUBLIC URL, so the threat is not a
// stolen cookie, it is an ordinary sign-up. That person gets past Auth0 by
// design and past the gate by registering a passkey, and the only thing between
// them and 23 client projects with euro contract values is `pending` granting
// nothing. The first test below is that sentence, driven through a real browser
// and a real API client.
//
// ---------------------------------------------------------------------------
// FOUR SESSIONS, NOT FOUR LOGINS
// ---------------------------------------------------------------------------
//
// e2e/auth.setup.ts mints one correctly-encrypted session cookie per role and
// seeds the roles through the admin API. e2e/auth.ts's header carries the
// argument for why that is a credential and not a bypass, and the short version
// is testable rather than rhetorical: the same helper mints `amr: ['pwd']` in
// server/auth/gate.test.ts and the gate turns it away.
//
// EACH IDENTITY IS USED TWICE OVER, and both halves are needed:
//
//   * THE BROWSER, through `test.use({ storageState })` on a describe block.
//     This is the only half that can show a REDIRECT, a rendered refusal, or
//     that a client-side navigation re-checks -- and the pages are where ~124 KB
//     of client data is rendered into an RSC payload, so "the endpoint refuses"
//     is half an answer.
//   * THE API CLIENT, through `sessionRequest`. `APIRequestContext` enforces
//     `Secure` with no loopback exception (e2e/auth.ts says why at length), so
//     it carries the cookie as a header. This half is the one that can tell 401
//     from 403 from 400, which is where the interesting distinctions are.
//
// THE PROJECT'S DEFAULT `storageState` IS AN EMPTY JAR (playwright.config.ts),
// so a test in this file that forgets its `test.use` has NO session and fails as
// an anonymous request rather than quietly inheriting the editor's and passing
// for the wrong reason. That is the same fail-closed direction
// `chromium-unauthenticated` takes one level up.
//
// ---------------------------------------------------------------------------
// WHAT `pristineStore` IS DOING HERE
// ---------------------------------------------------------------------------
//
// `test` comes from ./fixtures, so the editor's snapshot reset runs before every
// test in this file. That is deliberate: the editor case below performs a real
// PUT, and the revoke case revokes a live editor mid-test. The reset puts the
// store back; the revoke case puts the ROLE back itself, in a `finally`, because
// nothing else would and every later test would then fail as a revoked user.

import type { APIRequestContext } from '@playwright/test';
import { E2E_MODULE_PERSONAS, E2E_SUBS, sessionRequest, STORAGE_STATE } from './auth';
import { expect, gotoRoute, landmark, readState, test, writeState } from './fixtures';
import {
  ADMIN_URL,
  ADMIN_USERS_URL,
  NAV_LABEL,
  NO_ACCESS_PATH,
  ROUTE_NAMES,
  routeUrl,
  STATE_URL,
} from './routes';
import type { AppUser, Role } from '../db/roles.ts';

/** What `GET /api/admin/users` answers with. */
interface UserListing {
  readonly users: readonly (AppUser & { readonly admin: boolean })[];
}

/** A body that is deliberately NOT a snapshot. See the write tests for why. */
const NOT_A_SNAPSHOT = JSON.stringify({ schemaVersion: 1 });

const JSON_HEADERS = { 'Content-Type': 'application/json' } as const;

/**
 * The three methods of the admin surface, sent with bodies that could not
 * succeed even if the role check were removed.
 *
 * THE BODIES MATTER. `parseAdminEdit` and `parseAdminTarget` in db/adminWire.ts
 * refuse anything that is not `{"sub": …}` plus exactly one change key, BEFORE
 * the store is touched -- so a role check that had been deleted would answer 400
 * here rather than performing a change. That is the second barrier, and it is
 * what makes it safe for a refusal test to send a write at all. The assertions
 * then pin the FIRST barrier, and specifically that the 400 never happens.
 */
function adminAttempts(
  api: APIRequestContext,
): Promise<Awaited<ReturnType<APIRequestContext['get']>>>[] {
  return [
    api.get(ADMIN_USERS_URL),
    api.patch(ADMIN_USERS_URL, { headers: JSON_HEADERS, data: '' }),
    api.delete(ADMIN_USERS_URL, { headers: JSON_HEADERS, data: '' }),
  ];
}

/** Every response 403, and specifically none of them 400 or 200. */
async function expectAdminSurfaceRefused(api: APIRequestContext, who: string): Promise<void> {
  for (const pending of adminAttempts(api)) {
    const res = await pending;
    expect(res.status(), `${who} on ${ADMIN_USERS_URL}`).toBe(403);
    // NOT 400. A 400 would prove the body reached db/adminWire.ts's parser,
    // which means the role check did not run. Same assertion shape
    // e2e/gate.spec.ts uses for the unauthenticated case, one layer in.
    expect(res.status()).not.toBe(400);
  }
}

// ===========================================================================
// pending — the self-registration that must read NOTHING
// ===========================================================================

test.describe('a pending self-registration', () => {
  test.use({ storageState: STORAGE_STATE.pending });

  test('reads nothing at all from /api/state', async ({ playwright, baseURL }) => {
    const api = await sessionRequest(playwright, baseURL as string, 'pending');
    const res = await api.get(STATE_URL);

    // 403 AND NOT 401. A 401 would mean the session was not read -- which is a
    // different bug with the same colour, and one a browser answers with a
    // redirect to Auth0 that loops forever for somebody who is signed in
    // perfectly well. `accessStatusCode` in server/auth/access.ts is the rule.
    expect(res.status(), 'a signed-in pending user is authenticated and still refused').toBe(403);
    expect(res.status()).not.toBe(401);

    const text = await res.text();
    expect(text).not.toContain('projects');
    expect(text).not.toContain('rateConfig');

    // NO DIGIT OF ANY KIND, which is a far stronger claim than "no euro sign"
    // and is checkable only because the refusal is FIXED TEXT:
    // `UNAUTHENTICATED_ERROR` in server/auth/auth0.ts is one sentence with no
    // numbers in it. Every money figure in the snapshot is a bare JSON number
    // rather than a formatted string, so `not.toContain('€')` would miss all of
    // them. If somebody ever puts a digit in that sentence this fails, and the
    // message below is what they will read.
    expect(text, 'the refusal body must carry no figure from the dataset').not.toMatch(/\d/);

    // And the one sentence, so a pending user cannot tell their refusal apart
    // from a stranger's.
    expect((JSON.parse(text) as { error: string }).error).toContain('Not signed in');
    await api.dispose();
  });

  for (const route of ROUTE_NAMES) {
    test(`is sent to the approval page from ${route}`, async ({ page }) => {
      await page.goto(routeUrl(route));

      await expect(page).toHaveURL(new RegExp(`${NO_ACCESS_PATH}$`));
      await expect(
        page.getByRole('heading', { name: 'You are signed in, and not yet let in' }),
      ).toBeVisible();

      // AND THE COCKPIT DID NOT RENDER ON THE WAY. `toHaveURL` alone would pass
      // if the layout had already streamed the app shell -- which is exactly
      // what putting `<GuardedSurface>` INSIDE app/(cockpit)/layout.tsx's `<Suspense>`
      // would cause, and the reason it is outside it.
      await expect(page.getByRole('navigation')).toHaveCount(0);
      await expect(landmark(page, route)).toHaveCount(0);
    });
  }

  test('is sent to the approval page from the admin panel too', async ({ page }) => {
    // NOT the in-place "different role" refusal a viewer gets. `pageOutcome` in
    // server/auth/access.ts splits those deliberately: a pending user needs a
    // destination and their own identifier, and telling them they need the
    // admin role would send them to ask for something nobody is going to give
    // them before they are approved at all.
    await page.goto(ADMIN_URL);

    await expect(page).toHaveURL(new RegExp(`${NO_ACCESS_PATH}$`));
    await expect(page.getByRole('table')).toHaveCount(0);
  });

  test('is refused every method of the admin API', async ({ playwright, baseURL }) => {
    const api = await sessionRequest(playwright, baseURL as string, 'pending');
    await expectAdminSurfaceRefused(api, 'a pending user');
    await api.dispose();
  });
});

// ===========================================================================
// viewer — reads everything, writes nothing
// ===========================================================================

test.describe('a viewer', () => {
  test.use({ storageState: STORAGE_STATE.viewer });

  test('reads the whole snapshot', async ({ playwright, baseURL }) => {
    const api = await sessionRequest(playwright, baseURL as string, 'viewer');
    const res = await api.get(STATE_URL);

    expect(res.status()).toBe(200);
    // The counter-assertion to the pending case above: the same endpoint, the
    // same shape of request, one row different in `app_user`.
    expect(await res.text()).toContain('projects');
    await api.dispose();
  });

  for (const route of ROUTE_NAMES) {
    test(`renders ${route}`, async ({ page }) => {
      await gotoRoute(page, route);
    });
  }

  test('is refused a PUT to /api/state, and not with a 400', async ({ playwright, baseURL }) => {
    // "A VIEWER GETS 403 ON PUT, NOT A HIDDEN BUTTON." The UI does hide the save
    // affordance; that is a courtesy. This is the boundary, and if the two ever
    // disagree this is the one that decides.
    //
    // THE BODY IS DELIBERATELY NOT A SNAPSHOT, for the reason e2e/gate.spec.ts
    // gives: the thing under test must not be the thing keeping the test safe.
    // `parseSnapshot` in db/wire.ts would refuse this body at the API edge even
    // with no role check at all.
    const api = await sessionRequest(playwright, baseURL as string, 'viewer');
    const res = await api.put(STATE_URL, { headers: JSON_HEADERS, data: NOT_A_SNAPSHOT });

    expect(res.status()).toBe(403);
    // SPECIFICALLY NOT 400. A 400 would prove the body reached db/wire.ts --
    // that a viewer's write got as far as the parser, one layer further in than
    // it should ever reach. `app/api/state/route.ts` picks the requirement from
    // the METHOD before the body is read, and this is the assertion that says
    // so from outside.
    expect(res.status(), 'a 400 would mean the body reached db/wire.ts').not.toBe(400);
    await api.dispose();
  });

  test('is refused the admin panel where they stand', async ({ page }) => {
    await page.goto(ADMIN_URL);

    // IN PLACE, NOT REDIRECTED, and the URL is the assertion. A viewer has
    // already been approved, so sending them to the approval page would be a
    // lie -- server/auth/access.ts's `pageOutcome` splits `forbidden` from
    // `redirect` for exactly that reason.
    await expect(page).toHaveURL(new RegExp(`${ADMIN_URL}$`));
    await expect(
      page.getByRole('heading', { name: 'This one needs a different role' }),
    ).toBeVisible();

    // AND NO PART OF THE PANEL CAME WITH IT. `GuardedAdmin` returns `children`
    // unrendered on refusal, so app/admin/page.tsx is never invoked and
    // `listAppUsers` is never called -- no row, and no email address, reaches
    // this document.
    await expect(page.getByRole('table')).toHaveCount(0);
    for (const sub of Object.values(E2E_SUBS)) {
      await expect(page.getByText(sub, { exact: false })).toHaveCount(0);
    }
  });

  test('is refused every method of the admin API', async ({ playwright, baseURL }) => {
    const api = await sessionRequest(playwright, baseURL as string, 'viewer');
    await expectAdminSurfaceRefused(api, 'a viewer');
    await api.dispose();
  });
});

// ===========================================================================
// editor — writes the store, and still cannot administer it
// ===========================================================================

test.describe('an editor', () => {
  test.use({ storageState: STORAGE_STATE.editor });

  test('writes the store', async ({ request }) => {
    // Through the module's own `request` fixture, which already carries the
    // editor's cookie -- so this also pins that `DEFAULT_SPEC_ROLE` is genuinely
    // enough for everything the rest of the suite does. `pristineStore` put the
    // seed back before this ran and will again before the next test, so the
    // write below is free.
    const before = await readState(request);
    const res = await writeState(request, before.data);

    expect(res.status()).toBe(200);
    const after = await readState(request);
    // The revision moved, so this was a real write rather than a 200 for a
    // no-op the server decided to skip.
    expect(after.revision).toBeGreaterThan(before.revision);
  });

  test('is refused the admin panel where they stand', async ({ page }) => {
    await page.goto(ADMIN_URL);

    await expect(page).toHaveURL(new RegExp(`${ADMIN_URL}$`));
    await expect(
      page.getByRole('heading', { name: 'This one needs a different role' }),
    ).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
  });

  test('is refused every method of the admin API', async ({ playwright, baseURL }) => {
    const api = await sessionRequest(playwright, baseURL as string, 'editor');
    await expectAdminSurfaceRefused(api, 'an editor');
    await api.dispose();
  });
});

// ===========================================================================
// admin — the panel, the guards on it, and what it cannot do
// ===========================================================================

test.describe('an admin', () => {
  test.use({ storageState: STORAGE_STATE.admin });

  test('sees every identity, with admin, registration and last-seen', async ({
    playwright,
    baseURL,
    page,
  }) => {
    const api = await sessionRequest(playwright, baseURL as string, 'admin');
    const listing = await api.get(ADMIN_USERS_URL);
    expect(listing.status()).toBe(200);
    const { users } = (await listing.json()) as UserListing;

    const bySub = new Map(users.map((user) => [user.sub, user]));
    // THE FOUR ROLE IDENTITIES AND THE PERSONAS auth.setup.ts also seeds (e2e/auth.ts
    // E2E_MODULE_PERSONAS): the panel lists everyone.
    const personaSubs = Object.values(E2E_MODULE_PERSONAS).map((p) => p.sub);
    expect([...bySub.keys()].sort()).toEqual([...Object.values(E2E_SUBS), ...personaSubs].sort());

    for (const [role, sub] of Object.entries(E2E_SUBS) as [Role, string][]) {
      const user = bySub.get(sub);
      // Admin is the one thing the role column still says; the rest is pages,
      // which e2e/auth.setup.ts already asserted row by row.
      expect(user?.admin, `${sub} admin`).toBe(role === 'admin');
      // THE THREE COLUMNS THE PANEL EXISTS TO SHOW. `created_at` is when they
      // first signed in and `last_seen_at` is when they last passed a session
      // check -- db/roles.ts keeps them apart on purpose, because bumping
      // `updated_at` on every sign-in would make a visit look like an
      // authorisation change. A null `lastSeenAt` here would mean
      // `ensureAppUser`'s conflict path had stopped stamping it.
      expect(user?.createdAt, `${sub} registration date`).toBeTruthy();
      expect(user?.lastSeenAt, `${sub} last-seen`).toBeTruthy();
    }
    await api.dispose();

    // AND THE PAGE, not only the endpoint. The panel is the surface an
    // administrator uses, and it renders the set of people with access plus
    // their email addresses -- so "the API answers" is not the claim worth
    // making on its own.
    await page.goto(ADMIN_URL);
    for (const sub of Object.values(E2E_SUBS)) {
      await expect(page.getByText(sub, { exact: false }).first()).toBeVisible();
    }
  });

  test('cannot demote, revoke or delete themselves while they are the only one', async ({
    playwright,
    baseURL,
  }) => {
    // 409 AND NOT 403, ON ALL THREE. The caller HAS the permission; the state of
    // the world is what refuses -- server/auth/admin-api.ts draws that
    // distinction deliberately, the same way db/api.ts distinguishes a stale
    // `If-Match` from no session. A 403 here would tell an administrator they
    // are not an administrator.
    const api = await sessionRequest(playwright, baseURL as string, 'admin');
    const me = E2E_SUBS.admin;

    const attempts: [string, Promise<Awaited<ReturnType<APIRequestContext['get']>>>][] = [
      [
        'demote',
        api.patch(ADMIN_USERS_URL, {
          headers: JSON_HEADERS,
          data: JSON.stringify({ sub: me, admin: false }),
        }),
      ],
      [
        'revoke',
        api.patch(ADMIN_USERS_URL, {
          headers: JSON_HEADERS,
          data: JSON.stringify({ sub: me, revoked: true }),
        }),
      ],
      [
        'delete',
        api.delete(ADMIN_USERS_URL, { headers: JSON_HEADERS, data: JSON.stringify({ sub: me }) }),
      ],
    ];

    for (const [what, pending] of attempts) {
      const res = await pending;
      expect(res.status(), `${what} the last admin`).toBe(409);
      // The sentence IS safe to say out loud here, unlike every other refusal in
      // this app: the caller is already an authenticated administrator, so
      // "you are the last one" tells them nothing the panel does not.
      expect((await res.json()) as { error: string }).toHaveProperty(
        'error',
        expect.stringContaining('no administrator'),
      );
    }

    // AND NOTHING HAPPENED. Three refusals that had each performed half their
    // change would look identical from the status codes.
    const still = await api.get(ADMIN_USERS_URL);
    const { users } = (await still.json()) as UserListing;
    const self = users.find((user) => user.sub === me);
    expect(self?.role).toBe('admin');
    expect(self?.revokedAt).toBeNull();
    await api.dispose();
  });

  test('is told a delete cannot happen, rather than half-doing one', async ({
    playwright,
    baseURL,
  }) => {
    // 503 IN THIS ENVIRONMENT, and it is the honest answer rather than a
    // limitation of the fixture. `deleteAuth0User` needs a Management API
    // client, and playwright.config.ts sets neither
    // `AUTH0_MANAGEMENT_CLIENT_ID` nor `AUTH0_MANAGEMENT_CLIENT_SECRET` --
    // deliberately, because the real deployment has no such grant either
    // (server/auth/management.ts's header records the 403 `access_denied` that
    // was measured). So this is the behaviour production has today.
    //
    // WHAT IT PROVES IS THE ORDER. Auth0 first, then us, all-or-nothing: if the
    // local row were deleted anyway, the target's next sign-in would recreate it
    // as `pending` and the panel would show them as a new sign-up -- a demotion
    // wearing the word "delete". The row still being here afterwards is the
    // assertion that says the order held.
    const api = await sessionRequest(playwright, baseURL as string, 'admin');
    const res = await api.delete(ADMIN_USERS_URL, {
      headers: JSON_HEADERS,
      data: JSON.stringify({ sub: E2E_SUBS.pending }),
    });

    expect(res.status()).toBe(503);
    const body = (await res.json()) as { error: string; reference?: string };
    expect(body.error).toContain('Nothing was deleted');
    // It names the alternative that DOES work, because an administrator who is
    // told only "no" will try again.
    expect(body.error).toContain('Revoke');
    // And nothing about the tenant: which variable is unset and which grant is
    // missing go to the server log against this reference.
    expect(body.error).not.toContain('AUTH0');

    const listing = await api.get(ADMIN_USERS_URL);
    const { users } = (await listing.json()) as UserListing;
    expect(users.map((user) => user.sub)).toContain(E2E_SUBS.pending);
    await api.dispose();
  });
});

// ===========================================================================
// REVOCATION BITES MID-SESSION
// ===========================================================================

test.describe('revoking a live editor', () => {
  test.use({ storageState: STORAGE_STATE.editor });

  test('takes effect on their very next request, and on their next navigation', async ({
    page,
    playwright,
    baseURL,
    consoleErrors,
  }) => {
    // THE PROPERTY: nothing caches a role. db/roles.ts's header says a role is
    // read on every gated request precisely so a revocation lands on the next
    // CLICK rather than the next login -- the obvious wrong implementation
    // decides at session issue and leaves a revoked colleague reading client
    // data for the week a session lasts.
    //
    // THE SAME COOKIE THROUGHOUT, AND NO RE-LOGIN. Both halves below use the
    // session that was already live when the revocation happened; a fresh
    // sign-in would prove only that a revoked account cannot start a session,
    // which is a much weaker and much easier claim.
    const origin = baseURL as string;
    const editor = await sessionRequest(playwright, origin, 'editor');
    const admin = await sessionRequest(playwright, origin, 'admin');

    // Chromium logs a failed request as a console error, and provoking one is
    // the entire point of this test. Declared rather than the rule being
    // softened for everything else -- e2e/fixtures.ts's `allow` exists for the
    // conflict spec and this is the second caller.
    consoleErrors.allow(/403|Forbidden|Failed to load resource/);

    try {
      // ------------------------------------------------------------------
      // Alive: the API answers and the browser navigates between two views.
      // ------------------------------------------------------------------
      expect((await editor.get(STATE_URL)).status()).toBe(200);

      await gotoRoute(page, 'cockpit');
      await page.getByRole('navigation').getByRole('link', { name: NAV_LABEL.demand }).click();
      await expect(landmark(page, 'demand')).toBeVisible();
      // Back to the Team page, so the client-side hop after the revocation is the
      // same hop that just worked -- one variable between the two.
      await page.getByRole('navigation').getByRole('link', { name: NAV_LABEL.cockpit }).click();
      await expect(landmark(page, 'cockpit')).toBeVisible();

      // ------------------------------------------------------------------
      // Revoked, by the admin, through the panel's own API.
      // ------------------------------------------------------------------
      const revoked = await admin.patch(ADMIN_USERS_URL, {
        headers: JSON_HEADERS,
        data: JSON.stringify({ sub: E2E_SUBS.editor, revoked: true }),
      });
      expect(revoked.status()).toBe(200);

      // ------------------------------------------------------------------
      // THE VERY NEXT REQUEST, on the same context, with the same cookie.
      // ------------------------------------------------------------------
      const next = await editor.get(STATE_URL);
      expect(next.status(), 'the next request after a revocation').toBe(403);
      expect(await next.text()).not.toContain('projects');

      // ------------------------------------------------------------------
      // AND A CLIENT-SIDE NAVIGATION, WITH NO RELOAD. This half is what proves
      // the per-page `<GuardedPage>` is load-bearing.
      //
      // app/guarded-page.tsx's header states plainly what could not be verified:
      // whether Next re-executes a shared layout for a navigation between two
      // of its own children is a framework scheduling detail. If it does not,
      // then app/(cockpit)/layout.tsx's check ran on the first document and
      // four of every five navigations would produce a payload -- inside a
      // provider tree carrying the client dataset -- that no check ever saw.
      // Clicking a nav link is exactly that navigation, and the assertion holds
      // whichever way the framework behaves. It fails if `<GuardedPage>` is removed
      // from the pages.
      // ------------------------------------------------------------------
      await page.getByRole('navigation').getByRole('link', { name: NAV_LABEL.demand }).click();

      await expect(landmark(page, 'demand')).toHaveCount(0);
      await expect(page).toHaveURL(new RegExp(`${NO_ACCESS_PATH}$`));
      await expect(
        page.getByRole('heading', { name: 'Your access to this deployment was revoked' }),
      ).toBeVisible();
      // Signing out and back in would not change it -- the page says so, and
      // `ensureAppUser`'s conflict path not touching `revoked_at` is why that
      // sentence is true.
      await expect(page.getByRole('navigation')).toHaveCount(0);
    } finally {
      // PUT BACK, WHATEVER HAPPENED. Every test after this one runs as the
      // editor -- including `pristineStore`'s reset -- so a revocation left
      // behind turns one failure into a whole red file with the cause three
      // tests back.
      const restored = await admin.patch(ADMIN_USERS_URL, {
        headers: JSON_HEADERS,
        data: JSON.stringify({ sub: E2E_SUBS.editor, revoked: false }),
      });
      expect(restored.status(), 'restoring the editor after the revocation test').toBe(200);
      await editor.dispose();
      await admin.dispose();
    }
  });
});
