// Undo and redo for one board, as stacks of INVERSE OPS. A step is one batch:
// the ops that were sent and, for each, the ops that undo it (apply.ts derives
// them). Undoing sends the inverse as a new batch like any other edit.
//
// INVERSES, NOT SNAPSHOTS. A snapshot stack would restore the board as it was and
// so erase everything a colleague did since; an inverse op touches only what the
// original touched. That is why a remote change never clears either stack. An
// undo of something someone else has since changed is not sent at all
// (undoCheck.ts, before sending); if their change lands after this tab's last
// poll, the server conflicts it (current is neither `from` nor `to`), the
// store says "Not undone", and the stacks stay consistent because the failed
// op is pruned from its step by prune().
//
// A NEW EDIT CLEARS REDO, an undo or redo does not: redo is the undo of an undo.
// The cap is 100 steps (docs/design/2026-12-undo-redo-timelines.md).
//
// A STEP KNOWS WHAT IT IS AND WHAT IT LEFT. `label` names it for the toolbar and
// the toast; `after` is the after image undoCheck.ts compares before an inverse
// that deletes is sent. When a step cannot be undone without clobbering someone,
// dropBlocked() forgets it and every step behind it whose keys overlap it,
// transitively: undoing those would land on a board the skipped step no longer
// explains.
//
// STEPS CAN SPAN BATCHES. The server takes 500 ops a batch; a step bigger than
// that is sent as several, `opIds` in order, and stays ONE step for the user. An
// op's index inside the whole step is its chunk number times BATCH_LIMIT plus its
// index in the chunk, which is what prune() unpicks.

import type { TlBoardOp } from '@/domain/timelines';
import { flattenInverses, pendingKeys } from './apply';
import type { AfterImage } from './undoCheck';

export const BATCH_LIMIT = 500;
export const HISTORY_LIMIT = 100;

const NO_IMAGE: AfterImage = { rows: new Map(), deps: new Map() };

export interface HistoryStep {
  /** The opId of each chunk the step was sent as. */
  opIds: string[];
  ops: TlBoardOp[];
  /** inverses[i] undoes ops[i]. */
  inverses: TlBoardOp[][];
  /** Indexes into `ops` the server refused; they are skipped, never renumbered away. */
  dropped?: ReadonlySet<number>;
  /** What the step did, for "Undo …" and "Undone: …"; the undo of a step keeps its label. */
  label?: string;
  /** The state the step left, for the inverse's deletes (undoCheck.ts). */
  after?: AfterImage;
}

export const afterOf = (step: HistoryStep): AfterImage => step.after ?? NO_IMAGE;

/** The keys a step's ops write (apply.ts pendingKeys). */
export const keysOf = (step: HistoryStep): Set<string> => pendingKeys(step.ops);

const splitKey = (k: string): [string, string] => {
  const i = k.lastIndexOf(':');
  return [k.slice(0, i), k.slice(i + 1)];
};

/** `row:X:name` overlaps `row:X:name` and `row:X:$`; `$` is the whole entity. */
export function keysOverlap(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  const ents = new Set<string>();
  const whole = new Set<string>();
  for (const k of a) {
    const [ent, f] = splitKey(k);
    ents.add(ent);
    if (f === '$') whole.add(ent);
  }
  for (const k of b) {
    const [ent, f] = splitKey(k);
    if (a.has(k) || whole.has(ent) || (f === '$' && ents.has(ent))) return true;
  }
  return false;
}

/** The ops that undo a step, ready to be built and sent. */
export function inverseOf(step: HistoryStep): TlBoardOp[] {
  const drop = step.dropped;
  return flattenInverses(
    drop ? step.inverses.map((inv, i) => (drop.has(i) ? [] : inv)) : step.inverses,
  );
}

/** `items` cut into server-sized batches. */
export function chunk<T>(items: readonly T[], size = BATCH_LIMIT): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export interface History {
  /** A fresh edit: onto the undo stack, redo cleared. */
  record(step: HistoryStep): void;
  /** The step an undo just produced, onto the redo stack. */
  recordRedo(step: HistoryStep): void;
  /** The step a redo just produced, onto the undo stack, redo kept. */
  recordUndo(step: HistoryStep): void;
  takeUndo(): HistoryStep | null;
  takeRedo(): HistoryStep | null;
  /** Forgets the ops of a step that the server conflicted or rejected. */
  prune(opId: string, failedIndexes: ReadonlySet<number>): void;
  /**
   * After a blocked step was taken from `stack`: forgets every step left on it
   * whose keys overlap `keys`, nearest first, adding each dropped step's keys as
   * it goes. Returns how many it dropped.
   */
  dropBlocked(stack: 'undo' | 'redo', keys: ReadonlySet<string>): number;
  canUndo(): boolean;
  canRedo(): boolean;
  /** The label of the step an undo / a redo would take now. */
  undoLabel(): string | null;
  redoLabel(): string | null;
  clear(): void;
}

export function createHistory(limit = HISTORY_LIMIT): History {
  let undo: HistoryStep[] = [];
  let redo: HistoryStep[] = [];

  const push = (stack: HistoryStep[], step: HistoryStep): void => {
    if (step.ops.length === 0) return;
    stack.push(step);
    if (stack.length > limit) stack.shift();
  };

  const pruneStack = (
    stack: HistoryStep[],
    opId: string,
    failed: ReadonlySet<number>,
  ): HistoryStep[] => {
    const out: HistoryStep[] = [];
    for (const step of stack) {
      const chunkNo = step.opIds.indexOf(opId);
      if (chunkNo < 0) {
        out.push(step);
        continue;
      }
      const dropped = new Set(step.dropped);
      for (const i of failed) dropped.add(chunkNo * BATCH_LIMIT + i);
      if (dropped.size < step.ops.length) out.push({ ...step, dropped });
    }
    return out;
  };

  return {
    record(step) {
      push(undo, step);
      redo = [];
    },
    recordRedo(step) {
      push(redo, step);
    },
    recordUndo(step) {
      push(undo, step);
    },
    takeUndo: () => undo.pop() ?? null,
    takeRedo: () => redo.pop() ?? null,
    prune(opId, failed) {
      undo = pruneStack(undo, opId, failed);
      redo = pruneStack(redo, opId, failed);
    },
    dropBlocked(which, keys) {
      const stack = which === 'undo' ? undo : redo;
      const seen = new Set(keys);
      const keep: HistoryStep[] = [];
      let dropped = 0;
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        const k = keysOf(stack[i]);
        if (keysOverlap(seen, k)) {
          for (const x of k) seen.add(x);
          dropped += 1;
        } else keep.push(stack[i]);
      }
      keep.reverse();
      if (which === 'undo') undo = keep;
      else redo = keep;
      return dropped;
    },
    canUndo: () => undo.length > 0,
    canRedo: () => redo.length > 0,
    undoLabel: () => undo.at(-1)?.label ?? null,
    redoLabel: () => redo.at(-1)?.label ?? null,
    clear() {
      undo = [];
      redo = [];
    },
  };
}
