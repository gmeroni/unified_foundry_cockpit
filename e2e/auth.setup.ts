// Mint four sessions, seed four roles, and prove the whole chain works before
// any spec depends on it.
//
// A SETUP PROJECT, which is Playwright's own shape for this: playwright.config.ts
// declares it with `testMatch`, and every other project `dependencies` on it and
// reads a jar it wrote. It replaces a file that signed in once through a
// password form; there is no form now, so the shape of the work changed
// completely even though the position in the run did not.
//
// ---------------------------------------------------------------------------
// FOUR IDENTITIES, AND HOW THEY GET THEIR ROLES
// ---------------------------------------------------------------------------
//
// The store is an in-memory PGlite database seeded from db/seed.sql, and
// `app_user` IS DELIBERATELY NOT IN THAT FILE -- db/roles.ts's header explains
// why (it sits outside `CLEAR_ORDER` so the autosave cannot drop every
// permission every few seconds). So there is no seeded role table to lean on and
// no SQL connection from here to write one: the disposable server owns its
// database in its own process.
//
// The route taken, and it is the app's own:
//
//   1. `COCKPIT_BOOTSTRAP_SUB` in playwright.config.ts's `webServer.env` names
//      the admin identity. `ensureAppUser` in db/roles.ts checks it IN THE
//      `VALUES` LIST ONLY, so it promotes exactly one row and only at creation.
//   2. Each identity makes ONE gated request. `currentAccess` upserts a row
//      before it decides anything, so the request both creates the row and tells
//      us the decision: the admin's is a 200, the other three are 403s as
//      `pending`.
//   3. The admin then grants pages to two of them through `/api/admin/users`,
//      one PATCH per page.
//
// STEP 3 IS THE ONE WORTH DEFENDING. Seeding roles by any other route -- a SQL
// fixture, a `?role=` parameter, an env var per user -- would need a mechanism
// that exists only for tests, which is the same category of thing as a test-mode
// bypass. Driving the panel's own API means the promotion path is exercised on
// every run as a side effect, and it means there is nothing here the application
// does not already do for a human administrator.
//
// WHY NOT `npm run role`. It writes the row directly, which is exactly the
// out-of-band mechanism the paragraph above rejects, and it would need its own
// connection to a database that lives inside another process's memory.
//
// ---------------------------------------------------------------------------
// FOUR JARS, AND WHY THE COOKIE GOES THROUGH CHROMIUM ON ITS WAY TO DISK
// ---------------------------------------------------------------------------
//
// `seededSessionCookie` returns a cookie VALUE. Writing the jar by hand from it
// is four lines and would work; it is done through a real browser context
// instead so that Chromium's own cookie rules are the thing that produced the
// file. The `__Host-` prefix makes that a real check rather than ceremony: the
// browser refuses to store such a cookie unless it is `Secure`, has `Path=/`
// and is host-only, and the server is plain http on 127.0.0.1. Loopback is a
// potentially trustworthy origin, so it IS stored -- and if that ever stops
// being true in Chromium, THIS file fails by name instead of every spec failing
// at its landmark.
//
// IT ALREADY CAUGHT SOMETHING. The first spelling of the injection was refused
// outright, and the reason turned out to be that CDP silently drops `Secure`
// for an `http:` url; `writeJar`'s docblock has the measurement and the two
// spellings that work. A hand-written jar would have skipped that check
// entirely and produced a file whose cookie was not the one production sets.
//
// ---------------------------------------------------------------------------
// AND IT ASSERTS THE CHAIN, RATHER THAN ASSUMING IT
// ---------------------------------------------------------------------------
//
// A mint that produced an undecryptable cookie, a bootstrap variable that did
// not reach the server, a promotion that silently 404'd: each of those would
// otherwise surface as an unexplained 403 in eighteen downstream specs. So this
// file ends with a 200 for the admin over the API, a listing that names every seeded
// identity with the pages it is supposed to hold, and a real browser
// loading the cockpit from the admin jar.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { expect, type Browser } from '@playwright/test';
import {
  E2E_MODULE_PERSONAS,
  E2E_SUBS,
  MODULE_PERSONAS,
  PERSONA_STORAGE_STATE,
  personaSessionCookie,
  personaSessionRequest,
  ROLE_PAGES,
  SEEDED_ROLES,
  seededSessionCookie,
  sessionRequest,
  STORAGE_STATE,
  type ModulePersona,
  type PersonaPages,
} from './auth';
import { landmark } from './fixtures';
import { test as setup } from './options';
import { ADMIN_USERS_URL, STATE_URL } from './routes';
import { SESSION_COOKIE } from '../server/auth/auth0.ts';
import type { AppUser, Role } from '../db/roles.ts';
import type { PageGrants } from '../src/domain/pages.ts';

/** What `GET /api/admin/users` answers with. Narrow: only the fields asserted below. */
interface UserListing {
  readonly users: readonly (AppUser & { admin: boolean; pages: PageGrants })[];
}

/**
 * Write one role's jar, through a browser context so Chromium's cookie rules
 * apply.
 *
 * ---------------------------------------------------------------------------
 * `domain` + `path`, AND NOT `url`, AND THE REASON WAS MEASURED
 * ---------------------------------------------------------------------------
 *
 * The obvious spelling is `{ name, value, url: 'http://127.0.0.1:5273', secure:
 * true }`, and it fails: `browserContext.addCookies: Protocol error
 * (Storage.setCookies): Invalid cookie fields`. It fails for all three of
 * `secure`/`httpOnly`/`sameSite` present, `secure` alone, and none of them, so
 * the attributes are not the problem.
 *
 * WHAT IS ACTUALLY HAPPENING, found by adding a cookie with an ORDINARY name
 * alongside: with an `http:` url, CDP accepts the cookie and stores it with
 * `secure: false` -- it SILENTLY DROPS the flag rather than refusing it. The
 * `__Host-` prefix then fails Chromium's own prefix validation, which requires
 * `Secure`, and the whole call errors with a message that names none of this.
 *
 * `domain` + `path` goes down a different branch and keeps the flag: the cookie
 * lands as `{domain: "127.0.0.1", path: "/", secure: true, httpOnly: true}`,
 * host-only (a DOMAIN cookie would be `.127.0.0.1`, which is what the `__Host-`
 * prefix actually forbids), and a page in that context gets 200 from
 * `/api/state` over plain http -- which is the loopback-is-trustworthy rule
 * doing its job on the send side.
 *
 * `url: 'https://127.0.0.1:5273'` also works, for the same reason, and is not
 * used: writing a scheme the server does not speak to satisfy a validator is
 * the kind of thing that survives until somebody enables scheme-bound cookies.
 *
 * WHAT THIS DOES NOT PROVE, said plainly because the shape invites the
 * assumption: that a browser would accept the app's OWN `Set-Cookie`. Nothing
 * local can -- that header is written by the SDK at `/auth/callback`, which
 * needs a tenant. This is a jar entry with the same fields
 * `server/auth/auth0.ts` configures, and e2e/real-auth.spec.ts is the only
 * thing that could check the header itself.
 *
 * COOKIES ONLY, `origins: []` WRITTEN BY HAND, kept from the file this replaces.
 * `storageState()` also captures `origins[].localStorage`, and this app autosaves
 * the whole snapshot there (`initAutosave` in src/state/persistence.ts, ~124 KB).
 * Nothing has navigated in this context so there is nothing to capture today --
 * but nothing in this suite reads `origins` either, so there is no version of
 * this worth finding out about later. It also means every spec starts with an
 * empty localStorage, which is what makes e2e/estimate-edit.spec.ts's claim that
 * a second browser learnt the new value from /api/state hold.
 */
async function writeJar(browser: Browser, origin: string, role: Role): Promise<void> {
  await writeJarFile(browser, origin, role, await seededSessionCookie(role), STORAGE_STATE[role]);
}

/** As `writeJar`, for a Timelines persona (e2e/auth.ts `E2E_MODULE_PERSONAS`). */
async function writePersonaJar(
  browser: Browser,
  origin: string,
  persona: ModulePersona,
): Promise<void> {
  await writeJarFile(
    browser,
    origin,
    persona,
    await personaSessionCookie(persona),
    PERSONA_STORAGE_STATE[persona],
  );
}

async function writeJarFile(
  browser: Browser,
  origin: string,
  role: string,
  value: string,
  path: string,
): Promise<void> {
  const context = await browser.newContext();
  await context.addCookies([
    {
      name: SESSION_COOKIE,
      value,
      domain: new URL(origin).hostname,
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    },
  ]);
  const state = await context.storageState();
  await context.close();

  const stored = state.cookies.find((cookie) => cookie.name === SESSION_COOKIE);
  expect(
    stored,
    `Chromium would not store ${SESSION_COOKIE} for ${role}. The __Host- prefix needs Secure, ` +
      `Path=/ and a host-only domain, and ${origin} has to be a trustworthy origin`,
  ).toBeDefined();
  // AND IT KEPT `Secure`, which is the half that fails silently. See the
  // docblock: CDP drops the flag on one of these branches and stores the cookie
  // anyway, so a jar written that way would be a cookie production never sets.
  expect(stored?.secure, `${SESSION_COOKIE} must stay Secure in the ${role} jar`).toBe(true);

  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({ cookies: state.cookies, origins: [] }), 'utf8');
}

setup(
  'seed four identities and store their sessions',
  async ({ browser, playwright, baseURL, storeIsDisposable }) => {
    // NEVER AGAINST A DEPLOYMENT. Everything below writes: it creates four rows in
    // `app_user` and changes two roles. Against the deployed preview that is four
    // strangers in the client's user table, so the guard is an assertion here
    // rather than a paragraph asking the next person not to.
    expect(
      storeIsDisposable,
      'the setup project seeds roles, which is a write, so it only runs against the disposable store',
    ).toBe(true);
    expect(baseURL, 'playwright.config.ts must set baseURL').toBeDefined();
    const origin = baseURL as string;

    for (const role of SEEDED_ROLES) await writeJar(browser, origin, role);

    // -----------------------------------------------------------------------
    // The rows. One gated request each; `currentAccess` upserts before deciding.
    // -----------------------------------------------------------------------

    const admin = await sessionRequest(playwright, origin, 'admin');
    const bootstrapped = await admin.get(STATE_URL);
    expect(
      bootstrapped.status(),
      `the admin's first request should have been bootstrapped to admin by COCKPIT_BOOTSTRAP_SUB ` +
        `(${E2E_SUBS.admin}); a 401 means the minted cookie did not decrypt, a 403 means the ` +
        `variable did not reach the server`,
    ).toBe(200);

    for (const role of ['viewer', 'editor', 'pending'] as const) {
      const context = await sessionRequest(playwright, origin, role);
      const created = await context.get(STATE_URL);
      // 403 AND NOT 401 IS THE ASSERTION. A 401 would mean the cookie was not
      // accepted at all, so no row was created and the PATCH below would 404 with
      // nothing pointing at the cause. A 403 means the session was read, the row
      // was upserted as `pending`, and only the role refused it -- which is
      // exactly the state the promotion needs.
      expect(created.status(), `${role}'s first request must create a pending row`).toBe(403);
      await context.dispose();
    }

    // -----------------------------------------------------------------------
    // The grants, through the panel's own API: one PATCH per page.
    // -----------------------------------------------------------------------

    async function grant(sub: string, pages: PersonaPages, who: string): Promise<void> {
      for (const [page, level] of Object.entries(pages)) {
        const patched = await admin.patch(ADMIN_USERS_URL, {
          headers: { 'Content-Type': 'application/json' },
          data: JSON.stringify({ sub, page, level }),
        });
        expect(patched.status(), `granting ${who} ${level} on ${page}`).toBe(200);
      }
    }

    for (const role of ['viewer', 'editor'] as const) {
      await grant(E2E_SUBS[role], ROLE_PAGES[role], role);
    }

    // -----------------------------------------------------------------------
    // The personas: a row each, then their pages -- through the same API.
    // -----------------------------------------------------------------------

    for (const persona of MODULE_PERSONAS) {
      const spec = E2E_MODULE_PERSONAS[persona];
      await writePersonaJar(browser, origin, persona);
      const context = await personaSessionRequest(playwright, origin, persona);
      expect((await context.get(STATE_URL)).status(), `${persona}'s first request`).toBe(403);
      await context.dispose();
      await grant(spec.sub, spec.pages, persona);
    }

    const listing = await admin.get(ADMIN_USERS_URL);
    expect(listing.status()).toBe(200);
    const { users } = (await listing.json()) as UserListing;

    // BY `sub`, NOT BY POSITION. `listAppUsers` orders by `created_at, sub` and
    // these rows are created inside the same millisecond often enough that
    // ordering by creation time is a coin toss between them. Only the levels
    // above `none` are compared, because the listing reports all eight pages.
    const held = (pages: PageGrants) =>
      Object.fromEntries(Object.entries(pages).filter(([, level]) => level !== 'none'));
    const seen = Object.fromEntries(
      users.map((user) => [user.sub, user.admin ? 'admin' : held(user.pages)]),
    );
    expect(seen, 'every seeded identity and the pages it holds').toEqual({
      [E2E_SUBS.admin]: 'admin',
      [E2E_SUBS.viewer]: ROLE_PAGES.viewer,
      [E2E_SUBS.editor]: ROLE_PAGES.editor,
      [E2E_SUBS.pending]: {},
      ...Object.fromEntries(
        MODULE_PERSONAS.map((p) => [E2E_MODULE_PERSONAS[p].sub, E2E_MODULE_PERSONAS[p].pages]),
      ),
    });
    await admin.dispose();

    // -----------------------------------------------------------------------
    // And the browser half: the jar loads, the cookie is sent, the page renders.
    // -----------------------------------------------------------------------

    // The API assertions above prove the cookie works as a HEADER. They say
    // nothing about whether the FILE can be loaded back, which is what every other
    // project depends on -- `storageState` is a path in a project's `use` block,
    // and a jar Playwright cannot restore fails at the first landmark of whichever
    // spec happens to run first.
    const page = await browser.newPage({ storageState: STORAGE_STATE.admin, baseURL: origin });
    await page.goto('/');
    await expect(landmark(page, 'cockpit')).toBeVisible();
    await page.close();
  },
);
