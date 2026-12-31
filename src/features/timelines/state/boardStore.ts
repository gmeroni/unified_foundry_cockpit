// One zustand store per open board: normalized rows and dependencies, the derived
// tree, the op queue, undo history, selection and the sync cursor. It implements
// BoardStore (types.ts) and is the only file that wires the others together:
// ops.ts decides what an edit means, apply.ts folds ops and remote changes into
// state, queue.ts sends, undo.ts remembers, clipboard.ts copies.
//
// OPTIMISTIC, THEN RECONCILED. A command builds its batch (ops.ts), adopts the
// resulting state at once, records the undo step and queues the batch. The
// server's answer is folded in later (apply.ts resolveBatch): a conflicted field
// adopts the server's value, a rejected op rolls back with its own inverse.
//
// THE SYNC CURSOR (`rev`) ONLY MOVES FORWARD OVER WHAT THIS TAB HAS SEEN. Our own
// batch lands at rev N+1 when nobody else wrote; then the cursor follows. If
// someone else wrote in between, our result says N+2 and the cursor stays at N:
// the next poll fetches the other writer's change (our own echo is skipped by
// opId), and the next batch waits for that poll (`beforeSend`) so its `baseRev`
// does not hide a row a colleague changed from the delete-conflict check.
//
// DERIVED STATE IS MEMOISED ON WHAT IT READS. The tree and derived map are
// rebuilt only when the rows, dependencies, working week or today change, so a
// selection change or a save-state tick costs nothing; a 500-row board rebuilds
// in a few milliseconds. The critical path is computed only while its toggle is on.
//
// ONE CHANGE-FEED REQUEST IN FLIGHT (RQ-0022). `sync()` called while one runs
// joins it instead of returning at once, so `beforeSend` really waits for the
// rev it needs: it ends a held request (a held one answers within a second once
// the rev moved anyway; ending it is faster) and syncs again if still behind.
// Each request carries this tab's id and selected task, so others see it on the
// board; a held request is ended on drag start, by `endLive` (tab hidden,
// unmount) and shortly after the selected task changes, so the next one
// carries the new task.
//
// "TODAY" IS THE CLIENT'S LOCAL DATE (plan D20), read from the injected clock on
// every publish, so an open board flips to the next day by itself.
//
// UNSENT EDITS SURVIVE A RELOAD (persistQueue.ts). Every queued batch is also
// saved to IndexedDB with the rev it was built on and its author's sub, and
// forgotten once the server answers it or drops it. The first load claims the
// batches a closed tab left on this board by the person now signed in, puts them at the head of the queue, lays them over the fresh
// payload like any pending batch (their inverses recomputed against it), and
// sends them once the board is ready, with the `baseRev` they were built on so
// the delete-conflict check still sees what changed since. A 401 purges the
// copy; a queue cleared on a permission change forgets its own.
//
// UNDO NEVER CLOBBERS (docs/design/2026-12-undo-redo-timelines.md). undo() and
// redo() first ask undoCheck.ts whether everything the step changed still
// stands as the step left it; if not, nothing is sent, the step and the steps
// behind it that overlap it are dropped, and a `not-undone` event names the
// person from the row's activity. A conflict the server finds on an undo or
// redo batch (a change that landed after our last poll) says the same thing,
// never the ordinary conflict toast's "Use mine". History lives only while the
// tab can write: a drop to View clears it.
//
// WHAT A VIEW SEES FROM A REFUSAL. Commands return CommandResult and never throw
// and never toast; the view shows the sentence. addRow is the exception (it
// returns an id): a refusal returns '' and emits `rejected` so the toast still
// happens. Read-only access refuses every write with one sentence.

import { createStore } from 'zustand/vanilla';
import type { StoreApi } from 'zustand/vanilla';
import { MON_TO_FRI } from '@/domain/timelines';
import type {
  TlAccess,
  TlBoard,
  TlBoardOp,
  TlChange,
  TlChangesResponse,
  TlDepStrictness,
  TlDepType,
  TlRowEditable,
} from '@/domain/timelines';
import { buildTree, criticalPath, deriveAll, isViolated } from '@/features/timelines/engine';
import type { TlDerived, TlTree } from '@/features/timelines/engine';
import { newId as nanoId } from '@/lib/ids';
import {
  applyChanges,
  applyOps,
  emptyEntities,
  entitiesFromPayload,
  flattenInverses,
  pendingKeys,
  resolveBatch,
} from './apply';
import type { Entities } from './apply';
import { createTimelinesApi, toFailure } from './api';
import type { FetchFn, TimelinesApi } from './api';
import { presenceKey } from '@/domain/presence';
import { createClipboard } from './clipboard';
import type { ClipboardLike } from './clipboard';
import { timelinesEvents } from './events';
import type { TimelinesEventBus } from './events';
import {
  buildAddDependency,
  buildAddRow,
  buildAddTags,
  buildBulkSet,
  buildDeleteRows,
  buildDuplicateRows,
  buildIndent,
  buildMoveDown,
  buildMoveRow,
  buildMoveUp,
  buildOutdent,
  buildPaste,
  buildPlain,
  buildRaw,
  buildRemoveDependency,
  buildRestoreRows,
  buildSetDates,
  buildShiftDates,
  buildUpdateDependency,
  buildUpdateField,
  collectClip,
  REFUSAL,
} from './ops';
import type { BuildResult, Built, OpsContext } from './ops';
import { browserQueuePersistence } from './persistQueue';
import type { QueuePersistence } from './persistQueue';
import { createOpQueue } from './queue';
import type { QueueItem } from './queue';
import type { BoardCommands, BoardState, BoardStore, CommandResult } from './types';
import { BATCH_LIMIT, afterOf, chunk, createHistory, inverseOf, keysOf } from './undo';
import type { HistoryStep } from './undo';
import { afterImageOf, checkInverse } from './undoCheck';
import type { Blocked } from './undoCheck';
import { depLabel, fieldsLabel, rowsLabel } from './stepLabels';

export interface BoardStoreDeps {
  /** Replaces the whole API (tests). Wins over `fetch`. */
  api?: TimelinesApi;
  fetch?: FetchFn;
  /** The clock; `now().toISOString()` stamps local deletes, its local date is "today". */
  now?: () => Date;
  newId?: () => string;
  /** The system clipboard; null forces the in-memory fallback. */
  clipboard?: ClipboardLike | null;
  bus?: TimelinesEventBus;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** This tab's id on the change feed (tests); a fresh nanoid otherwise. */
  tabId?: string;
  /** How long after a selection change a held request is ended (tests). */
  reselectDelayMs?: number;
  /**
   * Where unsent batches are kept across reloads. Default: IndexedDB where the
   * browser has it and Web Locks, else none. `null` turns it off (tests).
   */
  persistence?: QueuePersistence | null;
}

/** How long the selected task must stay put before a held request is re-issued for it. */
export const RESELECT_DELAY_MS = 300;

const PATH_ID = /^[A-Za-z0-9_-]{8,40}$/;

/** The task this tab reports as selected: the focused row if selected, else a lone selection. */
export function reportedRow(s: Pick<BoardState, 'selection' | 'focusedId'>): string | null {
  let id: string | null = null;
  if (s.focusedId !== null && s.selection.has(s.focusedId)) id = s.focusedId;
  else if (s.selection.size === 1) id = [...s.selection][0] ?? null;
  return id !== null && PATH_ID.test(id) ? id : null;
}

export type BoardStoreApi = StoreApi<BoardStore>;

interface BoardBatch extends QueueItem {
  opId: string;
  ops: TlBoardOp[];
  inverses: TlBoardOp[][];
  /** Set on a batch a closed tab left behind: the rev it was built on. */
  baseRev?: number;
}

const DEFAULT_ACCESS: TlAccess = {
  level: 'read',
  cockpit: false,
  admin: false,
  settings: false,
  sub: '',
};
const OWN_OP_MEMORY = 500;
/** How long a refused undo waits for the activity feed to name the person. */
export const NAME_LOOKUP_MS = 1500;

const pad = (n: number): string => String(n).padStart(2, '0');

export function localIso(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const fail = (reason: string): CommandResult => ({ ok: false, reason });
const OK: CommandResult = { ok: true };

export function createBoardStore(boardId: string, deps: BoardStoreDeps = {}): BoardStoreApi {
  const api = deps.api ?? createTimelinesApi(deps.fetch);
  const now = deps.now ?? ((): Date => new Date());
  const newId = deps.newId ?? nanoId;
  const bus = deps.bus ?? timelinesEvents;
  const clipboard = createClipboard(deps.clipboard);
  const history = createHistory();
  const persistence = deps.persistence !== undefined ? deps.persistence : browserQueuePersistence();
  /** The undo and redo batches in flight: their conflicts read "Not undone". */
  const historyBatches = new Map<string, 'undo' | 'redo'>();
  const historyState = (): Pick<BoardState, 'canUndo' | 'canRedo' | 'undoLabel' | 'redoLabel'> => ({
    canUndo: history.canUndo(),
    canRedo: history.canRedo(),
    undoLabel: history.undoLabel(),
    redoLabel: history.redoLabel(),
  });

  let entities: Entities = emptyEntities();
  let held: TlChange[] = [];
  const ownOpIds = new Set<string>();
  let needsSync = false;
  const tabId = deps.tabId ?? nanoId();
  const reselectDelayMs = deps.reselectDelayMs ?? RESELECT_DELAY_MS;
  /** The change-feed request in flight, if any. */
  let inflight: {
    promise: Promise<boolean>;
    ctrl: AbortController;
    wait: boolean;
    row: string | null;
  } | null = null;
  let reselectTimer: ReturnType<typeof setTimeout> | null = null;
  /** Forget the in-flight request once `ctrl`'s has settled (never a newer one). */
  const settle = (ctrl: AbortController): void => {
    if (inflight !== null && inflight.ctrl === ctrl) inflight = null;
  };
  /** End the in-flight request if the server is holding it; its sync resolves true. */
  const endHeld = (): void => {
    if (inflight?.wait) inflight.ctrl.abort();
  };
  let signedOutAnnounced = false;
  let cutIds: readonly string[] | null = null;
  let shownBaseline: string | null = null;
  let loadPromise: Promise<void> | null = null;
  let claimed = false;
  /** The copy on disk was purged at a 401; save the queue again once signed back in. */
  let repersist = false;
  let reloadPromise: Promise<void> | null = null;

  // ----- derived state, memoised on what it reads ---------------------------
  let memo: {
    rows: unknown;
    deps: unknown;
    mask: number;
    today: string;
    tree: TlTree;
    derived: Map<string, TlDerived>;
    violated: Set<string>;
  } | null = null;
  let critMemo: { tree: TlTree; deps: unknown; mask: number; value: Set<string> } | null = null;

  const emptyTree = buildTree([]);

  function derive(
    showCritical: boolean,
  ): Pick<BoardState, 'tree' | 'derived' | 'violated' | 'critical' | 'today'> {
    const mask = entities.board?.workingDays ?? MON_TO_FRI;
    const today = localIso(now());
    if (
      !memo ||
      memo.rows !== entities.rows ||
      memo.deps !== entities.deps ||
      memo.mask !== mask ||
      memo.today !== today
    ) {
      const tree = entities.rows.size === 0 ? emptyTree : buildTree([...entities.rows.values()]);
      const derived = deriveAll(tree, today, mask);
      const violated = new Set<string>();
      for (const d of entities.deps.values()) {
        const p = derived.get(d.predId);
        const s = derived.get(d.succId);
        if (p && s && isViolated(p, s, d, mask)) violated.add(d.id);
      }
      memo = { rows: entities.rows, deps: entities.deps, mask, today, tree, derived, violated };
    }
    let critical: Set<string> | null = null;
    if (showCritical) {
      if (
        !critMemo ||
        critMemo.tree !== memo.tree ||
        critMemo.deps !== entities.deps ||
        critMemo.mask !== mask
      ) {
        critMemo = {
          tree: memo.tree,
          deps: entities.deps,
          mask,
          value: criticalPath(memo.tree, [...entities.deps.values()], mask),
        };
      }
      critical = critMemo.value;
    }
    return { tree: memo.tree, derived: memo.derived, violated: memo.violated, critical, today };
  }

  const store: BoardStoreApi = createStore<BoardStore>()((set, get) => {
    const guard = (allowArchived = false): CommandResult | null => {
      const s = get();
      if (s.status !== 'ready') return fail('The board is not loaded.');
      if (s.access.level !== 'write') return fail(REFUSAL.readOnly);
      if (!allowArchived && (s.board?.archivedAt || s.board?.deletedAt)) {
        return fail('This board is archived. Restore it to edit.');
      }
      return null;
    };

    /** Entities, memoised derivations and pruned selection, pushed into the store. */
    function publish(extra: Partial<BoardState> = {}): void {
      const s = get();
      const showCritical =
        extra.critical !== undefined ? extra.critical !== null : s.critical !== null;
      const d = derive(showCritical);
      const prune = (ids: ReadonlySet<string>): ReadonlySet<string> =>
        [...ids].every((id) => d.tree.byId.has(id))
          ? ids
          : new Set([...ids].filter((id) => d.tree.byId.has(id)));
      set({
        board: entities.board,
        rows: entities.rows,
        deps: entities.deps,
        baselines: entities.baselines,
        links: entities.links,
        ...d,
        selection: prune(s.selection),
        focusedId: s.focusedId !== null && !d.tree.byId.has(s.focusedId) ? null : s.focusedId,
        anchorId: s.anchorId !== null && !d.tree.byId.has(s.anchorId) ? null : s.anchorId,
        ...historyState(),
        ...extra,
        critical: d.critical,
      });
    }

    const opsCtx = (): OpsContext => ({
      state: entities,
      tree: get().tree,
      newId,
      now: now().toISOString(),
      rev: get().rev,
    });

    const applyCtx = (): { now: string; rev: number } => ({
      now: now().toISOString(),
      rev: get().rev,
    });

    const pendingOps = (): TlBoardOp[] => queue.snapshot().flatMap((b) => b.ops);

    // ----- queue ------------------------------------------------------------
    const queue = createOpQueue<BoardBatch>({
      baseDelayMs: deps.baseDelayMs,
      maxDelayMs: deps.maxDelayMs,
      send: (b) =>
        api.postBoardOps(boardId, {
          opId: b.opId,
          baseRev: b.baseRev !== undefined ? Math.min(b.baseRev, get().rev) : get().rev,
          ops: b.ops,
        }),
      beforeSend: async () => {
        if (!needsSync) return;
        const running = inflight;
        if (running) {
          if (running.wait) running.ctrl.abort();
          await running.promise;
        }
        if (needsSync) await get().sync();
      },
      onResult(batch, result) {
        persistence?.forget(boardId, batch.opId);
        const r = resolveBatch(entities, batch, result, applyCtx());
        entities = r.entities;
        if (r.failed.size > 0) history.prune(batch.opId, r.failed);
        const mode = historyBatches.get(batch.opId);
        historyBatches.delete(batch.opId);
        if (mode && r.failed.size > 0) {
          // What the server refused of an undo stays as it was: the steps
          // behind it that touch the same things go too, as they would have
          // had the local check caught it.
          history.dropBlocked(mode, pendingKeys(batch.ops.filter((_, i) => r.failed.has(i))));
        }

        const rev = get().rev;
        let nextRev = rev;
        if (result.rev === rev + 1) nextRev = result.rev;
        else if (result.rev > rev + 1) needsSync = true;

        // Held remote changes touching this batch's keys are settled by it: drop
        // them; re-apply the rest against whatever is still pending.
        const batchKeys = pendingKeys(batch.ops);
        const pending = pendingKeys(pendingOps());
        const settled = new Set([...pending, ...batchKeys]);
        if (held.length > 0) {
          const ctx = { ...applyCtx(), rev: nextRev };
          const merged = applyChanges(entities, held, settled, ctx);
          entities = merged.entities;
          held = applyChanges(entities, held, pending, ctx).held;
        }

        publish({ rev: nextRev });
        for (const n of r.notes) {
          if (n.kind === 'conflict' && mode) {
            announceBlocked(
              {
                rowId: n.rowId ?? null,
                field: n.field,
                itemName: n.rowName !== null ? `\u201c${n.rowName}\u201d` : 'an item',
              },
              mode === 'redo',
            );
          } else if (n.kind === 'conflict') {
            const { rowId, field, mine } = n;
            bus.emit({
              kind: 'conflict',
              field,
              rowName: n.rowName,
              retry:
                rowId !== undefined && field !== null && mine !== undefined
                  ? () => {
                      get().updateField(rowId, field as keyof TlRowEditable, mine as never);
                    }
                  : undefined,
            });
          } else if (n.kind === 'rejected') bus.emit({ kind: 'rejected', reason: n.reason });
          else {
            bus.emit({
              kind: 'deleted-elsewhere',
              rowName: n.rowName,
              restore: () => {
                get().restoreRows([n.rowId]);
              },
            });
          }
        }
      },
      onDropped(batch, failure) {
        persistence?.forget(boardId, batch.opId);
        historyBatches.delete(batch.opId);
        entities = applyOps(entities, flattenInverses(batch.inverses), applyCtx()).entities;
        history.prune(batch.opId, new Set(batch.ops.map((_, i) => i)));
        publish();
        if (failure.code === 'not-found') {
          set({ status: 'missing', failure });
          bus.emit({ kind: 'board-gone', archived: false });
        } else {
          bus.emit({ kind: 'error', message: failure.message });
        }
      },
      onStatus(status) {
        const prev = get().save;
        set({
          save: {
            state: status.state,
            pending: status.pending,
            lastSavedAt: status.state === 'saved' ? now().toISOString() : prev.lastSavedAt,
          },
        });
      },
      onSignedOut() {
        // The session ended: no copy of an edit outlives it on this device.
        persistence?.purge();
        repersist = true;
        bus.emit({ kind: 'signed-out' });
      },
      onForbidden() {
        void (async () => {
          let level: 'none' | 'read' | 'write' = 'none';
          try {
            const access = await api.fetchAccess();
            set({ access });
            level = access.level;
          } catch {
            level = 'none';
          }
          for (const b of queue.snapshot()) persistence?.forget(boardId, b.opId);
          queue.clear();
          bus.emit({ kind: 'permission-changed', level });
          if (level === 'write') {
            bus.emit({ kind: 'rejected', reason: 'You do not have permission for that change.' });
          }
          if (level !== 'none') await get().reload();
        })();
      },
      onOffline(pending) {
        bus.emit({ kind: 'offline', pending });
      },
      onDrained() {
        bus.emit({ kind: 'saved' });
      },
    });

    // ----- committing a built batch ----------------------------------------
    function commit(built: Built, mode: 'edit' | 'undo' | 'redo' | 'plain', label?: string): void {
      if (built.ops.length === 0) return;
      const chunks = chunk(built.ops);
      const opIds = chunks.map(() => newId());
      const step: HistoryStep = {
        opIds,
        ops: built.ops,
        inverses: built.inverses,
        label,
        after: mode === 'plain' ? undefined : afterImageOf(built.state, built.inverses),
      };
      if (mode === 'undo' || mode === 'redo') for (const id of opIds) historyBatches.set(id, mode);
      entities = built.state;
      if (mode === 'edit') history.record(step);
      else if (mode === 'undo') history.recordRedo(step);
      else if (mode === 'redo') history.recordUndo(step);
      publish();
      chunks.forEach((ops, j) => {
        ownOpIds.add(opIds[j]);
        const batch: BoardBatch = {
          opId: opIds[j],
          ops,
          inverses: built.inverses.slice(j * BATCH_LIMIT, j * BATCH_LIMIT + ops.length),
        };
        persistence?.save(boardId, { ...batch, baseRev: get().rev, sub: get().access.sub });
        queue.enqueue(batch);
      });
      if (ownOpIds.size > OWN_OP_MEMORY) {
        for (const id of ownOpIds) {
          ownOpIds.delete(id);
          if (ownOpIds.size <= OWN_OP_MEMORY / 2) break;
        }
      }
      publish();
      if (built.cascadeMoved > 0) {
        bus.emit({
          kind: 'cascade',
          moved: built.cascadeMoved,
          rows: built.cascaded,
          undo: () => get().undo(),
        });
      }
      if (built.endShifted) {
        const shifted = built.endShifted;
        bus.emit({
          kind: 'end-shifted',
          rowName: entities.rows.get(shifted.rowId)?.name ?? null,
          end: shifted.end,
          days: shifted.days,
          undo: () => get().undo(),
        });
      }
      if (built.depsRemoved > 0) bus.emit({ kind: 'deps-removed', count: built.depsRemoved });
    }

    /** guard + build + commit, as a CommandResult. `label` names the history step. */
    function run(
      build: (ctx: OpsContext) => BuildResult,
      after?: (b: Built) => void,
      label?: string | ((b: Built) => string),
    ): CommandResult {
      const g = guard();
      if (g) return g;
      const built = build(opsCtx());
      if (!built.ok) return fail(built.reason);
      commit(built, 'edit', typeof label === 'function' ? label(built) : label);
      after?.(built);
      return OK;
    }

    /** The newest change to `rowId` (and `field`) that this tab did not make, by name. */
    async function whoChanged(rowId: string, field: string | null): Promise<string | null> {
      if (!api.fetchRowActivity) return null;
      const entries = await api.fetchRowActivity(boardId, rowId);
      const hit = entries.find(
        (e) =>
          !ownOpIds.has(e.opId) &&
          (field === null || e.op !== 'update' || Object.hasOwn(e.fields, field)),
      );
      return hit?.actorName ?? null;
    }

    /** Says "Not undone: <item> was changed by <person> since", naming them if the feed answers in time. */
    function announceBlocked(b: Blocked, redo: boolean): void {
      const say = (person: string | null): void => {
        bus.emit({ kind: 'not-undone', itemName: b.itemName, person, redo });
      };
      if (b.rowId === null || !api.fetchRowActivity) return say(null);
      let done = false;
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          say(null);
        }
      }, NAME_LOOKUP_MS);
      whoChanged(b.rowId, b.field)
        .catch(() => null)
        .then((person) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          say(person);
        });
    }

    /** undo() and redo(): check, then send the step's inverse as a new batch, or refuse. */
    function replay(which: 'undo' | 'redo'): void {
      if (guard()) return;
      const step = which === 'undo' ? history.takeUndo() : history.takeRedo();
      if (!step) return;
      const inverse = inverseOf(step);
      const blocked = checkInverse(entities, inverse, afterOf(step), applyCtx());
      if (blocked) {
        history.dropBlocked(which, keysOf(step));
        publish();
        announceBlocked(blocked, which === 'redo');
        return;
      }
      const built = buildRaw(opsCtx(), inverse);
      commit(built, which, step.label);
      const label = step.label ?? null;
      if (which === 'undo') bus.emit({ kind: 'undone', label, redo: () => get().redo() });
      else bus.emit({ kind: 'redone', label, undo: () => get().undo() });
    }

    function plain(ops: TlBoardOp[], allowArchived = false): CommandResult {
      const g = guard(allowArchived);
      if (g) return g;
      const built = buildPlain(opsCtx(), ops);
      commit(built as Built, 'plain');
      return OK;
    }

    // ----- loading and syncing ----------------------------------------------
    async function fetchAll(): Promise<void> {
      const [access, payload] = await Promise.all([api.fetchAccess(), api.fetchBoard(boardId)]);
      await claimLeftBehind(access.sub);
      let e = entitiesFromPayload(payload);
      for (const b of queue.snapshot()) {
        const laid = applyOps(e, b.ops, { now: now().toISOString(), rev: payload.rev });
        e = laid.entities;
        // A left-behind batch was built on another tab's state: roll it back,
        // if the server refuses it, to what this payload had.
        if (b.baseRev !== undefined) b.inverses = laid.inverses;
      }
      entities = e;
      held = [];
      needsSync = false;
      set({ access, rev: payload.rev, status: 'ready', failure: null });
      publish();
    }

    /** Puts the batches a closed tab left on this board at the head of the queue, unsent. */
    async function claimLeftBehind(sub: string): Promise<void> {
      if (!persistence || claimed) return;
      claimed = true;
      const records = await persistence.claim(boardId, sub);
      if (records.length === 0) return;
      for (const r of records) ownOpIds.add(r.opId);
      queue.restore(
        records.map((r) => ({
          opId: r.opId,
          ops: r.ops,
          inverses: r.inverses,
          baseRev: r.baseRev,
        })),
      );
    }

    function onLoadFailure(e: unknown, first: boolean): void {
      const failure = toFailure(e);
      if (failure.code === 'unauthenticated') {
        if (!signedOutAnnounced) bus.emit({ kind: 'signed-out' });
        signedOutAnnounced = true;
      }
      if (first) {
        set({ status: failure.code === 'not-found' ? 'missing' : 'error', failure });
      } else {
        bus.emit({ kind: 'error', message: failure.message });
      }
    }

    function applyRemote(res: TlChangesResponse): void {
      const fresh = res.changes.filter((c) => !ownOpIds.has(c.opId));
      const before = entities.board;
      const s = get();
      const presence = res.presence ?? [];
      const live = res.live === true;
      const samePresence =
        live === s.live &&
        presenceKey({ live, people: presence }) === presenceKey({ live, people: s.presence });
      const out = applyChanges(entities, fresh, pendingKeys(pendingOps()), applyCtx());
      entities = out.entities;
      held.push(...out.held);
      needsSync = false;
      publish({
        rev: Math.max(s.rev, res.rev),
        ...(samePresence ? {} : { presence, live }),
      });
      const after = entities.board;
      if (
        after &&
        (after.deletedAt || after.archivedAt) &&
        !(before?.deletedAt || before?.archivedAt)
      ) {
        bus.emit({ kind: 'board-gone', archived: after.deletedAt === null });
      }
    }

    // ----- state and commands -----------------------------------------------
    const initial: BoardState = {
      status: 'loading',
      failure: null,
      access: DEFAULT_ACCESS,
      boardId,
      board: null,
      rows: entities.rows,
      deps: entities.deps,
      baselines: [],
      baselineRows: null,
      preview: null,
      links: [],
      rev: 0,
      tree: emptyTree,
      derived: new Map(),
      violated: new Set(),
      critical: null,
      today: localIso(now()),
      save: { state: 'saved', pending: 0, lastSavedAt: null },
      selection: new Set(),
      anchorId: null,
      focusedId: null,
      dragging: false,
      presence: [],
      live: false,
      canUndo: false,
      canRedo: false,
      undoLabel: null,
      redoLabel: null,
    };

    const commands: BoardCommands = {
      load() {
        if (loadPromise) return loadPromise;
        if (get().status === 'ready') return Promise.resolve();
        loadPromise = (async () => {
          set({ status: 'loading', failure: null });
          try {
            await fetchAll();
            if (queue.pending() > 0) queue.resume();
          } catch (e) {
            onLoadFailure(e, true);
          } finally {
            loadPromise = null;
          }
        })();
        return loadPromise;
      },
      reload() {
        if (reloadPromise) return reloadPromise;
        reloadPromise = (async () => {
          try {
            await fetchAll();
            signedOutAnnounced = false;
            if (repersist) {
              repersist = false;
              for (const b of queue.snapshot()) {
                persistence?.save(boardId, {
                  ...b,
                  baseRev: b.baseRev ?? get().rev,
                  sub: get().access.sub,
                });
              }
            }
            queue.resume();
          } catch (e) {
            onLoadFailure(e, get().status !== 'ready');
          } finally {
            reloadPromise = null;
          }
        })();
        return reloadPromise;
      },
      sync(opts = {}) {
        const s = get();
        if (s.status !== 'ready' || s.dragging || reloadPromise) return Promise.resolve(true);
        if (inflight) return inflight.promise;
        const wait = opts.wait === true && s.live;
        const row = reportedRow(s);
        const ctrl = new AbortController();
        const promise = (async (): Promise<boolean> => {
          try {
            const res = await api.fetchBoardChanges(boardId, s.rev, {
              tab: tabId,
              row,
              wait,
              seen: wait ? presenceKey({ live: s.live, people: s.presence }) : undefined,
              signal: ctrl.signal,
            });
            // Ended on purpose (drag, selection, beforeSend): what it carries
            // may predate the reason, and the next request fetches it again.
            if (ctrl.signal.aborted) return true;
            if (res.reset === true) {
              settle(ctrl);
              await get().reload();
              return true;
            }
            applyRemote(res);
            signedOutAnnounced = false;
            return true;
          } catch (e) {
            if (ctrl.signal.aborted) return true;
            const failure = toFailure(e);
            if (failure.code === 'unauthenticated') {
              if (!signedOutAnnounced) bus.emit({ kind: 'signed-out' });
              signedOutAnnounced = true;
            } else if (failure.code === 'not-found') {
              set({ status: 'missing', failure });
              bus.emit({ kind: 'board-gone', archived: false });
            }
            // Anything else is transient: the next poll tries again.
            return false;
          } finally {
            settle(ctrl);
          }
        })();
        // The body above is suspended at its first await, so its `finally` has
        // not run yet: recording the request here cannot outlive it.
        inflight = { promise, ctrl, wait, row };
        return promise;
      },
      endLive() {
        if (reselectTimer !== null) clearTimeout(reselectTimer);
        reselectTimer = null;
        endHeld();
      },
      async refreshAccess() {
        try {
          set({ access: await api.fetchAccess() });
        } catch (e) {
          bus.emit({ kind: 'error', message: toFailure(e).message });
        }
      },

      // -- rows --------------------------------------------------------------
      updateField: (rowId, field, value) =>
        run(
          (c) => buildUpdateField(c, rowId, field, value),
          undefined,
          fieldsLabel(entities, [rowId], [field]),
        ),
      setDates: (rowId, start, end) =>
        run(
          (c) => buildSetDates(c, rowId, start, end),
          undefined,
          rowsLabel(entities, 'Change dates of', [rowId]),
        ),
      shiftDates: (ids, n) =>
        run(
          (c) => buildShiftDates(c, ids, n),
          undefined,
          ids.length === 1
            ? rowsLabel(entities, 'Shift', ids)
            : `Shift dates of ${ids.length} rows`,
        ),
      bulkSet: (ids, fields: Partial<TlRowEditable>) =>
        run(
          (c) => buildBulkSet(c, ids, fields),
          undefined,
          fieldsLabel(entities, ids, Object.keys(fields)),
        ),
      addTags: (ids, tags) =>
        run(
          (c) => buildAddTags(c, ids, tags),
          undefined,
          rowsLabel(entities, tags.length === 1 ? 'Add tag to' : 'Add tags to', ids),
        ),
      addRow(input) {
        const g = guard();
        const built = g ? null : buildAddRow(opsCtx(), input);
        if (built?.ok) {
          commit(built, 'edit', rowsLabel(built.state, 'Add', built.createdIds.slice(0, 1)));
          return built.createdIds[0];
        }
        const reason = g ? (g.ok ? '' : g.reason) : built && !built.ok ? built.reason : '';
        bus.emit({ kind: 'rejected', reason });
        return '';
      },
      moveRow: (rowId, target) =>
        run((c) => buildMoveRow(c, rowId, target), undefined, rowsLabel(entities, 'Move', [rowId])),
      moveUp: (rowId) =>
        run((c) => buildMoveUp(c, rowId), undefined, rowsLabel(entities, 'Move', [rowId], 'up')),
      moveDown: (rowId) =>
        run(
          (c) => buildMoveDown(c, rowId),
          undefined,
          rowsLabel(entities, 'Move', [rowId], 'down'),
        ),
      indent: (rowId) =>
        run((c) => buildIndent(c, rowId), undefined, rowsLabel(entities, 'Indent', [rowId])),
      outdent: (rowId) =>
        run((c) => buildOutdent(c, rowId), undefined, rowsLabel(entities, 'Outdent', [rowId])),
      deleteRows(ids) {
        const before = entities.rows.size;
        return run(
          (c) => buildDeleteRows(c, ids),
          () => {
            bus.emit({
              kind: 'deleted',
              count: before - entities.rows.size,
              undo: () => get().undo(),
            });
          },
          rowsLabel(entities, 'Delete', ids),
        );
      },
      restoreRows: (ids) =>
        run((c) => buildRestoreRows(c, ids), undefined, rowsLabel(entities, 'Restore', ids)),
      duplicateRows: (ids) =>
        run((c) => buildDuplicateRows(c, ids), undefined, rowsLabel(entities, 'Duplicate', ids)),
      async copy(ids) {
        const clip = collectClip(opsCtx(), ids);
        if (!clip) return fail('Select at least one row to copy.');
        await clipboard.write(clip.rows, clip.deps);
        cutIds = null;
        return OK;
      },
      async cut(ids) {
        const g = guard();
        if (g) return g;
        const clip = collectClip(opsCtx(), ids);
        if (!clip) return fail('Select at least one row to cut.');
        await clipboard.write(clip.rows, clip.deps);
        cutIds = [...ids];
        return OK;
      },
      async paste(targetId) {
        const g = guard();
        if (g) return g;
        const payload = await clipboard.read();
        if (!payload) return fail('The clipboard has no rows to paste.');
        const cut = cutIds;
        const result = run(
          (c) => buildPaste(c, payload, targetId, { cutIds: cut ?? [], keepAdo: cut !== null }),
          undefined,
          (b) => rowsLabel(b.state, 'Paste', b.createdIds),
        );
        if (result.ok) cutIds = null;
        return result;
      },

      // -- dependencies ------------------------------------------------------
      addDependency: (p, s, type?: TlDepType, lag?: number, strictness?: TlDepStrictness) =>
        run(
          (c) => buildAddDependency(c, p, s, type, lag, strictness),
          undefined,
          depLabel(entities, 'Link', p, s),
        ),
      updateDependency: (id, fields) => {
        const d = entities.deps.get(id);
        return run(
          (c) => buildUpdateDependency(c, id, fields),
          undefined,
          d ? depLabel(entities, 'Change the link', d.predId, d.succId) : 'Change a link',
        );
      },
      removeDependency: (id) => {
        const d = entities.deps.get(id);
        return run(
          (c) => buildRemoveDependency(c, id),
          undefined,
          d ? depLabel(entities, 'Remove the link', d.predId, d.succId) : 'Remove a link',
        );
      },

      // -- baselines ---------------------------------------------------------
      saveBaseline(name) {
        const n = name.trim();
        if (n === '') return fail('A baseline needs a name.');
        return plain([{ kind: 'baseline.create', id: newId(), name: n }]);
      },
      deleteBaseline(id) {
        const r = plain([{ kind: 'baseline.delete', id }]);
        if (r.ok && shownBaseline === id) void get().showBaseline(null);
        return r;
      },
      async showBaseline(id) {
        if (id === null) {
          shownBaseline = null;
          set({ baselineRows: null });
          return;
        }
        try {
          const rows = await api.fetchBaseline(boardId, id);
          shownBaseline = id;
          set({ baselineRows: new Map(rows.map((r) => [r.rowId, r])) });
        } catch (e) {
          bus.emit({ kind: 'error', message: toFailure(e).message });
        }
      },

      setPreview(preview) {
        set({ preview });
      },

      // -- board -------------------------------------------------------------
      updateBoard(fields) {
        const board = entities.board;
        if (!board) return fail('The board is not loaded.');
        const patch: Record<string, { from: unknown; to: unknown }> = {};
        for (const k of Object.keys(fields) as (keyof TlBoard)[]) {
          const to = fields[k as keyof typeof fields];
          if (to === board[k]) continue;
          patch[k] = { from: board[k], to };
        }
        if ('name' in patch && String(patch.name.to).trim() === '')
          return fail('A board needs a name.');
        if ('workingDays' in patch) {
          const w = patch.workingDays.to as number;
          if (!Number.isInteger(w) || w < 1 || w > 127)
            return fail('Choose at least one working day.');
        }
        if (Object.keys(patch).length === 0) return OK;
        return plain([{ kind: 'board.update', fields: patch as never }]);
      },
      archiveBoard: () => plain([{ kind: 'board.archive' }]),
      restoreBoard: () => plain([{ kind: 'board.restore' }], true),
      deleteBoard: () => plain([{ kind: 'board.delete' }], true),
      linkQuotation(projectId) {
        if (entities.links.some((l) => l.projectId === projectId)) return fail('Already linked.');
        return plain([{ kind: 'link.add', projectId }]);
      },
      unlinkQuotation: (projectId) => plain([{ kind: 'link.remove', projectId }]),

      // -- history -----------------------------------------------------------
      undo: () => replay('undo'),
      redo: () => replay('redo'),

      // -- selection and focus -----------------------------------------------
      select(rowId, mode) {
        const s = get();
        if (!s.tree.byId.has(rowId)) return;
        if (mode === 'replace') {
          set({ selection: new Set([rowId]), anchorId: rowId, focusedId: rowId });
        } else if (mode === 'toggle') {
          const next = new Set(s.selection);
          if (next.has(rowId)) next.delete(rowId);
          else next.add(rowId);
          set({ selection: next, anchorId: rowId, focusedId: rowId });
        } else {
          const order = s.tree.order;
          const a = order.findIndex((r) => r.id === (s.anchorId ?? rowId));
          const b = order.findIndex((r) => r.id === rowId);
          const [lo, hi] = a <= b ? [a, b] : [b, a];
          set({
            selection: new Set(order.slice(Math.max(0, lo), hi + 1).map((r) => r.id)),
            anchorId: s.anchorId ?? rowId,
            focusedId: rowId,
          });
        }
      },
      selectAll: () => set((s) => ({ selection: new Set(s.tree.order.map((r) => r.id)) })),
      clearSelection: () => set({ selection: new Set(), anchorId: null }),
      focus: (rowId) => set({ focusedId: rowId }),
      setDragging(dragging) {
        if (dragging) endHeld();
        set({ dragging });
      },
      setShowCritical(on) {
        publish({ critical: on ? new Set() : null });
      },
    };

    return { ...initial, ...commands } as BoardStore;
  });

  // A held request carries the task selected when it was sent. When the
  // selection settles on another one, end it; the sync controller re-issues it
  // at once with the new task. Arrowing through rows costs one request, not one
  // per row.
  store.subscribe((s, prev) => {
    if (s.selection === prev.selection && s.focusedId === prev.focusedId) return;
    if (!inflight?.wait) return;
    if (reselectTimer !== null) clearTimeout(reselectTimer);
    reselectTimer = setTimeout(() => {
      reselectTimer = null;
      if (inflight?.wait && inflight.row !== reportedRow(store.getState())) endHeld();
    }, reselectDelayMs);
  });

  // View-only has no history: when access drops below write, forget it.
  store.subscribe((s, prev) => {
    if (s.access === prev.access || s.access.level === 'write') return;
    if (!history.canUndo() && !history.canRedo()) return;
    history.clear();
    store.setState(historyState());
  });

  return store;
}
