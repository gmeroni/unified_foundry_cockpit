# Undo and redo in Project Planning (Timelines)

Status: built 2026-12-31 on branch `undo/tl-history`. Owner: the Timelines state layer
(`src/features/timelines/state/`). Financials has its own undo (`src/state/history.ts`); the two
share nothing because Timelines edits are ops sent to the server and Financials edits are snapshot
writes.

## What already existed

Timelines shipped with inverse-op undo: `apply.ts` derives, for every op, the ops that undo it
against the state it was applied to. `undo.ts` keeps the stacks, and `boardStore.ts` sends an undo
as a new batch with a new `opId` through the same op queue. Redo re-sends the forward ops the same
way. The server stays the source of truth. A delete's inverse restores the soft-deleted subtree,
with its position, followed by the links the delete removed. A multi-row command (bulk set, shift
dates, paste, a drag with its cascade) is one batch and so one step. Ctrl/Cmd+Z, Ctrl+Shift+Z and
Ctrl+Y were bound, and text fields kept their native undo (`hooks/shortcuts.ts`).

This change closes the gaps between that and the agreed product rules.

## Rules, and where each lives

| Rule                                                                 | Where                                                                |
| -------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Inverse computed against the state the op was applied to             | `apply.ts` `applyOp` (unchanged)                                     |
| Undo and redo go out as new ops through the queue                    | `boardStore.ts` `undo()` / `redo()` (unchanged)                      |
| One step per command, multi-row commands included                    | `boardStore.ts` `run()`: one build, one `commit`                     |
| Never clobber someone else                                           | `undoCheck.ts` before sending; the server's field merge after        |
| A blocked step and the steps behind it that depend on it are dropped | `undo.ts` `dropBlocked`                                              |
| History per board, per tab, in memory, 100 steps                     | `undo.ts` `HISTORY_LIMIT`; one store per board (`BoardProvider` key) |
| Leaving the board clears it                                          | the store is discarded with the provider                             |
| View-only has no history; a drop to View clears it                   | `boardStore.ts` access subscription                                  |
| Buttons name the step; toast "Undone: <label>" with Redo             | `BoardToolbar.tsx`, `toastModel.ts`                                  |

## Never clobber someone else

A step can be undone only while everything it changed still stands as the step left it. Before
anything is sent, `checkInverse` walks the inverse ops in order on a scratch copy of the board. It
checks each op against what is there now:

- **Field edit** (`row.update`, `dep.update`, `board.update`): each field's current value must equal
  the inverse's `from`, which is the value this step wrote. The comparison is per field, as the
  server's merge is, so a colleague who edited a different field of the same row does not block.
- **Move** (`row.move`): the row's placement must equal the inverse's `from`.
- **Undo of a create or restore** (`row.delete`): the row and every row under it must still match
  the after-image recorded when the step was committed, with no rows added under it. Deleting a row
  someone has since edited would erase their edit, and the server cannot catch this case because the
  undo's `baseRev` is already past their change.
- **Undo of a delete** (`row.restore`): the row must still be in the bin. If someone restored it,
  there is nothing to undo.
- **Undo of a link add** (`dep.delete`): the link must still match its after-image.
- **Undo of a link remove** (`dep.create`): the link must not exist again, and both ends must be live.

If any op fails the check, no part of the step is sent. The step is dropped, together with every step
behind it (older on the undo stack, newer on the redo stack) whose keys overlap it. Keys are at field
level, and `$` (the whole row) overlaps every field of that row. Dropping is transitive. The toast
reads **"Not undone: “<item>” was changed by <person> since."** The person's name comes from the
board's activity feed for that row (`/activity?row=<id>`, the newest entry). The change feed carries
only an opaque actor id. If the lookup fails or takes more than 1.5 s, the toast says "someone else".
If the newest change is this person's own, from another tab, the toast names them; that is accurate.

**The race window.** The local check sees what this tab has polled. A colleague's change that lands
between the last poll and the send is caught by the server's own rules: field edits and moves conflict
when the current value is neither `from` nor `to`. For a batch that is an undo or a redo, that conflict
gives the same "Not undone" toast and drops the dependent steps, instead of the ordinary conflict toast
with "Use mine" (which would clobber). The rest of that batch has already applied on the server. The
redo step keeps only the ops that applied (`prune`, unchanged). One gap remains: undoing a create whose
row a colleague edited inside that window deletes their edit. The server checks a delete against
`baseRev`, and the undo's `baseRev` is current. Closing it needs a per-row expected rev on `row.delete`,
which is a wire and server change. Recorded in the backlog, not built.

## Labels

Every command that records a step names it: "Change status of “Design”", "Move “Design”" (a Gantt drag),
"Shift dates of 4 rows", "Delete 3 rows", "Add a dependency", and so on (`stepLabel` in
`boardStore.ts`). The undo step and its redo share the label. The toolbar buttons' accessible names are
"Undo change status of “Design”" and "Redo …", and the tooltip adds the shortcut. Undo toasts
"Undone: <label>" with a Redo action, and redo toasts "Redone: <label>" with Undo. Both use one toast key,
so a run of Ctrl+Z replaces the toast instead of stacking it.

## Not in history

Board archive, restore and delete, baselines, and quotation links go through `plain()` and are not
steps. They have their own confirm or toast flows (design.md §11). Workspace edits (people, areas,
budget groups) have no undo (`workspaceStore.ts` header). Batches left by a closed tab and claimed after
a reload (`persistQueue.ts`, PR #123) carry no step: history is in memory and never persisted.

## Tests

- `undoCheck.test.ts`: applying each op kind and then its inverse returns the board deep-equal to where
  it started, for every op the history records. Each check refuses the case it exists for.
- `boardStore.test.ts`: the two-person conflict, where A edits, B edits the same field, A's undo is not
  sent, says B's name and drops A's dependent step; the server-conflict backstop; the 100-step cap;
  history cleared on a drop to View.
- `e2e/timelines-undo.spec.ts`: drag a bar, undo, reload, and the dates are restored.
