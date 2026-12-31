// The op queue: edits wait here, one batch at a time, until the server has
// answered each. It knows about sending, retrying and halting; it does not know
// what an op means (the store folds results into state) or what a toast says.
//
// ONE BATCH IN FLIGHT. Batches are applied by the server in the order they
// arrive; two in flight could cross, and a later batch's `from` values assume the
// earlier one landed. So the queue is strictly serial per board.
//
// A RETRY IS THE SAME REQUEST. A batch keeps its opId across every attempt: if
// the first attempt reached the server and only the answer was lost, the server
// answers the retry from its stored result (`replayed`) instead of applying it
// twice. Backoff is 1 s, 2 s, 4 s ... capped at 30 s; it resets on success.
//
// FAILURES SPLIT THREE WAYS.
//   retry   network, 503, 5xx: the work is safe in the queue; wait and try again.
//           Only a network failure reads as 'offline'; a sick server is 'error'.
//           A network failure or a 503 retries for as long as it takes. Any other
//           5xx gets SERVER_ATTEMPTS tries and is then dropped like a 400: a batch
//           that hits a server bug fails the same way every time, and retrying
//           it forever held every later edit behind it with "Saving..." showing.
//   halt    401 (signed out) and 403 (permission changed): sending more would
//           only be refused. The queue keeps its batches and stops until
//           resume(); the store decides what to do (sign in again, drop edits).
//   drop    400, 404, 413: the server will never take this batch. It is removed
//           and reported, so one bad batch cannot block every edit behind it.
//
// TIMERS ARE LOOKED UP LATE (global setTimeout at call time) so fake timers in a
// test take effect on a queue built before they were installed.

import type { TlOpResult } from '@/domain/timelines';
import { toFailure } from './api';
import type { SaveState, TimelinesFailure } from './types';

/** Tries for a batch the server keeps answering with a 5xx other than 503. */
export const SERVER_ATTEMPTS = 5;

export interface QueueItem {
  opId: string;
  ops: readonly unknown[];
}

export interface QueueStatus {
  state: SaveState;
  pending: number;
  halted: 'auth' | 'permission' | null;
}

export interface QueueConfig<B extends QueueItem> {
  send(batch: B): Promise<TlOpResult>;
  /** The server answered (applied, conflicted or rejected; possibly replayed). */
  onResult(batch: B, result: TlOpResult): void;
  /** The server will never take this batch; roll its ops back. */
  onDropped(batch: B, failure: TimelinesFailure): void;
  onStatus(status: QueueStatus): void;
  /** 401: the queue has halted and kept its batches. */
  onSignedOut(): void;
  /** 403: the queue has halted and kept its batches. */
  onForbidden(): void;
  /** The first network failure of a run of them. */
  onOffline(pending: number): void;
  /** Runs before each send; may await a sync so `baseRev` is current. */
  beforeSend?(): Promise<void>;
  /** The queue emptied after having sent something. */
  onDrained?(): void;
  baseDelayMs?: number;
  maxDelayMs?: number;
}

export interface OpQueue<B extends QueueItem> {
  enqueue(batch: B): void;
  /**
   * Puts batches at the head of the queue WITHOUT sending: a board restores
   * what a closed tab left behind before it has loaded, and sends on resume().
   */
  restore(batches: readonly B[]): void;
  /** Unresolved batches, oldest first (the first may be in flight). */
  snapshot(): B[];
  pending(): number;
  /** Clears a halt and any backoff wait, and sends again now. */
  resume(): void;
  /** Drops everything unresolved (after a reload that discards local edits). */
  clear(): void;
  /** Resolves when nothing is left to send. For tests and for flush-before-leave. */
  idle(): Promise<void>;
}

export function createOpQueue<B extends QueueItem>(cfg: QueueConfig<B>): OpQueue<B> {
  const base = cfg.baseDelayMs ?? 1000;
  const max = cfg.maxDelayMs ?? 30_000;
  let items: B[] = [];
  let inFlight = false;
  let halted: QueueStatus['halted'] = null;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let failing: SaveState | null = null;
  let sentSomething = false;
  let waiters: (() => void)[] = [];

  const status = (): QueueStatus => ({
    state: halted !== null ? 'error' : (failing ?? (items.length > 0 ? 'saving' : 'saved')),
    pending: items.length,
    halted,
  });
  const emit = (): void => cfg.onStatus(status());
  const settle = (): void => {
    if (items.length > 0 || inFlight) return;
    const w = waiters;
    waiters = [];
    for (const f of w) f();
  };

  async function pump(): Promise<void> {
    if (inFlight || halted !== null || timer !== null || items.length === 0) {
      settle();
      return;
    }
    inFlight = true;
    const batch = items[0];
    let delivered: TlOpResult | null = null;
    try {
      if (cfg.beforeSend) await cfg.beforeSend();
      const result = await cfg.send(batch);
      items = items.filter((b) => b !== batch);
      attempt = 0;
      failing = null;
      sentSomething = true;
      inFlight = false;
      delivered = result;
    } catch (e) {
      inFlight = false;
      const failure = toFailure(e);
      switch (failure.code) {
        case 'unauthenticated':
          halted = 'auth';
          emit();
          cfg.onSignedOut();
          return;
        case 'forbidden':
          halted = 'permission';
          emit();
          cfg.onForbidden();
          return;
        case 'network':
        case 'unavailable':
        case 'server': {
          if (failure.code === 'server' && attempt + 1 >= SERVER_ATTEMPTS) {
            items = items.filter((b) => b !== batch);
            attempt = 0;
            failing = null;
            cfg.onDropped(batch, failure);
            break;
          }
          const wasOffline = failing === 'offline';
          failing = failure.code === 'network' ? 'offline' : 'error';
          const delay = Math.min(base * 2 ** attempt, max);
          attempt += 1;
          timer = setTimeout(() => {
            timer = null;
            void pump();
          }, delay);
          emit();
          if (failing === 'offline' && !wasOffline) cfg.onOffline(items.length);
          return;
        }
        default:
          items = items.filter((b) => b !== batch);
          cfg.onDropped(batch, failure);
      }
    }
    if (delivered !== null) {
      try {
        cfg.onResult(batch, delivered);
      } catch {
        // A handler bug must not wedge the queue behind it.
      }
    }
    emit();
    if (items.length === 0 && sentSomething) {
      sentSomething = false;
      cfg.onDrained?.();
    }
    await pump();
  }

  return {
    enqueue(batch) {
      items.push(batch);
      emit();
      void pump();
    },
    restore(batches) {
      if (batches.length === 0) return;
      const head = inFlight ? items.slice(0, 1) : [];
      items = [...head, ...batches, ...items.slice(head.length)];
      emit();
    },
    snapshot: () => [...items],
    pending: () => items.length,
    resume() {
      halted = null;
      attempt = 0;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      emit();
      void pump();
    },
    clear() {
      items = [];
      failing = null;
      halted = null;
      attempt = 0;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      emit();
      settle();
    },
    idle() {
      if (items.length === 0 && !inFlight) return Promise.resolve();
      return new Promise<void>((resolve) => {
        waiters.push(resolve);
      });
    },
  };
}
