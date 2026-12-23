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
// it -- and a policy that broke the app would fail all eighteen rather than
// silently degrade. That covers the DEVELOPMENT policy only, because this suite
// runs `next dev`; the production one differs by three directives
// (`server/auth/gate.ts` names them) and is verified by hand.
//
// AUTH. Every spec here runs signed in: `page` from `storageState` and `request`
// from the fixture below. e2e/gate.spec.ts is the counter-project that runs with
// no cookie at all, and it is what stops the rest from passing identically with
// the gate switched off.
//
// SIGNED IN AS AN EDITOR, SINCE PHASE 6, and the identity is now a choice rather
// than the only one there is. e2e/auth.ts mints four sessions -- pending,
// viewer, editor, admin -- and e2e/auth.setup.ts seeds their roles through the
// admin API. The specs that import this module all read or write cockpit data,
// so they take `editor`; e2e/authz.spec.ts is where the other three are used,
// and it builds its own request contexts for them rather than going through
// this fixture.
//
// AND THE OTHER TARGET. `playwright.preview.config.ts` points a `@preview`-tagged
// SUBSET of this suite at the deployed preview, whose store is one Neon database
// holding 23 real client projects and 15 real people. Everything above describes
// the disposable local store and none of it is true there: nothing may be reset,
// nothing may be written, and no figure in it may be pinned. That target sets
// `storeIsDisposable: false` (e2e/options.ts), which switches `pristineStore`
// off and `readOnlyStore` on -- prevention in the browser, detection over the
// API. e2e/tags.ts is the rule about which tests are eligible at all; these two
// fixtures are what a running test is CAPABLE of, which is the half that does
// not depend on someone having remembered the rule.
//
// THAT HALF COVERS THE SPECS THAT IMPORT THIS MODULE, WHICH IS NOT ALL OF THEM.
// e2e/gate.spec.ts imports `test` straight from `@playwright/test` -- the top of
// this file says so about the store reset, and it is equally true of
// `readOnlyStore` -- so ten of the nineteen tests the remote run selects have
// neither fixture. e2e/tags.ts carries the argument for why that is safe rather
// than an oversight. Believing otherwise is the specific mistake this note
// exists to stop, because the sentence above reads as though it were universal.

import {
  expect,
  type APIRequestContext,
  type APIResponse,
  type Locator,
  type Page,
  type Response,
} from '@playwright/test';
import {
  DEFAULT_SPEC_ROLE,
  MODULE_PERSONAS,
  personaSessionRequest,
  sessionRequest,
  storedSessionCookie,
  type ModulePersona,
} from './auth';
import type { Role } from '../db/roles.ts';
import { test as base } from './options';
import {
  routeUrl,
  STATE_URL,
  TIMELINES_API,
  WORKSPACE_OF,
  type RouteName,
  type WorkspaceName,
} from './routes';
import type { AppState } from '../src/domain/types';
import type {
  TlBoardOp,
  TlBoardPayload,
  TlOpResult,
  TlWorkspacePayload,
} from '../src/domain/timelines';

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
  /** Nothing to use — its whole job is to make a write impossible, then prove none happened. */
  readOnlyStore: void;
}

/**
 * The store's current revision, without keeping any of the snapshot.
 *
 * `readState` parses the body and hands it back; this deliberately does not. The
 * caller is `readOnlyStore`, which runs against a store of real client data and
 * wants one integer out of it — holding the other ~660 rows in a variable would
 * only create somewhere for them to be printed from.
 */
async function storeRevision(request: APIRequestContext): Promise<number> {
  const res = await request.get(STATE_URL);
  expect(res.status(), 'the store the read-only guard is watching').toBe(200);
  return Number(res.headers()[REVISION_HEADER]);
}

export const test = base.extend<Fixtures>({
  /**
   * The API client, signed in AS AN EDITOR.
   *
   * OVERRIDES Playwright's built-in `request` fixture rather than relying on
   * `storageState`, and `storedSessionCookie` in e2e/auth.ts carries the reason
   * in full: the stored cookie is `Secure` (the `__Host-` prefix requires it,
   * and server/auth/auth0.ts forces it rather than sniffing the protocol), this
   * server is plain http on loopback, and `APIRequestContext` -- unlike
   * Chromium -- enforces `Secure` with no loopback exception. It holds the
   * cookie and sends nothing, so every spec that touches /api/state through
   * `request` got a 401.
   *
   * `DEFAULT_SPEC_ROLE` IS PASSED EXPLICITLY even though it is the parameter's
   * default, because which identity this fixture carries is now a decision
   * rather than the only option: `editor` is the weakest role that can perform
   * `pristineStore`'s reset, and e2e/auth.ts says why the suite does not simply
   * run as `admin`. A spec that needs another identity builds its own context --
   * e2e/authz.spec.ts does, four times.
   *
   * `page` is untouched: the browser sends the cookie itself, from the
   * `storageState` its project or its `test.use` names, exactly as a user's
   * browser does.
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
  //
  // `extraHTTPHeaders` IS SPREAD IN, and it is not decoration: without the spread
  // this fixture would drop the `x-vercel-protection-bypass` header the preview
  // config sets, and every /api/state call from it would get Vercel's 302 to
  // vercel.com/sso-api instead of the app.
  //
  // THE REASON IS NOT "A FRESH CONTEXT INHERITS NOTHING", which is what this
  // comment used to say and is the opposite of what happens. Playwright
  // instruments `request.newContext` (`runBeforeCreateRequestContext` in
  // playwright/lib/index.js) and copies every `use` option into the call's
  // options -- but PER KEY, and only `if (!(key in options))`. So an option this
  // fixture does not mention arrives on its own, and the one it DOES mention is
  // suppressed entirely. Naming `extraHTTPHeaders` here to add the cookie is
  // exactly what would lose the bypass header, and spreading the inherited value
  // back in is the fix. The same rule is why `baseURL` above is harmless to pass
  // and why the plain `request` in e2e/gate.spec.ts gets the bypass header
  // without mentioning it.
  //
  // Reading the option rather than the environment keeps the config the only
  // place the target is described.
  request: [
    async ({ playwright, baseURL, extraHTTPHeaders }, use) => {
      const context = await playwright.request.newContext({
        baseURL,
        extraHTTPHeaders: {
          ...extraHTTPHeaders,
          cookie: storedSessionCookie(DEFAULT_SPEC_ROLE),
        },
      });
      await use(context);
      await context.dispose();
    },
    { scope: 'test' },
  ],

  pristineStore: [
    async ({ request, storeIsDisposable }, use) => {
      // Against the deployment there is no pristine snapshot to put back and no
      // right to try: the reset's first act is a PUT of ~660 rows. `readOnlyStore`
      // takes over below.
      if (!storeIsDisposable) {
        await use();
        return;
      }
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

  /**
   * The other half of `pristineStore`: what runs when the store is NOT ours.
   *
   * TWO MECHANISMS, because they cover different holes and neither covers both.
   *
   * PREVENTION, in the browser. Every non-GET the page sends to `/api/**` is
   * ABORTED before it leaves, and recorded. This is the path a write would
   * actually take: persistence.ts autosaves whenever the Zustand store changes,
   * on a 500ms debounce, so a `@preview` test does not have to type into a cell
   * to write -- anything that perturbs the store on the way to a landmark is
   * enough, and against 23 real projects that is a corrupted dataset from a test
   * whose author believed it only navigated. Aborting is also how such a test
   * gets FOUND: the recorded list is asserted empty below, by name and method,
   * rather than left as a console error nobody reads.
   *
   * DETECTION, over the API. The revision before and after must match. This
   * catches what the route cannot see -- Playwright's `request` context is not
   * the page and is not intercepted by `page.route`, and neither is a second
   * browser context a spec opens for itself (e2e/estimate-edit.spec.ts opens
   * one). It is a backstop, not the main defence: by the time it fails the write
   * has happened. It is here because the alternative is trusting that nobody
   * ever adds a `@preview` test that writes through `request`, and this project
   * does not enforce anything by trust.
   *
   * THE REVISION CAN ALSO MOVE FOR AN INNOCENT REASON -- a real person editing
   * the live cockpit while CI happens to be running. The message says so, because
   * "the store moved" is worth a look either way and a failure that misdescribes
   * itself gets dismissed.
   *
   * Locally this fixture does nothing at all. `storeIsDisposable` is true, the
   * disposable store is meant to be written to, and two extra /api/state round
   * trips per test would be pure cost.
   */
  readOnlyStore: [
    async ({ page, request, storeIsDisposable }, use) => {
      if (storeIsDisposable) {
        await use();
        return;
      }

      const blocked: string[] = [];
      await page.route('**/api/**', async (route) => {
        const method = route.request().method();
        if (method === 'GET' || method === 'HEAD') {
          await route.continue();
          return;
        }
        // The pathname only. The bypass secret travels as a header rather than a
        // query parameter (e2e/preview.ts says why), so a full URL would carry
        // nothing secret -- but a failure message that is publishable by
        // construction is worth more than one that is publishable today.
        blocked.push(`${method} ${new URL(route.request().url()).pathname}`);
        await route.abort('accessdenied');
      });

      const before = await storeRevision(request);
      await use();
      const after = await storeRevision(request);

      expect(blocked, 'a @preview test tried to write to the deployment').toEqual([]);
      expect(
        after,
        'the store moved during a read-only run — either a @preview test wrote to it, ' +
          'or somebody was using the live cockpit while this ran',
      ).toBe(before);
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
  // THE TEAM PAGE'S TABLIST, NOT A VIEW'S TABLE. `/` is one page with two views
  // now (the old Cockpit and Team Capacity), and the tablist named "Team view" is
  // on both, a fixed string of the product's own, and rendered with the
  // instrument rather than above it. The heatmap's table is the gap view's and
  // would not exist on the roster. The hero's <h1> is a computed claim, so it
  // is no landmark (the Cockpit's own hero said the same).
  cockpit: { role: 'tablist', name: 'Team view' },
  // THE ROSTER VIEW: the Add form, which is still the landmark every capacity
  // assertion waits on and which stays mounted in every state of that view
  // (src/features/team/roster/index.tsx). The tablist is present on this view too, so
  // it could not tell the two views apart.
  roster: { role: 'form', name: 'Add resource' },
  demand: { role: 'heading', name: 'Quotations' },
  // NOT A HEADING AT ALL, and that is the third instance on this branch of
  // the same finding. This view's <h1> is a computed claim now, so "Roadmap"
  // survives only as the NAV LINK's label and no heading by that name exists.
  // docs/history/2026-10-stripi-redesign.md records what missing that costs: the `data` landmark went on
  // asking for a heading the rebuild had deleted and EVERY route in
  // e2e/contrast.spec.ts was blocked behind the sixth navigation, reporting
  // nothing rather than reporting a gap.
  //
  // THERE IS NO STABLE HEADING LEFT TO USE, which is the part worth writing
  // down rather than solving twice. Both <h2>s are computed sentences, and the
  // field's own `role="group"` carries its month range in its accessible name
  // — "Project horizons, Jul 26 to Sep 26" — so it differs between the seed
  // and the deployment, and `landmark()` matches exactly. The row-grouping
  // switch is the one thing on this page that is a fixed string, unique in the
  // app (no other group is named "Row grouping"), and present whenever the
  // instrument is. It is also the right thing to wait for: it renders beside
  // the field, not above it.
  roadmap: { role: 'group', name: 'Row grouping' },
  // The <h1>, NOT the by-quarter strip: "Contracted vs pipeline, by quarter" is
  // the only accessible name duplicated anywhere in the app (ContractSummary and
  // PipelineBreakdown both use it), and the second one appears as soon as a spec
  // opens the hero's detail panel. That would break every contract test in strict
  // mode, for a reason with nothing to do with the app.
  // The <h1> is a computed claim now, as on the Cockpit, so the landmark is a
  // section head instead of the page title.
  // THE SOURCES REGION, the one fixed string on the page in every state. The
  // <h1> is a computed claim and the view tablist is absent until something
  // is imported, which on PGlite is never: the empty state's two drop zones
  // and the live hero's import line are both a region named "Plan sources".
  plans: { role: 'region', name: 'Plan sources' },
  contract: { role: 'heading', name: 'Work orders' },
  // A PANEL HEAD, NOT THE PAGE TITLE, for the same reason Contract's is one:
  // this view's <h1> is a computed claim now, so "Data & Settings" survives
  // only as the NAV LINK's label and there is no heading by that name. The
  // landmark went on asking for one and every route in e2e/contrast.spec.ts
  // was blocked behind the sixth navigation — the sweep could not reach `data`
  // and so reported nothing rather than reporting a gap, which is the failure
  // mode that whole file's header is about.
  //
  // `Work Order registry` is dataModel.ts's PANELS[3].title, rendered as the
  // <h3> in Panel.tsx, and it is the one panel name that is not also a figure
  // label in this page's own hero.
  data: { role: 'heading', name: 'Work Order registry' },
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
 * Make the top bar show a workspace's links, through the switcher after the
 * wordmark, if it is not showing them already. Choosing a workspace navigates
 * (to the page last used there), so this waits for the bar to name it.
 */
export async function showWorkspace(page: Page, workspace: WorkspaceName): Promise<void> {
  const nav = page.getByRole('navigation', { name: workspace, exact: true });
  if (await nav.isVisible()) return;
  await page.getByRole('button', { name: /^Workspace: / }).click();
  await page.getByRole('menuitemcheckbox', { name: workspace, exact: true }).click();
  await expect(nav).toBeVisible();
}

/** Click a view's link in the top bar, switching workspace first when needed. */
export async function clickNavTo(page: Page, route: RouteName, label: string): Promise<void> {
  await showWorkspace(page, WORKSPACE_OF[route]);
  await page.getByRole('navigation').getByRole('link', { name: label, exact: true }).click();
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

// ---------------------------------------------------------------------------
// TIMELINES HELPERS
// ---------------------------------------------------------------------------
//
// Everything below seeds the Timelines module THROUGH ITS OWN HTTP API, with a
// persona's session, and nothing else. There is no test-only seeding route and
// no SQL connection from here: the disposable server owns its in-memory
// database (e2e/auth.setup.ts argues the same for roles), so the only honest
// way to put a board in it is the way a writer would.
//
// EVERY HELPER TAKES THE `APIRequestContext` AS A PARAMETER rather than reading
// the `request` fixture. That fixture is the DEFAULT SPEC ROLE (editor), who has
// no Timelines grant at all, so a helper that quietly used it would 403 -- and a
// helper that picked its own persona would hide which identity a spec is acting
// as. The caller passes `timelinesApi(playwright, baseURL, 'admin')` and the
// identity is on the page.

/** A request context carrying a seeded role's, or a Timelines persona's, session. */
export function timelinesApi(
  playwright: Parameters<typeof sessionRequest>[0],
  baseURL: string,
  who: Role | ModulePersona,
): Promise<APIRequestContext> {
  return isPersona(who)
    ? personaSessionRequest(playwright, baseURL, who)
    : sessionRequest(playwright, baseURL, who);
}

function isPersona(who: Role | ModulePersona): who is ModulePersona {
  return (MODULE_PERSONAS as readonly string[]).includes(who);
}

let idCounter = 0;

/** A fresh 8-40 character `[A-Za-z0-9_-]` id (db/timelinesWire.ts `ID_RE`). */
export function tlId(prefix: string): string {
  idCounter += 1;
  const stamp = Date.now().toString(36);
  return `${prefix}-${stamp}${idCounter.toString(36)}`.slice(0, 40).padEnd(8, '0');
}

const JSON_BODY = { 'Content-Type': 'application/json' } as const;

/** Create a board and return its id. Asserts the 201. */
export async function createTlBoard(api: APIRequestContext, name: string): Promise<string> {
  const res = await api.post(TIMELINES_API.boards, {
    headers: JSON_BODY,
    data: JSON.stringify({ opId: tlId('mk'), name }),
  });
  expect(res.status(), `creating board "${name}"`).toBe(201);
  return ((await res.json()) as { board: { id: string } }).board.id;
}

/** Apply a batch of board ops. Asserts a 200 with nothing rejected or conflicting. */
export async function applyTlOps(
  api: APIRequestContext,
  boardId: string,
  ops: TlBoardOp[],
  baseRev = 0,
): Promise<TlOpResult> {
  const res = await api.post(TIMELINES_API.ops(boardId), {
    headers: JSON_BODY,
    data: JSON.stringify({ opId: tlId('ops'), baseRev, ops }),
  });
  const text = await res.text();
  expect(res.status(), `board ops: ${text}`).toBe(200);
  const result = JSON.parse(text) as TlOpResult;
  expect(result.rejected, 'ops the server rejected').toEqual([]);
  expect(result.conflicts, 'ops the server found in conflict').toEqual([]);
  return result;
}

export async function readTlBoard(
  api: APIRequestContext,
  boardId: string,
): Promise<TlBoardPayload> {
  const res = await api.get(TIMELINES_API.board(boardId));
  expect(res.status()).toBe(200);
  return (await res.json()) as TlBoardPayload;
}

/**
 * The id of the workspace person called `name`, making them if they do not exist.
 *
 * FIND-OR-CREATE BECAUSE PEOPLE ARE WORKSPACE-WIDE AND UNIQUE BY NAME. Every seeded
 * board wants "Person A" and "Person B", the store is shared by the whole run, and a
 * second plain create is rejected (inside a 200 answer, which is why the result is
 * checked and not only the status).
 */
export async function createTlPerson(api: APIRequestContext, name: string): Promise<string> {
  const ws = await api.get(TIMELINES_API.workspace);
  expect(ws.status()).toBe(200);
  const { wrev, people } = (await ws.json()) as TlWorkspacePayload;
  const existing = people.find((person) => person.name === name);
  if (existing) return existing.id;
  const personId = tlId('p');
  const res = await api.post(TIMELINES_API.workspaceOps, {
    headers: JSON_BODY,
    data: JSON.stringify({
      opId: tlId('wops'),
      baseRev: wrev,
      ops: [{ kind: 'person.create', person: { id: personId, name } }],
    }),
  });
  const text = await res.text();
  expect(res.status(), `creating person "${name}": ${text}`).toBe(200);
  expect((JSON.parse(text) as TlOpResult).rejected, `creating person "${name}"`).toEqual([]);
  return personId;
}

/** `YYYY-MM-DD` of the working day `offset` days from today (UTC), weekends skipped. */
export function workday(offset: number): string {
  const d = new Date();
  d.setUTCHours(12, 0, 0, 0);
  let left = Math.abs(offset);
  const step = offset < 0 ? -1 : 1;
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + step);
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + step);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) left -= 1;
  }
  return d.toISOString().slice(0, 10);
}

/** The next Saturday on or after today, as `YYYY-MM-DD`. */
export function nextSaturday(): string {
  const d = new Date();
  d.setUTCHours(12, 0, 0, 0);
  while (d.getUTCDay() !== 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export interface SeededBoard {
  readonly id: string;
  readonly name: string;
  /** Row ids by short key; the names are in `ROW_NAMES`. */
  readonly rows: Readonly<Record<string, string>>;
  readonly personA: string;
  readonly personB: string;
}

/** The visible names of the seeded rows, so a spec asserts on text it did not retype. */
export const SEEDED_ROW_NAMES = {
  gDisc: 'Discovery',
  gBuild: 'Delivery',
  kickoff: 'Kickoff workshop',
  reqs: 'Requirements',
  notes: 'Interview notes',
  audit: 'Data audit',
  pipeline: 'Build pipeline',
  handover: 'Handover pack',
} as const;

/**
 * A board with 2 groups, 5 items, 1 subitem and 2 dependencies, ONE OF THEM
 * VIOLATED: "Handover pack" is made to start before "Build pipeline" ends, with
 * a finish-to-start link between them. The other link (Requirements ->
 * Build pipeline) is met.
 */
export async function seedTlBoard(api: APIRequestContext, name: string): Promise<SeededBoard> {
  const personA = await createTlPerson(api, 'Person A');
  const personB = await createTlPerson(api, 'Person B');
  const boardId = await createTlBoard(api, name);
  const n = SEEDED_ROW_NAMES;
  const ids = {
    gDisc: tlId('g'),
    gBuild: tlId('g'),
    kickoff: tlId('r'),
    reqs: tlId('r'),
    notes: tlId('r'),
    audit: tlId('r'),
    pipeline: tlId('r'),
    handover: tlId('r'),
  };
  const row = (
    key: keyof typeof ids,
    parent: keyof typeof ids | null,
    level: 1 | 2 | 3,
    position: number,
    fields: Record<string, unknown> = {},
  ): TlBoardOp => ({
    kind: 'row.create',
    row: {
      id: ids[key],
      parentId: parent === null ? null : ids[parent],
      level,
      position,
      name: n[key],
      ...fields,
    },
  });
  await applyTlOps(api, boardId, [
    row('gDisc', null, 1, 1000, { color: 'tl-group-1' }),
    row('gBuild', null, 1, 2000, { color: 'tl-group-3' }),
    row('kickoff', 'gDisc', 2, 1000, {
      ownerId: personA,
      status: 'done',
      pct: 100,
      start: workday(-12),
      end: workday(-10),
    }),
    row('reqs', 'gDisc', 2, 2000, {
      ownerId: personB,
      status: 'in-progress',
      pct: 40,
      start: workday(-9),
      end: workday(3),
    }),
    row('notes', 'reqs', 3, 1000, {
      ownerId: personB,
      status: 'in-progress',
      pct: 20,
      start: workday(-8),
      end: workday(-2),
    }),
    row('audit', 'gDisc', 2, 3000, {
      ownerId: personA,
      status: 'not-started',
      start: workday(1),
      end: workday(6),
    }),
    row('pipeline', 'gBuild', 2, 1000, {
      ownerId: personA,
      status: 'not-started',
      start: workday(4),
      end: workday(15),
    }),
    row('handover', 'gBuild', 2, 2000, {
      ownerId: personB,
      status: 'not-started',
      start: workday(8),
      end: workday(12),
    }),
    {
      kind: 'dep.create',
      dep: {
        id: tlId('d'),
        predId: ids.reqs,
        succId: ids.pipeline,
        type: 'FS',
        lagDays: 0,
        strictness: null,
      },
    },
    {
      kind: 'dep.create',
      dep: {
        id: tlId('d'),
        predId: ids.pipeline,
        succId: ids.handover,
        type: 'FS',
        lagDays: 0,
        strictness: null,
      },
    },
  ]);
  return { id: boardId, name, rows: ids, personA, personB };
}
