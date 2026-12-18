-- Per-module permissions: which signed-in users may read or write a module that
-- is not the cockpit itself. Today the only such module is Timelines.
--
-- THE COCKPIT KEEPS ITS ROLE. app_user.role (0003) still decides the cockpit:
-- viewer reads it, editor writes it, admin administers. This table adds a SECOND,
-- independent axis per module, so an admin can say "write on Timelines, read on
-- the cockpit" or "Timelines only" without a fifth role and without touching a
-- single existing authorisation path. db/modules.ts ranks the levels and
-- server/auth/access.ts turns them into decisions.
--
-- ONE ROW PER (sub, module), and an absent row means `none`. `none` is also a
-- legal stored value, so an admin's explicit "no" is recorded as such rather
-- than as a deletion nobody can see.
--
-- FOREIGN KEY TO app_user WITH CASCADE, which is safe here and would not be for
-- a snapshot table: app_user is outside CLEAR_ORDER, so no autosave ever deletes
-- it. Deleting an identity takes its grants with it, which is what "delete this
-- user" means.
--
-- NOT IN THE SNAPSHOT, for the reason app_user is not: writeSnapshot deletes and
-- re-inserts every CLEAR_ORDER table on every autosave, and a permission table
-- caught in that would lose every grant every few seconds. db/snapshot.test.ts
-- names it in NOT_IN_THE_SNAPSHOT.
--
-- `module` AND `level` ARE CHECK LISTS, not lookup tables, for the reason
-- app_user.role is one (db/schema.sql): nothing generates from them, and a new
-- module is a code change everywhere that asks about it.
--
-- `updated_at` is app-written ISO text, never timestamptz: scripts/gen-types.mjs
-- has no mapping for a timestamp type. `updated_by` is the granting admin's sub,
-- deliberately not a foreign key, exactly as app_user.updated_by is not.
--
-- ADDITIVE AND FORWARD-ONLY, folded back into db/schema.sql. No schema_version
-- step: nothing here is snapshot content.
CREATE TABLE user_module_permission (
  sub        text NOT NULL REFERENCES app_user (sub) ON DELETE CASCADE,
  module     text NOT NULL,
  level      text NOT NULL,
  updated_at text NOT NULL,
  updated_by text,
  CONSTRAINT user_module_permission_pkey PRIMARY KEY (sub, module),
  CONSTRAINT user_module_permission_module_known CHECK (module IN ('timelines')),
  CONSTRAINT user_module_permission_level_known CHECK (level IN ('none', 'read', 'write'))
);
