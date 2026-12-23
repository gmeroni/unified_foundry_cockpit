/**
 * Per-page access: the level each signed-in user holds on each page of the two
 * workspaces. The table is `user_page_access`
 * (db/migrations/0012_page_access.sql, which carries the argument for the
 * backfill and for leaving the old axes in place).
 *
 * THE ONE AXIS THE APP ASKS. app_user.role is read only for `admin`, who holds
 * `edit` everywhere and has no rows here; user_module_permission is no longer
 * read at all. server/auth/page-access.ts turns a set of grants into decisions.
 *
 * AN ABSENT ROW MEANS `none`, and so does anything unrecognised: the
 * fail-closed direction, as `rankOf` in db/roles.ts reads an unknown role.
 *
 * PORTABLE, like every db/*.ts: no enums, no parameter properties, relative
 * imports with their extension (db/portability.test.ts runs it under bare node).
 */

import type { PgDatabase, Queryable } from './pg.ts';
import {
  grantsFromRows,
  isPageId,
  isPageLevel,
  type PageGrants,
  type PageId,
  type PageLevel,
} from '../src/domain/pages.ts';

// The page list, the levels and the pure predicates live in src/domain/pages.ts,
// because the browser needs them too. Re-exported here so a db/ or server/
// caller has one import for the model and its queries.
export {
  ALL_EDIT,
  FINANCIALS_PAGES,
  grantsFromRows,
  hasAnyGrant,
  isPageId,
  isPageLevel,
  NO_GRANTS,
  OPENS_AT,
  openablePages,
  opensPage,
  PAGE_CHOICES,
  PAGE_LABEL,
  PAGE_LEVELS,
  pageAtLeast,
  PAGES,
  PLANNING_PAGES,
  readsSnapshot,
  type PageGrants,
  type PageId,
  type PageLevel,
} from '../src/domain/pages.ts';

/** One user's stored grants. Not for an admin: server/auth/page-access.ts gives those ALL_EDIT. */
export async function readPageGrants(db: Queryable, sub: string): Promise<PageGrants> {
  const rows = await db.query<{ page: string; level: string }>(
    'SELECT page, level FROM user_page_access WHERE sub = $1',
    [sub],
  );
  return grantsFromRows(rows);
}

/** Every user's stored grants, in one query. Users with no rows are absent (NO_GRANTS). */
export async function listPageGrants(db: Queryable): Promise<Map<string, PageGrants>> {
  const rows = await db.query<{ sub: string; page: string; level: string }>(
    'SELECT sub, page, level FROM user_page_access',
  );
  const bySub = new Map<string, { page: string; level: string }[]>();
  for (const row of rows) {
    const list = bySub.get(row.sub);
    if (list) list.push(row);
    else bySub.set(row.sub, [row]);
  }
  return new Map([...bySub].map(([sub, list]) => [sub, grantsFromRows(list)]));
}

export type PageChange = { ok: true; level: PageLevel } | { ok: false; reason: 'no-such-user' };

/**
 * Set one user's level on one page. IT MUST NOT CREATE THE USER, for the reason
 * setAppUserRole must not: a hand-typed sub would grant a stranger. An upsert on
 * the grant row; `none` is stored, not deleted, so an explicit "no" is visible.
 */
export async function setPageLevel(
  db: PgDatabase,
  sub: string,
  page: PageId,
  level: PageLevel,
  updatedBy: string,
  now: string = new Date().toISOString(),
): Promise<PageChange> {
  if (!isPageId(page)) throw new Error('not a page');
  if (!isPageLevel(level)) throw new Error('not a page level');
  return db.transact(async (tx) => {
    const users = await tx.query<{ sub: string }>('SELECT sub FROM app_user WHERE sub = $1', [sub]);
    if (users.length === 0) return { ok: false, reason: 'no-such-user' };
    await tx.query(
      `INSERT INTO user_page_access (sub, page, level, updated_at, updated_by)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (sub, page)
       DO UPDATE SET level = EXCLUDED.level, updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by`,
      [sub, page, level, now, updatedBy],
    );
    return { ok: true, level };
  });
}

/**
 * Migration 0012's backfill, repeatable: give every viewer, editor and Timelines
 * grantee the pages they had, skipping any (sub, page) that already has a row.
 *
 * FOR THE GAP 0012 DESCRIBES: a role an admin changed on the old code after a
 * preview migrated production. Re-running it adds what is missing and never
 * overwrites a grant somebody made since. db/migrations/migration0012.test.ts asserts these
 * are the migration's own statements, so the two cannot drift.
 */
export const BACKFILL_STATEMENTS: readonly string[] = [
  `INSERT INTO user_page_access (sub, page, level, updated_at, updated_by)
SELECT u.sub, p.page, CASE WHEN u.role = 'editor' AND p.page <> 'roadmap' THEN 'edit' ELSE 'view' END,
       '2026-12-20T00:00:00.000Z', 'migration 0012'
FROM app_user u
CROSS JOIN (VALUES ('team'), ('estimates'), ('roadmap'), ('contracting'),
                   ('financials_settings'), ('delivery_monitor')) AS p (page)
WHERE u.role IN ('viewer', 'editor')
ON CONFLICT (sub, page) DO NOTHING`,
  `INSERT INTO user_page_access (sub, page, level, updated_at, updated_by)
SELECT m.sub, 'project_planning', CASE m.level WHEN 'write' THEN 'edit' ELSE 'view' END,
       '2026-12-20T00:00:00.000Z', 'migration 0012'
FROM user_module_permission m
JOIN app_user u ON u.sub = m.sub
WHERE m.module = 'timelines' AND m.level IN ('read', 'write') AND u.role <> 'admin'
ON CONFLICT (sub, page) DO NOTHING`,
  `INSERT INTO user_page_access (sub, page, level, updated_at, updated_by)
SELECT m.sub, 'planning_settings', 'edit', '2026-12-20T00:00:00.000Z', 'migration 0012'
FROM user_module_permission m
JOIN app_user u ON u.sub = m.sub
WHERE m.module = 'timelines' AND m.level = 'write' AND u.role <> 'admin'
ON CONFLICT (sub, page) DO NOTHING`,
];

/** Run the backfill. Returns how many grant rows exist afterwards. */
export async function backfillPageGrants(db: PgDatabase): Promise<number> {
  await db.transact(async (tx) => {
    for (const sql of BACKFILL_STATEMENTS) await tx.query(sql);
  });
  const rows = await db.query<{ n: number | string }>('SELECT count(*) AS n FROM user_page_access');
  return Number(rows[0]?.n ?? 0);
}
