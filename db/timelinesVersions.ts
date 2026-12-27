// Board versions: the Project Planning time machine (RQ-0004). What a version
// holds, when the op applier takes one, how the list and a summary are read,
// and the pure diff that turns the live board back into a version. The restore
// itself, which feeds that diff through the applier, is db/timelinesRestore.ts
// (it imports db/timelinesOps.ts, which imports this file).
//
// A VERSION IS THE STATE JUST BEFORE AN EDITING SESSION: board fields, live
// rows, dependencies and quotation links. Baselines are left out on purpose:
// they are named, deliberate records with their own delete, and putting one
// back would resurrect a baseline somebody removed. Workspace data (people,
// areas, budget groups, settings) is not per board and is not versioned.
//
// A SESSION is one actor's writes to one board with no gap over 30 minutes and
// no write by anyone else in between. The test is one read of the board's
// latest tl_change row, by primary key, under the board lock the batch already
// holds, so two batches can never both decide they opened the session.
//
// RESTORE IS A DIFF, NOT AN OVERWRITE. `diffToOps` emits ordinary board ops,
// so every rule of the applier -- depth, numbering, ADO uniqueness, cockpit
// access for links, people that still exist -- still applies; the changes land
// in tl_change, so other tabs follow through the feed and Activity shows them.
// The diff simulates the applier's structural rules in memory to order moves,
// restores and creations so that each is valid when it runs; whatever the
// simulation cannot place is still emitted and comes back as a refusal.
//
// PORTABLE UNDER BARE NODE (db/portability.test.ts): relative `.ts` imports, no
// enums, no parameter properties, no `@/` aliases.

import { randomBytes } from 'node:crypto';
import type { PgConnection, Queryable } from './pg.ts';
import type { DbTlBoardVersion } from './rows.generated.ts';
import { actorDisplayName, opaqueActorId } from './timelines.ts';
import type {
  TlBoardOp,
  TlBoardVersionMeta,
  TlDependency,
  TlLevel,
  TlPlacement,
  TlQuotationLink,
  TlRow,
  TlRowEditable,
  TlVersionBoard,
  TlVersionPayload,
  TlVersionReason,
  TlVersionRowRef,
  TlVersionSummary,
} from '../src/domain/timelines.ts';
import { TL_KEY_CONTACT_ROLES } from '../src/domain/timelines.ts';

/** An editing session ends after this long without a write by the same person. */
export const SESSION_GAP_MS = 30 * 60 * 1000;

/** Versions are kept, and listed, for this many days. Matches TRASH_RETENTION_DAYS. */
export const VERSION_RETENTION_DAYS = 30;

/**
 * The board fields a version keeps, in display order. Versions taken before
 * 0017 hold a `leadId` and no key contacts: `leadId` is not listed, so it is
 * ignored, and a field the version lacks is left as it is (`boardFieldDiffers`).
 */
export const VERSION_BOARD_FIELDS: readonly (keyof TlVersionBoard)[] = [
  'name',
  'functionalContactId',
  'backendContactId',
  'frontendContactId',
  'plannedMdTenths',
  'budgetGroupId',
  'dependencyMode',
  'workingDays',
  'adoFeatureId',
  'adoAreaPath',
];

/** Board fields that name a person or group: each is restored in an op of its own. */
const BOARD_OWN_OP_FIELDS: ReadonlySet<keyof TlVersionBoard> = new Set([
  ...TL_KEY_CONTACT_ROLES.map((r) => r.field),
  'budgetGroupId' as const,
]);

/**
 * Whether a versioned board field differs between the live board and a
 * version. A field the version does not hold (taken before the field existed)
 * never differs: restoring an old version leaves it alone.
 */
const boardFieldDiffers = (
  current: TlVersionBoard,
  target: TlVersionBoard,
  f: keyof TlVersionBoard,
): boolean => target[f] !== undefined && !same(current[f], target[f]);

/** Row fields a restore writes with row.update. Owners and the ADO id go separately. */
const ROW_PLAIN_FIELDS: readonly (keyof TlRowEditable)[] = [
  'name',
  'color',
  'status',
  'statusOverride',
  'start',
  'end',
  'pct',
  'effortTenths',
  'milestone',
  'tags',
];

const ROW_FIELDS: readonly (keyof TlRowEditable)[] = [
  ...ROW_PLAIN_FIELDS,
  'ownerId',
  'coOwnerId',
  'adoId',
];

const json = (v: unknown): string => JSON.stringify(v === undefined ? null : v);
const same = (a: unknown, b: unknown): boolean => json(a) === json(b);

export const versionCutoff = (now: string): string =>
  new Date(Date.parse(now) - VERSION_RETENTION_DAYS * 86_400_000).toISOString();

// ---------------------------------------------------------------------------
// Capture
// ---------------------------------------------------------------------------

/** The board's editable state, live rows only, in a stable order. */
export function capturePayload(state: {
  /** A TlBoard, or a version's board: only the versioned fields are read. */
  board: TlVersionBoard;
  rows: Iterable<TlRow>;
  deps: Iterable<TlDependency>;
  links: Iterable<TlQuotationLink>;
}): TlVersionPayload {
  const b = state.board;
  const board: TlVersionBoard = {
    name: b.name,
    functionalContactId: b.functionalContactId,
    backendContactId: b.backendContactId,
    frontendContactId: b.frontendContactId,
    plannedMdTenths: b.plannedMdTenths,
    budgetGroupId: b.budgetGroupId,
    dependencyMode: b.dependencyMode,
    workingDays: b.workingDays,
    adoFeatureId: b.adoFeatureId,
    adoAreaPath: b.adoAreaPath,
  };
  const rows = [...state.rows]
    .filter((r) => r.deletedAt === null)
    .map((r) => ({ ...r, tags: [...r.tags] }))
    .sort((a, b2) => a.num - b2.num);
  const live = new Set(rows.map((r) => r.id));
  const deps = [...state.deps]
    .filter((d) => live.has(d.predId) && live.has(d.succId))
    .map((d) => ({ ...d }))
    .sort((a, b2) => (a.id < b2.id ? -1 : a.id > b2.id ? 1 : 0));
  const links = [...state.links].map((l) => ({ ...l })).sort((a, b2) => a.position - b2.position);
  return { board, rows, deps, links };
}

/**
 * Does a batch by `actor` at `now` open a new editing session on this board?
 * Yes when the board has no change yet, or its latest change is by someone
 * else, or is older than SESSION_GAP_MS. Call it under the board lock.
 */
export async function isNewSession(
  tx: Queryable,
  boardId: string,
  actor: string | null,
  now: string,
): Promise<boolean> {
  const last = await tx.query<{ actor: string | null; at: string }>(
    `SELECT actor, at FROM tl_change
      WHERE scope = 'board' AND scope_id = $1
      ORDER BY rev DESC, seq DESC LIMIT 1`,
    [boardId],
  );
  const row = last[0];
  if (row === undefined) return true;
  if (row.actor !== actor) return true;
  return Date.parse(now) - Date.parse(row.at) > SESSION_GAP_MS;
}

export interface NewVersion {
  boardId: string;
  rev: number;
  takenAt: string;
  actor: string | null;
  reason: TlVersionReason;
  payload: TlVersionPayload;
}

/** Store a version; its id. */
export async function insertVersion(tx: PgConnection, v: NewVersion): Promise<string> {
  const id = randomBytes(16).toString('base64url');
  await tx.query(
    `INSERT INTO tl_board_version (id, board_id, rev, taken_at, actor, reason, row_count, payload)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
    [
      id,
      v.boardId,
      v.rev,
      v.takenAt,
      v.actor,
      v.reason,
      v.payload.rows.length,
      JSON.stringify(v.payload),
    ],
  );
  return id;
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

type VersionRow = Omit<DbTlBoardVersion, 'payload'> & {
  user_sub: string | null;
  email: string | null;
  /** Only `listVersions` reads these: the diff of the restore's own change rows. */
  restored_to_at?: string | null;
  restored_to_id?: string | null;
};

function metaFromDb(r: VersionRow): TlBoardVersionMeta {
  return {
    id: r.id,
    boardId: r.board_id,
    rev: r.rev,
    takenAt: r.taken_at,
    actor: opaqueActorId(r.actor),
    actorName: actorDisplayName(r.actor, r.user_sub !== null, r.email),
    reason: r.reason as TlVersionReason,
    rowCount: r.row_count,
    restoredToId: r.restored_to_id ?? null,
    restoredToAt: r.restored_to_at ?? null,
  };
}

const META_COLUMNS = `v.id, v.board_id, v.rev, v.taken_at, v.actor, v.reason, v.row_count,
  u.sub AS user_sub, u.email`;

/** The board's versions of the last 30 days, newest first. No payloads. */
export async function listVersions(
  db: Queryable,
  boardId: string,
  now: string,
): Promise<TlBoardVersionMeta[]> {
  // A restore's own change rows sit at rev + 1 (the version holds the rev before the batch) and
  // carry the target. Older restores carry only its time (`restoredTo`), never its id.
  const rows = await db.query<VersionRow>(
    `SELECT ${META_COLUMNS},
            rc.diff->>'restoredTo' AS restored_to_at, rc.diff->>'restoredToId' AS restored_to_id
       FROM tl_board_version v LEFT JOIN app_user u ON u.sub = v.actor
       LEFT JOIN LATERAL (
         SELECT c.diff FROM tl_change c
          WHERE c.scope = 'board' AND c.scope_id = v.board_id AND c.rev = v.rev + 1
            AND c.diff ? 'restoredTo'
          ORDER BY c.seq LIMIT 1
       ) rc ON v.reason = 'restore'
      WHERE v.board_id = $1 AND v.taken_at >= $2
      ORDER BY v.taken_at DESC, v.rev DESC, v.id`,
    [boardId, versionCutoff(now)],
  );
  const list = rows.map(metaFromDb);
  // Rows come newest first, so the first match on a tied time is the highest rev.
  for (const v of list) {
    if (v.restoredToId !== null || v.restoredToAt === null) continue;
    v.restoredToId = list.find((o) => o.takenAt === v.restoredToAt)?.id ?? null;
  }
  return list;
}

/** One version of this board, with its payload, if it is younger than 30 days. */
export async function readVersion(
  db: Queryable,
  boardId: string,
  versionId: string,
  now: string,
): Promise<{ meta: TlBoardVersionMeta; payload: TlVersionPayload } | null> {
  const rows = await db.query<VersionRow & { payload: unknown }>(
    `SELECT ${META_COLUMNS}, v.payload
       FROM tl_board_version v LEFT JOIN app_user u ON u.sub = v.actor
      WHERE v.id = $1 AND v.board_id = $2 AND v.taken_at >= $3`,
    [versionId, boardId, versionCutoff(now)],
  );
  const r = rows[0];
  if (r === undefined) return null;
  const payload = (
    typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload
  ) as TlVersionPayload;
  return { meta: metaFromDb(r), payload };
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

const ref = (r: TlRow): TlVersionRowRef => ({ id: r.id, num: r.num, name: r.name });

function rowDiffers(a: TlRow, b: TlRow): boolean {
  if (a.parentId !== b.parentId || a.level !== b.level || a.position !== b.position) return true;
  return ROW_FIELDS.some((f) => !same(a[f], b[f]));
}

function depDiffers(a: TlDependency, b: TlDependency): boolean {
  return (
    a.predId !== b.predId ||
    a.succId !== b.succId ||
    a.type !== b.type ||
    a.lagDays !== b.lagDays ||
    a.strictness !== b.strictness
  );
}

/** What restoring `target` would do to the live board `current`. */
export function versionSummary(
  meta: TlBoardVersionMeta,
  current: TlVersionPayload,
  target: TlVersionPayload,
): TlVersionSummary {
  const now = new Map(current.rows.filter((r) => r.deletedAt === null).map((r) => [r.id, r]));
  const then = new Map(target.rows.map((r) => [r.id, r]));
  const byNum = (a: TlVersionRowRef, b: TlVersionRowRef) => a.num - b.num;
  const added = target.rows
    .filter((r) => !now.has(r.id))
    .map(ref)
    .sort(byNum);
  const removed = [...now.values()]
    .filter((r) => !then.has(r.id))
    .map(ref)
    .sort(byNum);
  const changed = target.rows
    .filter((r) => {
      const live = now.get(r.id);
      return live !== undefined && rowDiffers(live, r);
    })
    .map(ref)
    .sort(byNum);
  const depsNow = new Map(current.deps.map((d) => [d.id, d]));
  const depsThen = new Map(target.deps.map((d) => [d.id, d]));
  let depAdded = 0;
  let depChanged = 0;
  for (const d of target.deps) {
    const live = depsNow.get(d.id);
    if (live === undefined) depAdded += 1;
    else if (depDiffers(live, d)) depChanged += 1;
  }
  const depRemoved = current.deps.filter((d) => !depsThen.has(d.id)).length;
  const linksNow = new Set(current.links.map((l) => l.projectId));
  const linksThen = new Set(target.links.map((l) => l.projectId));
  return {
    version: meta,
    rows: { added, removed, changed },
    deps: { added: depAdded, removed: depRemoved, changed: depChanged },
    links: {
      added: target.links.map((l) => l.projectId).filter((p) => !linksNow.has(p)),
      removed: current.links.map((l) => l.projectId).filter((p) => !linksThen.has(p)),
    },
    boardFields: VERSION_BOARD_FIELDS.filter((f) =>
      boardFieldDiffers(current.board, target.board, f),
    ),
    rowDates: target.rows.map((r) => ({
      rowId: r.id,
      start: r.start,
      end: r.end,
      effortTenths: r.effortTenths,
      status: r.status,
      pct: r.pct,
    })),
  };
}

// ---------------------------------------------------------------------------
// The diff: live board -> version, as ordinary board ops
// ---------------------------------------------------------------------------

/** The live board as the diff needs it: soft-deleted rows included, so they can be restored. */
export interface DiffCurrent {
  board: TlVersionBoard;
  /** Every row the board still stores, soft-deleted ones included. */
  rows: TlRow[];
  deps: TlDependency[];
  links: TlQuotationLink[];
}

interface SimRow {
  row: TlRow;
  live: boolean;
  /** The deletion stamp the applier matches on restore; 'batch' for rows this diff deleted. */
  stamp: string | null;
}

/**
 * A small mirror of the applier's structural rules (db/timelinesOps.ts
 * placementCheck, rowMove, rowDelete, rowRestore, dropFamilyLinks), so the
 * diff can order its ops. It tracks placement and liveness only; field values
 * are compared against the rows as they were before the batch.
 */
class Sim {
  rows = new Map<string, SimRow>();
  deps = new Map<string, TlDependency>();
  dropped = new Set<string>();

  constructor(current: DiffCurrent) {
    for (const r of current.rows) {
      this.rows.set(r.id, { row: { ...r }, live: r.deletedAt === null, stamp: r.deletedAt });
    }
    for (const d of current.deps) this.deps.set(d.id, { ...d });
  }

  isLive(id: string | null): boolean {
    return id !== null && this.rows.get(id)?.live === true;
  }

  children(id: string, live: boolean): SimRow[] {
    const out: SimRow[] = [];
    for (const s of this.rows.values()) {
      if (s.row.parentId === id && (!live || s.live)) out.push(s);
    }
    return out;
  }

  /** Descendants, parents before children; `filter` prunes a branch. */
  descendants(id: string, live: boolean, filter?: (s: SimRow) => boolean): SimRow[] {
    const out: SimRow[] = [];
    const walk = (p: string) => {
      for (const c of this.children(p, live)) {
        if (filter !== undefined && !filter(c)) continue;
        out.push(c);
        walk(c.row.id);
      }
    };
    walk(id);
    return out;
  }

  isAncestor(a: string, b: string): boolean {
    let cur = this.rows.get(b)?.row.parentId ?? null;
    const seen = new Set<string>();
    while (cur !== null && !seen.has(cur)) {
      if (cur === a) return true;
      seen.add(cur);
      cur = this.rows.get(cur)?.row.parentId ?? null;
    }
    return false;
  }

  placementOk(to: TlPlacement): boolean {
    if ((to.level === 1) !== (to.parentId === null)) return false;
    if (to.parentId === null) return true;
    const parent = this.rows.get(to.parentId);
    return parent !== undefined && parent.live && parent.row.level === to.level - 1;
  }

  canMove(id: string, to: TlPlacement): boolean {
    const s = this.rows.get(id);
    if (s === undefined || !s.live) return false;
    if (!this.placementOk(to)) return false;
    const subtree = this.descendants(id, true);
    if (
      to.parentId !== null &&
      (to.parentId === id || subtree.some((d) => d.row.id === to.parentId))
    ) {
      return false;
    }
    const delta = to.level - s.row.level;
    return !subtree.some((d) => d.row.level + delta > 3 || d.row.level + delta < 1);
  }

  move(id: string, to: TlPlacement): void {
    const s = this.rows.get(id)!;
    const delta = to.level - s.row.level;
    for (const d of this.descendants(id, true)) {
      d.row = { ...d.row, level: (d.row.level + delta) as TlLevel };
    }
    s.row = { ...s.row, parentId: to.parentId, level: to.level, position: to.position };
    for (const dep of [...this.deps.values()]) {
      if (this.isAncestor(dep.predId, dep.succId) || this.isAncestor(dep.succId, dep.predId)) {
        this.deps.delete(dep.id);
        this.dropped.add(dep.id);
      }
    }
  }

  canRestore(id: string): boolean {
    const s = this.rows.get(id);
    if (s === undefined || s.live) return false;
    if (s.row.parentId === null) return s.row.level === 1;
    const parent = this.rows.get(s.row.parentId);
    return parent !== undefined && parent.live && parent.row.level === s.row.level - 1;
  }

  restore(id: string): void {
    const s = this.rows.get(id)!;
    const stamp = s.stamp;
    const set = [s, ...this.descendants(id, false, (d) => !d.live && d.stamp === stamp)];
    for (const r of set) {
      r.live = true;
      r.stamp = null;
    }
  }

  remove(id: string): void {
    const s = this.rows.get(id)!;
    const set = [s, ...this.descendants(id, true)];
    const ids = new Set(set.map((r) => r.row.id));
    for (const r of set) {
      r.live = false;
      r.stamp = 'batch';
    }
    for (const dep of [...this.deps.values()]) {
      if (ids.has(dep.predId) || ids.has(dep.succId)) this.deps.delete(dep.id);
    }
  }
}

const placementOf = (r: Pick<TlRow, 'parentId' | 'level' | 'position'>): TlPlacement => ({
  parentId: r.parentId,
  level: r.level,
  position: r.position,
});

const samePlacement = (a: TlPlacement, b: TlPlacement): boolean =>
  a.parentId === b.parentId && a.level === b.level && a.position === b.position;

/**
 * The ops that turn `current` into `target`, in an order the applier accepts:
 * dependency removals; removals of rows nothing in the version hangs under;
 * restores, creations (original ids) and moves, interleaved top-down until
 * nothing more can be placed; the remaining removals; field updates; ADO ids
 * (cleared, then set, so a swap never trips the uniqueness rule); board fields;
 * dependency creations and updates; quotation links.
 *
 * Owners, co-owners, each board key contact and the budget group get an op of
 * their own, so a person or group that no longer exists refuses only that
 * field and the rest of the row still comes back.
 */
export function diffToOps(current: DiffCurrent, target: TlVersionPayload): TlBoardOp[] {
  const ops: TlBoardOp[] = [];
  const sim = new Sim(current);
  const before = new Map(current.rows.map((r) => [r.id, r]));
  const wanted = new Map(target.rows.map((r) => [r.id, r]));
  const targetDeps = new Map(target.deps.map((d) => [d.id, d]));

  // 1. Dependencies the version does not have, or has between other rows.
  for (const d of current.deps) {
    const t = targetDeps.get(d.id);
    if (t === undefined || t.predId !== d.predId || t.succId !== d.succId) {
      ops.push({ kind: 'dep.delete', id: d.id });
      sim.deps.delete(d.id);
    }
  }

  // 2. Live rows the version lacks, when no row of the version (live or not)
  //    sits under them: removing them first frees their numbers and ADO ids.
  const hasWantedBelow = (id: string): boolean =>
    sim.descendants(id, false).some((d) => wanted.has(d.row.id));
  const removable = () =>
    [...sim.rows.values()]
      .filter((s) => s.live && !wanted.has(s.row.id))
      .sort((a, b) => b.row.level - a.row.level || a.row.num - b.row.num);
  const removeFreeOnes = () => {
    for (const s of removable()) {
      if (!s.live || hasWantedBelow(s.row.id)) continue;
      ops.push({ kind: 'row.delete', id: s.row.id });
      sim.remove(s.row.id);
    }
  };
  removeFreeOnes();

  // A soft-deleted row keeps the level it had when it was deleted, while its
  // live parent may have moved to another level since (a move shifts only live
  // descendants). The applier restores a row only under a parent one level up,
  // so move that parent, for now, to a level where the row fits; the loop
  // below moves it on to its own place in the version afterwards.
  const liftParentFor = (id: string): boolean => {
    const row = sim.rows.get(id)!.row;
    if (row.parentId === null || !sim.isLive(row.parentId)) return false;
    const parent = sim.rows.get(row.parentId)!.row;
    const need = row.level - 1;
    if (need < 1) return false;
    const subtree = new Set(sim.descendants(parent.id, true).map((d) => d.row.id));
    const hosts =
      need === 1
        ? [null]
        : [...sim.rows.values()]
            .filter(
              (h) =>
                h.live &&
                h.row.level === need - 1 &&
                h.row.id !== parent.id &&
                !subtree.has(h.row.id),
            )
            .sort((a, b) => a.row.num - b.row.num)
            .map((h) => h.row.id);
    for (const host of hosts) {
      const to: TlPlacement = {
        parentId: host,
        level: need as TlLevel,
        position: parent.position,
      };
      if (!sim.canMove(parent.id, to)) continue;
      ops.push({ kind: 'row.move', id: parent.id, from: placementOf(parent), to });
      sim.move(parent.id, to);
      return sim.canRestore(id);
    }
    return false;
  };

  // 3. Bring back, create and move, top-down, until nothing more can be placed.
  const created = new Set<string>();
  const order = [...target.rows].sort((a, b) => a.level - b.level || a.position - b.position);
  const pending = () =>
    order.filter((t) => {
      const s = sim.rows.get(t.id);
      return s === undefined || !s.live || !samePlacement(placementOf(s.row), placementOf(t));
    });
  for (let progress = true; progress; ) {
    progress = false;
    for (const t of pending()) {
      const s = sim.rows.get(t.id);
      const to = placementOf(t);
      // An earlier step of this pass (a parent's move or restore) may already have placed it.
      if (s !== undefined && s.live && samePlacement(placementOf(s.row), to)) continue;
      if (s === undefined) {
        if (!sim.placementOk(to)) continue;
        const row: TlRow = { ...t, boardId: t.boardId, deletedAt: null };
        ops.push({ kind: 'row.create', row: createSpec(t) });
        sim.rows.set(t.id, { row, live: true, stamp: null });
        created.add(t.id);
        progress = true;
      } else if (!s.live) {
        // Restore the highest deleted ancestor whose parent is live: the
        // applier only restores a row whose parent is live.
        let candidate = t.id;
        for (;;) {
          const parentId = sim.rows.get(candidate)!.row.parentId;
          if (parentId === null || sim.isLive(parentId) || !sim.rows.has(parentId)) break;
          candidate = parentId;
        }
        if (!sim.canRestore(candidate) && !liftParentFor(candidate)) continue;
        ops.push({ kind: 'row.restore', id: candidate });
        sim.restore(candidate);
        // A restore brings back every row deleted with it; the ones the version
        // lacks go again at once, before they can hold a number a later restore wants.
        removeFreeOnes();
        progress = true;
      } else if (sim.canMove(t.id, to)) {
        ops.push({ kind: 'row.move', id: t.id, from: placementOf(s.row), to });
        sim.move(t.id, to);
        // Moving a row out may leave the row it sat under free to go.
        removeFreeOnes();
        progress = true;
      }
    }
  }
  // Whatever could not be placed is still asked for, so the applier says why.
  for (const t of pending()) {
    const s = sim.rows.get(t.id);
    if (s === undefined) {
      ops.push({ kind: 'row.create', row: createSpec(t) });
      created.add(t.id);
    } else if (!s.live) ops.push({ kind: 'row.restore', id: t.id });
    else ops.push({ kind: 'row.move', id: t.id, from: placementOf(s.row), to: placementOf(t) });
  }

  // 4. The rest of the removals, deepest first.
  for (const s of removable()) {
    if (!s.live) continue;
    ops.push({ kind: 'row.delete', id: s.row.id });
    sim.remove(s.row.id);
  }

  // 5. Fields. A created row was created with its plain fields already.
  const fieldOps: TlBoardOp[] = [];
  const personOps: TlBoardOp[] = [];
  const adoClear: TlBoardOp[] = [];
  const adoSet: TlBoardOp[] = [];
  for (const t of order) {
    const was = created.has(t.id) ? null : (before.get(t.id) ?? null);
    const base: Partial<TlRowEditable> = was ?? {
      ownerId: null,
      coOwnerId: null,
      adoId: null,
    };
    if (was !== null) {
      const fields: Record<string, { from: unknown; to: unknown }> = {};
      for (const f of ROW_PLAIN_FIELDS) {
        if (!same(was[f], t[f])) fields[f] = { from: was[f], to: t[f] };
      }
      if (Object.keys(fields).length > 0) {
        fieldOps.push({ kind: 'row.update', id: t.id, fields } as TlBoardOp);
      }
    }
    for (const f of ['ownerId', 'coOwnerId'] as const) {
      const from = base[f] ?? null;
      if (from !== t[f]) {
        personOps.push({ kind: 'row.update', id: t.id, fields: { [f]: { from, to: t[f] } } });
      }
    }
    const adoFrom = base.adoId ?? null;
    if (adoFrom !== t.adoId) {
      if (adoFrom !== null && t.adoId !== null) {
        adoClear.push({
          kind: 'row.update',
          id: t.id,
          fields: { adoId: { from: adoFrom, to: null } },
        });
        adoSet.push({
          kind: 'row.update',
          id: t.id,
          fields: { adoId: { from: null, to: t.adoId } },
        });
      } else if (t.adoId === null) {
        adoClear.push({
          kind: 'row.update',
          id: t.id,
          fields: { adoId: { from: adoFrom, to: null } },
        });
      } else {
        adoSet.push({
          kind: 'row.update',
          id: t.id,
          fields: { adoId: { from: null, to: t.adoId } },
        });
      }
    }
  }
  ops.push(...fieldOps, ...personOps, ...adoClear, ...adoSet);

  // 6. Board fields; each key contact and the budget group on their own.
  const plain: Record<string, { from: unknown; to: unknown }> = {};
  for (const f of VERSION_BOARD_FIELDS) {
    if (!boardFieldDiffers(current.board, target.board, f)) continue;
    if (BOARD_OWN_OP_FIELDS.has(f)) {
      ops.push({
        kind: 'board.update',
        fields: { [f]: { from: current.board[f], to: target.board[f] } },
      } as TlBoardOp);
    } else {
      plain[f] = { from: current.board[f], to: target.board[f] };
    }
  }
  if (Object.keys(plain).length > 0) {
    ops.push({ kind: 'board.update', fields: plain } as TlBoardOp);
  }

  // 7. Dependencies: create what is missing (including any a move dropped),
  //    update what differs.
  for (const d of target.deps) {
    const live = sim.deps.get(d.id);
    if (live === undefined) {
      ops.push({
        kind: 'dep.create',
        dep: {
          id: d.id,
          predId: d.predId,
          succId: d.succId,
          type: d.type,
          lagDays: d.lagDays,
          strictness: d.strictness,
        },
      });
      continue;
    }
    const fields: Record<string, { from: unknown; to: unknown }> = {};
    if (live.type !== d.type) fields.type = { from: live.type, to: d.type };
    if (live.lagDays !== d.lagDays) fields.lagDays = { from: live.lagDays, to: d.lagDays };
    if (live.strictness !== d.strictness) {
      fields.strictness = { from: live.strictness, to: d.strictness };
    }
    if (Object.keys(fields).length > 0) {
      ops.push({ kind: 'dep.update', id: d.id, fields } as TlBoardOp);
    }
  }

  // 8. Quotation links.
  const linksThen = new Set(target.links.map((l) => l.projectId));
  const linksNow = new Set(current.links.map((l) => l.projectId));
  for (const l of current.links) {
    if (!linksThen.has(l.projectId)) ops.push({ kind: 'link.remove', projectId: l.projectId });
  }
  for (const l of target.links) {
    if (!linksNow.has(l.projectId)) ops.push({ kind: 'link.add', projectId: l.projectId });
  }
  return ops;
}

/** A row.create for a row of the version: original id and number, plain fields; no owners or ADO id yet. */
function createSpec(t: TlRow): Extract<TlBoardOp, { kind: 'row.create' }>['row'] {
  return {
    id: t.id,
    parentId: t.parentId,
    level: t.level,
    position: t.position,
    num: t.num,
    name: t.name,
    color: t.color,
    status: t.status,
    statusOverride: t.statusOverride,
    start: t.start,
    end: t.end,
    pct: t.pct,
    effortTenths: t.effortTenths,
    milestone: t.milestone,
    tags: [...t.tags],
  };
}

/** What an op of a restore is about, for the list of refusals. */
export function describeOp(op: TlBoardOp, current: DiffCurrent, target: TlVersionPayload): string {
  const rowName = (id: string): string => {
    const r = target.rows.find((x) => x.id === id) ?? current.rows.find((x) => x.id === id);
    if (r === undefined) return 'A row';
    return r.name.trim() === '' ? `Row #${r.num}` : `Row #${r.num} "${r.name}"`;
  };
  switch (op.kind) {
    case 'row.create':
      return rowName(op.row.id);
    case 'row.update': {
      const keys = Object.keys(op.fields);
      if (keys.length === 1 && keys[0] === 'ownerId') return `${rowName(op.id)}, owner`;
      if (keys.length === 1 && keys[0] === 'coOwnerId') return `${rowName(op.id)}, co-owner`;
      if (keys.length === 1 && keys[0] === 'adoId') return `${rowName(op.id)}, DevOps work item`;
      return rowName(op.id);
    }
    case 'row.move':
    case 'row.delete':
    case 'row.restore':
      return rowName(op.id);
    case 'dep.create':
      return `Link ${rowName(op.dep.predId)} to ${rowName(op.dep.succId)}`;
    case 'dep.update':
    case 'dep.delete': {
      const d = target.deps.find((x) => x.id === op.id) ?? current.deps.find((x) => x.id === op.id);
      return d === undefined ? 'A link' : `Link ${rowName(d.predId)} to ${rowName(d.succId)}`;
    }
    case 'board.update': {
      const keys = Object.keys(op.fields);
      const role = TL_KEY_CONTACT_ROLES.find((r) => keys.length === 1 && r.field === keys[0]);
      if (role !== undefined) return `${role.label} contact`;
      if (keys.length === 1 && keys[0] === 'budgetGroupId') return 'Budget group';
      return 'Board settings';
    }
    case 'link.add':
    case 'link.remove':
      return 'Quotation link';
    default:
      return 'A change';
  }
}

/** The 404 sentence for a version that is missing, too old or another board's. */
export const NOT_FOUND_VERSION =
  'This version is no longer kept (versions are kept for 30 days) or the board is gone. Nothing was changed; open the time machine again.';
