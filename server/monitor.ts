// Delivery Monitor's feed, read from the store.
//
// THE FEED IS DERIVED, NOT STORED. It reads the same snapshot the Financials
// pages read and runs the same cost engine over it, then keeps only what
// src/domain/monitor.ts lists (`monitorFeedOf`): names, months, WO codes and
// quoted man-days per project, plus the Monitor's own settings. The rates,
// contract values and people that computed `quotedMD` stay on the server. One
// snapshot read per request, the same as GET /api/state.
//
// HERE AND NOT IN db/, because the cost engine is browser code with `@/`
// imports and db/ must load under plain Node (db/portability.test.ts). The
// writes need no engine, so they stay in db/monitor.ts.

import { assembleSnapshot, hasSnapshot } from '../db/snapshot.ts';
import type { Queryable } from '../db/pg.ts';
import { monitorFeedOf, type MonitorFeed } from '../src/domain/monitor.ts';
import { computeCost } from '../src/engine/cost.ts';
import { quotedMDByProject } from '../src/derive/project.ts';

/** The Monitor's feed, or null when the store holds no snapshot yet. */
export async function readMonitorFeed(db: Queryable): Promise<MonitorFeed | null> {
  if (!(await hasSnapshot(db))) return null;
  const { data } = await assembleSnapshot(db);
  const quoted = quotedMDByProject(data.projects, computeCost(data), data.rateConfig.baselineRate);
  return monitorFeedOf(data, quoted);
}
