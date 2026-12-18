// Undo and redo for one board, as stacks of INVERSE OPS. A step is one batch:
// the ops that were sent and, for each, the ops that undo it (apply.ts derives
// them). Undoing sends the inverse as a new batch like any other edit.
//
// INVERSES, NOT SNAPSHOTS. A snapshot stack would restore the board as it was and
// so erase everything a colleague did since; an inverse op touches only what the
// original touched. That is why a remote change never clears either stack, and
// why an undo of a field someone else has since changed is a plain server
// conflict (current is neither `from` nor `to`): the person gets the conflict
// toast, adopts the server's value, and the stacks stay consistent because the
// failed op is pruned from its step by prune().
//
// A NEW EDIT CLEARS REDO, an undo or redo does not: redo is the undo of an undo.
// The cap is 200 steps, past the plan's 100.
//
// STEPS CAN SPAN BATCHES. The server takes 500 ops a batch; a step bigger than
// that is sent as several, `opIds` in order, and stays ONE step for the user. An
// op's index inside the whole step is its chunk number times BATCH_LIMIT plus its
// index in the chunk, which is what prune() unpicks.

import type { TlBoardOp } from '@/domain/timelines';
import { flattenInverses } from './apply';

export const BATCH_LIMIT = 500;
export const HISTORY_LIMIT = 200;

export interface HistoryStep {
  /** The opId of each chunk the step was sent as. */
  opIds: string[];
  ops: TlBoardOp[];
  /** inverses[i] undoes ops[i]. */
  inverses: TlBoardOp[][];
  /** Indexes into `ops` the server refused; they are skipped, never renumbered away. */
  dropped?: ReadonlySet<number>;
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
  canUndo(): boolean;
  canRedo(): boolean;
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
    canUndo: () => undo.length > 0,
    canRedo: () => redo.length > 0,
    clear() {
      undo = [];
      redo = [];
    },
  };
}
