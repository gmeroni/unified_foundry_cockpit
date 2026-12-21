-- Per-page access: which signed-in users may view or edit each page, one row per
-- (sub, page). This replaces the cockpit role and the Timelines module level as
-- the thing the app asks; db/pageAccess.ts ranks the levels and
-- server/auth/page-access.ts turns them into decisions.
--
-- THE PAGES are the eight the bar can show, in its two workspaces:
--   Financials  team, estimates, roadmap, contracting, financials_settings
--   Planning    delivery_monitor, project_planning, planning_settings
-- An admin holds `edit` on every page whatever this table says, so an admin
-- has no rows here; the same rule as user_module_permission.
--
-- ADDITIVE, AND THE OLD AXES STAY. app_user.role and user_module_permission are
-- not altered or dropped. A preview deployment shares production's database and
-- migrates it on first boot (README, "Deploying"), while production still runs
-- the code that reads the role; that code must keep working on this schema.
-- Nothing reads the old axes once this ships except the `admin` role, and a
-- later migration can retire them once no deployed code asks.
--
-- THE BACKFILL GIVES EVERYONE WHAT THEY HAD, page by page:
--   role viewer         -> view on the five Financials pages and Delivery Monitor
--   role editor         -> edit on the same six, except Roadmap: view, because
--                          Roadmap has nothing to edit (PAGE_CHOICES offers no Edit)
--   timelines read      -> view on Project Planning
--   timelines write     -> edit on Project Planning and on Planning settings
-- Planning settings gets nothing from `read` because /timelines/people was
-- writers-only. Delivery Monitor follows the role because it was a cockpit page.
-- `pending` and `admin` get no rows: pending had nothing, admin has everything.
-- A revoked row is backfilled too; revocation is its own column and still wins.
--
-- A ROLE CHANGED AFTER THIS RAN IS NOT FOLLOWED. If production's admin panel
-- (the old code) promotes somebody between a preview's first boot and this
-- branch reaching production, the grant table will not know.
-- `npm run role backfill-pages` repeats the same INSERTs and skips any row
-- that already exists, so running it after the deploy catches up without
-- undoing a grant made since.
--
-- `level` IS view/edit, NOT read/write, because those are the words on the
-- admin page; `none` is stored rather than deleted, so an explicit "no" is
-- visible. The timestamps are app-style ISO text (0008 says why never
-- timestamptz); the backfill stamps a fixed instant and `updated_by` names
-- this migration, so a backfilled row is told apart from an admin's.
--
-- FOREIGN KEY WITH CASCADE and OUTSIDE CLEAR_ORDER, for 0010's reasons: deleting
-- an identity takes its grants, and no autosave may erase one.

CREATE TABLE user_page_access (
  sub        text NOT NULL REFERENCES app_user (sub) ON DELETE CASCADE,
  page       text NOT NULL,
  level      text NOT NULL,
  updated_at text NOT NULL,
  updated_by text,
  CONSTRAINT user_page_access_pkey PRIMARY KEY (sub, page),
  CONSTRAINT user_page_access_page_known CHECK (page IN (
    'team', 'estimates', 'roadmap', 'contracting', 'financials_settings',
    'delivery_monitor', 'project_planning', 'planning_settings'
  )),
  CONSTRAINT user_page_access_level_known CHECK (level IN ('none', 'view', 'edit'))
);

INSERT INTO user_page_access (sub, page, level, updated_at, updated_by)
SELECT u.sub, p.page, CASE WHEN u.role = 'editor' AND p.page <> 'roadmap' THEN 'edit' ELSE 'view' END,
       '2026-12-20T00:00:00.000Z', 'migration 0012'
FROM app_user u
CROSS JOIN (VALUES ('team'), ('estimates'), ('roadmap'), ('contracting'),
                   ('financials_settings'), ('delivery_monitor')) AS p (page)
WHERE u.role IN ('viewer', 'editor')
ON CONFLICT (sub, page) DO NOTHING;

INSERT INTO user_page_access (sub, page, level, updated_at, updated_by)
SELECT m.sub, 'project_planning', CASE m.level WHEN 'write' THEN 'edit' ELSE 'view' END,
       '2026-12-20T00:00:00.000Z', 'migration 0012'
FROM user_module_permission m
JOIN app_user u ON u.sub = m.sub
WHERE m.module = 'timelines' AND m.level IN ('read', 'write') AND u.role <> 'admin'
ON CONFLICT (sub, page) DO NOTHING;

INSERT INTO user_page_access (sub, page, level, updated_at, updated_by)
SELECT m.sub, 'planning_settings', 'edit', '2026-12-20T00:00:00.000Z', 'migration 0012'
FROM user_module_permission m
JOIN app_user u ON u.sub = m.sub
WHERE m.module = 'timelines' AND m.level = 'write' AND u.role <> 'admin'
ON CONFLICT (sub, page) DO NOTHING;
