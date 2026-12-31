# Undo / redo in the Financials workspace

Status: built on `undo/fin-history`, December 2026. Scope: Capacity/Team,
Quotations, Contract, Roadmap and Data & Settings, everything that edits the
Zustand store (`src/state/store.ts`). Project Planning (Timelines) has its own
op-based state and its own undo; nothing here touches `src/features/timelines/`.

## What a step is

The store holds one immutable `AppState` in `data`, and every mutator hands back
either a fresh snapshot or the same object when nothing changed
(`src/state/slices/shared.ts`). So a history step is two references, not a diff:

```ts
interface HistoryStep {
  label: string;
  before: AppState;
  after: AppState;
  key: string | null;
  at: number;
}
```

Undo puts `before` back, redo puts `after` back. Restoring the very object the
store held is what makes undo exact: every euro, every sparse cell, array order
and `meta.updatedAt` come back as they were, because nothing is recomputed. The
cost is memory: a step shares every untouched array with its neighbours, so 100
steps cost the arrays that changed, not 100 snapshots.

## Where steps come from

`store.ts` wraps every slice action, so **each action call is one transaction**:
the outermost call opens it, and when it returns the step is recorded if
`data` moved. Actions that call other actions, or call `set` twice, still make
one step. `withHistory(label, fn)` opens an outer transaction for work that
spans several actions (the scenarios feature's "Apply scenario" uses it), and
its label wins over the inner actions'.

A `set` outside any action (none in app code today) is recorded as its own
step labelled "Change", so the chain `past[n].after === data` can never break
silently. If it does break anyway, undo refuses and clears history rather than
restoring a snapshot that would erase an edit it never saw.

Labels come from `src/state/historyLabels.ts`: one entry per action, built from
the action's arguments and the snapshot _before_ it ran, e.g.
"Edit estimate · Data Platform · Mar 2027". Unknown actions fall back to a
generic label, so a new action is undoable on day one and only its wording is
missing.

**Typing coalesces.** An entry may give a key (action plus the cell or field it
edits, without the value). A step with the same key as the newest step, within
1 s of it, and with no redo pending, extends that step: `before` stays, `after`
moves. Typing "1", ".", "5" into one cell is one undo.

History is per tab, in memory, capped at 100 steps (oldest dropped). A new step
clears the redo stack.

## What is not a step

- Navigation, selected quarter, view preferences: not in `AppState`, never seen.
- Adopting the server's snapshot: the boot read, a refetch after a 409, another
  window's or person's change arriving over the BroadcastChannel or on focus.
  `persistence.ts` runs those inside `withoutHistory` and then **clears** the
  history, because every recorded `before` is now a state the server no longer
  holds; undoing to one would silently revert someone else's work. When steps
  were dropped the adoption toast says "Undo history cleared".
- A refused edit (write scope): `data` does not move, so there is nothing to record.

Data → Import and Reset to demo data _are_ user edits and are undoable, as one
step each.

## Saving

Undo and redo commit through the store's write-scoped `set`, so the write scope
applies exactly as it does to the original edit, and the autosave subscription
sees an ordinary change: debounce, `If-Match` revision, 409 → adopt (which then
clears history), stale-schema checks. There is no second save path.

If someone else saved after the step but this tab has not heard yet, the undo's
save 409s, the tab adopts their snapshot and history is cleared: undo never
writes over another person's change.

## Interface

- **Buttons** in the cockpit's top bar beside the save status (AppShell only, so
  Timelines is untouched): Undo and Redo, `disabled` when empty. Accessible
  name and tooltip carry the next step: "Undo: Edit estimate · … · Mar 2027".
- **Keys**, on `document`: Ctrl/Cmd+Z undo; Ctrl/Cmd+Shift+Z and Ctrl+Y redo.
  Ignored when focus is in an editable control (input, textarea, select,
  contenteditable), so the field keeps its native text undo; ignored during IME
  composition and when another handler already called `preventDefault`.
- **Feedback**: an info toast "Undone: <label>" / "Redone: <label>" (the toast
  region is a polite live region). It names the Redo shortcut rather than
  carrying a Redo button: toasts dismiss themselves after 3.5 s, and a control
  that vanishes under the keyboard user is worse than none. The Redo button in
  the bar is the persistent control.

## Testing

- `history.test.ts`: transactions, coalescing, cap, redo clearing, refusal,
  divergence, `withHistory` nesting, clearing on adoption.
- A property test: N random store actions from a seeded generator, then N
  undos deep-equals the start; N redos deep-equals the end. The oracle and cost
  pins are untouched.
- `e2e/undo-financials.spec.ts`: edit an estimate, undo, reload, the undone
  value is what the server holds.
