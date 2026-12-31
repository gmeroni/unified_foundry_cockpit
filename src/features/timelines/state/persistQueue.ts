// The op queue's copy on disk: every batch a board's queue holds is also kept in
// IndexedDB until the server has answered it, so an edit made offline, or one
// still unsent when the tab closes or reloads, is sent by the next tab that
// opens the board. queue.ts stays in memory and knows nothing of this file;
// boardStore.ts saves on enqueue, forgets on an answer or a drop, and claims on
// load.
//
// KEYED BY BOARD AND opId: one object store, key path [boardId, opId], so a
// board's batches are one key range. A record carries the batch (ops and their
// inverses, so a batch the server will never take can still be rolled back),
// the `baseRev` it was built on, and which page queued it.
//
// REPLAY IS SAFE because a batch keeps its opId: the server answers a batch it
// has already applied from its stored result (`replayed`) instead of applying
// it twice (db/timelinesOps.ts, "IDEMPOTENT BY opId"). The stored answer is kept
// 7 days; a batch replayed later than that is applied again, which the field
// merge (`from`/`to`) and the id checks make a no-op or a plain rejection.
//
// ONE SENDER PER BATCH, ACROSS TABS. Each page holds a Web Lock named
// `ufrm:tl-tab:<page id>` for as long as it is open, and saves nothing until it
// holds it. On load a board claims, under the exclusive lock
// `ufrm:tl-claim:<board id>`, only the records whose page no longer holds its
// lock, and rewrites their owner to itself in the same step. So two tabs open
// on one board never both send a batch: each sends its own, and the orphans of
// a closed tab go to exactly one of the tabs that open after it.
//
// ONLY ITS AUTHOR SENDS IT. A record carries the `sub` of the person who made
// the edit, and a board claims only the orphans of the person now signed in. A
// left-behind batch of anyone else (a shared laptop, a session that expired
// without a sign-out) is deleted at claim time, never sent under another name.
//
// NO COPY OUTLIVES THE SESSION (src/state/persistence.ts has the policy). A
// 401 purges every record, sign-out's `Clear-Site-Data: "storage"` wipes the
// database, and a queue cleared on a permission change forgets its records.
//
// BEST EFFORT. Without IndexedDB or Web Locks (an old browser, private modes
// that refuse storage, tests) `browserQueuePersistence()` is null and the queue
// is memory-only, exactly as before. A failed write is ignored: persistence must
// never stop an edit.

import type { TlBoardOp } from '@/domain/timelines';
import { newId } from '@/lib/ids';

export const QUEUE_DB = 'ufrm:timelines-queue';
export const QUEUE_STORE = 'batches';
const TAB_LOCK = 'ufrm:tl-tab:';
const CLAIM_LOCK = 'ufrm:tl-claim:';

export interface QueueRecord {
  boardId: string;
  opId: string;
  /** The page that queued it, or claimed it last. */
  owner: string;
  /** Milliseconds since the epoch, then a per-page counter: replay order. */
  at: number;
  seq: number;
  baseRev: number;
  /** The signed-in person who made the edit (TlAccess.sub). */
  sub: string;
  ops: TlBoardOp[];
  inverses: TlBoardOp[][];
}

/** Storage for records. IndexedDB in the browser, a Map in tests. */
export interface QueueBackend {
  put(r: QueueRecord): Promise<void>;
  remove(boardId: string, opId: string): Promise<void>;
  list(boardId: string): Promise<QueueRecord[]>;
  clear(): Promise<void>;
}

/** Page liveness and the claim lock. Web Locks in the browser. */
export interface QueueLocks {
  /** Resolves once this page holds its liveness lock; held until the page goes. */
  hold(owner: string): Promise<void>;
  /** Owners whose page is still open. */
  alive(): Promise<ReadonlySet<string>>;
  /** Runs `fn` while holding the board's claim lock exclusively. */
  exclusive<T>(boardId: string, fn: () => Promise<T>): Promise<T>;
}

export interface QueuePersistence {
  readonly owner: string;
  save(
    boardId: string,
    batch: Pick<QueueRecord, 'opId' | 'ops' | 'inverses' | 'baseRev' | 'sub'>,
  ): void;
  forget(boardId: string, opId: string): void;
  /** Forget everything: the session ended. */
  purge(): void;
  /**
   * Take this board's orphaned records (their page is gone) made by `sub`,
   * oldest first; delete the orphans anyone else made.
   */
  claim(boardId: string, sub: string): Promise<QueueRecord[]>;
  /** Resolves when every write issued so far has settled (tests, flush). */
  flushed(): Promise<void>;
}

export function createQueuePersistence(
  backend: QueueBackend,
  locks: QueueLocks,
  owner: string = newId(),
  clock: () => number = Date.now,
): QueuePersistence {
  let seq = 0;
  // Writes run one after another, in call order, and only once this page holds
  // its lock: a record must never exist while its owner looks dead.
  let tail: Promise<unknown> = locks.hold(owner).catch(() => undefined);
  const enqueue = (write: () => Promise<unknown>): void => {
    tail = tail.then(write).catch(() => undefined);
  };
  return {
    owner,
    save(boardId, b) {
      if (b.sub === '') return; // nobody signed in: nothing may be kept
      const rec: QueueRecord = {
        boardId,
        opId: b.opId,
        owner,
        at: clock(),
        seq: seq++,
        baseRev: b.baseRev,
        sub: b.sub,
        ops: b.ops,
        inverses: b.inverses,
      };
      enqueue(() => backend.put(rec));
    },
    forget(boardId, opId) {
      enqueue(() => backend.remove(boardId, opId));
    },
    purge() {
      enqueue(() => backend.clear());
    },
    claim(boardId, sub) {
      const run = tail.then(() =>
        locks.exclusive(boardId, async () => {
          const [records, alive] = await Promise.all([backend.list(boardId), locks.alive()]);
          const orphans = records.filter((r) => r.owner !== owner && !alive.has(r.owner));
          const mine = orphans
            .filter((r) => sub !== '' && r.sub === sub)
            .sort((a, b) => a.at - b.at || a.seq - b.seq);
          for (const r of orphans) {
            if (mine.includes(r)) await backend.put({ ...r, owner });
            else await backend.remove(r.boardId, r.opId);
          }
          return mine.map((r) => ({ ...r, owner }));
        }),
      );
      const settled = run.catch((): QueueRecord[] => []);
      tail = settled;
      return settled;
    },
    flushed() {
      return tail.then(() => undefined);
    },
  };
}

// ---------------------------------------------------------------------------
// The browser's implementation
// ---------------------------------------------------------------------------

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export function indexedDbBackend(idb: IDBFactory): QueueBackend {
  let opened: Promise<IDBDatabase> | null = null;
  // Opens the database, creating the store if it is missing. A database that
  // exists WITHOUT the store (opened by something else at version 1) would
  // otherwise refuse every write forever, so it is bumped a version to add it.
  const open = (version?: number): Promise<IDBDatabase> =>
    new Promise((resolve, reject) => {
      const req = version === undefined ? idb.open(QUEUE_DB) : idb.open(QUEUE_DB, version);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(QUEUE_STORE)) {
          req.result.createObjectStore(QUEUE_STORE, { keyPath: ['boardId', 'opId'] });
        }
      };
      req.onsuccess = () => {
        const handle = req.result;
        if (!handle.objectStoreNames.contains(QUEUE_STORE)) {
          handle.close();
          open(handle.version + 1).then(resolve, reject);
          return;
        }
        // Another tab's upgrade, or Clear-Site-Data: let go so it can proceed.
        handle.onversionchange = () => {
          handle.close();
          opened = null;
        };
        resolve(handle);
      };
      req.onerror = () => reject(req.error);
    });
  const db = (): Promise<IDBDatabase> => {
    opened ??= open().catch((e: unknown) => {
      opened = null;
      throw e;
    });
    return opened;
  };
  const write = async (fn: (s: IDBObjectStore) => void): Promise<void> => {
    const tx = (await db()).transaction(QUEUE_STORE, 'readwrite');
    fn(tx.objectStore(QUEUE_STORE));
    await done(tx);
  };
  return {
    put: (r) => write((s) => s.put(r)),
    remove: (boardId, opId) => write((s) => s.delete([boardId, opId])),
    clear: () => write((s) => s.clear()),
    async list(boardId) {
      const tx = (await db()).transaction(QUEUE_STORE, 'readonly');
      const range = IDBKeyRange.bound([boardId], [boardId, []]);
      return (await request(tx.objectStore(QUEUE_STORE).getAll(range))) as QueueRecord[];
    },
  };
}

export function webLocks(locks: LockManager): QueueLocks {
  return {
    hold(owner) {
      return new Promise<void>((resolve, reject) => {
        locks
          .request(TAB_LOCK + owner, () => {
            resolve();
            return new Promise<never>(() => {}); // held until the page goes
          })
          .catch(reject);
      });
    },
    async alive() {
      const { held = [] } = await locks.query();
      const out = new Set<string>();
      for (const l of held) {
        if (l.name?.startsWith(TAB_LOCK)) out.add(l.name.slice(TAB_LOCK.length));
      }
      return out;
    },
    exclusive<T>(boardId: string, fn: () => Promise<T>): Promise<T> {
      return locks.request(CLAIM_LOCK + boardId, () => fn()) as Promise<T>;
    },
  };
}

let shared: QueuePersistence | null | undefined;

/** This page's persistence, or null where IndexedDB or Web Locks is missing. */
export function browserQueuePersistence(): QueuePersistence | null {
  if (shared !== undefined) return shared;
  const idb = typeof indexedDB === 'undefined' ? null : indexedDB;
  const locks = typeof navigator === 'undefined' ? null : (navigator.locks ?? null);
  shared =
    idb !== null && locks !== null && typeof IDBKeyRange !== 'undefined'
      ? createQueuePersistence(indexedDbBackend(idb), webLocks(locks))
      : null;
  return shared;
}
