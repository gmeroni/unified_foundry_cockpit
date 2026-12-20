// THE TWO WORKSPACES AND WHAT EACH ONE'S BAR OFFERS.
//
// Financials is the cockpit's money side: Team, Project Estimates, Roadmap,
// Contract & WOs and their Settings. Planning is delivery: Delivery Monitor (the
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
// route re-checks on the server; these booleans only decide which links to offer,
// so a flipped prop gets a refusal page, not data.
//
// THE URLS DID NOT MOVE. /plans and /timelines keep their paths (and their APIs
// theirs); only the names changed. A rename of the address would have broken
// every bookmark and every link pasted into a chat for no gain to the reader.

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
 * `cockpit` is the cockpit role at least viewer (the Financials pages and
 * Delivery Monitor read the cockpit snapshot); `planning` is the Project
 * Planning level; `admin` opens /admin.
 */
export interface NavPerms {
  cockpit: boolean;
  planning: 'none' | 'read' | 'write';
  admin: boolean;
}

/** A person who may open nothing: the safe default for a caller that forgets. */
export const NO_PERMS: NavPerms = {
  cockpit: false,
  planning: 'none',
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

/** Where the Planning "Settings" link goes for this person, or null for none. */
export function planningSettingsHref(perms: NavPerms): string | null {
  if (perms.planning === 'write') return PROJECT_PLANNING_SETTINGS;
  if (perms.cockpit) return DELIVERY_MONITOR_SETTINGS;
  return null;
}

/** The links of one workspace, in bar order, filtered to what this person may open. */
export function workspaceLinks(ws: WorkspaceId, perms: NavPerms): NavLink[] {
  if (ws === 'financials') {
    if (!perms.cockpit) return [];
    return [
      { to: '/', label: 'Team', current: exact('/') },
      { to: '/demand', label: 'Project Estimates', current: section('/demand') },
      { to: '/roadmap', label: 'Roadmap', current: section('/roadmap') },
      { to: '/contract', label: 'Contract & WOs', current: section('/contract') },
      { to: '/data', label: 'Settings', current: section('/data') },
    ];
  }
  const links: NavLink[] = [];
  if (perms.cockpit) {
    links.push({
      to: '/plans',
      label: 'Delivery Monitor',
      current: section('/plans', [DELIVERY_MONITOR_SETTINGS]),
    });
  }
  if (perms.planning !== 'none') {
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
