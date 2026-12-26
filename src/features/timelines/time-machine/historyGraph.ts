// The time machine's history graph: the version list turned into rows and edges.
// Pure, no React.
//
// A VERSION IS THE BOARD BEFORE AN EDITING SESSION, so a version's parent is the
// version before it, with one exception: after a `restore` version R the board was
// put back to R's target, so the next version (and "Now", if R is the newest)
// hangs off that target. The path from Now back through parents is the main line;
// every version off it was thrown away by a restore and is DROPPED. A connected
// run of dropped versions is one branch, drawn on a lane of its own.
//
// A restore whose target is older than the list forks below the window ('below');
// one that names no target at all (a restore from before the id was stamped whose
// time matches nothing, or carries none) draws no branch: the history stays linear
// and the event row says so. That is the honest fallback, not an expected case.
//
// Restore events are rows of their own, always on lane 0. The main line passes
// through them; edges run between versions only.

import type { IsoInstant, TlBaselineMeta, TlBoardVersionMeta } from '@/domain/timelines';
import { dayHeading, dayOf } from '../activity/activityModel';

export type HistoryItem =
  | { kind: 'now'; key: 'now'; rowCount: number | null }
  | { kind: 'day'; key: string; heading: string }
  | {
      kind: 'restore';
      key: string;
      actorName: string;
      target: 'listed' | 'expired' | 'unknown';
      targetAt: IsoInstant | null;
    }
  | {
      kind: 'version';
      key: string;
      version: TlBoardVersionMeta;
      lane: number;
      dropped: boolean;
      droppedBy: string | null;
      branchEnd: boolean;
      baselines: TlBaselineMeta[];
    };

export interface HistoryEdge {
  /** The child (newer) item's key. */
  from: string;
  /** The parent's key, or 'below' when the parent is older than the list. */
  to: string | 'below';
  fromLane: number;
  toLane: number;
  dropped: boolean;
}

export interface HistoryGraph {
  items: HistoryItem[];
  edges: HistoryEdge[];
  laneCount: number;
}

export const ITEM_HEIGHT: Record<HistoryItem['kind'], number> = {
  now: 40,
  day: 32,
  restore: 32,
  version: 40,
};

/** At most three lanes: the main line and two for branches. */
export const MAX_LANE = 2;

const BELOW = 'below';

/** The y centre of each item, from 0. */
export function itemCentres(items: readonly HistoryItem[]): number[] {
  let top = 0;
  return items.map((i) => {
    const h = ITEM_HEIGHT[i.kind];
    const centre = top + h / 2;
    top += h;
    return centre;
  });
}

/**
 * `versions` newest first, as `listVersions` returns them. `items` come out newest
 * first, starting with Now. `liveRowCount` is the board's row count, if known.
 */
export function buildHistory(
  versions: readonly TlBoardVersionMeta[],
  baselines: readonly TlBaselineMeta[],
  liveRowCount: number | null,
  timeZone: string,
): HistoryGraph {
  const oldestFirst = [...versions].reverse();
  const listed = new Set(versions.map((v) => v.id));

  /** Where the board stood after `r` was taken and the restore ran. */
  const afterRestore = (r: TlBoardVersionMeta): string => {
    if (r.restoredToId !== null && listed.has(r.restoredToId)) return r.restoredToId;
    if (r.restoredToId !== null || r.restoredToAt !== null) return BELOW;
    return r.id;
  };
  const targetKind = (r: TlBoardVersionMeta): 'listed' | 'expired' | 'unknown' => {
    if (r.restoredToId !== null && listed.has(r.restoredToId)) return 'listed';
    if (r.restoredToId !== null || r.restoredToAt !== null) return 'expired';
    return 'unknown';
  };

  const parent = new Map<string, string>();
  oldestFirst.forEach((v, i) => {
    const prev = oldestFirst[i - 1];
    if (prev === undefined) parent.set(v.id, BELOW);
    else parent.set(v.id, prev.reason === 'restore' ? afterRestore(prev) : prev.id);
  });
  const newest = versions[0];
  const nowParent =
    newest === undefined ? BELOW : newest.reason === 'restore' ? afterRestore(newest) : newest.id;

  // The main line: Now back through parents.
  const main = new Set<string>();
  for (let p = nowParent; p !== BELOW && !main.has(p); p = parent.get(p) ?? BELOW) main.add(p);
  const dropped = new Set(versions.filter((v) => !main.has(v.id)).map((v) => v.id));

  // Branches: connected runs of dropped versions.
  const component = new Map<string, number>();
  const members: string[][] = [];
  for (const v of oldestFirst) {
    if (!dropped.has(v.id)) continue;
    const p = parent.get(v.id)!;
    const c = component.get(p);
    if (c !== undefined) {
      component.set(v.id, c);
      members[c]!.push(v.id);
    } else {
      component.set(v.id, members.length);
      members.push([v.id]);
    }
  }
  const byId = new Map(versions.map((v) => [v.id, v]));
  const hasDroppedChild = new Set<string>();
  for (const id of dropped) {
    const p = parent.get(id)!;
    if (dropped.has(p)) hasDroppedChild.add(p);
  }

  // Rows, newest first. Day heading, then the restore event, then the version.
  const items: HistoryItem[] = [{ kind: 'now', key: 'now', rowCount: liveRowCount }];
  const index = new Map<string, number>();
  const baselineHome = new Map<string, TlBaselineMeta[]>();
  for (const b of baselines) {
    const host = versions.find((v) => Date.parse(v.takenAt) <= Date.parse(b.createdAt));
    if (host === undefined) continue;
    const list = baselineHome.get(host.id) ?? [];
    list.push(b);
    baselineHome.set(host.id, list);
  }
  /** The newest restore in the branch threw it away (members are oldest first). */
  const droppedBy = (id: string): string | null => {
    const r = members[component.get(id)!]!.map((m) => byId.get(m)!)
      .filter((m) => m.reason === 'restore')
      .pop();
    return r === undefined ? null : (r.actorName ?? 'Former user');
  };
  let lastDay: string | null = null;
  for (const v of versions) {
    const day = dayOf(v.takenAt, timeZone);
    if (day !== lastDay) {
      items.push({ kind: 'day', key: `day-${day}`, heading: dayHeading(day) });
      lastDay = day;
    }
    if (v.reason === 'restore') {
      const kind = targetKind(v);
      items.push({
        kind: 'restore',
        key: `restore-${v.id}`,
        actorName: v.actorName ?? 'Former user',
        target: kind,
        targetAt: kind === 'listed' ? (byId.get(v.restoredToId!)?.takenAt ?? null) : v.restoredToAt,
      });
    }
    index.set(v.id, items.length);
    items.push({
      kind: 'version',
      key: v.id,
      version: v,
      lane: 0,
      dropped: dropped.has(v.id),
      droppedBy: dropped.has(v.id) ? droppedBy(v.id) : null,
      branchEnd: dropped.has(v.id) && !hasDroppedChild.has(v.id),
      baselines: baselineHome.get(v.id) ?? [],
    });
  }
  index.set('now', 0);

  // Lanes, greedily over each branch's vertical span (tip row to fork row).
  const spans = members.map((ids) => {
    const top = Math.min(...ids.map((id) => index.get(id)!));
    const forkParents = ids.map((id) => parent.get(id)!).filter((p) => !dropped.has(p));
    const bottom = Math.max(
      ...forkParents.map((p) => (p === BELOW ? items.length : (index.get(p) ?? items.length))),
    );
    return { ids, top, bottom };
  });
  const laneOf = new Map<number, number>();
  const taken: { lane: number; top: number; bottom: number }[] = [];
  [...spans.keys()]
    .sort((a, b) => spans[a]!.top - spans[b]!.top)
    .forEach((c) => {
      const s = spans[c]!;
      let lane = 1;
      while (
        lane < MAX_LANE &&
        taken.some((t) => t.lane === lane && t.top < s.bottom && s.top < t.bottom)
      ) {
        lane += 1;
      }
      taken.push({ lane, top: s.top, bottom: s.bottom });
      laneOf.set(c, lane);
    });
  let laneCount = 1;
  for (const it of items) {
    if (it.kind !== 'version' || !it.dropped) continue;
    it.lane = laneOf.get(component.get(it.key)!)!;
    laneCount = Math.max(laneCount, it.lane + 1);
  }
  const laneOfKey = (key: string): number => {
    const it = items[index.get(key) ?? -1];
    return it !== undefined && it.kind === 'version' ? it.lane : 0;
  };

  const edges: HistoryEdge[] = [
    { from: 'now', to: nowParent, fromLane: 0, toLane: laneOfKey(nowParent), dropped: false },
  ];
  for (const v of versions) {
    const p = parent.get(v.id)!;
    edges.push({
      from: v.id,
      to: p,
      fromLane: laneOfKey(v.id),
      toLane: p === BELOW ? 0 : laneOfKey(p),
      dropped: dropped.has(v.id),
    });
  }
  return { items, edges, laneCount };
}

/** Lane 0's x, and the distance between lanes (4 px grid). */
export const LANE_X0 = 20;
export const LANE_PITCH = 24;

/** The gutter the rows leave for the graph: its lanes plus 28 px of air on the right. */
export const gutterFor = (laneCount: number): number =>
  LANE_X0 + Math.max(0, laneCount - 1) * LANE_PITCH + 28;
