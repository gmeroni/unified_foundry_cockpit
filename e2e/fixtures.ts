// Shared machinery for the e2e specs: a clean store per test, a console watch,
// and the two /api/state calls a spec needs to act as a second writer.
//
// STORE RESET. Every spec runs against the same store (an in-memory Postgres
// belonging to the dev server playwright.config.ts starts, seeded from
// db/seed.sql when it boots) and two of them write to it. Rather than
// order the specs and hope, each test starts by PUTting the pristine snapshot
// back unconditionally, so the pinned figures in money.spec.ts hold no matter
// which spec ran before them. The snapshot is captured on the FIRST reset, which
// happens before any test body has had a chance to change anything -- which is
// why `workers: 1` in playwright.config.ts is load-bearing here and not just for
// speed: a second worker would capture its own `pristine` at whatever moment it
// started, from a store the first worker may already have edited.
//
// WHICH STORE. The reset's first act is a WRITE, so before it writes anything it
// checks that the thing on the other end is the committed seed. The paths are all
// arranged so it cannot be anything else; this is the check that makes that a
// fact rather than an argument, and it fails with one sentence instead of the
// alternative -- `list` reporting an assertion diff, which for money.spec.ts
// means printing every euro figure it found into a CI log.
//
// CONSOLE. `consoleErrors` fails the test on any console error or uncaught
// exception, in every spec, not only the ones that thought to check. "The route
// rendered" is a weak claim if React threw on the way.
//
// It also happens to be the CSP's only browser test. A blocked script, style or
// connection logs a console error, so the Content-Security-Policy that Phase 3
// added is exercised by every spec in this suite without any of them mentioning
// it -- and a policy that broke the app would fail all sixteen rather than
// silently degrade. That covers the DEVELOPMENT policy only, because this suite
// runs `next dev`; the production one differs by three directives
// (`server/auth/gate.ts` names them) and is verified by hand.
//
// AUTH. Every spec here runs signed in: `page` from `storageState` and `request`
// from the fixture below. e2e/gate.spec.ts is the counter-project that runs with
// no cookie at all, and it is what stops these sixteen from passing identically
// with the gate switched off.

import {
  expect,
  test as base,
  type APIRequestContext,
  type APIResponse,
  type Locator,
  type Page,
  type Response,
} from '@playwright/test';
import { storedSessionCookie } from './auth';
import { routeUrl, STATE_URL, type RouteName } from './routes';
import type { AppState } from '../src/domain/types';

export { expect } from '@playwright/test';

const REVISION_HEADER = 'x-state-revision';

/**
 * The fingerprint of db/seed.sql. `scripts/gen-seed.mjs` slugs the ids that
 * `seedState()` mints as nanoids, so these are stable across regenerations and
 * `npm run gen:check` fails if the SQL drifts from them. The live store's ids are
 * nanoids, and it holds 23 projects, so no dataset but the seed can match.
 */
const SEED_PROJECT_IDS = [
  'prj-01',
  'prj-02',
  'prj-03',
  'prj-04',
  'prj-05',
  'prj-06',
  'prj-07',
  'prj-08',
];

export interface RevisionedState {
  data: AppState;
  revision: number;
}

/** GET the snapshot and the revision it was built on. */
export async function readState(request: APIRequestContext): Promise<RevisionedState> {
  const res = await request.get(STATE_URL);
  expect(res.status()).toBe(200);
  return {
    data: (await res.json()) as AppState,
    revision: Number(res.headers()[REVISION_HEADER]),
  };
}

/**
 * PUT a snapshot as a second writer would. Pass `ifMatch` to make it conditional;
 * the response is returned unchecked so a spec can assert a 409 on purpose.
 */
export function writeState(
  request: APIRequestContext,
  data: AppState | string,
  ifMatch?: number,
): Promise<APIResponse> {
  return request.put(STATE_URL, {
    headers: {
      'Content-Type': 'application/json',
      ...(ifMatch === undefined ? {} : { 'If-Match': String(ifMatch) }),
    },
    data: typeof data === 'string' ? data : JSON.stringify(data),
  });
}

/**
 * The snapshot as it was at the start of the run, held for the worker's lifetime.
 * Text rather than a parsed object: it is only ever handed straight back.
 */
let pristine: string | null = null;

/**
 * The console watch. Strict by default: any error fails the test.
 *
 * `allow` is for the one spec that provokes an error on purpose -- a 409 is a
 * success for the conflict path, but Chromium still logs the failed request as a
 * console error. Declaring the pattern keeps that spec honest without softening
 * the rule for everything else.
 */
export interface ConsoleWatch {
  readonly seen: string[];
  allow(pattern: RegExp): void;
}

interface Fixtures {
  /** Console errors and uncaught exceptions seen during the test. Asserted empty. */
  consoleErrors: ConsoleWatch;
  /** Nothing to use — its whole job is the reset it performs before the test runs. */
  pristineStore: void;
}

export const test = base.extend<Fixtures>({
  /**
   * The API client, signed in.
   *
   * OVERRIDES Playwright's built-in `request` fixture rather than relying on
   * `storageState`, and `storedSessionCookie` in e2e/auth.ts carries the reason
   * in full: the stored cookie is `Secure` (the `__Host-` prefix requires it),
   * this server is plain http on loopback, and `APIRequestContext` -- unlike
   * Chromium -- enforces `Secure` with no loopback exception. It holds the
   * cookie and sends nothing, so every spec that touches /api/state through
   * `request` got a 401.
   *
   * `page` is untouched: the browser sends the cookie itself, from
   * `storageState` in playwright.config.ts, exactly as a user's browser does.
   *
   * `gate.spec.ts` does NOT use this module, so its `request` is the plain one
   * with an empty jar -- which is what lets it assert the 401 this fixture
   * exists to avoid.
   */
  // THE ARRAY FORM, like the two fixtures below it, and here it is also what
  // keeps the lint at zero: `react-hooks/rules-of-hooks` reads a property named
  // `request` whose value calls `use(...)` as a React hook called from a
  // non-component, and errors. Wrapping the function in a tuple means the rule
  // cannot infer a name for it. `{ scope: 'test' }` is the default and is
  // spelled out because the tuple needs a second element.
  request: [
    async ({ playwright, baseURL }, use) => {
      const context = await playwright.request.newContext({
        baseURL,
        extraHTTPHeaders: { cookie: storedSessionCookie() },
      });
      await use(context);
      await context.dispose();
    },
    { scope: 'test' },
  ],

  pristineStore: [
    async ({ request }, use) => {
      if (pristine === null) {
        // Checked rather than assumed. A 204 means the store bootstrapped empty
        // (no db/seed.sql), and anything but the seed's own project ids means the
        // suite is about to edit cells and manufacture write conflicts against
        // someone's real data. Both fail here, in one sentence, before the PUT.
        const seeded = await request.get(STATE_URL);
        expect(seeded.status(), 'the store this run pins against').toBe(200);
        const text = await seeded.text();
        const ids = (JSON.parse(text) as AppState).projects.map((project) => project.id);
        expect(ids, 'the e2e store must be the committed seed, and is not').toEqual(
          SEED_PROJECT_IDS,
        );
        pristine = text;
      }
      expect((await writeState(request, pristine)).status()).toBe(200);
      await use();
    },
    { auto: true },
  ],

  consoleErrors: [
    async ({ page }, use) => {
      const seen: string[] = [];
      const allowed: RegExp[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error') seen.push(message.text());
      });
      page.on('pageerror', (error) => seen.push(`uncaught: ${error.message}`));

      await use({
        seen,
        allow: (pattern) => allowed.push(pattern),
      });

      const unexpected = seen.filter((message) => !allowed.some((p) => p.test(message)));
      expect(unexpected, 'the browser console must stay clean').toEqual([]);
    },
    { auto: true },
  ],
});

/**
 * The one element that proves a route actually rendered.
 *
 * Roles and accessible names only. Class names are what Phase 2 reorganises, and
 * a suite that selects on them would fail for a reason that has nothing to do
 * with the app being broken.
 */
const LANDMARK: Record<RouteName, { role: Parameters<Page['getByRole']>[0]; name: string }> = {
  cockpit: { role: 'table', name: 'Supply minus demand gap, by skill and month' },
  capacity: { role: 'form', name: 'Add resource' },
  demand: { role: 'heading', name: 'Project Estimates' },
  // The <h1>, NOT the by-quarter strip: "Contracted vs pipeline, by quarter" is
  // the only accessible name duplicated anywhere in the app (ContractSummary and
  // PipelineBreakdown both use it), and the second one appears as soon as a spec
  // opens the hero's detail panel. That would break every contract test in strict
  // mode, for a reason with nothing to do with the app.
  contract: { role: 'heading', name: 'Contract & SOW' },
  data: { role: 'heading', name: 'Data & Settings' },
};

export function landmark(page: Page, route: RouteName): Locator {
  const { role, name } = LANDMARK[route];
  return page.getByRole(role, { name, exact: true });
}

/** Navigate by URL and wait until the route has painted its landmark. */
export async function gotoRoute(page: Page, route: RouteName): Promise<void> {
  await page.goto(routeUrl(route));
  await expect(landmark(page, route)).toBeVisible();
}

/**
 * A promise for the app's next write to the store. Await it AFTER the action
 * that triggers it.
 *
 * Waiting on the response rather than on a timer: the autosave debounce is 500ms
 * today and Phase 5 plans to raise it, which would silently turn any sleep into
 * a race. Two specs need this and were spelling the same predicate out twice.
 */
export function waitForStatePut(page: Page): Promise<Response> {
  return page.waitForResponse(
    (res) => res.url().endsWith(STATE_URL) && res.request().method() === 'PUT',
  );
}
