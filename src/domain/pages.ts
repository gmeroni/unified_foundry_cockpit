/**
 * The pages a person can be granted, and the levels they can hold on each.
 *
 * IN src/domain AND NOT ONLY IN db/, because the browser needs the same list:
 * the admin grid draws one column per page, the nav hides what is not granted,
 * and the store refuses an edit to a page the person may only view
 * (src/state/pageOwnership.ts). db/pageAccess.ts re-exports all of it next to
 * the queries, so there is one definition.
 *
 * NO IMPORTS, so db/ (which runs under bare node) and the client bundle can both
 * load it without dragging anything along.
 */

/** The pages, in the bar's order: Financials, then Planning. */
export const PAGES = [
  'team',
  'estimates',
  'roadmap',
  'contracting',
  'financials_settings',
  'delivery_monitor',
  'project_planning',
  'planning_settings',
] as const;

export type PageId = (typeof PAGES)[number];

export const FINANCIALS_PAGES: readonly PageId[] = [
  'team',
  'estimates',
  'roadmap',
  'contracting',
  'financials_settings',
];

export const PLANNING_PAGES: readonly PageId[] = [
  'delivery_monitor',
  'project_planning',
  'planning_settings',
];

/**
 * What each page is called on screen. The bar's labels, with each workspace's
 * Settings told apart, because a sentence naming one page must say which.
 */
export const PAGE_LABEL: Readonly<Record<PageId, string>> = {
  team: 'Team',
  estimates: 'Project Estimates',
  roadmap: 'Roadmap',
  contracting: 'Contracting',
  financials_settings: 'Financials settings',
  delivery_monitor: 'Delivery Monitor',
  project_planning: 'Project Planning',
  planning_settings: 'Planning settings',
};

export type PageLevel = 'none' | 'view' | 'edit';

export const PAGE_LEVELS: readonly PageLevel[] = ['none', 'view', 'edit'];

/**
 * The levels each page can usefully hold, for the admin grid.
 *
 * ROADMAP HAS NOTHING TO EDIT: no store action is reachable from it. Planning
 * settings has no read-only view: every control on it writes. Offering a level
 * that behaves like another one would be a control that does nothing.
 */
export const PAGE_CHOICES: Readonly<Record<PageId, readonly PageLevel[]>> = {
  team: PAGE_LEVELS,
  estimates: PAGE_LEVELS,
  roadmap: ['none', 'view'],
  contracting: PAGE_LEVELS,
  financials_settings: PAGE_LEVELS,
  delivery_monitor: PAGE_LEVELS,
  project_planning: PAGE_LEVELS,
  planning_settings: ['none', 'edit'],
};

/** One level per page. Always complete: a missing page is `none`, never undefined. */
export type PageGrants = Readonly<Record<PageId, PageLevel>>;

function grantsAt(level: PageLevel): Record<PageId, PageLevel> {
  return Object.fromEntries(PAGES.map((p) => [p, level])) as Record<PageId, PageLevel>;
}

/** Nothing anywhere: a stranger, a revoked account, or one waiting for access. */
export const NO_GRANTS: PageGrants = Object.freeze(grantsAt('none'));

/** What an admin holds, whatever the table says. */
export const ALL_EDIT: PageGrants = Object.freeze(grantsAt('edit'));

export function isPageId(value: unknown): value is PageId {
  return typeof value === 'string' && (PAGES as readonly string[]).includes(value);
}

export function isPageLevel(value: unknown): value is PageLevel {
  return typeof value === 'string' && (PAGE_LEVELS as readonly string[]).includes(value);
}

/** Does `have` meet or exceed `need`? Unknown values rank below `none`. */
export function pageAtLeast(have: unknown, need: PageLevel): boolean {
  const rank = (v: unknown) => (isPageLevel(v) ? PAGE_LEVELS.indexOf(v) : -1);
  return rank(have) >= rank(need);
}

/** True when any page is at least `view`. False means "waiting for access". */
export function hasAnyGrant(grants: PageGrants): boolean {
  return PAGES.some((p) => pageAtLeast(grants[p], 'view'));
}

/**
 * May this person receive the Financials snapshot (`/api/state`, and the
 * cockpit layout that renders it into the page)?
 *
 * VIEW ON ANY FINANCIALS PAGE PUTS EVERY FINANCIALS FIGURE IN THE BROWSER. The
 * snapshot is one document; the page grant decides what is shown and what may
 * be saved, not what is sent. The admin page says so beside the grid.
 *
 * DELIVERY MONITOR TOO, FOR NOW: it still boots from the same snapshot (it
 * reads projects for its links and the burn view). Giving it its own feed is
 * the next change; until then a Monitor-only person receives the figures, and
 * the admin page says that as well.
 */
export function readsSnapshot(grants: PageGrants): boolean {
  return [...FINANCIALS_PAGES, 'delivery_monitor' as const].some((p) =>
    pageAtLeast(grants[p], 'view'),
  );
}

/**
 * The level a page needs before it can be opened at all. Planning settings has
 * no read-only view, so view on it opens nothing.
 */
export const OPENS_AT: Readonly<Record<PageId, Exclude<PageLevel, 'none'>>> = {
  team: 'view',
  estimates: 'view',
  roadmap: 'view',
  contracting: 'view',
  financials_settings: 'view',
  delivery_monitor: 'view',
  project_planning: 'view',
  planning_settings: 'edit',
};

/** Can this person open `page`? */
export function opensPage(grants: PageGrants, page: PageId): boolean {
  return pageAtLeast(grants[page], OPENS_AT[page]);
}

/** The pages this person can open, in the bar's order. Empty means "waiting for access". */
export function openablePages(grants: PageGrants): PageId[] {
  return PAGES.filter((p) => opensPage(grants, p));
}

/** Rows to a complete grant set. Unknown pages and levels are dropped (none). */
export function grantsFromRows(rows: readonly { page: string; level: string }[]): PageGrants {
  const out = grantsAt('none');
  for (const row of rows)
    if (isPageId(row.page) && isPageLevel(row.level)) out[row.page] = row.level;
  return out;
}
