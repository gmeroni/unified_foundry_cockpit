# What-if scenarios for the Financials plan

Status: design, 2026-12-31. PR 1 (the pure model) ships first; PR 2 (migration
0022, API, UI, apply) waits for the owner's go-ahead because a pushed migration
applies itself to production (see "Phasing").

Backlog item: "What-if scenario compare" (`docs/backlog.md`). The backlog's
original sketch (an `AppState.scenarios` slice with a schema bump) is **not**
what is built: scenarios are shared, live outside the snapshot, and change
neither `AppState` nor `schema_version`.

## What a person can do

1. **Duplicate** the live plan as a named scenario ("Q1 with two more
   engineers"), with an optional description.
2. **Edit** the scenario with the same editors the live plan uses (Quotations
   and the Team roster). A banner says, for as long as the scenario is open,
   _Editing scenario <name>: the live plan is not affected_.
3. **Compare** it with the live plan: euro by quarter, FTE supply / demand / gap
   by skill and month, and per-project deltas.
4. **Apply** it back onto the live plan, with a three-way diff that keeps what
   the live plan changed in the meantime.

## The data

One row per scenario in a new table, `scenario`, created by migration `0022`.
It is **outside the snapshot**: not in `CLEAR_ORDER`, listed in
`NOT_IN_THE_SNAPSHOT` with its reason, never touched by a `PUT /api/state`. The
migration is additive and does **not** bump `meta.schema_version`, so the build
already deployed keeps saving (same rule as 0011–0018).

| column             | meaning                                                                   |
| ------------------ | ------------------------------------------------------------------------- |
| `id`               | text, primary key (nanoid)                                                |
| `name`             | text, trimmed, 1–80 characters                                            |
| `description`      | text, at most 600 characters, may be empty                                |
| `created_by`       | the creator's `sub`; the UI shows the display name the activity feed uses |
| `created_at`       | timestamptz                                                               |
| `updated_by`       | the last editor's `sub`                                                   |
| `updated_at`       | timestamptz                                                               |
| `archived`         | boolean, default false                                                    |
| `base_fingerprint` | fingerprint of the live plan the scenario was copied from                 |
| `base`             | jsonb: the live `AppState` at creation, as stored                         |
| `plan`             | jsonb: the edited `AppState`                                              |
| `rev`              | integer, bumped by every write; the `If-Match` of the scenario API        |
| `applied_at`       | timestamptz, null until applied                                           |
| `applied_by`       | `sub`, null until applied                                                 |

**Why keep `base`.** Apply has to tell what the scenario changed from what the
live plan changed since the copy. Without the base, "the scenario has 2 FTE
here and the live plan has 3" cannot say who moved. The base costs one more
copy of the snapshot per scenario (≈124 KB of JSON); scenarios are few and
hand-made, so that is acceptable. The API caps a plan at 1 MB.

**Plans carry their `schemaVersion`.** A stored plan is an `AppState` JSON
document, so a later schema bump does not invalidate it: reading a scenario runs
it through `migrate()` (`src/state/migrations.ts`), the chain JSON import
already uses. The server validates every write with `parseSnapshot`
(`db/wire.ts`), the same parser `PUT /api/state` uses.

**The fingerprint** is a 64-bit FNV-1a hash of the canonical JSON of the plan's
_content_ (`planContent`, below): keys sorted, `null` and absent equal,
`meta`, `schemaVersion`, `estimateMonths` (a derived cache) and the Delivery
Monitor fields left out. It answers one question cheaply: "has the live plan
moved since this scenario was copied?" It is not a security property.

## The pure model (PR 1)

`src/features/scenarios/engine/`, no React, no I/O:

- `plan.ts` (portable: relative `.ts` imports, so `db/` can load it under bare
  node): `planContent`, `canon`, `planFingerprint`, `copyPlan`.
- `diff.ts`: `threeWayDiff(base, scenario, live)` and
  `mergeScenario(base, scenario, live, resolutions)`.
- `compare.ts`: `compareScenario(live, scenario)`, which runs the existing
  engine (`computeCost`, `skillMonthRollup`) on both plans and subtracts. **No
  formula is written twice**: every figure on the compare page is an engine
  output, and a test asserts each one equals the engine's own number.

### What the three-way diff compares

Every editable thing in the plan is an **item** with a stable key:

| collection             | item key                         | compared                                     |
| ---------------------- | -------------------------------- | -------------------------------------------- |
| `projects`             | `project:<id>`                   | per field                                    |
| `estimateRows`         | `row:<id>`                       | per field                                    |
| `estimates` (sparse)   | `estimate:<rowId>@<month>`       | FTE, absent = 0                              |
| `resources`            | `resource:<id>`                  | per field                                    |
| `allocations` (sparse) | `allocation:<resourceId>@<week>` | FTE, absent = 0                              |
| `resourceQuarters`     | `roster:<resourceId>@<quarter>`  | present / absent                             |
| `sows`                 | `sow:<code>`                     | per field (`overrideValue` is Contracting's) |
| `skillProfiles`        | `skill:<id>`                     | per field                                    |
| `projectNames`         | `name:<id>`                      | per field                                    |
| `businessDayOverrides` | `days:<month>`                   | business days, absent = none                 |
| `rateConfig`           | `rate:<field>`                   | the value                                    |
| `period`               | `period`                         | the value                                    |

Not items, and never applied: `schemaVersion` and `meta` (the live plan's
own), `estimateMonths` (recomputed from the merged projects), `planLinks`
(Delivery Monitor's; kept from the live plan, pruned of projects the merge
removed, exactly as the store does when a project goes), and `tagRules`,
`deliveryConfig`, `burnArchive` (not stored by a snapshot save at all).

For each item, with `B` the base, `S` the scenario and `L` the live plan:

| S vs B  | L vs B  | S vs L    | outcome                                 |
| ------- | ------- | --------- | --------------------------------------- |
| same    | any     | –         | nothing to apply (keep L)               |
| changed | same    | –         | **clean**: apply S                      |
| changed | changed | same      | already in the live plan: nothing to do |
| changed | changed | different | **conflict**                            |

Records are merged **field by field**: two people changing different fields
of one project do not conflict. A record one side deleted and the other side
edited is a conflict on the whole record. A conflict is applied only when the
person picks "use scenario" for it; the default keeps the live value.

**Order.** The merged list keeps the live order; an item the scenario added is
placed after its nearest predecessor in the scenario's order. `order` fields
(which decide the cost walk) are ordinary fields and merge like any other.

**Integrity.** After the merge, the result goes through `validateAppState`, plus
two checks the validator does not make: every estimate cell's row and every
row's project exist, and every allocation's `(resource, quarter)` has a roster
row (the invariant `src/state/slices/capacity.ts` keeps on write). A merge
that fails them is refused with the items that caused it; it is never repaired
silently. That is how a conflicting choice the person made (keep the live
deletion of a project, apply the scenario's new cells on it) is caught.

## Scenario mode: the live save path is unreachable

The editors read and write the one module-scope Zustand store (`useStore`) —
over a hundred `useStore.getState().<action>` call sites — so the editors are
reused by loading the scenario's plan **into that store**, in a **separate
document** that never boots the live plan.

- The editor is `/scenarios/<id>/edit` (Quotations) and
  `/scenarios/<id>/edit/team` (Team), in their own route group
  `app/(scenario)/`. The layout checks Quotations View and renders a client
  tree that reads the scenario (`GET /api/scenarios/<id>`), marks the document
  as a scenario document, adopts the plan with no undo history, and saves only
  to `PUT /api/scenarios/<id>/plan`, debounced like autosave, with `If-Match`
  on the scenario's `rev`; a 409 adopts the stored scenario and says so. It
  never mounts `StateProvider`, never calls `initAutosave`, never starts the
  cross-tab sync.
- The mark is **sticky for the life of the document** (`src/state/scenarioMode.ts`).
  While it is set, `saveToServer`, `saveNow`, `initAutosave`,
  `createInitialSnapshot` and the remote adoption refuse without sending
  anything. That is the guarantee the unit tests pin: with the mark set, no code
  path issues a `PUT` to `/api/state`.
- Every way in and out is a **full page load**. The editor intercepts link
  clicks in the capture phase, before Next's own handler: the two cockpit links
  the editors carry to each other (`/demand`, `/`) are rewritten to their
  scenario twins, and every other target is reached by flushing the pending
  edit and loading it as a new document (`src/features/scenarios/editorTarget.ts`).
  Both sides also refuse a soft navigation that gets through: `StateProvider`
  in a scenario document reloads the page, and the scenario tree in a document
  whose live store is armed reloads too. `beforeunload` asks before a tab with
  an unsaved scenario edit closes.
- The e2e test edits a scenario, fails on any `PUT /api/state`, and asserts the
  live snapshot is byte-for-byte unchanged afterwards.

Undo inside a scenario works for free: `src/state/history.ts` (undo-financials)
records `useStore` steps, and the scenario's autosave saves them.

## Compare

`/scenarios/<id>` in the cockpit group, with the live store loaded. Figures:

- **The headline** is the priced total's change as a claim ("<name> adds €X to
  the priced portfolio").
- **Euro by quarter**: priced cost live, scenario and change, then the change
  in the official contracted value and net pipeline, for every quarter either
  plan spans, footed.
- **FTE by skill × month**: the change in the gap over the union of both
  horizons, on the house divergent ramp read as the effect on the gap; supply
  and demand changes sit behind the view switch. Each cell's title gives both
  plans' values.
- **Per project**: cost and man-days, live vs scenario, with added / removed /
  changed / unchanged status, sorted by absolute euro delta.

## Apply

1. The page computes `threeWayDiff(base, scenario, live)`, where `live` is the
   store's current data.
2. A dialog lists every change, grouped by project (or by Team / Settings for
   non-project items), each group with its euro effect (`computeCost` on the
   live plan vs on the merged result), and the conflicts with a per-item
   "use scenario" choice.
3. It lists the pages the result touches, from `changeUnits(live, merged)` in
   `src/state/pageOwnership.ts` — the same function the server's write scope
   runs — and disables Apply, naming the page, if the person lacks Edit on any.
4. Apply runs `withHistory('Apply scenario · <name>', () => replaceAll(merged))`:
   one undo step. The store's write scope checks it; autosave then sends the
   ordinary `PUT /api/state`, so the stale-schema 409, the revision 409 and the
   server's write scope all apply unchanged.
5. When that save settles `saved`, the page calls
   `POST /api/scenarios/<id>/applied` with the revision it produced; the server
   records `applied_at` / `applied_by` / `applied_revision` and writes one
   audit line, `[scenarios] applied {"event":"scenario-applied","actor":<sub>,
"scenario":<id>,"revision":<n>}`. Identifiers only: no name, email or money
   figure is logged. A refused or failed live save records nothing.

## Access

No new page key. Scenarios are part of **Quotations** (`estimates`):

| action                                | needs                                                                |
| ------------------------------------- | -------------------------------------------------------------------- |
| list, open, compare (`GET`)           | Quotations View                                                      |
| create, rename, edit, archive, delete | Quotations Edit                                                      |
| apply                                 | Quotations Edit **and** Edit on every page the merged change touches |

The API routes enforce the first two (`app/api/scenarios/**`, tested per route
and level); the third is the existing `PUT /api/state` write scope, so the
apply check is the one that already decides every save. A scenario holds a full
copy of the Financials snapshot, so reading one discloses exactly what View on
any Financials page discloses today; the Quotations View requirement is not
wider than that.

Inside a scenario, a Quotations editor may edit the Team roster too: the
scenario is a sandbox, and the page check happens at apply. A Quotations viewer
opens the editor read-only.

## Where it lives

Built as proposed, with no nav change: a **Scenarios** link in the Quotations
page toolbar, before Collapse all, opening `/scenarios`. The workspace bar does
not mark Quotations current on `/scenarios`; moving Scenarios into the bar, or
under `/demand/`, is a nav decision for the owner.

## Phasing

- **PR 1**: this document and `src/features/scenarios/engine/` with exhaustive
  tests. No migration, no UI, no route. Pushed and merged.
- **PR 2**: migration `0022_scenario.sql`, `db/scenarios.ts`,
  `app/api/scenarios/**`, the scenario document, compare, apply, e2e. Built and
  tested locally against PGlite, **not pushed**: a push deploys a preview whose
  database is production, and the migration would apply itself there.

## Not in v1

- Scenario editing of Contracting and Financials settings pages (the model
  already diffs and applies them; only the editors are not mounted in scenario
  mode).
- Rebasing a scenario onto the current live plan without applying it.
- Comparing two scenarios with each other.
- Live collaboration on one scenario: concurrent writers get a 409 and adopt
  the stored scenario, the same last-writer rule the snapshot has.
