// The Weekly roster export's two reads (RQ-0012): one quarter's people with
// their skill, and -- only for a caller allowed to read addresses -- the work
// email each of them can be matched to. Read by
// app/api/team/roster/export/route.ts.
//
// NO MONEY. Name, area and skill profile name are what View on any Financials
// page already sends in /api/state; nothing here selects from rate_config, an
// allocation or a contract table, and the export has no FTE or cost column.
//
// ROSTER ORDER, NOT GRID ORDER. Rows come back in `resource.seq`, which is the
// position in `AppState.resources` the store and the grid read. Grouping into
// area sections and clustering by skill is the grid's own rule
// (src/views/Capacity/areaSections.ts, `gridOrder`), applied by the route, so
// the file and the screen cannot sort two ways. `skillOrder` is carried for it.
//
// EMAILS ARE A SECOND QUERY, NEVER A COLUMN OF THE FIRST. An address lives in
// tl_person_email (migration 0013), which only Planning settings Edit may read
// (PRODUCT.md, "Privacy exception"). Keeping the join in its own function means
// a caller without that grant runs no statement that selects one. Nothing links
// a Financials `resource` to a Project Planning `tl_person`, so the join is by
// name, case-insensitively and trimmed: `tl_person.full_name` first, then
// `tl_person.name` (unique ignoring case, migration 0011). Two people sharing a
// full name is ambiguous and gives no address rather than a guess, and so does
// no match at all.
//
// PORTABLE: runs under bare `node` like everything under db/ (relative `.ts`
// imports only).

import type { Queryable } from './pg.ts';

export interface RosterExportRow {
  id: string;
  name: string;
  area: string;
  /** The skill profile name: what "Role" means in Financials. '' if none. */
  role: string;
  /** The skill profile's display order, for the grid's clustering. */
  skillOrder: number;
}

/** One quarter's roster, in roster (`seq`) order. An unknown quarter is []. */
export async function readRosterForExport(
  db: Queryable,
  quarterKey: string,
): Promise<RosterExportRow[]> {
  const rows = await db.query<{
    id: string;
    name: string;
    area: string;
    role: string | null;
    skill_order: number | null;
  }>(
    `SELECT r.id, r.name, r.area, s.name AS role, s.ord AS skill_order
       FROM resource r
       JOIN resource_quarter rq ON rq.resource_id = r.id AND rq.quarter_key = $1
       LEFT JOIN skill_profile s ON s.id = r.skill_profile_id
      ORDER BY r.seq`,
    [quarterKey],
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    area: r.area,
    role: r.role ?? '',
    skillOrder: Number(r.skill_order ?? 0),
  }));
}

/**
 * The work email for each person on the quarter's roster who matches exactly
 * one Project Planning person, by resource id. People with no match, an
 * ambiguous match or a matched person without an address are absent.
 *
 * Call only for a caller holding Planning settings Edit.
 */
export async function readRosterEmails(
  db: Queryable,
  quarterKey: string,
): Promise<Record<string, string>> {
  const rows = await db.query<{
    resource_id: string;
    person_id: string | null;
    by_full_name: boolean;
    email: string | null;
  }>(
    `SELECT r.id AS resource_id, p.id AS person_id,
            COALESCE(lower(btrim(p.full_name)) = lower(btrim(r.name)), false) AS by_full_name,
            e.email
       FROM resource r
       JOIN resource_quarter rq ON rq.resource_id = r.id AND rq.quarter_key = $1
       LEFT JOIN tl_person p
         ON lower(btrim(p.full_name)) = lower(btrim(r.name))
         OR lower(p.name) = lower(btrim(r.name))
       LEFT JOIN tl_person_email e ON e.person_id = p.id`,
    [quarterKey],
  );

  const byResource = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = byResource.get(row.resource_id);
    if (list) list.push(row);
    else byResource.set(row.resource_id, [row]);
  }

  const out: Record<string, string> = {};
  for (const [resourceId, matches] of byResource) {
    const people = matches.filter((m) => m.person_id !== null);
    const byFullName = people.filter((m) => m.by_full_name);
    // Full name first; only when no full name matches does the short name count.
    const pool = byFullName.length > 0 ? byFullName : people;
    if (pool.length !== 1) continue;
    const email = pool[0].email;
    if (email !== null) out[resourceId] = email;
  }
  return out;
}
