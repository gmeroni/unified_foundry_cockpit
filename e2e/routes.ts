// Every URL this suite visits, behind one function.
//
// Routing was the one thing about these tests the Next.js migration invalidated.
// src/App.tsx mounted a HashRouter, so Team Capacity lived at `#/capacity`; under
// the App Router it lives at `/capacity`. Keeping URL construction here meant
// that migration edited `routeUrl` and nothing else -- no spec builds a URL of
// its own, and none of them had to be re-read to find out whether it did. It
// held: Phase 2 changed the two lines below and no spec at all.
//
// Where a test can reach a view by clicking the app's own top-nav instead, it
// does: a link the user can actually follow is a stronger claim than a string
// the test typed, and it keeps working whatever the URLs become.
//
// This also holds the /api/state path, for the same reason: no spec spells a URL.

export const ROUTE_NAMES = ['cockpit', 'capacity', 'demand', 'contract', 'data'] as const;
export type RouteName = (typeof ROUTE_NAMES)[number];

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

/** The application path each view answers on, independent of how it is addressed. */
const PATHS: Record<RouteName, string> = {
  cockpit: '/',
  capacity: '/capacity',
  demand: '/demand',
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
 * Cockpit's nav link and its own `<h1>` differ ("Cockpit" vs "Q3.26 Cockpit");
 * Demand's link and heading are both "Project Estimates", so tests that want the
 * link must ask for the link role.
 */
export const NAV_LABEL: Record<RouteName, string> = {
  cockpit: 'Cockpit',
  capacity: 'Team Capacity',
  demand: 'Project Estimates',
  contract: 'Contract & SOW',
  data: 'Data & Settings',
};
