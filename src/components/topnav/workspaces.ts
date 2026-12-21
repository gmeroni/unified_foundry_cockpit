// THE TWO WORKSPACES AND WHAT EACH ONE'S BAR OFFERS.
//
// Financials is the cockpit's money side: Team, Project Estimates, Roadmap,
// Contracting and their Settings. Planning is delivery: Delivery Monitor (the
// DevOps burn read against quotations, at /plans), Project Planning (the boards
// and Gantt, at /timelines) and their Settings. The bar shows ONE workspace's
// links at a time; the switcher after the wordmark changes which.
//
// THE NAV IS FIXED WITHIN A WORKSPACE. DESIGN.md's rule was "nothing in the nav
// may depend on the route"; it now reads "nothing in the nav may depend on the
// route inside a workspace". Every Financials page shows the same five links in
// the same places, every Planning page the same three, and e2e/frame.spec.ts
// measures each set.
//
// WHAT A PERSON MAY SEE IS A HINT HERE, NEVER A CONTROL. Every page and every API
// route re-checks on the server; the page grants here only decide which links to
// offer, so a flipped prop gets a refusal page, not data. A page the person
// cannot open has no link, so a workspace can show fewer than its full set.
//
// THE URLS DID NOT MOVE. /plans and /timelines keep their paths (and their APIs
// theirs); only the names changed. A rename of the address would have broken
// every bookmark and every link pasted into a chat for no gain to the reader.

import { NO_GRANTS, openablePages, opensPage, type PageGrants, type PageId } from '@/domain/pages';

/** The workspaces, in switcher order. */
export const WORKSPACES = ['financials', 'planning'] as const;
export type WorkspaceId = (typeof WORKSPACES)[number];

export const WORKSPACE_LABEL: Record<WorkspaceId, string> = {
  financials: 'Financials',
  planning: 'Planning',
};

/**
 * What the signed-in person may open, as the server decided it.
 *
 * `pages` is their level on every page (src/domain/pages.ts; an admin holds
 * edit everywhere); `admin` opens /admin.
 */
export interface NavPerms {
  pages: PageGrants;
  admin: boolean;
}

/** A person who may open nothing: the safe default for a caller that forgets. */
export const NO_PERMS: NavPerms = {
  pages: NO_GRANTS,
  admin: false,
};

export interface NavLink {
  /** The href. */
  to: string;
  label: string;
  /** `aria-current` for a pathname: 'page' on the link's own page, 'location' inside it. */
  current: (pathname: string) => 'page' | 'location' | undefined;
}

const exact =
  (path: string) =>
  (pathname: string): 'page' | undefined =>
    pathname === path ? 'page' : undefined;

const section =
  (path: string, except: string[] = []) =>
  (pathname: string): 'page' | 'location' | undefined => {
    if (except.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return undefined;
    if (pathname === path) return 'page';
    return pathname.startsWith(`${path}/`) ? 'location' : undefined;
  };

/** Project Planning's settings page, which holds people, areas and budget groups. */
export const PROJECT_PLANNING_SETTINGS = '/timelines/settings';
/** Delivery Monitor's settings page, which holds the story-point conversion. */
export const DELIVERY_MONITOR_SETTINGS = '/plans/settings';

const PLANNING_SETTINGS_PATHS = [PROJECT_PLANNING_SETTINGS, DELIVERY_MONITOR_SETTINGS];

/** Where each page lives. */
export const PAGE_HREF: Readonly<Record<PageId, string>> = {
  team: '/',
  estimates: '/demand',
  roadmap: '/roadmap',
  contracting: '/contract',
  financials_settings: '/data',
  delivery_monitor: '/plans',
  project_planning: '/timelines',
  planning_settings: PROJECT_PLANNING_SETTINGS,
};

/** The first page this person can open, in bar order, or null for none. */
export function firstOpenableHref(pages: PageGrants): string | null {
  const first = openablePages(pages)[0];
  return first === undefined ? null : PAGE_HREF[first];
}

/**
 * Where the Planning "Settings" link goes for this person, or null for none.
 *
 * TWO PAGES SHARE ONE LINK: Project Planning's settings (Planning settings edit)
 * and Delivery Monitor's (Delivery Monitor view, since its one control is the
 * Monitor's own). The tabs on either page reach the other when it is granted.
 */
export function planningSettingsHref(perms: NavPerms): string | null {
  if (opensPage(perms.pages, 'planning_settings')) return PROJECT_PLANNING_SETTINGS;
  if (opensPage(perms.pages, 'delivery_monitor')) return DELIVERY_MONITOR_SETTINGS;
  return null;
}

/** The links of one workspace, in bar order, filtered to what this person may open. */
export function workspaceLinks(ws: WorkspaceId, perms: NavPerms): NavLink[] {
  const opens = (page: PageId) => opensPage(perms.pages, page);
  if (ws === 'financials') {
    const all: Array<[PageId, NavLink]> = [
      ['team', { to: '/', label: 'Team', current: exact('/') }],
      ['estimates', { to: '/demand', label: 'Project Estimates', current: section('/demand') }],
      ['roadmap', { to: '/roadmap', label: 'Roadmap', current: section('/roadmap') }],
      ['contracting', { to: '/contract', label: 'Contracting', current: section('/contract') }],
      ['financials_settings', { to: '/data', label: 'Settings', current: section('/data') }],
    ];
    return all.filter(([page]) => opens(page)).map(([, link]) => link);
  }
  const links: NavLink[] = [];
  if (opens('delivery_monitor')) {
    links.push({
      to: '/plans',
      label: 'Delivery Monitor',
      current: section('/plans', [DELIVERY_MONITOR_SETTINGS]),
    });
  }
  if (opens('project_planning')) {
    links.push({
      to: '/timelines',
      label: 'Project Planning',
      current: section('/timelines', [PROJECT_PLANNING_SETTINGS, '/timelines/people']),
    });
  }
  const settings = planningSettingsHref(perms);
  if (settings) {
    links.push({
      to: settings,
      label: 'Settings',
      current: (pathname) =>
        PLANNING_SETTINGS_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
          ? 'page'
          : undefined,
    });
  }
  return links;
}

/** The workspaces this person may enter, in switcher order. */
export function visibleWorkspaces(perms: NavPerms): WorkspaceId[] {
  return WORKSPACES.filter((ws) => workspaceLinks(ws, perms).length > 0);
}

/** Which workspace a path belongs to; null for a page in neither (/admin). */
export function workspaceOf(pathname: string): WorkspaceId | null {
  const under = (p: string) => pathname === p || pathname.startsWith(`${p}/`);
  if (under('/plans') || under('/timelines')) return 'planning';
  if (pathname === '/' || ['/demand', '/roadmap', '/contract', '/data', '/capacity'].some(under)) {
    return 'financials';
  }
  return null;
}

/** localStorage key holding the last page visited in a workspace. */
export const lastPageKey = (ws: WorkspaceId) => `ufrm:workspace:${ws}:last`;

/**
 * Where switching to a workspace lands: the page last visited there, when it is
 * still one this person may open, else the workspace's first link.
 */
export function workspaceLanding(
  ws: WorkspaceId,
  perms: NavPerms,
  lastVisited: string | null,
): string | null {
  const links = workspaceLinks(ws, perms);
  if (links.length === 0) return null;
  if (lastVisited) {
    const path = lastVisited.split(/[?#]/)[0] ?? '';
    const allowed = workspaceOf(path) === ws && links.some((l) => l.current(path) !== undefined);
    if (allowed) return lastVisited;
  }
  return links[0]!.to;
}
