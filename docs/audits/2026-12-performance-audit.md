# Performance audit: December 2026

This audits `main` at `801bd78` (2026-12-31) on a production build. It measured
before changing anything, fixed the top item in the same branch, and measured the
fix with the same harness. The fix order is at the end.

## Verdict

**The cockpit is fast enough everywhere except a large Project Planning board.**
That board was the one real problem, and windowing its rows fixes it.

- **Every cockpit view stays usable with a dataset 10 to 20 times the seed.**
  The views tested had 60 projects, 40 people and 8 quarters. Total blocking time
  on load is 0.3 to 1.4 s at 4× CPU. CLS is 0. The slowest measured interaction
  is 264 ms (committing an estimate cell on a 60-project Quotations page).
- **A 550-row Timelines board was not usable.** It rendered 35,777 DOM nodes.
  At 4× CPU it blocked the main thread for 7.5 s on load. A row click took
  about 400 ms, and scrolling ran at about 5 fps. The scroll cost was all paint,
  prepaint and layerize over rows nobody could see.
- **After windowing** (this branch), the same board renders 4,276 nodes. Load
  blocks for 1.5 s, a row click takes about 100 ms, and scrolling runs at about
  13 fps under the same load.

The shared JavaScript, the seed JSON and the server's query count are all fine
for an internal tool with tens of users. They are ranked below with numbers, and
none is urgent.

## Method

| What          | How                                                                                                                                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build         | `next build` (Next 16.4.6, Turbopack), served by `next start` on 127.0.0.1. The store was an in-memory PGlite seeded from `db/seed.sql`, with the e2e auth fixtures (the same disposable server `playwright.config.ts` starts). |
| Browser       | Playwright Chromium at 1440×900. CPU throttled 4× through CDP `Emulation.setCPUThrottlingRate`, with the network cache disabled. Each load used a fresh context. Each figure is the median of 2 or 3 runs.                      |
| Vitals        | `PerformanceObserver` installed before any page script runs: LCP, layout shift, long tasks, and Event Timing (`durationThreshold: 16`, grouped by `interactionId` for INP). JS bytes come from Resource Timing.                 |
| Traces        | `browser.startTracing` with `devtools.timeline`, summed by event name on the renderer main thread.                                                                                                                              |
| Large dataset | Staged through `PUT /api/state`: 60 projects with 4 estimate rows each, 2,136 monthly estimates, 40 people staffed in all 8 quarters (Q3.25 to Q2.27) with about 4,200 weekly allocations. 402 KB of JSON (the seed is 21 KB).  |
| Large board   | Staged through the ops API: 50 groups of 10 items (550 rows, 651 row-model entries with the add and footer rows) and 180 finish-to-start links.                                                                                 |
| Server        | Statement counts read from source (`db/api.ts`, `db/snapshot.ts`, `server/auth/*`, `server/timelines/live.ts`). Latency measured against PGlite only. **The live Neon store was not touched.**                                  |

**Read absolute milliseconds with care.** The machine ran about nine other
sessions' builds and browser suites at the same time, at around 80% CPU. The
seeded views' LCP of 5 to 16 s is that contention plus a cold PGlite store, and
is not a user-facing figure. The before/after pairs below ran back to back on the
same build pipeline, so their ratios hold. DOM counts and byte counts are
deterministic.

## Measurements

### JavaScript per route (transfer, gzip from `next start`; Vercel serves brotli, ~15% smaller)

| Route                     | Files | Transfer | Decoded | Over the shared floor |
| ------------------------- | ----: | -------: | ------: | --------------------: |
| `/` Team                  |    17 |   206 KB |  668 KB |                 +6 KB |
| `/?view=roster`           |    17 |   206 KB |  668 KB |                 +6 KB |
| `/demand` Quotations      |    19 |   216 KB |  698 KB |                +16 KB |
| `/roadmap`                |    19 |   200 KB |  643 KB |                     0 |
| `/contract`               |    19 |   204 KB |  661 KB |                 +4 KB |
| `/data`                   |    18 |   202 KB |  654 KB |                 +2 KB |
| `/plans` Delivery Monitor |    16 |   202 KB |  656 KB |                 +2 KB |
| `/timelines` home         |    17 |   223 KB |  714 KB |                +23 KB |
| `/timelines/[id]` board   |    18 |   282 KB |  907 KB |                +82 KB |

- **The shared floor is about 200 KB gzip.** Most of it is React DOM and the Next
  runtime. Route chunks are small because each feature is a thin layer over the
  shared kernel.
- **`src/state/store.ts` imports the seed at module scope. Splitting it out is not
  worth it.** `seed.generated.json` is 21 KB minified, 2.6 KB gzip and 1.9 KB
  brotli. Moving it behind `import()` would save under 3 KB and add an async step
  to the store's construction.
- **Dynamic-import candidates.** The only route with real weight of its own is
  the board, at +82 KB. Its dialogs (`BoardSettingsDialog`, `QuotationDialog`,
  `BoardDuplicateDialog`), `TimeMachinePanel` and `ItemDrawer` mount only on
  demand and could load that way. Not measured per component, because the
  `.next` output is outside what this audit could read. The two image exporters
  are already `import()`ed.

### Document and state payload

|                                   | Seed         | Large dataset  |
| --------------------------------- | ------------ | -------------- |
| HTML document (snapshot inlined)  | 8 KB / 44 KB | 32 KB / 482 KB |
| `GET /api/state` body             | 21 KB        | 402 KB         |
| `GET /api/state` latency (PGlite) | 58 ms median | 77 ms median   |

The boot snapshot travels once, inside the RSC payload of the first document. A
soft navigation between cockpit views does not refetch it. At 402 KB the large
dataset compresses to 32 KB. That is fine.

### Load, 4× CPU

| View                | TBT seed |  TBT large | Longest task large | DOM nodes large |   CLS |
| ------------------- | -------: | ---------: | -----------------: | --------------: | ----: |
| Team                |    1.4 s |      0.5 s |             303 ms |             508 |     0 |
| Roster              |    1.6 s |      1.4 s |             642 ms |           1,912 |     0 |
| Quotations          |    1.7 s |      1.1 s |             631 ms |           1,699 |     0 |
| Roadmap             |    0.7 s |      0.4 s |             303 ms |           1,220 |     0 |
| Contracting         |    1.4 s |      0.7 s |             346 ms |             399 |     0 |
| Data                |    0.6 s |      0.4 s |             273 ms |             258 |     0 |
| Delivery            |    0.5 s |      0.3 s |             297 ms |             102 |     0 |
| Timelines           |    0.3 s |      0.4 s |             402 ms |             166 |     0 |
| **Board, 550 rows** |        – | **12.1 s** |       **6,661 ms** |      **35,777** | 0.005 |

The seed column runs first, against a cold store and a cold server. That is why
some seed figures exceed the large ones. The board row is the outlier by an
order of magnitude.

### Interactions on the large dataset, 4× CPU

| Interaction                                            | Duration (Event Timing) | Long tasks      |
| ------------------------------------------------------ | ----------------------: | --------------- |
| Typing `3.5` into a Quotations FTE cell, per keystroke |               64–120 ms | none            |
| Committing that cell (Enter) on a 60-project page      |               40–264 ms | up to 3, 301 ms |
| Switching quarter on Team                              |              112–152 ms | 1, 72–112 ms    |
| Clicking a row on the 550-row board                    | 408 ms (before the fix) | 316 ms          |
| Scrolling the 550-row board, 20 wheel steps            | ~5 fps (before the fix) | 42, 7.7 s total |

- **Typing is local.** `FteCell` holds a draft and commits on Enter or blur, so a
  keystroke re-renders one cell.
- **A commit re-renders every `useData()` subscriber.** That includes all 60
  project cards and the page aggregates, because `useData()` selects the whole
  snapshot. `computeCost` is NOT recomputed per card. `src/engine/cost.ts`
  caches it per snapshot in a `WeakMap`, so the seven `useCost()` callers share
  one pass. The remaining cost is React reconciling 60 cards, 40 to 264 ms at
  4×. That is within "good" INP and not worth a refactor now (ranked below).
- **Gantt drag is already right.** `useGanttInteractions` moves the bar through
  `style.left`/`width` and refs, with rAF auto-scroll. The store is touched only
  at drag start and end.

### Where the 550-row board spent its time

The load trace at 4×, summed on the main thread:

| Category                          |    ms |
| --------------------------------- | ----: |
| Scripting (`FunctionCall`, React) | 9,231 |
| Style recalculation               | 4,103 |
| Layout                            | 2,684 |
| Paint, prepaint, layerize         | 2,292 |

The scroll trace at 1× had almost no script (under 30 ms). It spent 840 ms in
Paint, Layerize, Commit and PrePaint across 20 wheel steps. Every one of those
scales with the number of boxes in the tree. The DOM breakdown was 9,754 table
cells, 4,357 spans, 2,020 SVGs and 2,206 circles: about 65 nodes per row across
the two panes.

`content-visibility: auto` was considered and rejected as the main fix. It would
cut only the table half's style, layout and paint. `gantt.css` forbids it on Gantt
rows, because it makes each row a stacking context and buries the dependency
arrows. It leaves all of React's work in place. Windowing removes all three
costs.

### Server

| Request                         |       SQL statements | Sequential round trips | Notes                                                                                                                        |
| ------------------------------- | -------------------: | ---------------------: | ---------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/state`                |        23 (22 admin) |                      4 | Auth upsert, page grants (not admins), `has`+`revision` in parallel, then 20 SELECTs in one batch. No N+1.                   |
| `PUT /api/state`                |             about 45 |                    7–8 | Re-reads the whole snapshot (20 SELECTs) before the write transaction, then DELETE batch, 15 `unnest` INSERTs, config, meta. |
| Page render (cockpit layout)    |            21 + auth |                      3 | `readBootSnapshot` is `cache()`d per request. Soft navigation does not repeat it.                                            |
| `GET /api/monitor`              |            21 + auth |                      3 | A full snapshot read and `computeCost` per call. Only on mount and refresh, no polling.                                      |
| Timelines `…/changes` poll      | 3–4, +3–4 with `tab` |                    2–3 | Every 15 s while the tab is visible and the user was active in the last 5 min.                                               |
| Timelines live hold, per second |                    2 |                      – | `readChanges` + `readPresence` every 1 s for up to 20 s, only while someone else is on the board.                            |

- **Every API request writes `app_user.last_seen_at`.** `ensureAppUser` is an
  `INSERT … ON CONFLICT DO UPDATE`, so a GET is also a row update. It costs one
  round trip like a SELECT would, but it leaves a dead tuple and WAL per request.
- **Caching headers are right for what they serve.** The API answers
  `Cache-Control: no-store`, which is correct for live, permissioned data.
  `/_next/static/*` keeps Next's immutable default. The proxy answers static
  assets before any cookie or database work (`isPublicAsset`). `/api/state` has
  no ETag or 304. The client does not need one: it compares revisions with a
  `HEAD` on focus and across tabs on a `BroadcastChannel`.
- **Autosave is debounced** (1.5 s) and sends the whole snapshot with `If-Match`.

#### Per-tab cost of Timelines sync

Measured over 90 s per phase on an empty board, with request counts and bytes
from the browser. Query counts come from the code.

| One open board tab                           | Requests/min | Bytes/min |         Server time per request | DB statements/min (est.) |
| -------------------------------------------- | -----------: | --------: | ------------------------------: | -----------------------: |
| Alone: board `changes` + workspace `changes` |        4 + 4 |  ~17.9 KB |                        15–20 ms |                      ~55 |
| With a second person on the board            | 3.3 held + 4 |  ~16.5 KB | **16 s held** per board request |                     ~150 |

- **Alone, the cost is small.** Each poll returns about 2.2 KB, and nearly all of
  it is response headers (CSP and the security set) around a body of tens of
  bytes. That works out to about 480 requests and 1 MB per tab-hour.
- **With company, each tab keeps about one function instance busy.** The tab
  holds a long-poll for about 16 of every 18 seconds. Inside the hold the server
  checks the rev and the presence every second. That is about 53 s of function
  wall time per minute per tab, plus about 2 statements per second against Neon.
  On Fluid compute the waiting costs memory-time rather than CPU, but the 1 s
  database check is real work for as long as two people share a board.

## Fix shipped in this branch: windowed board rows

`src/features/timelines/board/rowWindow.ts` (pure, unit-tested) and
`useRowWindow.ts` compute which row-model entries a board renders. `BoardPage`
calls the hook once and hands the same window to `TablePane` and `GanttPane`.

- **Boards under 120 entries are untouched**, and so is any layout with no
  measurable viewport (jsdom). Both render every row exactly as before.
- **Geometry does not move.** A skipped run of entries becomes one spacer of
  their summed height, so every rendered row sits at its `entry.top`. The two
  panes stay row-for-row. The row drag's drop line, the arrows and scroll-to-row
  all read the model, not the DOM.
- **Focus never loses its element.** The active, edited, focused, dragged and
  error rows, and the Gantt's roving bar, render wherever they are. A table
  keyboard jump to an unrendered stop (Ctrl+End, PageDown) makes it active
  first, then focuses it, which scrolls it into view.
- **Drags freeze the window** (it only grows while `dragging`), so a dragged
  element is never unmounted under the pointer during auto-scroll.
- **Print renders every row.** `beforeprint` drops the window synchronously and
  `afterprint` restores it.
- **Rows carry `aria-rowindex`.** The treegrid already declared
  `aria-rowcount`, so assistive technology keeps the position of a row whose
  neighbours are not in the DOM.
- **The window is derived in render** from a stored viewport. An effect-driven
  window let the first render with data build every row once, which was still a
  5 s task at 4×.

Before and after, same harness, same machine, back to back, median of 3, 4× CPU:

| 550-row board                    |    Before |    After | Change |
| -------------------------------- | --------: | -------: | -----: |
| DOM nodes after load             |    35,777 |    4,276 |   −88% |
| Rows rendered (table + Gantt)    | 651 + 651 |  46 + 45 |   −93% |
| Total blocking time, load        |  7,480 ms | 1,502 ms |   −80% |
| Longest task, load               |  4,490 ms | 1,000 ms |   −78% |
| LCP                              |    10.4 s |    4.6 s |   −56% |
| Row click (INP)                  |    408 ms |   104 ms |   −75% |
| Second row click (INP)           |    376 ms |   160 ms |   −57% |
| Long tasks during 20 wheel steps |  7,748 ms | 2,279 ms |   −71% |
| Scroll frame rate (rAF)          |     5 fps |   13 fps |   ×2.6 |
| Ctrl+End reaches the last row    |       yes |      yes |        |
| Rows in the DOM during print     |       651 |      651 |        |

`e2e/timelines-window.spec.ts` pins the geometry, Ctrl+End and print behaviour
on a 130-row board.

**Trade-off, closed by in-app find.** The browser's find-in-page (Ctrl+F) cannot
reach a row that is not rendered, so on boards of 120 or more entries it finds only
rows near the viewport. The board now answers Ctrl/Cmd+F with its own find bar
(`board/FindBar.tsx`). It searches every row in the board model, not the DOM, so it
reaches rows outside the window and rows inside collapsed groups, goes to the match
and marks it without changing the selection, the filter or the URL. A second Ctrl+F
from inside the bar falls through to the browser's find. The toolbar's search
is unaffected: it filters the model, and find hides nothing.

## Ranked leftovers

1. **Timelines live hold: fold rev and presence into one statement, or check
   presence less often.** This is about 2 queries per second per tab whenever two
   people share a board (`server/timelines/live.ts`).
2. **Throttle the `last_seen_at` write.** Update only when the stored value is
   older than a few minutes, with a plain SELECT on the other requests. This
   touches the auth path (`db/roles.ts`).
3. **Drop the full snapshot re-read on `PUT /api/state`.** The write already
   holds the advisory lock, and the re-read is 20 SELECTs on every autosave. It
   feeds the write-scope check, so it needs a narrower read rather than none
   (`db/api.ts`).
4. **Load the board's on-demand panels with `import()`.** That is up to 82 KB
   gzip on `/timelines/[id]`, and needs measuring per component first.
5. **Narrow `useData()` on the Quotations cards.** `ProjectCard`,
   `ProjectEstimateGrid` and `ProjectAttributeBar` select the whole snapshot, so
   one commit re-renders every card. This is worth doing only if real boards grow
   past about 60 projects (`src/features/demand/`).
6. **The React Compiler** would memoise the above mechanically. It needs
   `babel-plugin-react-compiler`, a new dependency, so it is a decision for
   the dependency owner and the product owner, not part of this audit.
