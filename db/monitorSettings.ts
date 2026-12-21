// Writing the Monitor's settings tables, for db/monitor.ts (one op) and
// db/snapshot.ts (a full copy). Its own module so the two can share it without
// importing each other.

import type { PgConnection } from './pg.ts';
import type { MonitorSettings } from '../src/domain/monitor.ts';

/**
 * Replace the Monitor's settings tables with `settings`, inside `tx`. Each table
 * is rewritten only when `before` says it changed.
 *
 * Also the path a full copy takes (db/snapshot.ts `writeSnapshot` with
 * `monitor: 'replace'`), so a seed, a push of live data or a fidelity check
 * carries the Monitor's settings the way it always did.
 */
export async function writeMonitorSettings(
  tx: PgConnection,
  settings: MonitorSettings,
  before?: MonitorSettings,
): Promise<void> {
  if (before === undefined || settings.tagRules !== before.tagRules) {
    await tx.query('DELETE FROM devops_tag_rule');
    if (settings.tagRules.length > 0) {
      await tx.query(
        `INSERT INTO devops_tag_rule (tag, project_name, seq)
         SELECT * FROM unnest($1::text[], $2::text[], $3::integer[])`,
        [
          settings.tagRules.map((r) => r.tag),
          settings.tagRules.map((r) => r.projectName),
          settings.tagRules.map((_, seq) => seq),
        ],
      );
    }
  }
  if (before === undefined || settings.burnArchive !== before.burnArchive) {
    await tx.query('DELETE FROM burn_archive');
    if (settings.burnArchive.length > 0) {
      await tx.query(
        `INSERT INTO burn_archive (project_name, seq)
         SELECT * FROM unnest($1::text[], $2::integer[])`,
        [settings.burnArchive.map((b) => b.projectName), settings.burnArchive.map((_, seq) => seq)],
      );
    }
  }
  if (before === undefined || settings.deliveryConfig !== before.deliveryConfig) {
    await tx.query(
      `INSERT INTO delivery_config (id, md_per_sp) VALUES (1, $1)
       ON CONFLICT (id) DO UPDATE SET md_per_sp = EXCLUDED.md_per_sp`,
      [settings.deliveryConfig.mdPerSp],
    );
  }
}
