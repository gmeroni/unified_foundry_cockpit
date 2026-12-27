/**
 * Per-module permissions: the level each signed-in user has on a module that
 * is not the cockpit itself (today, only Timelines). The table is
 * `user_module_permission` (db/migrations/0010_module_permission.sql).
 *
 * A SECOND AXIS, NOT A FIFTH ROLE. app_user.role still decides the cockpit
 * (db/roles.ts). A module grant is read beside it, so "write on Timelines, read
 * on the cockpit" and "Timelines only" need no new role and change no existing
 * check. NOTHING LIVE DECIDES ON IT NOW: page grants (db/pageAccess.ts) replaced
 * it, and server/auth/module-access.ts, which read it, was deleted 2026-12-27.
 *
 * AN ABSENT ROW MEANS `none`, and so does anything unrecognised: the
 * fail-closed direction, exactly as `rankOf` in db/roles.ts reads an unknown
 * role as below `pending`.
 *
 * PORTABLE, like every db/*.ts: no enums, no parameter properties, relative
 * imports with their extension (db/portability.test.ts runs it under bare node).
 */

import type { PgDatabase, Queryable } from './pg.ts';

export type ModuleId = 'timelines';

export const MODULES: readonly ModuleId[] = ['timelines'];

export type ModuleLevel = 'none' | 'read' | 'write';

export const MODULE_LEVELS: readonly ModuleLevel[] = ['none', 'read', 'write'];

export function isModuleId(value: unknown): value is ModuleId {
  return typeof value === 'string' && (MODULES as readonly string[]).includes(value);
}

export function isModuleLevel(value: unknown): value is ModuleLevel {
  return typeof value === 'string' && (MODULE_LEVELS as readonly string[]).includes(value);
}

/** Does `have` meet or exceed `need`? Unknown values rank below `none`. */
export function moduleAtLeast(have: unknown, need: ModuleLevel): boolean {
  const rank = (v: unknown) => (isModuleLevel(v) ? MODULE_LEVELS.indexOf(v) : -1);
  return rank(have) >= rank(need);
}

/** The stored level for one user on one module; `none` when there is no row. */
export async function readModuleLevel(
  db: Queryable,
  sub: string,
  module: ModuleId,
): Promise<ModuleLevel> {
  const rows = await db.query<{ level: string }>(
    'SELECT level FROM user_module_permission WHERE sub = $1 AND module = $2',
    [sub, module],
  );
  const level = rows[0]?.level;
  return isModuleLevel(level) ? level : 'none';
}

/** Every stored grant for one module: sub -> level. Users without a row are absent (none). */
export async function listModuleGrants(
  db: Queryable,
  module: ModuleId,
): Promise<Map<string, ModuleLevel>> {
  const rows = await db.query<{ sub: string; level: string }>(
    'SELECT sub, level FROM user_module_permission WHERE module = $1',
    [module],
  );
  const grants = new Map<string, ModuleLevel>();
  for (const row of rows) if (isModuleLevel(row.level)) grants.set(row.sub, row.level);
  return grants;
}

export type ModuleChange = { ok: true; level: ModuleLevel } | { ok: false; reason: 'no-such-user' };

/**
 * Set one user's level on one module. IT MUST NOT CREATE THE USER, for the
 * reason setAppUserRole must not: a hand-typed sub would grant a stranger.
 * An upsert on the grant row; `none` is stored, not deleted, so an explicit
 * "no" is visible.
 */
export async function setModuleLevel(
  db: PgDatabase,
  sub: string,
  module: ModuleId,
  level: ModuleLevel,
  updatedBy: string,
  now: string = new Date().toISOString(),
): Promise<ModuleChange> {
  if (!isModuleId(module)) throw new Error('not a module');
  if (!isModuleLevel(level)) throw new Error('not a module level');
  return db.transact(async (tx) => {
    const users = await tx.query<{ sub: string }>('SELECT sub FROM app_user WHERE sub = $1', [sub]);
    if (users.length === 0) return { ok: false, reason: 'no-such-user' };
    await tx.query(
      `INSERT INTO user_module_permission (sub, module, level, updated_at, updated_by)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (sub, module)
       DO UPDATE SET level = EXCLUDED.level, updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by`,
      [sub, module, level, now, updatedBy],
    );
    return { ok: true, level };
  });
}
