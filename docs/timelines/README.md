# Timelines (Project Planning)

The Timelines module is the **Project Planning** page of the Planning workspace:
that is its name in the interface, and `timelines` stays its name in routes, tables
and grants. A monday-style planner with an editable Gantt, inside the cockpit's deployment and
outside its data. Boards hold groups, items and sub-items; a board has a table, a
Gantt, dependencies, baselines and an activity feed; and it can be linked to the
quotations whose work it plans, which is how its burn is read.

## Documents

| File                                     | What it is                                                                                                                                       |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`design.md`](design.md)                 | The UI contract: tokens, screens, Gantt and table specification, states, copy, accessibility. Section 13 records where it departs from the plan. |
| [`import-runbook.md`](import-runbook.md) | The one-off production import of the existing plan, with expected counts and rollback.                                                           |
| [`architecture.html`](architecture.html) | The module's architecture diagram.                                                                                                               |

The product argument, including the privacy exception for person names, is in
[`PRODUCT.md`](../../PRODUCT.md). The permission model is in the
[README](../../README.md#page-access-none-view-edit). Open work is in
[`docs/backlog.md`](../backlog.md#timelines-follow-ups-2026-12-18).

## Routes

| Path                                | What it is                                                                            |
| ----------------------------------- | ------------------------------------------------------------------------------------- |
| `/timelines`                        | Home: the boards, as a list or as a portfolio Gantt                                   |
| `/timelines/[boardId]`              | A board: split, table or Gantt (`?view=`)                                             |
| `/timelines/[boardId]/activity`     | The board's change history                                                            |
| `/timelines/[boardId]/time-machine` | Redirects (307) to the board with the time machine panel open (`?panel=time-machine`) |
| `/timelines/settings`               | People, areas and budget groups (Planning settings, edit)                             |
| `/timelines/people`                 | Redirects (307) to `/timelines/settings`                                              |

They live in the route group `app/(timelines)/`, with their own layout and shell.
That layout never reads the cockpit snapshot and never runs the boot sequence.

A board opened from Portfolio carries `?from=portfolio`, and so does its Activity
page; the header's back link then says "← Portfolio" and returns to
`/timelines?view=portfolio`. No `from` (or any other value) means "← Boards" and
`/timelines`. Build these links with `boardHref` / `homeHref` in
`src/features/timelines/home/homeModel.ts`.

## Permission

Page access, not a module level: two pages of the Planning workspace belong to this
module, and each person holds a level on each, stored in `user_page_access`
(migration `0012`). **Project Planning** takes `none`, `view` or `edit`: `view`
reads the boards, `edit` changes them. **Planning settings** (`/timelines/settings`)
takes `none` or `edit`; it has no read-only view. An admin holds `edit` on every
page and has no rows. The commercial data (burn against a linked quotation) also
needs `view` on at least one Financials page, so a person with only Planning never
sees money. The full model is in the README. `user_module_permission` (`0010`) is
no longer read.

## Data

Row-level tables, none of them in the AppState snapshot or in `CLEAR_ORDER`.

| Table                                     | Holds                                                                                               |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `user_page_access`                        | The level (`none`, `view`, `edit`) per user and page (migration `0012`)                             |
| `tl_workspace`                            | One row: the workspace revision, time zone, Azure DevOps base URL and iteration path pattern (0016) |
| `tl_area`, `tl_person`, `tl_budget_group` | Areas, people (names, no emails), budget groups                                                     |
| `tl_person_email`                         | A person's work email, for the DevOps export (migration `0013`)                                     |
| `tl_board`                                | A board, with its revision counter, dependency mode and working days                                |
| `tl_row`                                  | Groups (level 1), items (2) and sub-items (3)                                                       |
| `tl_dependency`                           | Links between rows: FS, SS, FF or SF, a lag in days, and an optional strictness (migration `0014`)  |
| `tl_baseline`, `tl_baseline_row`          | Saved snapshots of the dates, for variance                                                          |
| `tl_board_quotation`                      | The link from a board to a quotation, a soft reference                                              |
| `tl_change`, `tl_op`                      | The change feed (90 days) and the retry ledger (7 days)                                             |
| `tl_board_version`                        | The board's state before each editing session, kept 30 days (migration `0015`)                      |

## Dependency modes

A board is **Automatic** or **Record only** (`tl_board.dependency_mode`: `flexible` or
`strict` mean Automatic, `none` means Record only).

- **Record only.** Links are recorded and violations flagged; nothing moves. Imported
  boards start here.
- **Automatic.** Moving a task reschedules the tasks that wait for it, link by link.
  Each link is **flexible** (the successor moves only when the link breaks, only as far
  as needed, keeping its length) or **strict** (the successor keeps the gap and moves by
  the same working days as its predecessor, earlier or later). `tl_dependency.strictness`
  holds the link's own choice; `NULL` follows the board. The board's value is the
  default stored on NEW links (the item drawer's switch changes one link later), and
  `effectiveStrictness(dep, mode)` in `src/features/timelines/engine/deps.ts` is the one place that
  resolves it.
- **Cascade per link** (`src/features/timelines/engine/schedule.ts`): successors are visited in
  topological order. A successor first shifts by the delta its moved strict predecessors
  impose, then, if any link (strict or flexible) is still violated, is pushed later by the
  minimum that satisfies them all. Its final shift feeds its own successors. A cascade is
  one undo step and is reported in words.
- Migration `0014` is nullable with no backfill and no `schema_version` step: a preview
  deployment migrates production while production's code never reads the column, and the
  links that code makes meanwhile are `NULL`, which is what they meant.

## API

All under `/api/timelines/`, all Node runtime, all guarded before any work.

| Method and path                               | Needs                               | Does                                                |
| --------------------------------------------- | ----------------------------------- | --------------------------------------------------- |
| `GET access`                                  | a session                           | The caller's level, for the shell                   |
| `GET boards`                                  | read                                | Board summaries                                     |
| `POST boards`                                 | write                               | Create a board, optionally copied from another      |
| `GET boards/:id`                              | read                                | The board, its rows, dependencies and revision      |
| `POST boards/:id/ops`                         | write (links: and cockpit `viewer`) | Apply a batch of field-level operations             |
| `GET boards/:id/changes?since=`               | read                                | Changes after a revision, or `{reset: true}`        |
| `GET boards/:id/activity`                     | read                                | Paged history, actors resolved at read time         |
| `GET boards/:id/versions`                     | read                                | The board's versions from the last 30 days          |
| `GET boards/:id/versions/:versionId`          | read                                | What restoring that version would change            |
| `POST boards/:id/versions/:versionId/restore` | write (links need cockpit `viewer`) | Put the board back as it was; one revision          |
| `GET boards/:id/baselines/:baselineId`        | read                                | A baseline's rows                                   |
| `GET boards/:id/export?format=csv\|json`      | read                                | A file download                                     |
| `GET boards/:id/commercial`                   | read and cockpit `viewer`           | Quoted, planned, earned and burned effort, forecast |
| `GET quotations`                              | write and cockpit `viewer`          | Quotations that can be linked                       |
| `GET portfolio`                               | read                                | Light rows for every board                          |
| `GET workspace`                               | read                                | People, areas, budget groups, settings              |
| `POST workspace/ops`                          | write (settings: admin)             | The same envelope, scoped to the workspace          |
| `GET workspace/changes?since=`                | read                                | The workspace's change feed                         |
| `GET people/emails`                           | Planning settings Edit              | Work emails by person id; never in the feed         |
| `PUT people/emails`                           | Planning settings Edit              | Set or clear one person's work email; not logged    |

The admin API gains a third body shape, `{sub, timelines}`, on `PATCH /api/admin/users`.

**Editing is field-level and revisioned.** An op carries the value the client started
from. The server locks the board, applies the batch, and bumps the board's revision;
a field conflicts only if the server's value differs from both the starting value and
the new one. A batch resent under the same `opId` returns its stored result. Clients
poll `changes` every 15 seconds while the tab is visible.

**Live sync and presence (RQ-0022).** Each board `changes` call also carries the tab's
random id and its selected task, which the server records in `tl_presence` (migration 0018) and answers with `presence` (the other people on the board in the last 30 s, by
their activity-log name) and `live`. While another tab is on the board, `live` is true
and the client re-asks with `wait=1` as soon as each answer arrives; the server holds
that request, re-reading the rev and presence every second, and answers on a change or
after 20 s. So an edit reaches the other person in about a second. A tab alone gets an
immediate answer and keeps the 15 s poll: a held request bills function memory on
Vercel Hobby, so memory scales with hours spent together on a plan, not hours plans are
open. `TL_LIVE_SYNC=off` in the environment stops all holding, and every client falls
back to 15 s without a client deploy. `vercel.json` turns on request cancellation for
this route so a tab that leaves ends its held request. The route's header
(`app/api/timelines/boards/[boardId]/changes/route.ts`) and
`server/timelines/live.ts` have the detail. Watch Usage > Functions after a busy week.

## Versions (the time machine)

`db/timelinesVersions.ts` and `db/timelinesRestore.ts`; the header of `db/timelinesOps.ts`
has the full argument.

- **A version is the board before an editing session.** `runBoardBatch` takes one, inside the
  batch's transaction, when the board's latest change is missing, is by another person, or is
  more than 30 minutes old. It is kept only if the batch bumps the revision, so a refused or
  no-op batch leaves nothing. A version holds the board's fields, its live rows, dependencies and
  quotation links (`TlVersionPayload`), not baselines.
- **Restore is ordinary ops.** The server diffs the version against the board now, turns the
  difference into ops and runs them through the same applier: one transaction, one revision, one
  set of `tl_change` rows, each stamped `restoredTo`. Every open tab catches up through the
  usual feed, and Activity shows one line, "X restored the board to …". The batch's opId is
  `restore-<versionId>.<clientOpId>`, so a resent request replays and a later restore of the
  same version runs again.
- **The panel.** The time machine is a docked panel beside the board
  (`src/features/timelines/time-machine/`, design.md §3.7), opened by `?panel=time-machine`.
  It draws the versions as a history graph (`historyGraph.ts`): a restore shows the sessions it
  dropped as a side branch, baselines as tags. Picking a version previews its dates as ghost
  bars on the Gantt (the board store's `preview`, read through `gantt/ghosts.ts`, ahead of the
  picked baseline). Two read-only server additions feed it, with no migration: each `restore`
  version in the list carries `restoredToId` and `restoredToAt` (the restore's own change rows
  stamp `restoredToId` beside `restoredTo`; older restores are matched to a version by time, the
  highest rev on a tie), and `GET boards/:id/versions/:versionId` also returns `rowDates`, the
  version's row dates.
- **A restore can be undone.** It first takes a version with reason `restore`, which the toast's
  Undo restore button restores in turn.
- **What a restore cannot do.** Ops the applier refuses (a person or area since deleted, a
  quotation link without view on a Financials page) are reported back and skipped; the rest
  applies. A live row's number never changes, so a row that history renumbered keeps its new
  number. An archived board cannot be restored.
- **Retention.** `purgeExpired` deletes versions older than 30 days with the change feed and logs
  the count and the bytes freed. There is no per-board cap.

## How burn is reached

A board's burn is not stored. It is computed per request, from the cockpit's own
engine, through the quotation link.

1. A user with Project Planning Edit and View on a snapshot page links a board
   to one or more quotations (`link.add`). The link is in `tl_board_quotation`, with
   no foreign key to `project`, because the snapshot save deletes and re-inserts
   `project`.
2. `GET boards/:id/commercial` reads the cockpit snapshot server-side and the latest
   DevOps extracts, and builds a synthetic plan for every linked board.
3. It runs the cockpit's own `deliveryGroups` and `groupTotals`, unchanged. Boards
   and quotations that share a project name share one delivery group, so a quotation
   delivered by two boards, or a board covering two tranches, reports one burn and
   says so.
4. The response carries four labelled quantities that are never merged: quoted,
   planned, earned and burned man-days, with the burn rate, the forecast finish and
   the slip against plan. A group with no live quotation or no DevOps extract has
   burn `null`, and the interface shows a dash.

All of this coupling is in one adapter, `src/features/timelines/engine/commercial.ts`. It is
the only Timelines file that imports the cockpit's burn and cost engines.

## Import

`node scripts/timelines-import.mjs`. See [`import-runbook.md`](import-runbook.md).
