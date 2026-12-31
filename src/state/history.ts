/**
 * Undo / redo for the Financials workspace: a per-tab, in-memory history of the
 * store's `data` snapshots. docs/design/2026-12-undo-redo-financials.md is the
 * design; this header is the contract.
 *
 * A STEP IS TWO REFERENCES. Every mutator hands back a fresh immutable
 * `AppState` (or the same one for a no-op), so undo puts back the exact object
 * the store held before the edit. Nothing is recomputed, which is why undo
 * cannot move a euro: the figures are the ones that were on screen.
 *
 * TRANSACTIONS. store.ts wraps every slice action in `runAction`, so one action
 * call is one step however many times it calls `set`. `withHistory` opens an
 * outer transaction for work spanning several actions; nested transactions fold
 * into the outermost, whose label wins. A `set` outside any transaction is
 * recorded through `recordLoose`, so `past.at(-1).after === data` holds after
 * every commit, and undo refuses (and clears) if it ever does not.
 *
 * NOT RECORDED: anything inside `withoutHistory` (persistence adopting the
 * server's snapshot), and the undo/redo commits themselves.
 *
 * STORE-AGNOSTIC. This module never imports the store: store.ts hands it
 * `read` and `commit` through `bindHistory`, and `commit` is the store's
 * write-scoped `set`, so an undo is refused exactly where the edit would be.
 */

import type { AppState } from '@/domain/types';

export interface HistoryStep {
  readonly label: string;
  readonly before: AppState;
  readonly after: AppState;
  /** Coalescing key (action + target, without the value), or null. */
  readonly key: string | null;
  /** When the step was last extended, ms. */
  readonly at: number;
}

export interface HistorySnapshot {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undoLabel: string | null;
  readonly redoLabel: string | null;
  readonly size: number;
}

export type HistoryEvent =
  | { kind: 'undone' | 'redone'; label: string }
  | { kind: 'cleared'; reason: ClearReason; dropped: number }
  /** Undo/redo could not be applied (refused by the write scope, or the chain broke). */
  | { kind: 'refused'; direction: 'undo' | 'redo'; label: string };

export type ClearReason = 'remote' | 'boot' | 'diverged' | 'manual';

export const HISTORY_CAP = 100;
export const COALESCE_MS = 1000;

/** Label and coalescing key for one action call. */
export interface StepDescription {
  label: string;
  key?: string | null;
}

let past: HistoryStep[] = [];
let future: HistoryStep[] = [];
let suspended = 0;
let depth = 0;
let now: () => number = () => Date.now();

let read: (() => AppState) | null = null;
let commit: ((data: AppState) => void) | null = null;

const listeners = new Set<(event: HistoryEvent | null) => void>();
let cached: HistorySnapshot | null = null;

/** Called once by store.ts. */
export function bindHistory(binding: {
  read: () => AppState;
  commit: (data: AppState) => void;
}): void {
  read = binding.read;
  commit = binding.commit;
}

function changed(event: HistoryEvent | null): void {
  cached = null;
  for (const listener of listeners) listener(event);
}

/** Every change to the stacks (event null) and every undo/redo/clear (event set). */
export function subscribeHistory(listener: (event: HistoryEvent | null) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Stable between changes, for useSyncExternalStore. */
export function getHistorySnapshot(): HistorySnapshot {
  if (cached) return cached;
  cached = {
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    undoLabel: past.at(-1)?.label ?? null,
    redoLabel: future.at(-1)?.label ?? null,
    size: past.length,
  };
  return cached;
}

const EMPTY: HistorySnapshot = {
  canUndo: false,
  canRedo: false,
  undoLabel: null,
  redoLabel: null,
  size: 0,
};
/** The server render's snapshot: history is client-only. */
export function getServerHistorySnapshot(): HistorySnapshot {
  return EMPTY;
}

function push(step: Omit<HistoryStep, 'at'>): void {
  const at = now();
  const top = past.at(-1);
  if (
    step.key !== null &&
    top !== undefined &&
    future.length === 0 &&
    top.key === step.key &&
    top.after === step.before &&
    at - top.at <= COALESCE_MS
  ) {
    past[past.length - 1] = { ...top, after: step.after, at };
  } else {
    past.push({ ...step, at });
    if (past.length > HISTORY_CAP) past.splice(0, past.length - HISTORY_CAP);
  }
  future = [];
  changed(null);
}

/**
 * Run one store action as a transaction. `describe` is called only if the action
 * changed `data`, and sees nothing but the arguments it closed over and `before`.
 */
export function runAction<T>(describe: (before: AppState) => StepDescription, fn: () => T): T {
  if (suspended > 0 || read === null) return fn();
  if (depth > 0) {
    depth += 1;
    try {
      return fn();
    } finally {
      depth -= 1;
    }
  }
  const before = read();
  const current = read;
  depth = 1;
  try {
    return fn();
  } finally {
    depth = 0;
    const after = current();
    if (after !== before) {
      const { label, key = null } = describe(before);
      push({ label, before, after, key });
    }
  }
}

/**
 * Group everything `fn` does to the store into ONE undo step called `label`.
 * Synchronous: an `await` inside would let unrelated edits into the step.
 */
export function withHistory<T>(label: string, fn: () => T): T {
  return runAction(() => ({ label, key: null }), fn);
}

/** Run `fn` without recording: for adopting the server's own snapshot. */
export function withoutHistory<T>(fn: () => T): T {
  suspended += 1;
  try {
    return fn();
  } finally {
    suspended -= 1;
  }
}

/**
 * A commit made outside any transaction (store.ts calls this from its `set`).
 * Recorded as its own step so the chain to `data` never breaks.
 */
export function recordLoose(before: AppState, after: AppState): void {
  if (suspended > 0 || depth > 0 || read === null || before === after) return;
  push({ label: 'Change', before, after, key: null });
}

/** Drop every step. Returns how many undo steps were dropped. */
export function clearHistory(reason: ClearReason): number {
  const dropped = past.length;
  const had = dropped + future.length;
  past = [];
  future = [];
  if (had > 0) changed({ kind: 'cleared', reason, dropped });
  return dropped;
}

function apply(direction: 'undo' | 'redo'): HistoryStep | null {
  if (read === null || commit === null || depth > 0) return null;
  const from = direction === 'undo' ? past : future;
  const step = from.at(-1);
  if (!step) return null;
  const expected = direction === 'undo' ? step.after : step.before;
  const target = direction === 'undo' ? step.before : step.after;
  // The chain is broken: something changed `data` that history never saw.
  // Restoring `target` would silently erase it, so refuse and start over.
  if (read() !== expected) {
    changed({ kind: 'refused', direction, label: step.label });
    clearHistory('diverged');
    return null;
  }
  const write = commit;
  withoutHistory(() => write(target));
  if (read() !== target) {
    // The write scope refused it (and has already said why).
    changed({ kind: 'refused', direction, label: step.label });
    return null;
  }
  from.pop();
  (direction === 'undo' ? future : past).push(step);
  changed({ kind: direction === 'undo' ? 'undone' : 'redone', label: step.label });
  return step;
}

/** Undo the newest step. Returns it, or null when there was nothing to undo. */
export function undo(): HistoryStep | null {
  return apply('undo');
}

/** Redo the newest undone step. Returns it, or null. */
export function redo(): HistoryStep | null {
  return apply('redo');
}

/** Tests only: reset the module and optionally fix the clock. */
export function resetHistoryForTests(clock?: () => number): void {
  past = [];
  future = [];
  suspended = 0;
  depth = 0;
  now = clock ?? (() => Date.now());
  cached = null;
}
