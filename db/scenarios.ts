/**
 * The `scenario` table (db/migrations/0022_scenario.sql): what-if copies of the
 * Financials plan, stored OUTSIDE the AppState snapshot.
 * docs/design/2026-12-scenarios.md is the design.
 *
 * ROW-LEVEL, NEVER BY writeSnapshot. Every function here writes one scenario
 * row and nothing else; the snapshot tables are only ever READ (to copy the
 * live plan at creation). db/snapshot.test.ts lists `scenario` in
 * NOT_IN_THE_SNAPSHOT, so a live autosave cannot erase a scenario.
 *
 * OPTIMISTIC CONCURRENCY ON `rev`. A write names the revision it was built on;
 * a mismatch answers `conflict` with the stored revision and changes nothing,
 * the same last-writer rule the snapshot's If-Match has. The check and the
 * write are one statement (`WHERE id = $1 AND rev = $2`), so two writers cannot
 * both pass it.
 *
 * NO EMAIL LEAVES THIS MODULE. `*_by` columns hold subs; the read joins
 * app_user and returns `actorDisplayName`, the activity log's rule.
 *
 * PORTABLE: relative imports with extensions, runs under bare node.
 */

import type { AppState } from '../src/domain/types.ts';
import type { Queryable } from './pg.ts';
import { actorDisplayName } from './timelines.ts';

export const SCENARIO_NAME_MAX = 80;
export const SCENARIO_DESCRIPTION_MAX = 600;

/** A scenario without its two plan documents: what a list shows. */
export interface ScenarioSummary {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedBy: string;
  readonly updatedAt: string;
  readonly archived: boolean;
  readonly baseFingerprint: string;
  readonly rev: number;
  readonly appliedAt: string | null;
  readonly appliedBy: string | null;
  readonly appliedRevision: number | null;
}

/**
 * A whole scenario. `base` and `plan` are the stored JSON as it is: each
 * carries its own `schemaVersion`, and the reader (the browser) runs it through
 * the import migration chain before use, as an imported file is.
 */
export interface ScenarioRecord extends ScenarioSummary {
  readonly base: unknown;
  readonly plan: unknown;
}

interface ScenarioRow {
  id: string;
  name: string;
  description: string;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
  archived: boolean;
  base_fingerprint: string;
  rev: number;
  applied_at: string | null;
  applied_by: string | null;
  applied_revision: number | null;
  created_email: string | null;
  created_found: boolean;
  updated_email: string | null;
  updated_found: boolean;
  applied_email: string | null;
  applied_found: boolean;
  base?: unknown;
  plan?: unknown;
}

const SUMMARY_COLUMNS = `
  s.id, s.name, s.description, s.created_by, s.created_at, s.updated_by, s.updated_at,
  s.archived, s.base_fingerprint, s.rev, s.applied_at, s.applied_by, s.applied_revision,
  cu.email AS created_email, cu.sub IS NOT NULL AS created_found,
  uu.email AS updated_email, uu.sub IS NOT NULL AS updated_found,
  au.email AS applied_email, au.sub IS NOT NULL AS applied_found`;

const JOINS = `
  FROM scenario s
  LEFT JOIN app_user cu ON cu.sub = s.created_by
  LEFT JOIN app_user uu ON uu.sub = s.updated_by
  LEFT JOIN app_user au ON au.sub = s.applied_by`;

/** jsonb arrives parsed from PGlite and Neon alike; text only from a cast. */
function json(value: unknown): unknown {
  return typeof value === 'string' ? (JSON.parse(value) as unknown) : value;
}

function summary(r: ScenarioRow): ScenarioSummary {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    createdBy: actorDisplayName(r.created_by, r.created_found, r.created_email),
    createdAt: r.created_at,
    updatedBy: actorDisplayName(r.updated_by, r.updated_found, r.updated_email),
    updatedAt: r.updated_at,
    archived: r.archived,
    baseFingerprint: r.base_fingerprint,
    rev: Number(r.rev),
    appliedAt: r.applied_at,
    appliedBy:
      r.applied_by === null
        ? null
        : actorDisplayName(r.applied_by, r.applied_found, r.applied_email),
    appliedRevision: r.applied_revision === null ? null : Number(r.applied_revision),
  };
}

/** Every scenario, newest edit first. Archived ones only when asked for. */
export async function listScenarios(
  db: Queryable,
  { includeArchived = false }: { includeArchived?: boolean } = {},
): Promise<ScenarioSummary[]> {
  const rows = await db.query<ScenarioRow>(
    `SELECT ${SUMMARY_COLUMNS} ${JOINS}
      ${includeArchived ? '' : 'WHERE NOT s.archived'}
      ORDER BY s.updated_at DESC, s.id`,
  );
  return rows.map(summary);
}

/** One scenario with both documents, or null. */
/** A record without its two documents. */
function summaryOf(r: ScenarioRecord): ScenarioSummary {
  const out: Record<string, unknown> = { ...r };
  delete out.base;
  delete out.plan;
  return out as unknown as ScenarioSummary;
}

export async function readScenario(db: Queryable, id: string): Promise<ScenarioRecord | null> {
  const [row] = await db.query<ScenarioRow>(
    `SELECT ${SUMMARY_COLUMNS}, s.base, s.plan ${JOINS} WHERE s.id = $1`,
    [id],
  );
  if (row === undefined) return null;
  return { ...summary(row), base: json(row.base), plan: json(row.plan) };
}

export interface NewScenario {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly sub: string;
  readonly at: string;
  /** The live plan as stored: both the base and the first plan. */
  readonly live: AppState;
  /**
   * `planFingerprint(live)`, computed by the caller: the fingerprint is the
   * scenarios feature's engine (src/features/scenarios/engine/plan.ts), which
   * db/ may not import (eslint.config.js: db/ imports the kernel only).
   */
  readonly fingerprint: string;
}

/** Insert a scenario copied from the live plan. Returns its summary. */
export async function createScenario(db: Queryable, s: NewScenario): Promise<ScenarioSummary> {
  const doc = JSON.stringify(s.live);
  await db.query(
    `INSERT INTO scenario
       (id, name, description, created_by, created_at, updated_by, updated_at,
        base_fingerprint, base, plan)
     VALUES ($1, $2, $3, $4, $5, $4, $5, $6, $7::jsonb, $7::jsonb)`,
    [s.id, s.name, s.description, s.sub, s.at, s.fingerprint, doc],
  );
  const created = await readScenario(db, s.id);
  if (created === null) throw new Error('createScenario: the row it inserted is not there');
  return summaryOf(created);
}

export type ScenarioWrite =
  | { readonly status: 'ok'; readonly rev: number }
  | { readonly status: 'conflict'; readonly rev: number }
  | { readonly status: 'missing' };

export interface ScenarioPatch {
  readonly name?: string;
  readonly description?: string;
  readonly archived?: boolean;
  /** The edited plan, already parsed by db/wire.ts's `parseSnapshot`. */
  readonly plan?: AppState;
}

/**
 * Change a scenario if it is still at `ifRev`. One statement: the revision
 * check and the write cannot be separated by another writer.
 */
export async function updateScenario(
  db: Queryable,
  id: string,
  ifRev: number,
  patch: ScenarioPatch,
  sub: string,
  at: string,
): Promise<ScenarioWrite> {
  const sets: string[] = ['rev = rev + 1', 'updated_by = $3', 'updated_at = $4'];
  const params: unknown[] = [id, ifRev, sub, at];
  const add = (column: string, value: unknown, cast = '') => {
    params.push(value);
    sets.push(`${column} = $${params.length}${cast}`);
  };
  if (patch.name !== undefined) add('name', patch.name);
  if (patch.description !== undefined) add('description', patch.description);
  if (patch.archived !== undefined) add('archived', patch.archived);
  if (patch.plan !== undefined) add('plan', JSON.stringify(patch.plan), '::jsonb');

  const updated = await db.query<{ rev: number }>(
    `UPDATE scenario SET ${sets.join(', ')} WHERE id = $1 AND rev = $2 RETURNING rev`,
    params,
  );
  if (updated[0] !== undefined) return { status: 'ok', rev: Number(updated[0].rev) };
  const [current] = await db.query<{ rev: number }>('SELECT rev FROM scenario WHERE id = $1', [id]);
  return current === undefined
    ? { status: 'missing' }
    : { status: 'conflict', rev: Number(current.rev) };
}

/** Delete a scenario. True when a row went. */
export async function deleteScenario(db: Queryable, id: string): Promise<boolean> {
  const gone = await db.query<{ id: string }>('DELETE FROM scenario WHERE id = $1 RETURNING id', [
    id,
  ]);
  return gone.length > 0;
}

/**
 * Record that the scenario was applied to the live plan, at the live store
 * revision the apply's save produced. Does not bump `rev`: applying changes the
 * live plan, not the scenario, and an editor open on it must not 409 for it.
 */
export async function markApplied(
  db: Queryable,
  id: string,
  sub: string,
  at: string,
  revision: number,
): Promise<boolean> {
  const rows = await db.query<{ id: string }>(
    `UPDATE scenario SET applied_at = $2, applied_by = $3, applied_revision = $4
      WHERE id = $1 RETURNING id`,
    [id, at, sub, revision],
  );
  return rows.length > 0;
}
