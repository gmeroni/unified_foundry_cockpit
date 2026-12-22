// Every URL this suite visits, behind one function.
//
// Routing was the one thing about these tests the Next.js migration invalidated.
// src/App.tsx mounted a HashRouter, so a view lived at `#/demand`; under
// the App Router it lives at `/demand`. Keeping URL construction here meant
// that migration edited `routeUrl` and nothing else -- no spec builds a URL of
// its own, and none of them had to be re-read to find out whether it did. It
// held: Phase 2 changed the two lines below and no spec at all.
//
// Where a test can reach a view by clicking the app's own top-nav instead, it
// does: a link the user can actually follow is a stronger claim than a string
// the test typed, and it keeps working whatever the URLs become.
//
// This also holds the /api/state path, for the same reason: no spec spells a URL.

// PHASE 6 ADDED FIVE MORE, AND THREE OF THEM ARE IMPORTED RATHER THAN WRITTEN.
// `/auth/login`, `/denied` and `/no-access` are decided by
// server/auth/auth0.ts, and two of them are in `server/auth/gate.ts`'s public
// allowlist -- so a rename there that this file hard-coded would leave the
// specs asserting a redirect to a path the app no longer serves, which reads as
// "the gate broke" rather than "a constant moved". The two admin paths are
// this app's own and are spelled out here, next to `/api/state`, for the reason
// the header gives.

import { DENIED_PATH, LOGIN_PATH, NO_ACCESS_PATH, SIGN_IN_PATH } from '../server/auth/auth0.ts';

export const ROUTE_NAMES = [
  'cockpit',
  'roster',
  'demand',
  'roadmap',
  'plans',
  'contract',
  'data',
] as const;
export type RouteName = (typeof ROUTE_NAMES)[number];

/**
 * THE KEY `cockpit` IS THE TEAM PAGE'S GAP VIEW, AND `roster` IS ITS OTHER VIEW.
 * The Cockpit and Team Capacity merged into one page at `/` with a `?view=`
 * switch, so the contrast and smoke sweeps need both views as routes or the
 * roster (437 contrast pairs, the Add form) would drop out of every sweep. The
 * `cockpit` key is kept rather than renamed `team` because e2e/auth.setup.ts
 * addresses it by that name. `/capacity` redirects to `roster`'s address.
 *
 * `roster` has no nav link of its own: it is reached through the Team link and
 * the page's tablist, so sweeps that click every nav link skip it.
 */
export const NAV_ROUTE_NAMES = ROUTE_NAMES.filter((r) => r !== 'roster');

/**
 * The top bar's workspace each view belongs to (src/components/topnav/
 * workspaces.ts). The bar shows one workspace's links at a time, so a sweep
 * that clicks its way to every view switches workspace first, and the frame
 * spec compares link positions only between pages of the same workspace.
 */
export type WorkspaceName = 'Financials' | 'Planning';
export const WORKSPACE_OF: Record<RouteName, WorkspaceName> = {
  cockpit: 'Financials',
  roster: 'Financials',
  demand: 'Financials',
  roadmap: 'Financials',
  plans: 'Planning',
  contract: 'Financials',
  data: 'Financials',
};

/**
 * The persistence endpoint, same path the app's own persistence.ts uses.
 *
 * Here rather than in a spec because "every URL this suite uses lives in one
 * file" is only a useful promise if it is true of all of them. It survived the
 * migration unchanged -- `app/api/state/route.ts` answers the same path the Vite
 * plugin did -- but the specs had been spelling it out in three places, which is
 * how a seam stops holding.
 */
export const STATE_URL = '/api/state';

/** The admin panel's page, and the one collection endpoint behind it. */
export const ADMIN_URL = '/admin';

/**
 * `/api/admin/users`, with NO dynamic segment.
 *
 * db/adminWire.ts carries the argument: the target `sub` travels in the BODY of
 * every write, because a URL reaches every proxy's access log, Vercel's request
 * log and the browser's history, and a `sub` identifies a person.
 */
export const ADMIN_USERS_URL = '/api/admin/users';

/**
 * The Timelines module's pages and API. KEPT OUT OF `ROUTE_NAMES`: every
 * cockpit authz, money and smoke spec iterates that list asserting what each
 * cockpit ROLE sees, and Timelines is decided by a module grant instead.
 * e2e/timelines*.spec.ts use these.
 */
export const TIMELINES_URL = '/timelines';
export const TIMELINES_PEOPLE_URL = '/timelines/people';
/** Project Planning's settings (people, areas, budget groups); /timelines/people redirects here. */
export const TIMELINES_SETTINGS_URL = '/timelines/settings';
/** Delivery Monitor's settings (the story-point conversion). */
export const PLANS_SETTINGS_URL = '/plans/settings';
export const TIMELINES_API = {
  access: '/api/timelines/access',
  boards: '/api/timelines/boards',
  board: (id: string) => `/api/timelines/boards/${encodeURIComponent(id)}`,
  ops: (id: string) => `/api/timelines/boards/${encodeURIComponent(id)}/ops`,
  changes: (id: string, since: number) =>
    `/api/timelines/boards/${encodeURIComponent(id)}/changes?since=${since}`,
  commercial: (id: string) => `/api/timelines/boards/${encodeURIComponent(id)}/commercial`,
  quotations: '/api/timelines/quotations',
  portfolio: '/api/timelines/portfolio',
  workspace: '/api/timelines/workspace',
  workspaceOps: '/api/timelines/workspace/ops',
  versions: (id: string) => `/api/timelines/boards/${encodeURIComponent(id)}/versions`,
  restore: (id: string, versionId: string) =>
    `/api/timelines/boards/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}/restore`,
} as const;

/**
 * Where an unauthenticated browser is sent (`SIGN_IN_PATH`, the public page that
 * offers the two doors into `LOGIN_PATH`), and the two terminal pages. From the app.
 */
export { DENIED_PATH, LOGIN_PATH, NO_ACCESS_PATH, SIGN_IN_PATH };

/** The application path each view answers on, independent of how it is addressed. */
const PATHS: Record<RouteName, string> = {
  cockpit: '/',
  roster: '/?view=roster',
  demand: '/demand',
  roadmap: '/roadmap',
  plans: '/plans',
  contract: '/contract',
  data: '/data',
};

/**
 * A URL for `page.goto`, relative to Playwright's `baseURL`.
 *
 * App Router segments, so the path IS the URL. Under the HashRouter this was
 * `/#${PATHS[name]}` and every one of these was the same document.
 */
export function routeUrl(name: RouteName): string {
  return PATHS[name];
}

/**
 * The accessible name of the top-nav control that leads to each view.
 *
 * Copy, not routing -- but it belongs next to the paths, because these two maps
 * are the suite's entire model of "how you get to a view" and they have to agree.
 * Team's nav link serves both of its views, so `roster` carries the same label
 * (a test that wants the roster clicks the link and then the "Weekly roster" tab);
 * Demand's link and heading are both "Quotations", so tests that want the
 * link must ask for the link role.
 */
export const NAV_LABEL: Record<RouteName, string> = {
  cockpit: 'Team',
  roster: 'Team',
  demand: 'Quotations',
  roadmap: 'Roadmap',
  plans: 'Delivery Monitor',
  contract: 'Contracting',
  data: 'Settings',
};
