# Time machine panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the board's Time machine into a docked side panel with a history graph and a ghost-bar preview of
the picked version on the Gantt.

**Architecture:** Two read-only server additions (restore targets in the version list, row dates in the version
summary). A pure graph model in `time-machine/`. A preview slot in the board store, read through one `ghostSource`
helper by the Gantt. A panel component mounted beside the board scroller, driven by `?panel=time-machine`. The old
page becomes a redirect.

**Tech Stack:** Next.js 16 app router, React 19, TypeScript, zustand board store, Postgres/PGlite, Vitest +
Testing Library, Playwright.

**Spec:** [`time-machine-panel.md`](time-machine-panel.md), mockup [`mockups/time-machine-panel.png`](mockups/time-machine-panel.png).
Read both before Task 1. Read `AGENTS.md`, `README.md` "Architecture" and the header comment of every file you edit.

## Global Constraints

- No migration and no `schema_version` step. Server work is read-only except the extra key in the restore's diff.
- Tokens only (`src/styles/tokens.css`); no hand-typed colours, durations or shadows. The panel has no shadow.
- Indigo (`--c-accent`) marks the picked version and the pressed toggle, nothing else in the panel.
- "Restore this version…" is a secondary button (`variant="secondary"`). New item stays the board's one filled pill.
- Copy, verbatim from the spec: "Time machine" · "The board before each editing session, last 30 days" ·
  "Restore this version…" · "Show what changes" · "Ghosts: version of {when}" · "Version of {when}: ends N working
  days earlier|later" · "Switch to Split or Gantt to see this version's dates." · "That version is older than 30 days
  now." · "{actor} restored the board to {when}" · "to {when}, older than this list" · "restored the board to an
  earlier version" · existing strings in `timeMachineModel.ts` and `TimeMachinePage.tsx` keep their wording.
- Widths: panel 360 collapsed, 720 expanded; expand only when `bodyWidth - 720 - 12 >= 960`. Rows 40, day headings
  32, restore event rows 32, graph gutter 56, lane 0 at x=20, lane pitch 16, at most 3 lanes, fork arc radius 8.
- Motion: ghost morph uses `transform` only, `--dur-4` and `--ease-out`, interruptible; under
  `prefers-reduced-motion: reduce` no transition.
- Never rename the `ufrm` prefix. Never touch `UF Cockpit Requests/`.
- Fast gates before every push: `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`. Run only the
  e2e specs Task 6 names; CI runs the rest.

## Review Focus

1. **Fast scrubbing.** Holding Down fires many picks: the summary and ghosts shown must always belong to the picked
   version, never a stale response. Test in Task 4 (`shows the last pick's summary when responses arrive out of order`).
2. **Resize while expanded.** Expanded at 1920, window narrowed to 1440: the panel renders collapsed, nothing
   overflows, and widening restores expanded. Test in Task 5 (`renders collapsed when the board can no longer keep 960px`).
3. **Table view.** No Gantt, so no ghosts: the footer hint shows; switching to Split shows the ghosts with no refetch.
   Test in Task 4 (`says to switch view in Table view`).
4. **The pick expires or the list moves.** A live revision reloads the list; a pick no longer listed clears with
   "That version is older than 30 days now." Test in Task 4 (`clears a pick that left the list`).
5. **Viewer.** A View grant previews ghosts and sees the summary but never a Restore button. Test in Task 4
   (`lets a viewer preview but not restore`).

---

### Task 1: Server — restore targets and version row dates

**Files:**

- Modify: `src/domain/timelines.ts` (`TlBoardVersionMeta`, `TlVersionSummary`)
- Modify: `db/timelinesOps.ts` (`toChangeRows`, the `runBoardBatch` extras type near line 1278)
- Modify: `db/timelinesRestore.ts:128` (pass the target id)
- Modify: `db/timelinesVersions.ts` (`metaFromDb`, `listVersions`, `readVersion` meta, `versionSummary`)
- Test: `db/timelinesVersions.test.ts`, `app/api/timelines/boards/[boardId]/versions/[versionId]/route.test.ts`

**Interfaces:**

- Produces: `TlBoardVersionMeta.restoredToId: string | null` and `TlBoardVersionMeta.restoredToAt: IsoInstant | null`
  (both null on `session` versions). `TlVersionSummary.rows: TlBaselineRow[]`. Diff keys on a restore's change rows:
  `restoredTo` (unchanged) and new `restoredToId`.

- [ ] **Step 1: Write the failing tests** in `db/timelinesVersions.test.ts`:
  - `lists a restore version with the id and time of the version it restored` — restore version V1 on a board with
    versions V0, V1; `listVersions` returns the `restore` version with `restoredToId === V1.id` and
    `restoredToAt === V1.takenAt`; every `session` version has both `null`.
  - `matches an older restore by time when its changes carry no id` — insert a restore whose `tl_change` diff has
    only `restoredTo` (write the row directly); `restoredToId` resolves to the listed version with that `takenAt`.
  - `breaks a takenAt tie by the highest rev` — two versions share `taken_at`; the match is the higher `rev`.
  - `summarises a version with its row dates` — `versionSummary(...).rows` has one entry per payload row with
    `rowId`, `start`, `end`, `effortTenths`, `status`, `pct` copied from the payload's `TlRow`.
  - In `route.test.ts`: `returns the version's rows` — GET responds 200 and `body.rows.length === payload rows`.
- [ ] **Step 2: Run them to see them fail.** `npx vitest run db/timelinesVersions.test.ts "app/api/timelines/boards/[boardId]/versions/[versionId]/route.test.ts"` — expected FAIL on the new tests.
- [ ] **Step 3: Implement.**
  - `toChangeRows(changes, rev, opId, restored?: { at: string; id: string })`: the diff gets `restoredTo: at` and
    `restoredToId: id`. The `runBoardBatch` extras gain `restoredToId?: string` beside `restoredTo`; pass both through.
  - `timelinesRestore.ts`: `{ forceVersion: 'restore', restoredTo: version.meta.takenAt, restoredToId: version.meta.id, recordsOwnAnswer: true }`.
  - `listVersions`: `LEFT JOIN LATERAL (SELECT c.diff FROM tl_change c WHERE c.scope = 'board' AND c.scope_id = v.board_id AND c.rev = v.rev + 1 AND c.diff ? 'restoredTo' ORDER BY c.seq LIMIT 1) rc ON v.reason = 'restore'`,
    selecting `rc.diff->>'restoredTo' AS restored_to_at, rc.diff->>'restoredToId' AS restored_to_id`. After mapping,
    fill a missing `restoredToId` by finding the first returned row (they are already `taken_at DESC, rev DESC`)
    whose `takenAt === restoredToAt`. An id the diff names is kept even if that version is not in the list.
  - `readVersion` meta: same two fields, `null` is fine there (the panel reads them from the list).
  - `versionSummary` adds `rows`, mapped from `target.rows`.
- [ ] **Step 4: Run the tests again** — expected PASS, and the rest of both files still PASS.
- [ ] **Step 5: Commit** `feat(timelines): restore targets in the version list, row dates in the summary`.

### Task 2: History graph model

**Files:**

- Create: `src/features/timelines/time-machine/historyGraph.ts`
- Test: `src/features/timelines/time-machine/historyGraph.test.ts`

**Interfaces:**

- Consumes: `TlBoardVersionMeta` (Task 1), `TlBaselineMeta`, `dayOf`/`dayHeading`/`timeOf` from `../activity/activityModel`.
- Produces:

```ts
export type HistoryItem =
  | { kind: 'now'; key: 'now'; rowCount: number | null }
  | { kind: 'day'; key: string; heading: string }
  | {
      kind: 'restore';
      key: string;
      actorName: string;
      target: 'listed' | 'expired' | 'unknown';
      targetAt: IsoInstant | null;
    }
  | {
      kind: 'version';
      key: string;
      version: TlBoardVersionMeta;
      lane: number;
      dropped: boolean;
      droppedBy: string | null;
      branchEnd: boolean;
      baselines: TlBaselineMeta[];
    };
export interface HistoryEdge {
  from: string;
  to: string | 'below';
  fromLane: number;
  toLane: number;
  dropped: boolean;
}
export interface HistoryGraph {
  items: HistoryItem[];
  edges: HistoryEdge[];
  laneCount: number;
}
export const ITEM_HEIGHT: Record<HistoryItem['kind'], number>; // now 40, day 32, restore 32, version 40
export function buildHistory(
  versions: readonly TlBoardVersionMeta[],
  baselines: readonly TlBaselineMeta[],
  liveRowCount: number | null,
  timeZone: string,
): HistoryGraph;
export function itemCentres(items: readonly HistoryItem[]): number[]; // y centre of each item, from 0
```

`versions` arrive newest first (as `listVersions` returns them); `items` come out newest first, starting with `now`.
Edge `from` is the child (newer) item key, `to` its parent's key, or `'below'` when the parent is older than the list.
Main-line restore event items sit on lane 0 and are part of the main line's edges.

- [ ] **Step 1: Write the failing tests** (fixture versions built inline, one board, `timeZone: 'UTC'`):
  - `draws a linear history as one lane` — 3 session versions: all `lane 0`, none dropped, edges now→v3→v2→v1→below, `laneCount 1`.
  - `makes the sessions a restore threw away a branch` — the spec's mockup history (v2..v9, v8 a restore to v5):
    v6, v7, v8 `dropped`, `lane 1`, v8 `branchEnd`, `droppedBy 'Person A'`; v9's parent is v5; a `restore` item sits
    directly above v8 with `target 'listed'`; the branch's last edge is v6→v5 with `fromLane 1, toLane 0`.
  - `treats undo restore as the same rule` — a second restore whose `restoredToId` is v8: v6..v8 are on the main line
    again and the stretch between v5 and the first restore's successors becomes the branch.
  - `forks below the window when the target expired` — restore whose `restoredToId` is not listed but
    `restoredToAt` is set: every listed version older than the restore is dropped, the branch ends at `'below'`,
    the restore item has `target 'expired'`.
  - `stays linear when the target is unknown` — `restoredToId` and `restoredToAt` both null: no dropped versions,
    `target 'unknown'`.
  - `places a restore followed by the same person's edits on the target` — restore version then a session version
    by the same actor 10 minutes later: that session's parent is the target.
  - `tags a baseline on the session it was saved during` — baseline `createdAt` between v4 and v5 → on v4's item;
    a baseline older than the oldest version → on no item.
  - `caps lanes at three` — four overlapping branches: max `lane` is 2, `laneCount` 3.
  - `itemCentres` — for [now, day, version] returns [20, 56, 92].
- [ ] **Step 2: Run** `npx vitest run src/features/timelines/time-machine/historyGraph.test.ts` — expected FAIL (module missing).
- [ ] **Step 3: Implement `buildHistory`.** Walk versions oldest first: `parent(v_i) = v_{i-1}`, except after a
      `restore` version R, where the parent is R's target (`restoredToId` if listed; `'below'` if expired; `v_{i-1}` if
      unknown). Now's parent is the newest version, or its target when the newest is a restore. Mark the path Now →
      parents as main; everything else is dropped. Group dropped versions into branches by following parents until a
      main node (or `'below'`); `droppedBy` is the actor of the restore whose target skipped them. Assign branch lanes
      greedily over each branch's vertical span (tip row to fork row), lowest free lane ≥ 1, clamped to 2. Day items
      break on `dayOf(takenAt, timeZone)` between versions, as `groupVersions` does today.
- [ ] **Step 4: Run** the test file — expected PASS.
- [ ] **Step 5: Commit** `feat(timelines): history graph model for the time machine`.

### Task 3: Preview slot and one ghost source for the Gantt

**Files:**

- Modify: `src/features/timelines/state/types.ts` (BoardState, BoardActions), `src/features/timelines/state/boardStore.ts`
- Create: `src/features/timelines/gantt/ghosts.ts`
- Modify: `src/features/timelines/gantt/GanttPane.tsx` (lines ~126-180, 308, 335, 470), `gantt/paneModel.ts` (~114-142),
  `gantt/GanttTip.tsx`, `gantt/describe.ts` (`TooltipFacts`, line ~167)
- Test: `src/features/timelines/state/boardStore.test.ts`, `src/features/timelines/gantt/ghosts.test.ts`,
  `src/features/timelines/gantt/describe.test.ts` (update)

**Interfaces:**

- Produces:

```ts
// state/types.ts
export interface TlVersionPreview {
  versionId: string;
  when: string;
  rows: ReadonlyMap<string, TlBaselineRow>;
} // when: "Mon 15:10"
// BoardState: preview: TlVersionPreview | null   (initial null)
// BoardActions: setPreview(preview: TlVersionPreview | null): void
// gantt/ghosts.ts
export interface GhostSource {
  label: string;
  rows: ReadonlyMap<string, TlBaselineRow>;
}
export function ghostSource(
  s: Pick<BoardState, 'preview' | 'baselineRows' | 'baselines'>,
  baselineId: string | null,
): GhostSource | null;
// describe.ts: TooltipFacts.baseline is replaced by  ghost: { label: string; delta: number } | null
// paneModel tooltip facts take  ghost: GhostSource | null  instead of  baselineId: string | null
```

- [ ] **Step 1: Write the failing tests.**
  - `ghosts.test.ts`: `prefers the preview over a shown baseline` (both set → label `Version of Mon 15:10` and the preview's rows);
    `falls back to the shown baseline` (label `Baseline “Kickoff”`); `shows no ghosts without either` (null);
    `shows no baseline ghosts when no baseline is picked` (baselineRows set, baselineId null → null).
  - `boardStore.test.ts`: `setPreview stores and clears a preview without touching baselineRows`.
  - `describe.test.ts`: the existing baseline line now reads from `ghost`; add `names a version ghost` →
    `Version of Mon 15:10: ends 3 working days later`.
- [ ] **Step 2: Run** `npx vitest run src/features/timelines/gantt src/features/timelines/state/boardStore.test.ts` — expected FAIL.
- [ ] **Step 3: Implement.** `setPreview` is a plain `set({ preview })`. `ghostSource`: preview → `{ label: \`Version of ${preview.when}\`, rows }`;
  else `baselineId !== null && baselineRows` → `{ label: \`Baseline “${name}”\`, rows }`(name from`baselines`, `Baseline`when missing). GanttPane computes`const ghosts = ghostSource(...)`once and uses`ghosts !== null`wherever it
used`baselineShown`, `ghosts.rows`wherever it read`baselineRows`, and passes `ghosts`to GanttTip in place of`baselineId`. The axis extent loop (line ~156) iterates `ghosts.rows`. describe.ts prints `${label}: ends …`.
Ghost morph: when `preview.versionId`changes, ghost bars animate from their previous box to the new one (FLIP on`transform`), guarded by `prefers-reduced-motion`; zoom, pan and baseline switches never animate.
- [ ] **Step 4: Run** the same tests plus `npx vitest run src/features/timelines/gantt` — expected PASS.
- [ ] **Step 5: Commit** `feat(timelines): one ghost source, preview before baseline`.

### Task 4: The panel

**Files:**

- Create: `src/features/timelines/time-machine/TimeMachinePanel.tsx` (container: list fetch, pick, restore, outcome)
- Create: `src/features/timelines/time-machine/HistoryGraph.tsx` (the `aria-hidden` SVG from a `HistoryGraph`)
- Create: `src/features/timelines/time-machine/VersionDetail.tsx` (summary parts, hint, warning, Restore button)
- Create: `src/features/timelines/time-machine/useVersionSummary.ts` (abort, 150 ms debounce, per-rev cache)
- Modify: `src/features/timelines/time-machine/timeMachineModel.ts` (add `oneLineSummary`, `previewLabel`)
- Modify: `src/features/timelines/surfaces.css` (replace the `.tl-tm*` page rules with `.tl-tmp*` panel rules; print: hidden)
- Delete: `src/features/timelines/time-machine/TimeMachinePage.tsx`, `TimeMachinePage.test.tsx`
- Test: `src/features/timelines/time-machine/TimeMachinePanel.test.tsx`, `timeMachineModel.test.ts` (extend)

**Interfaces:**

- Consumes: `buildHistory`, `itemCentres`, `ITEM_HEIGHT` (Task 2); `TlVersionSummary.rows` (Task 1);
  `setPreview`, `TlVersionPreview` (Task 3); existing `summaryParts`, `confirmMessage`, `refusalText`, `versionWhen`,
  `versionsUrl`, `versionUrl`, `restoreUrl`, `useJsonResource`, `useTlToasts`, `ConfirmDialog`.
- Produces:

```ts
export interface TimeMachinePanelProps {
  boardId: string;
  view: 'split' | 'table' | 'gantt';
  expanded: boolean; // effective: preference && canExpand
  canExpand: boolean;
  onExpandedChange(expanded: boolean): void;
  onClose(): void;
}
export function TimeMachinePanel(props: TimeMachinePanelProps): JSX.Element;
// timeMachineModel.ts
export function oneLineSummary(parts: readonly SummaryPart[]): string; // "Restoring this version changes 6 rows and removes 4."
export function previewLabel(
  v: Pick<TlBoardVersionMeta, 'takenAt'>,
  timeZone: string,
  now: IsoInstant,
): string; // "Mon 15:10", "Today 14:02"
```

Markup the e2e relies on: `<aside aria-label="Time machine">` with an `h2` "Time machine"; the list is
`<nav aria-label="Versions">` of `button[aria-pressed]` rows; the outcome is `role="status" aria-label="Restore result"`
holding Undo restore. `oneLineSummary` lowercases each part's first word after "Restoring", joins with ", " and
" and ", ends with a full stop; a "Changes N rows" part keeps its count (`Restoring this version changes 1 row.`).

- [ ] **Step 1: Write the failing tests** in `TimeMachinePanel.test.tsx` (port the fixtures and fetch stubs from the
      deleted `TimeMachinePage.test.tsx`), plus `oneLineSummary` and `previewLabel` cases in `timeMachineModel.test.ts`:
  - Keep the ported cases for loading, the error banner with Retry, the empty state and the archived hint.
  - `lists versions as a graph under Now` — rows render in `buildHistory` order; a dropped row's accessible name ends
    with `dropped by Person A's restore`.
  - `previews a picked version on the board` — click a row → `setPreview` called with that version id,
    `when: previewLabel(...)`, rows keyed by `rowId`; footer shows title, date and `oneLineSummary`.
  - `moves the pick with the arrow keys` — Down from the first version picks the next version, skipping day and
    restore rows; Home and End pick the newest and oldest.
  - `shows the last pick's summary when responses arrive out of order` — two picks, the first response resolves
    last: the footer shows the second version's summary and the preview is the second's.
  - `clears the pick on Escape and on close` — `setPreview(null)` both times.
  - `says to switch view in Table view` — `view: 'table'` → footer text `Switch to Split or Gantt to see this version's dates.`
  - `lets a viewer preview but not restore` — read access: preview set, no button named `Restore this version`,
    hint `You can browse versions. Restoring needs edit access to Project Planning.`
  - `restores, offers Undo restore, and clears the pick` — confirm → POST restore → toast with Undo restore, outcome
    status `Restore result`, list reloaded, `setPreview(null)`.
  - `clears a pick that left the list` — a list reload without the picked id → footer `That version is older than 30 days now.`
  - `shows the detail beside the list when expanded` — `expanded: true` renders `VersionDetail` with every part and
    no footer; the collapse button calls `onExpandedChange(false)`; with `canExpand: false` no expand button.
  - `reloads the list when the board revision moves` — store `board.rev` changes → one refetch within 5 s (fake timers).
- [ ] **Step 2: Run** `npx vitest run src/features/timelines/time-machine` — expected FAIL.
- [ ] **Step 3: Implement** the four files against the spec's "Panel anatomy", "The graph", "Interaction", "Ghost
      preview", "Restore", "Keeping up with the board" and "States" sections and the mockup. `HistoryGraph` draws one
      SVG sized `56 × sum(ITEM_HEIGHT)`: edges first (same lane → `line`; lane change → vertical in the child's lane to
      `parentY - 8`, an 8 px arc, then horizontal), then nodes, using the spec's drawing table. `useVersionSummary(boardId,
versionId, rev)` returns `{ status, data, failure }` for the current `versionId` only, aborting superseded fetches.
- [ ] **Step 4: Run** the folder's tests — expected PASS.
- [ ] **Step 5: Commit** `feat(timelines): the time machine panel with its history graph`.

### Task 5: Board integration and the redirect

**Files:**

- Modify: `src/features/timelines/board/BoardPage.tsx` (layout wrapper, URL param, split basis, mount the panel)
- Modify: `src/features/timelines/board/BoardToolbar.tsx` (toggle, ghost chip in place of the Baseline select)
- Modify: `src/features/timelines/board/BoardHeader.tsx:179-183` (menu item calls a prop)
- Modify: `src/features/timelines/ui/splitterModel.ts`, `src/features/timelines/state/types.ts` (`UserPrefs`),
  `src/features/timelines/state/viewPrefs.ts` (default ~128, parse ~262)
- Create: `src/features/timelines/time-machine/panelModel.ts`
- Modify: `src/features/timelines/timelines.css` (`.tl-board__body` grid; print hides the panel)
- Modify: `app/(timelines)/timelines/[boardId]/time-machine/page.tsx` (redirect)
- Test: `ui/splitterModel.test.ts`, `time-machine/panelModel.test.ts`, `state/viewPrefs.test.ts`,
  `board/BoardPage.test.tsx` (update line ~688 and add cases)

**Interfaces:**

- Consumes: `TimeMachinePanel` (Task 4), `ghostSource`/`preview` (Task 3).
- Produces:

```ts
// splitterModel.ts
export function splitBasis(viewportWidth: number, boardWidth: number, panelOpen: boolean): number;
export function panelSplit(stored: number | null, basis: number): number; // min(effectiveSplit(stored, basis), splitDefault(basis))
// panelModel.ts
export const PANEL_WIDTH = { collapsed: 360, expanded: 720 } as const;
export const PANEL_GAP = 12;
export function canExpand(bodyWidth: number): boolean; // bodyWidth - 720 - 12 >= 960
export function isPanelOpen(search: URLSearchParams): boolean; // panel === 'time-machine'
export function panelQuery(search: URLSearchParams, open: boolean): string; // keeps view, from and the rest
// UserPrefs.timeMachineExpanded: boolean (default false; parse: === true)
// BoardToolbarProps.timeMachine: { open: boolean; onToggle(): void; preview: { when: string; onClear(): void } | null }
//   the chip reads `Ghosts: version of ${when}`
// BoardHeader prop: onTimeMachine(): void
```

- [ ] **Step 1: Write the failing tests.**
  - `splitterModel.test.ts`: `splitBasis` returns the board width only while open; `panelSplit(640, 1004) === 400`;
    `panelSplit(null, 3004) === 720`.
  - `panelModel.test.ts`: `canExpand(1856) === true`, `canExpand(1376) === false`; `panelQuery` adds and removes
    `panel=time-machine` and keeps `view=gantt&from=portfolio`.
  - `viewPrefs.test.ts`: `timeMachineExpanded` defaults to false and survives a stored object without it.
  - `BoardPage.test.tsx`: `opens the time machine from the board menu` (replaces the `/time-machine` push
    assertion: `router.replace` called with `?panel=time-machine`); `toggles the panel from the toolbar`;
    `shows the ghost chip in place of the baseline select while previewing`; `renders collapsed when the board can no
longer keep 960px` (expanded preference, body width 1376 → no detail pane, no expand button); `keeps the stored
split width while the panel caps it` (open panel: table pane 400; close: stored 640 back; `splitWidth` never written by opening).
- [ ] **Step 2: Run** `npx vitest run src/features/timelines/ui src/features/timelines/time-machine/panelModel.test.ts src/features/timelines/state/viewPrefs.test.ts src/features/timelines/board/BoardPage.test.tsx` — expected FAIL.
- [ ] **Step 3: Implement.** Wrap the scroller in `<div className="tl-board__body">` (grid `minmax(0, 1fr) auto`,
      gap `var(--sp-3)`, takes the flex `1 1 auto` the scroller had) and render the panel as its second child when open.
      Measure the body with `useElementWidth`. While open: `basis = splitBasis(viewportWidth, scrollerWidth, true)`,
      table width from `panelSplit`, Splitter `max` = `splitDefault(basis)`. The toggle and the menu item call
      `router.replace(pathname + panelQuery(search, !open), { scroll: false })`. Closing clears the preview. The redirect
      page keeps `refuseUnless('project_planning', 'view')`, then `redirect()` to
      `/timelines/${boardId}?panel=time-machine` plus `&from=…` when its `searchParams` carry one.
- [ ] **Step 4: Run** the Step 2 command and `npm test` — expected PASS.
- [ ] **Step 5: Commit** `feat(timelines): dock the time machine beside the board`.

### Task 6: End-to-end, documents, and the look

**Files:**

- Modify: `e2e/timelines.spec.ts:1346-1420`, `e2e/timelines-authz.spec.ts:615-645`
- Modify: `docs/timelines/design.md` (§3.3 toolbar, new §3.7 "Time machine panel", §13 departures),
  `docs/timelines/README.md` (routes table, "Versions"), `docs/timelines/time-machine-panel.md` (status line)

- [ ] **Step 1: Update the e2e specs.** The page heading becomes `getByRole('complementary', { name: 'Time machine' })`
      with its level-2 heading; the reader test goes to `/time-machine` and asserts the redirect lands on the board with
      the panel open; the restore test picks a version, asserts a ghost bar is visible in the Gantt
      (`.tl-gantt__ghosts` child count > 0), opens "Show what changes" before asserting the row name, then restores and
      undoes as today.
- [ ] **Step 2: Run** `npx playwright test e2e/timelines.spec.ts -g "time machine" && npx playwright test e2e/timelines-authz.spec.ts -g "time machine"`
      (stop any `next dev` first: one server per project directory) — expected PASS.
- [ ] **Step 3: Look at it.** Serve the app from this worktree as the memory note "Serving the app locally" says
      (throwaway e2e config, port in 5300–5399 claimed on the board file, `--webpack`); screenshot the board at 1440×900
      and 1920×1080, light and dark, with a restore in the history. Fix what the mockup and spec disagree with. Compare
      against `docs/timelines/mockups/time-machine-panel.png`.
- [ ] **Step 4: Update the documents** listed above; set the spec's status to "built".
- [ ] **Step 5: Run the fast gates** (`npm run typecheck && npm run lint && npm run format:check && npm test`) — expected PASS.
- [ ] **Step 6: Commit** `docs(timelines): the time machine panel` and push the branch; open the PR.
