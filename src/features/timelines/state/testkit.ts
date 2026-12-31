// Fixtures shared by the Timelines state tests. Test-only: index.ts does not
// export it. Names are invented. Builds on the engine's testkit (rows, leaves,
// working-day dates) and adds a board, an ops context and a fake server.

import type {
  TlAccess,
  TlBoard,
  TlBoardOp,
  TlBoardPayload,
  TlChange,
  TlChangesResponse,
  TlDependency,
  TlOpBatch,
  TlOpResult,
  TlRow,
  TlWorkspaceOp,
  TlWorkspacePayload,
} from '@/domain/timelines';
import { buildTree } from '@/features/timelines/engine';
import { dep, leaf, row, wd } from '@/features/timelines/engine/testkit';
import type { BoardChangesOptions, TimelinesApi } from './api';
import { emptyEntities } from './apply';
import { createBoardStore } from './boardStore';
import type { BoardStoreApi, BoardStoreDeps } from './boardStore';
import { createEventBus } from './events';
import type { TimelinesEventBus } from './events';
import type { OpsContext } from './ops';
import { createQueuePersistence } from './persistQueue';
import type { QueueBackend, QueueLocks, QueuePersistence, QueueRecord } from './persistQueue';
import type { TimelinesEvent } from './types';

export { dep, leaf, row, wd };

export function makeBoard(over: Partial<TlBoard> = {}): TlBoard {
  return {
    id: 'b1',
    name: 'Harbour Intake',
    functionalContactId: null,
    backendContactId: null,
    frontendContactId: null,
    plannedMdTenths: null,
    budgetGroupId: null,
    dependencyMode: 'flexible',
    workingDays: 31,
    adoFeatureId: null,
    adoAreaPath: null,
    position: 1000,
    rev: 1,
    legacyId: null,
    archivedAt: null,
    deletedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...over,
  };
}

export function ctxFor(
  rows: TlRow[],
  deps: TlDependency[] = [],
  board: Partial<TlBoard> = {},
): OpsContext {
  const e = emptyEntities();
  e.board = makeBoard(board);
  for (const r of rows) e.rows.set(r.id, r);
  for (const d of deps) e.deps.set(d.id, d);
  let n = 0;
  return {
    state: e,
    tree: buildTree(rows),
    newId: () => `n${(n += 1)}`,
    now: '2026-03-04T10:00:00.000Z',
    rev: 1,
  };
}

export function payloadOf(
  rows: TlRow[],
  deps: TlDependency[] = [],
  board: Partial<TlBoard> = {},
  rev = 1,
): TlBoardPayload {
  return { board: makeBoard(board), rows, deps, baselines: [], links: [], rev };
}

export const WRITE: TlAccess = {
  level: 'write',
  cockpit: true,
  admin: false,
  settings: true,
  sub: 'u1',
};

export function result(over: Partial<TlOpResult> & { rev: number }): TlOpResult {
  return { applied: [], conflicts: [], rejected: [], assigned: [], replayed: false, ...over };
}

/**
 * A feed entry. An update or move with no `fields` given reports every field of
 * `after` as changed, which is what a test that only cares about the new values
 * means; pass `fields` to say exactly which ones the server rewrote.
 */
export function change(
  over: Partial<TlChange> & Pick<TlChange, 'entity' | 'entityId' | 'after'>,
): TlChange {
  const op = over.op ?? 'update';
  const all =
    (op === 'update' || op === 'move') && over.after !== null && typeof over.after === 'object'
      ? Object.fromEntries(
          Object.entries(over.after as object).map(([k, v]) => [k, { from: null, to: v }]),
        )
      : {};
  return {
    rev: 2,
    seq: 1,
    at: '2026-03-04T10:00:00.000Z',
    opId: 'remote-op',
    actor: 'u2',
    op,
    fields: all,
    ...over,
  };
}

export interface FakeServer {
  api: TimelinesApi;
  /** Every batch posted, in order. */
  posted: TlOpBatch<TlBoardOp>[];
  rev: number;
  /** Replace to script answers; default applies everything and bumps rev. */
  onOps: (batch: TlOpBatch<TlBoardOp>, attempt: number) => Promise<TlOpResult> | TlOpResult;
  onChanges: (
    since: number,
    opts: BoardChangesOptions,
  ) => Promise<TlChangesResponse> | TlChangesResponse;
  /** Every board change-feed request, with its options (RQ-0022). */
  changeCalls: Array<{ since: number } & BoardChangesOptions>;
  board: TlBoardPayload;
  access: TlAccess;
  accessCalls: number;
  boardCalls: number;
  workspace: TlWorkspacePayload;
  wsPosted: TlOpBatch<TlWorkspaceOp>[];
  onWsOps: (batch: TlOpBatch<TlWorkspaceOp>) => Promise<TlOpResult> | TlOpResult;
  onWsChanges: (since: number) => Promise<TlChangesResponse> | TlChangesResponse;
}

export function fakeServer(board: TlBoardPayload): FakeServer {
  const attempts = new Map<string, number>();
  const s: FakeServer = {
    posted: [],
    changeCalls: [],
    rev: board.rev,
    board,
    access: WRITE,
    accessCalls: 0,
    boardCalls: 0,
    workspace: {
      people: [],
      areas: [],
      budgetGroups: [],
      settings: { timezone: 'Europe/Rome', adoBaseUrl: null, adoIterationPattern: null },
      wrev: 1,
    },
    wsPosted: [],
    onOps(batch) {
      s.rev += 1;
      return result({ rev: s.rev, applied: batch.ops.map((_, i) => i) });
    },
    onChanges: () => ({ rev: s.rev, changes: [], reset: false }),
    onWsOps: (batch) => result({ rev: s.workspace.wrev + 1, applied: batch.ops.map((_, i) => i) }),
    onWsChanges: () => ({ rev: s.workspace.wrev, changes: [], reset: false }),
    api: undefined as unknown as TimelinesApi,
  };
  s.api = {
    fetchAccess: async () => {
      s.accessCalls += 1;
      return s.access;
    },
    fetchBoard: async () => {
      s.boardCalls += 1;
      return { ...s.board, rev: s.rev };
    },
    postBoardOps: async (_id, batch) => {
      s.posted.push(batch);
      const n = (attempts.get(batch.opId) ?? 0) + 1;
      attempts.set(batch.opId, n);
      return s.onOps(batch, n);
    },
    fetchBoardChanges: async (_id, since, opts = {}) => {
      s.changeCalls.push({ since, ...opts });
      return s.onChanges(since, opts);
    },
    fetchBaseline: async () => [],
    fetchWorkspace: async () => s.workspace,
    postWorkspaceOps: async (batch) => {
      s.wsPosted.push(batch);
      return s.onWsOps(batch);
    },
    fetchWorkspaceChanges: async (since) => s.onWsChanges(since),
  };
  return s;
}

export interface Harness {
  store: BoardStoreApi;
  server: FakeServer;
  events: TimelinesEvent[];
  bus: TimelinesEventBus;
}

/** A loaded board store over a fake server. `today` is fixed to a Wednesday of BASE's week. */
export async function loadedStore(
  rows: TlRow[],
  deps: TlDependency[] = [],
  board: Partial<TlBoard> = {},
  opts: { access?: TlAccess; deps?: BoardStoreDeps } = {},
): Promise<Harness> {
  const server = fakeServer(payloadOf(rows, deps, board));
  if (opts.access) server.access = opts.access;
  const bus = createEventBus();
  const events: TimelinesEvent[] = [];
  bus.subscribe((e) => events.push(e));
  let n = 0;
  const store = createBoardStore('b1', {
    api: server.api,
    bus,
    now: () => new Date(2026, 2, 4, 10, 0, 0),
    newId: () => `id${(n += 1)}`,
    clipboard: null,
    ...opts.deps,
  });
  await store.getState().load();
  return { store, server, events, bus };
}

/**
 * One browser's IndexedDB and Web Locks, in memory. `page(owner)` is a tab
 * opening (its lock held from then on); `close(owner)` is that tab going away.
 */
export interface FakeDevice {
  records: Map<string, QueueRecord>;
  open: Set<string>;
  page(owner: string): QueuePersistence;
  close(owner: string): void;
}

export function fakeDevice(): FakeDevice {
  const records = new Map<string, QueueRecord>();
  const open = new Set<string>();
  const key = (boardId: string, opId: string) => `${boardId}\u0000${opId}`;
  const backend: QueueBackend = {
    put: async (r) => {
      records.set(key(r.boardId, r.opId), structuredClone(r));
    },
    remove: async (b, o) => {
      records.delete(key(b, o));
    },
    list: async (b) =>
      [...records.values()].filter((r) => r.boardId === b).map((r) => structuredClone(r)),
    clear: async () => {
      records.clear();
    },
  };
  let claiming: Promise<unknown> = Promise.resolve();
  const locks: QueueLocks = {
    hold: async (owner) => {
      open.add(owner);
    },
    alive: async () => new Set(open),
    exclusive<T>(_board: string, fn: () => Promise<T>): Promise<T> {
      const run = claiming.then(fn);
      claiming = run.catch(() => undefined);
      return run;
    },
  };
  return {
    records,
    open,
    page: (owner) => createQueuePersistence(backend, locks, owner),
    close: (owner) => {
      open.delete(owner);
    },
  };
}
