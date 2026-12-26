# Time machine panel: design

Status: built · Asked 24 Dec 2026 · Mockup:
[`mockups/time-machine-panel.png`](mockups/time-machine-panel.png) (invented data)

## Intent

The people who edit a project plan need to see who changed it, and to roll back a mistake, without leaving the
board. The Time machine page already holds the data and the restore (README, "Versions"). This change moves it into a
docked panel beside the board, draws its list as a history graph, and shows the picked version's dates on the Gantt
as ghost bars, so the editor sees what a restore would move before making one.

## Goals, non-goals, anti-goals

- **Goals.** A docked, non-modal panel on `/timelines/[boardId]`. A graph of the board's versions in which a restore
  shows the sessions it dropped as a side branch, and baselines show as tags. Picking a version draws its dates as
  ghost bars on the Gantt. The existing whole-board restore, its confirm and its Undo restore. The panel replaces the
  Time machine page.
- **Non-goals.** Undoing one session while keeping later edits (selective revert). Lineage between duplicated
  boards. Longer retention: versions still expire after 30 days. Branches or what-if scenarios a person can edit.
- **Anti-goals.** A graph that suggests branches the data does not have. A preview that could be mistaken for the
  live plan. A restore without its confirm. Colour as the only thing that marks a dropped or picked version.

## Constraints

- Restore semantics, its endpoint and its confirm copy stay as they are (`db/timelinesRestore.ts`).
- **No migration.** A preview deployment migrates production on first hit; everything here is read-only server work.
- DESIGN.md: indigo means interactive and nothing else; depth is a keyline, not a shadow; New item stays the board's
  one filled pill; WCAG AA in both themes; `prefers-reduced-motion` is a second design, not a frozen frame.
- A View grant browses versions and previews them; only Edit restores. An archived board cannot be restored.

## Approaches

| Approach                                       | Trade-off                                                                                    | Outcome    |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------- | ---------- |
| **Docked panel beside the board, with ghosts** | The board stays usable and shows the preview; needs a layout change and the split rule below | **Chosen** |
| Modal drawer, like the item drawer             | Simplest and consistent, but the board is dimmed exactly when you need to look at it         | Rejected   |
| Keep the page, add the graph there             | No board change, but no preview and the editor still leaves the board                        | Rejected   |
| Selective revert of one session                | Undoes only the mistake, but new server work and conflict rules                              | Deferred   |

## Design

### Entry and state

- A **Time machine** toggle button (history icon, label, `aria-pressed`) at the right end of the board toolbar, in
  every view. The board menu's "Time machine" item toggles the same panel.
- Open state lives in the URL: `?panel=time-machine`, kept through `?view=` and `?from=` like the other params.
- `/timelines/[boardId]/time-machine` becomes a redirect to `/timelines/[boardId]?panel=time-machine` (keeping
  `from`), so old links and bookmarks still land. `TimeMachinePage.tsx` goes; `timeMachineModel.ts` stays and grows.
- Collapsed or expanded is the person's preference, not per board: a new `UserPrefs.timeMachineExpanded: boolean`,
  default `false`, read tolerantly like the other fields so stored prefs without it still load.

### Layout

- The board body becomes two columns: the board scroller (`1fr`) and the panel, `gap: var(--sp-3)`. The panel is an
  `<aside aria-label="Time machine">`: `--c-surface`, `--keyline`, `--r-card`, **no shadow**, full body height.
- **Widths.** Collapsed 360px. Expanded 720px: the list keeps 360 and the detail pane opens beside it. Expand is
  offered only when the board would keep at least 960px; below that the button is not rendered (in practice: from a
  1920 viewport up).
- **The table pane yields, not the Gantt.** While the panel is open, the split default is computed from the board's
  width instead of the viewport's (`splitDefault(boardWidth)` in `splitterModel.ts`), and a dragged width is capped
  at that default. At 1440 this drops the table pane to 400 and leaves the Gantt about 600px. Board width is the
  measured width of the board column (a ResizeObserver on it), not viewport arithmetic. The cap applies only while
  the panel is open: the stored `splitWidth` is never rewritten, so a dragged width comes back on close. The
  Gantt-only gutter rule (`BoardPage.tsx`, default 280) is unchanged.

### Panel anatomy (mockup frames 1 and 2)

- **Header, 56.** h2 "Time machine" 16/600; subtitle "The board before each editing session, last 30 days" 12
  `--c-text-faint`; Expand or Collapse and Close, 32×32 icon buttons.
- **List.** Scrolls on its own. Rows 40px (title 14/500, detail 12 `--c-text-muted`), day headings 32px (12/600
  muted), restore event rows 32px. The graph sits in a gutter on the left that grows with its lanes.
- **Footer (collapsed, once a version is picked).** Title, date and row count, a one-sentence summary ("Restoring
  changes 6 rows and removes 4."), **Restore this version…** (secondary button) and "Show what changes", a disclosure
  that lists the summary parts in the footer.
- **Detail pane (expanded).** Today's pane: the date, the version line, every summary part with its rows named, the
  ghost-bar hint, the confirm warning sentence and Restore this version…. Restore is a secondary button: the board
  already has its filled pill, and the confirm dialog carries the danger.

### The graph

**What it shows.** One node per version. "Now" at the top. The board's history is a line; a restore makes the
sessions it threw away a side branch that forks from the restored version and ends where the restore happened.

**Derivation** (pure, in `timeMachineModel.ts`, unit-tested):

1. Take versions oldest first. Each version's parent is the one before it, except after a `restore` version: the
   next version's parent is that restore's target (`restoredToId`, below), because the restore put the board back
   there. "Now" takes the newest version as parent, or its target when the newest is a restore.
2. The main line is the path from Now back through parents. Every version off that path is dropped. Each maximal run
   of dropped versions is one branch, forking from its first member's parent.
3. Above each `restore` version, insert an event row: "{actor} restored the board to {target's day and time}".
   - **Target expired** (`restoredToId` names a version older than the list, or the timestamp matches none): every
     listed version older than the restore is dropped, and that branch forks below the window, where the main line's
     dotted run goes on. The row says "to {day and time}, older than this list" when the time is known.
   - **Target unknown** (no `restoredTo` on the restore's changes): no branch; the history stays linear and the row
     says "restored the board to an earlier version". This is the honest fallback, not an expected case: a restore
     that changed nothing keeps no version at all.
   - A restore followed by the same person's edits within 30 minutes takes no new version: those edits belong to the
     next version's base, and the rule above already places it on the target. Unit-test this case.
4. Undo restore is the same rule: restoring a restore version makes it an ancestor again, and the stretch it replaced
   becomes the branch.
5. Baselines from the board (`TlBaselineMeta.createdAt`) tag the newest version taken at or before their creation:
   "the baseline was saved during this session". Baselines older than the window are not shown.

**Drawing** (diagram-design grammar, cockpit tokens). 4px grid. Lane 0 at x=20, lanes 24px apart, at most three; the gutter is 28px past the last lane in use (48px with one lane, 96px with three); a
fourth concurrent branch shares lane 2. Connectors are drawn before nodes; a fork is a vertical run that turns into
its parent's lane with an 8px quarter arc, never a diagonal. The graph is painted above the row backgrounds (z-index 1, `pointer-events: none`), so the picked node shows on its tinted row.

| Element                  | Treatment                                                                                                                                                                                                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Main line                | 2px `--c-border-strong`; below the oldest version a short dotted run says history goes on                                                                                                                                                                                       |
| Version on the main line | r 5, `--c-surface` fill, 2px `--c-text-muted` ring                                                                                                                                                                                                                              |
| Now                      | r 6, filled `--c-text`                                                                                                                                                                                                                                                          |
| Picked version           | r 6, filled `--c-accent`, 9px `--c-focus-ring` halo; row tinted `--tl-row-selected`                                                                                                                                                                                             |
| Dropped branch           | 2px solid `--tl-branch` (the copper group hue); only the fork connector into the parent's lane is dashed 4 3; nodes r 5 hollow, 2px ring; a 16px cap where the branch ended; row title weight 400 and "dropped" in its detail (the row's accessible name adds "by X's restore") |
| Restore event            | r 8 node on the main line holding the restore icon (authored SVG), row text 12 muted with the actor in 600                                                                                                                                                                      |
| Baseline tag             | right of the row: 20px tag, 1px `--tl-baseline` keyline, radius 2, a 12×4 ghost-bar glyph and the name 12 muted                                                                                                                                                                 |

The graph SVG is `aria-hidden`; the rows carry everything in text.

Every graph stroke clears 3:1 on `--c-surface` (WCAG 1.4.11): main line 3.38 light / 3.25 dark, branch 6.35 / 7.40, node rings 11.7 / 11.1.

### Interaction

- "Now" is the live board: a text row, not pickable.
- Rows are buttons with `aria-pressed`, as today. Up and Down move the pick between versions (day and event rows are
  skipped), Home and End jump to the newest and oldest; the pick follows focus. Holding Down scrubs through history and
  the ghosts follow: this is the panel's signature moment.
- Esc clears the pick (and the ghosts). The Close button closes the panel; closing clears the pick.

### Ghost preview

- Picking a version fetches `GET boards/:id/versions/:versionId`, which now also returns the version's row dates.
  The board store gains its own `previewRows` and `previewVersionId`; `baselineRows` and `prefs.baselineId` are never
  touched. Every place that gates ghosts on the baseline (`GanttPane.tsx` `baselineShown`, `gantt/paneModel.ts`,
  `GanttTip.tsx`) takes the preview first: when `previewRows` is set the ghosts are the preview's, whatever baseline
  is selected; when it clears, the saved baseline's ghosts are back with no refetch. Same ghost bar and variance
  tick (`--tl-baseline`), so the preview can never look like a live bar.
- The toolbar's Baseline select is replaced, while a preview shows, by a chip "Ghosts: version of {Mon 15:10}" with a
  clear button. Clearing the pick or closing the panel brings the select, and the saved baseline, back.
- The bar tooltip reads "Version of {when}: ends N working days earlier|later".
- Ghost rows are exactly what a baseline stores: each row's stored start and end, containers included, as
  `tl_baseline_row` is filled today. A row added since the version has no ghost. A row the version had and the board
  no longer has cannot be drawn; the summary names it ("Brings back 2 rows: …").
- **Scrubbing cost.** A new pick aborts the in-flight fetch; fetches start after 150 ms of rest; a summary is cached
  per version for the board's current revision and refetched when the revision moves.
- In Table view there is no Gantt: the footer says "Switch to Split or Gantt to see this version's dates."
- **Motion.** On a new pick the ghosts travel from where they were (or from their live bar) to the version's dates,
  `transform` only, `--dur-4` `--ease-out`, interruptible by the next pick. Reduced motion: the ghosts swap in place
  and the variance ticks carry the change.

### Restore

Unchanged: Restore this version… opens the existing danger confirm with `confirmMessage`; success pushes the toast
with Undo restore; the footer or detail pane keeps the outcome and any refusals, as the page does today; the list
reloads and the new "Before {you}'s restore" version appears on the dropped branch. The pick clears: the board now
equals the picked version, so its ghosts would sit on the bars. `BoardPage.test.tsx`'s assertion that the menu item
navigates to `/time-machine` changes to "toggles the panel".

### Keeping up with the board

The list reloads when the board's revision moves on through the live feed, at most once every 5 seconds. A pick that
is still listed stays picked; one that expired clears, and the footer says "That version is older than 30 days now."

### Server, read-only

1. `listVersions` (`db/timelinesVersions.ts`) adds `restoredToId: string | null` to each `restore` version.
   `TlBoardVersionMeta` gains the field. The restore's change rows sit at `rev + 1` (the version holds the rev
   before the batch, `db/timelinesOps.ts`). From now on `restoreVersion` also stamps the target's id
   (`restoredToId`) beside `restoredTo` in those rows' diff: jsonb, no migration. Older restores carry only
   `restoredTo` (the target's `taken_at`), matched to a version of the same board; a tie on `taken_at` takes the
   highest `rev`, the same order `listVersions` sorts by.
2. `GET boards/:id/versions/:versionId` adds `rows: TlBaselineRow[]` (row id, start, end, effort, status, %) from the
   version payload. `TlVersionSummary` gains the field.

### States

Loading: skeleton rows beside a skeleton lane. Error: today's banner and Retry. Empty: "No versions yet" with today's
hint. Viewer: no Restore; footer hint "You can browse versions. Restoring needs edit access to Project Planning."
Archived: "This board is archived. Restore it from the board menu first." Partial restore: the refusals list.

### Documents to update

`docs/timelines/design.md` (toolbar §3.3, a new section for the panel, §13 departures), `docs/timelines/README.md`
(routes: the page becomes a redirect; Versions: the panel and the two read additions).

## Left to the builder

How the graph is drawn (one overlay SVG from fixed row offsets, or per-row segments); file placement inside
`src/features/timelines/time-machine/`; the skeleton's exact shape; how the morph tracks a ghost's previous position.

## Verification

- Unit: the derivation (linear history; one restore; undo restore; a restore whose target expired; two restores; a
  baseline tag at the window's edge); the split rule with the panel open; the panel's keyboard pick.
- Server: `restoredToId` and `rows` in `db/timelinesVersions.test.ts`.
- One e2e spec: open the panel, pick a version, ghosts appear, restore, Undo restore.
- Fast gates before push; the rest of the browser suite in CI.
