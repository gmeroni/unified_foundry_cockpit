# Layout alignment audit, 2026-12-18

Scope: why the app "shifts" when going to Delivery plans, and why Data & Settings "is aligned completely differently".
Measured, not read. No fixes made. No project or client names in this file.

> **Superseded 2026-12-26 (P2 and the 1800 cap).** The user decided that content edges equal the nav edges on every route: the shell's 1800 cap on direct children is gone, cards span the frame, and only tables inside a card cap at 1800 (DESIGN.md, "Layout"). The cap described below is history.

## Method

- Production build already in `.next` (blank DB), served with `next start -H 127.0.0.1` on the e2e port 5273 through Playwright's webServer (in-memory PGlite, invented Auth0 env), signed in as the seeded editor.
- Data: extra projects added through the state API; the DevOps CSV imported through the UI on `/plans` (the Plans page then has 15 groups, no plan export).
- Chromium headless, light theme, after full load plus 700 ms. Viewports 1280x800, 1440x900, 1920x1080, 2560x1440, 3440x1440.
- Routes: `/`, `/?view=roster`, `/demand`, `/plans`, `/plans?view=links`, `/plans?view=timeline`, `/roadmap`, `/contract`, `/data`.
- Transitions: a `requestAnimationFrame` sampler (every frame, 2.5 s) across five client-side clicks at 1920 and 3440.
- Caveat: headless Chromium has overlay scrollbars (scrollbar width measured 0, no horizontal overflow anywhere), so `scrollbar-gutter: stable` is not exercised. Not verified with a classic scrollbar.
- Screenshots (contain real names, not in the repo): `C:/tmp/layout-audit/` (`<route>-1920|3440.png`, `transition-<w>-<ms>.png`), raw data `measure.json`, `transitions.json`.

## Measurements (px)

Columns: nav left / nav width, `.shell__content` left / width, h1 left, main region right edge, `.layout` present. Wordmark left equals h1 left on every row, as DESIGN.md requires.

### 1280 and 1440: every route identical

| width | nav l/w   | content l/w | h1 l | main right | .layout                                    |
| ----- | --------- | ----------- | ---- | ---------- | ------------------------------------------ |
| 1280  | 28 / 1209 | 0 / 1265    | 45   | 1237       | all but plans?view=timeline and /data: yes |
| 1440  | 32 / 1362 | 0 / 1425    | 49   | 1393       | same                                       |

### 1920: every route identical

| route    | nav l/w    | content l/w | h1 l | main right | .layout                                                  |
| -------- | ---------- | ----------- | ---- | ---------- | -------------------------------------------------------- |
| all nine | 255 / 1396 | 213 / 1480  | 272  | 1650       | all yes except timeline and /data (no effect below 2560) |

### 2560: THREE routes diverge

| route                                                            | nav l/w    | content l/w | h1 l | main right | .layout |
| ---------------------------------------------------------------- | ---------- | ----------- | ---- | ---------- | ------- |
| team, roster, demand, plans, plans?view=links, roadmap, contract | 56 / 2432  | 0 / 2545    | 73   | 2489       | yes     |
| plans?view=timeline                                              | 373 / 1800 | 316 / 1913  | 390  | 2173       | no      |
| data                                                             | 373 / 1800 | 316 / 1913  | 390  | 2173       | no      |

### 3440: same three diverge

| route                                                            | nav l/w    | content l/w | h1 l | main right | .layout |
| ---------------------------------------------------------------- | ---------- | ----------- | ---- | ---------- | ------- |
| team, roster, demand, plans, plans?view=links, roadmap, contract | 437 / 2552 | 373 / 2680  | 454  | 2989       | yes     |
| plans?view=timeline                                              | 813 / 1800 | 749 / 1928  | 830  | 2613       | no      |
| data                                                             | 813 / 1800 | 749 / 1928  | 830  | 2613       | no      |

Top spacing is identical everywhere (nav, hero top 100, h1 top 178). No horizontal overflow at any width.

### Nav link positions (the quarter picker)

The picker sits between "Project Estimates" and "Delivery plans" and is present on Team, Roster and Estimates only. Left x of the links that follow it:

| width | on Estimates       | on Plans | shift |
| ----- | ------------------ | -------- | ----- |
| 1280  | Delivery plans 508 | 376      | 132   |
| 1920  | Delivery plans 734 | 602      | 132   |
| 3440  | Delivery plans 916 | 784      | 132   |

Roadmap, Contract & WOs and Data & Settings shift by the same 132 px (about 130 px at 1440). Team and Project Estimates do not move.

## Transitions (frame sampler)

| click                       | 1920                                                                                                                                                                                                                                                       | 3440                                                                                                                                                              |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Estimates to Delivery plans | nav and container stay 255/1396 and 213/1480. About 46 ms (frames 79 to 125 ms) with no h1 and no `.layout`: the page is the one-line "Reading the imported plans" status, so the page collapses to a single line and the content below jumps up and back. | Same 46 ms, and the container and nav also narrow: nav 437/2552 to 813/1800 (376 px right, 752 px narrower), container 373/2680 to 749/1928, then back at 133 ms. |
| Team to Delivery plans      | identical to the above (loading frame 73 to 113 ms)                                                                                                                                                                                                        | nav 437/2552 to 813/1800 for 56 ms (82 to 138 ms), then back                                                                                                      |
| Delivery plans to Data      | no change (hero swaps at 119 ms)                                                                                                                                                                                                                           | settles at nav 813/1800, container 749/1928: nav 376 px right and 752 px narrower, permanent                                                                      |
| Data to Estimates           | no change                                                                                                                                                                                                                                                  | nav 813/1800 to 437/2552 at 134 ms                                                                                                                                |
| Delivery plans to Roadmap   | no change                                                                                                                                                                                                                                                  | no change                                                                                                                                                         |

Screenshots at 0, 150, 400 and 1500 ms after the Estimates to Plans click are in the folder (`transition-1920-*`, `transition-3440-*`). The 1920 transitions never change nav or container geometry; at 1920 the only movements are the 132 px nav link jump (static, measured above) and the roughly 46 ms loading frame.

## Findings, ranked

**P1. The nav links after the quarter picker jump 132 px when you enter or leave Delivery plans (all widths).**
Evidence: Delivery plans link 734 to 602 at 1920, 508 to 376 at 1280, 916 to 784 at 3440; Roadmap, Contract & WOs and Data & Settings move with it. The link the user just clicked moves under the cursor. This is the shift that is visible at every screen width, including the user's, and it fits "the alignment shifts when I click Delivery plans". The user said the picker is not the cause; the measurement says it is at least one real, constant shift, so it should be confirmed with them.
Root cause: `.topnav` renders the quarter picker inline between the two link clusters on routes with a quarter (see `src/components/AppShell.tsx`, `.topnav__cluster`, `.topnav__seam` in `src/components/AppShell.css`); on portfolio routes it is removed, so everything after it reflows left.
Fix direction: keep the picker's slot in the layout on every route (render it disabled or reserve its width) or move it to the right-hand tools cluster so link x never changes.

**P1. At 2560 and up, Data & Settings and Plans > Timeline are a different width from every other page: nav 1800 against 2432 (2560) or 2552 (3440), content 1913 against 2545 (2560) or 1928 against 2680 (3440), wordmark and h1 moved 317 px (2560) or 376 px (3440) right, and the nav is 632 px (2560) or 752 px (3440) narrower.**
Evidence: table above; the Data to Estimates and Plans to Data clicks at 3440 move the nav 376 px and resize it by 752 px. This is the "Data & Settings alignment is completely different". It does not occur at 1920 or below, so it depends on the user's monitor.
Root cause: `.shell:has(.layout)` in `src/components/AppShell.css` widens `.shell__content` and `.topnav` (`--nav-cap`) to `--page-wide` only when a `.layout` element exists. `/data` deliberately uses `.data-layout` instead of `.layout` (comment in `src/views/Data/index.tsx`), and the Timeline view of Plans has no `.layout`. This contradicts DESIGN.md's rule that the nav box is identical on every screen.
Fix direction: stop deriving the container width from the presence of an inner class. Pick one container width per breakpoint for the whole shell and let a page use less of it inside; or give Data and Timeline an explicit opt-in to the wide container with the nav following the same token.

**P1. Switching tabs inside Delivery plans changes the whole page width at 2560 and up.**
Evidence: `/plans` and `/plans?view=links` have `.layout` (nav 2552 at 3440); `/plans?view=timeline` has none (nav 1800). Same route, same nav, 752 px difference by clicking a tab.
Root cause: same `:has(.layout)` rule; the Timeline view renders no `.layout`.
Fix direction: as above.

**P2. The loading state of Delivery plans has no `.layout`, so for about 46 to 56 ms the page collapses.**
Evidence: at 1920 the h1 is absent and the page is one line for 46 ms; at 3440 the nav and container are also 752 px narrower for the same window. A fast flash rather than a persistent shift, but it reads as a jolt on every entry to the page, and it will last longer on a slow API.
Root cause: `src/views/Plans/index.tsx` returns `<p class="plans-status page-inset">Reading the imported plans…</p>` without hero or `.layout` while loading.
Fix direction: render the hero frame and a skeleton region with `.layout` while loading, or keep the previous page until data is ready.

**P2. Plans hero is narrower than the nav at 2560 and up.**
Evidence (screenshot `plans-3440.png`): nav spans 437 to 2989, the hero stops at 2236 (1800 wide, left aligned), the rail begins further right. Same on Estimates and Team: the hero is 1800 wide under a 2552 wide nav. The left edge is consistent, the right edge is not, leaving a large blank band top right.
Root cause: `.shell:has(.layout) .shell__content > :not(.layout):not(.meas)` caps non-grid children at `--page-col` (1800).
Fix direction: let the hero span the container, or accept and style the empty rail area.

**P3. Hero heights differ by page content, not by rule.**
Evidence: hero bottom at 1920 is about 455 on Estimates and Plans, but the first section below it starts at 471 to 525 on different pages (Plans 471, Data 525, Contract 520, Roadmap 481). Minor; not a left-edge issue.
Fix direction: check the spacing token between hero and first block.

**Hypotheses refuted.** Top spacing and nav height are identical on all routes. `scrollbar-gutter` and horizontal overflow: not a factor in headless. `.meas` centring on Data does not misalign below 2560: Data's h1, hero and first blocks share the same left edge as the other pages at 1280 to 1920 (all start at 28, 32 and 255). Below 2560 the Data page is aligned with the rest.

## Cleanup

Throwaway `playwright.audit.config.ts` and `e2e/zz-audit.spec.ts` removed after the run.

## After the fix

Decisions: one wide frame on every page at 2560 and up; Data & Settings aligned like every page; the quarter picker moved out of the nav into Team and Project Estimates; Delivery plans loads with its hero. Measured the same way (Chromium headless through the repo's Playwright harness, in-memory store, seeded editor).

| measure                                  | before                                    | after                                |
| ---------------------------------------- | ----------------------------------------- | ------------------------------------ |
| nav x / width, `/data` at 3440           | 812.5 / 1800                              | 436.5 / 2552                         |
| nav x / width, `/demand` at 3440         | 436.5 / 2552                              | 436.5 / 2552                         |
| Delivery plans link x, `/demand` at 1920 | 734 (picker in the bar)                   | 605.1                                |
| Delivery plans link x, `/plans` at 1920  | 602                                       | 605.1                                |
| Data panel left vs h1 left at 1920       | 271.7 vs 271.7 (aligned; not the failure) | 271.7 vs 271.7                       |
| h1 left, `/data` at 3440                 | 829.5 (wordmark 829.5)                    | 453.5 (wordmark 453.5), as `/demand` |

Two things the first run of the new guard found that the audit had missed. The active link is weight 500 and the others 400, so whichever link was active widened the bar and pushed every link after it about 2 px right (the Delivery plans link read 602.2 on `/plans` and 604.6 on `/demand` even with the picker gone). Each section link now reserves its bold width (`data-text` plus a hidden `::after`, `AppShell.css`), so no link resizes. And at widths between 1240 and 1399, where Data is one column wider than its 1240 measure, `.meas` centred the panels away from the h1; it now aligns left. At 1920 the panels were already on the h1's edge, so that row is unchanged.

Guard: `e2e/frame.spec.ts` (three widths across all seven routes, plus a per-frame sampler across the Estimates to Delivery plans click at 3440). The chromium floor in `playwright.config.ts` goes from 24 to 28.

A third, from the finish review: past 2560, `.layout`'s first track was a whole `--page-col` inside a box that also carries `.page-inset`, so on every two-region page the content column ended 17 px past the hero's outer edge and 34 px past the inner edge the section heads and the Import button sit on. The track is now `--page-col` minus twice `--pg-inset` (`app.css`), and a fourth guard asserts the column ends at the hero's inner edge at 3440.

Not verified: a classic (non-overlay) scrollbar, as in the caveat above.
