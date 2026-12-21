// Delivery Monitor's writes, against the store. The feed it reads is derived,
// not stored: server/monitor.ts.
//
// THE WRITES ARE ROW-LEVEL, and they are the only writes these three tables get.
// `devops_tag_rule`, `burn_archive` and `delivery_config` left CLEAR_ORDER in A3
// (db/snapshot.ts `MONITOR_TABLES`), so a Financials autosave no longer deletes
// and re-inserts them from whatever its tab last saw. Before A3 a Financials
// editor's stale tab could undo a tag rule made a minute earlier on the Monitor.
//
// SERIALISED ON THE `delivery_config` ROW. Each op reads the current list,
// applies the pure rule from src/domain/monitor.ts and rewrites that one table
// (order is `seq`, and a replaced rule keeps its position). Two Monitor editors
// at once would otherwise both read the same list and the second write would
// drop the first one's change. `SELECT ... FOR UPDATE` on the singleton makes
// the second wait for the first, then read what it wrote. The tables hold tens
// of rows, so rewriting one is cheaper than reasoning about per-row seq gaps.
//
// NO REVISION. The Monitor's settings are not in the snapshot's revision any
// more, and nothing else conflicts with them: the last op to commit wins, as
// it does for a Timelines board row.

import type { PgConnection, PgDatabase } from './pg.ts';
import { writeMonitorSettings } from './monitorSettings.ts';
import { applyMonitorOp, type MonitorOp, type MonitorSettings } from '../src/domain/monitor.ts';

/** The Monitor's settings as stored, read inside `tx` after the singleton is locked. */
async function readSettings(tx: PgConnection): Promise<MonitorSettings> {
  const config = await tx.query<{ md_per_sp: number | string }>(
    'SELECT md_per_sp FROM delivery_config WHERE id = 1 FOR UPDATE',
  );
  const first = config[0];
  if (first === undefined) throw new Error('readSettings: `delivery_config` is empty');
  const rules = await tx.query<{ tag: string; project_name: string | null }>(
    'SELECT tag, project_name FROM devops_tag_rule ORDER BY seq',
  );
  const archive = await tx.query<{ project_name: string }>(
    'SELECT project_name FROM burn_archive ORDER BY seq',
  );
  return {
    tagRules: rules.map((r) => ({ tag: r.tag, projectName: r.project_name })),
    burnArchive: archive.map((r) => ({ projectName: r.project_name })),
    deliveryConfig: { mdPerSp: Number(first.md_per_sp) },
  };
}

/**
 * Apply one op to the stored settings. Resolves whether anything was written:
 * an op that changes nothing (a rule identical to the stored one, an archive of
 * a name already archived) writes nothing, as the store's slice did.
 */
export async function applyMonitorOpToStore(db: PgDatabase, op: MonitorOp): Promise<boolean> {
  return db.transact(async (tx) => {
    const before = await readSettings(tx);
    const after = applyMonitorOp(before, op);
    if (after === before) return false;
    await writeMonitorSettings(tx, after, before);
    return true;
  });
}
