# Modern Web Guidance audit: December 2026

This audits `main` at `6eadd79` (2026-12-01) against Google Chrome's
[Modern Web Guidance](https://developer.chrome.com/docs/modern-web-guidance), skill
version `2026_12_03-43a3eefc`. The audit made no change to the app. The fix order
is at the end.

## Verdict

**The cockpit is fast and visually stable. Its defects are in how it takes input
and how it renders outside the default display mode.** On the production build,
CLS is 0 on all six views. No long task runs during load. The slowest interaction
takes 80 ms at full CPU and 232 ms at 4× CPU throttle.

There are nine P1s. Eight of them were reproduced in a browser:

1. **Comma decimals silently save the wrong value.** Typing `0,5` into an FTE cell
   saves **0**. A client estimate or WO override typed as `1500,50` saves
   **150,050**.
2. **One invalid currency code breaks Data & Settings for everyone.** The field
   that would fix it is on the broken page.
3. **Clearing a rate or the baseline pool saves 0** to the shared rate card.
4. **The Demand rail's primary button leads to "No such view".**
5. **The estimate grid takes the arrow keys away from text fields and selects.**
   The caret cannot move inside a Rename field.
6. **The admin role select saves a role change on a single arrow-key press.**
7. **Windows High Contrast erases the Roadmap timeline**, plus every meter, bar and
   pipeline hatch.
8. **Windows High Contrast also hides focus on text fields**, and the on/off state of
   switches. This one comes from computed styles; it has not been screenshotted.
9. **Each business-day override field is named "Override", and each button
   "Clear"**, so a screen reader cannot tell the months apart.

Items 1 and 4 are outside what the guidance covers. They are reported because they
turned up during the audit.

## Scope and method

| Pass           | What ran                                                                                                                                            | Coverage                                                                                                                                                                                                  |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Automated scan | `legacy-scan . --json`                                                                                                                              | 300 files, 38 guides, 52 rules, about 20% of the guidance corpus. 50 hits: 10 out of scope (`design/mockups`), 21 dropped by the rule's own rubric, 19 kept.                                              |
| Guided review  | Five read-only reviewers, one region each: CSS and tokens, shared components, Cockpit/Capacity/Demand, Roadmap/Contract/Data, document and platform | About 110 `search` queries and 70 guides retrieved. Every `file:line` was read. The lead re-read every P1.                                                                                                |
| Runtime        | Playwright Chromium against a **production build** (`next build` + `next start`) on the in-memory seed store                                        | Six views measured for LCP, CLS, long tasks, Event Timing at 1× and 4× CPU, headers, bfcache, a keyboard Tab walk, light/dark, forced colors, reduced motion and 1024/640 px, plus targeted reproductions |

**Not covered:**

- Screen readers: no NVDA or VoiceOver run, so name and announcement findings come
  from markup.
- Safari and Firefox engines.
- Touch devices.
- The live dataset's size: the seed has 8 projects and 12 people.
- Real Auth0, and the Management-API delete path.
- Three guides that are gated as volatile: `export-html-media-from-canvas`,
  `2d-panning` and `restrict-outbound-connections`.

**Scan triage:**

- `js/copying-array-methods` hits in `src/` were dropped (21). The rubric drops any
  hit where tsconfig `lib` is older than ES2023, and all three tsconfigs use ES2022,
  so `toSorted()` is not typed there.
- Kept hits are the 4 IME items (P2-03) and the 15 P3 items listed under P3.

## Browser support policy

The floor is **Baseline Widely available**. A Newly available feature ships only
with the guide's fallback (`@supports`, or feature detection). Limited-availability
features are progressive enhancement only. This matches the skill's own default.

Record it where agents read it. Suggested line for `AGENTS.md`:

> **Browser support:** Baseline Widely available is the floor. Newly available
> features ship only behind `@supports` or feature detection with the fallback the
> Modern Web Guidance guide specifies; Limited-availability features are
> progressive enhancement only.

## Runtime measurements

These come from a production build on a local machine with no network throttling.
The figures compare views with each other; they are not field data.

| View     |    LCP | CLS | Long tasks on load |     JS |            Fonts |
| -------- | -----: | --: | -----------------: | -----: | ---------------: |
| Cockpit  |  68 ms |   0 |                  0 | 182 KB | 174 KB / 9 files |
| Capacity |  96 ms |   0 |                  0 | 183 KB | 174 KB / 9 files |
| Demand   | 104 ms |   0 |                  0 | 197 KB | 174 KB / 9 files |
| Roadmap  |  80 ms |   0 |                  0 | 184 KB | 174 KB / 9 files |
| Contract |  80 ms |   0 |                  0 | 184 KB | 174 KB / 9 files |
| Data     |  76 ms |   0 |                  0 | 188 KB | 174 KB / 9 files |

CSS is 22 KB on every view. The document is 42 KB (7 KB transferred). No view logged
a console error or a CSP violation.

| Interaction, Event Timing duration                 | 1× CPU |     4× CPU |
| -------------------------------------------------- | -----: | ---------: |
| Expand a project card                              |  80 ms | **232 ms** |
| Commit an FTE cell (Enter)                         |  32 ms |      80 ms |
| Commit an FTE cell with all 8 cards expanded (Tab) |    n/a |      80 ms |
| Switch quarter                                     |  24 ms |     128 ms |

INP counts as "good" up to 200 ms. Only the card expansion goes over, and only
under a 4× throttle.

**Headers on a production document:**

- Present:
  - CSP: per-request nonce, `strict-dynamic`, `object-src 'none'`,
    `frame-ancestors 'none'`, `form-action 'self'`, `upgrade-insecure-requests`.
  - `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`,
    `X-Robots-Tag`, and `Cache-Control: no-store`.
- Missing: COOP, CORP, `Permissions-Policy`, `Reporting-Endpoints` and Trusted
  Types.

**bfcache:** pages are never restored, because private documents carry `no-store`.
This is deliberate, and the performance guide allows it for private data.

## Findings

Severity:

- **P1:** a user-facing defect, data corruption or an accessibility blocker.
- **P2:** a defect or modernization with a concrete payoff.
- **P3:** polish.

"Runtime" means the defect was reproduced in the production build.

### P1: fix first (9)

| ID    | Finding                                                                             | Where                                                                                                                                                                                                | Evidence                                                                                                                                                                                                                                                                                                                                  | Guide                                                                | Fix                                                                                                                                                                                                                         | Effort |
| ----- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| P1-01 | Comma decimals save the wrong number, silently                                      | `src/components/cells/FteCell.tsx:70`, `src/components/ui/MoneyInput.tsx:58`                                                                                                                         | **Runtime:** FTE `0,5` saved `0` (was `1`). **Code:** money strips every non-digit, so `1500,50` becomes `150050` and `1.500,50` becomes `1.5005`. Used by the project client estimate (`ProjectCard.tsx:470`) and the WO override (`WorkOrderLedger.tsx:74`). The Data rate card uses its own `type="number"` field instead (see P1-03). | Not covered by the guidance (only the general `forms` guide applies) | One shared parser. Learn the locale's decimal separator from `Intl.NumberFormat().formatToParts(1.1)`. Reject ambiguous input with a visible message; never strip characters silently.                                      | S–M    |
| P1-02 | An invalid currency code breaks Data & Settings, and the fix is on the broken page  | `src/views/Data/RateConfigPanel.tsx:137-145`, `src/views/Data/dataModel.ts:473`, `src/lib/format.ts:20-30`                                                                                           | **Runtime:** saving `EURO` showed "Data & Settings hit a bug", which persists after reload. The currency field, Import and Reset all become unreachable. The other five views survive.                                                                                                                                                    | `forms` (native constraints)                                         | Add `maxLength={3}`, `pattern="[A-Za-z]{3}"` and a `<datalist>` from `Intl.supportedValuesOf('currency')`. Validate by constructing the formatter. Make `formatMoney` fall back to the bare code. Validate in `db/wire.ts`. | S      |
| P1-03 | Clearing a rate or the baseline pool saves 0 for everyone                           | `src/views/Data/RateConfigPanel.tsx:89-97`, `:147-155`                                                                                                                                               | **Runtime:** pool `400` → empty → Tab → `0`. The cause is that `Number('')` is 0.                                                                                                                                                                                                                                                         | `forms`, `validate-input-after-interaction`                          | Treat `''` as a rejection. Add `required`, keep the draft, and show the reason.                                                                                                                                             | S      |
| P1-04 | The Demand rail's primary button leads to a 404                                     | `src/views/Demand/DemandRail.tsx:98` (`href="/cockpit"`)                                                                                                                                             | **Runtime:** it lands on "No such view". The Cockpit lives at `/`.                                                                                                                                                                                                                                                                        | Not covered by the guidance                                          | Use `href="/"`, or the route helper.                                                                                                                                                                                        | S      |
| P1-05 | The grid takes arrow, Home and End keys away from text fields and selects           | `src/components/DataGrid.tsx:272-308`                                                                                                                                                                | **Runtime:** ArrowLeft in a Capacity "Rename" field moved focus to a week cell. Shift/Ctrl+Arrow are taken too, and select values can't be changed by keyboard.                                                                                                                                                                           | `spatial-navigation`, `accessibility` §5                             | Skip when a modifier is held or `defaultPrevented` is set. For `:read-write` and `select` targets, act only at the caret edge. Call `preventDefault` only when focus actually moved.                                        | S      |
| P1-06 | The admin role select saves on a single arrow-key press and drops focus             | `app/admin/user-actions.tsx:253-269`, `:181`                                                                                                                                                         | **Runtime:** one ArrowDown sent `PATCH {role:"editor"}` for a viewer, and focus fell to `<body>`.                                                                                                                                                                                                                                         | `accessibility` §7 (WCAG 3.2.2), `html` §6                           | Put the select and an Apply button in a `<form>`. Use `aria-disabled` while busy, not `disabled`.                                                                                                                           | S      |
| P1-07 | Windows High Contrast erases bars, meters and the pipeline hatch                    | `src/views/Roadmap/roadmap.css:615-689`, `:828-834`; `src/views/Contract/contract.css:167-192`; `fundingLedger.css:53-58`; `band.css:74-88`; `src/styles/recipes.css:92-138`, `:423-436`, `:511-521` | **Runtime screenshots:** the Roadmap timeline is empty. Cockpit's six legend swatches become identical empty pills, and the cover meters disappear. There is no `forced-colors` rule anywhere in `src/` or `app/`.                                                                                                                        | `color` (Forced Colors Mode)                                         | Add an `@media (forced-colors: active)` block per sheet. Use `forced-color-adjust: none` on the marks only, and map each kind to a system colour (`CanvasText`, `GrayText`, dashed borders).                                | M      |
| P1-08 | Windows High Contrast hides focus on text fields, switch state and the select caret | `src/styles/recipes.css:266-281` (12 selectors), `src/views/Capacity/capacity.css:535-538`, `src/components/ui/ui.css:613-631`, `:776-812`                                                           | **Computed styles:** field focus is `outline: none` plus a 1px border colour and a box-shadow, and forced colors flattens both. The toggle and the caret are backgrounds and gradients. Not screenshotted in forced mode.                                                                                                                 | `accessibility` (focus indicators), `color`                          | Replace `outline: none` with `outline: 2px solid transparent`. In forced colors: switch track and thumb in `Highlight`/`ButtonText`, and `appearance: auto` on the select.                                                  | S      |
| P1-09 | Business-day override fields and Clear buttons share one name                       | `src/views/Data/BusinessDaysPanel.tsx:59-61`, `:72-80`                                                                                                                                               | **Runtime:** 3 fields named "Override" and 3 buttons named "Clear" in one quarter.                                                                                                                                                                                                                                                        | `accessibility` §3 (WCAG 4.1.2)                                      | Put the month in the name. Group each quarter in a `<fieldset>`/`<legend>`.                                                                                                                                                 | S      |

### P2: fix next (33)

**Input and validation**

| ID    | Finding                                                                                                                        | Where                                                                                            | Guide                                                               | Effort |
| ----- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- | ------ |
| P2-01 | Rejected or clamped input reverts with no message or `aria-invalid`                                                            | `FteCell.tsx:69-81`, `MoneyInput.tsx:47-66`, `src/lib/useCommittedDraft.ts:64-69`                | `forms`, `accessible-error-announcement`                            | S      |
| P2-02 | Import replaces the whole dataset for everyone with no confirmation, while Reset is confirmed                                  | `src/views/Data/DatasetPanel.tsx:51-62`                                                          | `dialog`                                                            | S      |
| P2-03 | Enter-to-commit and Enter-to-add ignore IME composition (legacy-scan)                                                          | `FteCell.tsx:84`, `MoneyInput.tsx:69`, `SkillProfilesPanel.tsx:232`, `SowRegistryPanel.tsx:345`  | `ime-safe-enter-submit`                                             | S      |
| P2-04 | Errors are announced through alert regions that mount with their text, or fire on every keystroke                              | `src/components/ui/Field.tsx:120`, `RateConfigPanel.tsx:122-128`, `SowRegistryPanel.tsx:209-213` | `accessible-error-announcement`, `validate-input-after-interaction` | M      |
| P2-05 | Error toasts disappear after 3.5 s, including the only list of import errors. The live region also reads its own close buttons | `src/components/ui/Toast.tsx:29`, `:118-146`; `DatasetPanel.tsx:60`                              | `persistent-toast-notifications`                                    | M      |

**Keyboard and focus**

| ID    | Finding                                                                                                                    | Where                                                                                                                                                                                                 | Guide                                                       | Effort |
| ----- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------ |
| P2-06 | Controls that disable themselves drop focus to `<body>` (**runtime:** Expand all)                                          | `EstimatesToolbar.tsx:83,86`; `Capacity/index.tsx:259`; `Roadmap/index.tsx:245-252`; `BusinessDaysPanel.tsx:77`; the Skill and WO register Add and Move buttons; `app/admin/user-actions.tsx:290-329` | `accessibility` (`aria-disabled`), `toolbar`, `copy-button` | M      |
| P2-07 | Modal pulls focus out of its own fields whenever its parent re-renders, because `onClose` is an effect dependency          | `src/components/ui/Modal.tsx:41-85`                                                                                                                                                                   | `html` §6                                                   | S      |
| P2-08 | Modal is a hand-built overlay. Native `<dialog>` + `showModal()` gives an inert background, the top layer and Esc for free | `Modal.tsx`, `ConfirmDialog.tsx:26-44`                                                                                                                                                                | `dialog`, `light-dismiss-a-dialog`                          | M      |
| P2-09 | Enter and Escape in FTE and money cells call `blur()`, so focus falls out of the grid                                      | `FteCell.tsx:84-92`, `MoneyInput.tsx:68-77`                                                                                                                                                           | `html` §6                                                   | S      |
| P2-10 | "Move down" loses focus, and moves are not announced                                                                       | `SkillProfilesPanel.tsx:138-145`, `SowRegistryPanel.tsx:234-241`                                                                                                                                      | `move-dom-element-without-losing-state`                     | M      |
| P2-11 | The quarter picker stays open after Tab leaves it                                                                          | `src/components/QuarterPicker.tsx:108-165`                                                                                                                                                            | `menu`                                                      | S      |
| P2-12 | Menus close on any scroll, including scrolling their own list                                                              | `src/components/ui/Menu.tsx:215-219`                                                                                                                                                                  | `menu`, `viewport-aware-dropdowns`                          | S      |
| P2-13 | A focused control can sit under the sticky first column or the fixed merge bar                                             | `DataGrid.css:21-24,65-70`; `demand.css:427-441`                                                                                                                                                      | `state-aware-sticky-headers` (`scroll-padding`)             | S      |
| P2-14 | Grid "sticky" headers can never stick, and a layout effect measures them for nothing                                       | `DataGrid.css:13,21-24,95-122`; `DataGrid.tsx:160-167`                                                                                                                                                | `responsive-table`, `overflow-clipping-control`             | S–M    |

**Names and structure**

| ID    | Finding                                                                                                                                     | Where                                                                                                                                                                                                         | Guide                           | Effort |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | ------ |
| P2-15 | All six views share one `<title>` (**runtime**)                                                                                             | `app/layout.tsx:37`                                                                                                                                                                                           | `accessibility` §4 (WCAG 2.4.2) | S      |
| P2-16 | Project cards have no heading, and their controls repeat one name across every card ("Duplicate project", "Role label")                     | `ProjectCard.tsx:258,319,423,436,475`; `ProjectAttributeBar.tsx:222`; `ProjectEstimateGrid.tsx:98`                                                                                                            | `accessibility` §1, §3          | M      |
| P2-17 | Toggle buttons change their label and also expose `aria-pressed`/`aria-expanded`                                                            | `ProjectCard.tsx:307-309`, `:397-401`                                                                                                                                                                         | `accessibility` §3, `toolbar`   | S      |
| P2-18 | Roadmap grouping uses tab roles with no tab panels and no arrow keys                                                                        | `src/views/Roadmap/index.tsx:224-237`                                                                                                                                                                         | `tabs`, `toolbar`               | S      |
| P2-19 | Information lives only in `title` tooltips: search scope, MD/ADR definitions, horizon actions, funding split, WO project names, save detail | `EstimatesToolbar.tsx:58`; `ProjectCard.tsx:345,479,513,552`; `ProjectHorizonBar.tsx:53-106`; `FundingSplitBreakdown.tsx:41,49`; `PortfolioRead.tsx:38-47`; `WorkOrderLedger.tsx:56,68`; `SaveStatus.tsx:237` | `html` §5, `tooltip`            | M      |
| P2-20 | Summary-dialog tables have no row headers, `scope` or caption                                                                               | `ProjectsSummaryDialog.tsx:217-304`                                                                                                                                                                           | `accessibility` §1              | S      |
| P2-21 | Targets under 24×24 px with overlapping spacing (move arrows 18×14, role grip 12×22, horizon 14×14)                                         | `ProjectCard.css:307-319`; `ProjectEstimateGrid.css:65-79`; `ProjectHorizonBar.css:61-74`                                                                                                                     | `accessibility` §5 (WCAG 2.5.8) | S      |
| P2-22 | `aria-rowcount` counts only data rows, and native table elements repeat their own roles                                                     | `DataGrid.tsx:389`, `:398-505`                                                                                                                                                                                | `accessibility` §2              | S      |

**Theme and display**

| ID    | Finding                                                                                                                               | Where                                                   | Guide                                     | Effort |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ----------------------------------------- | ------ |
| P2-23 | The theme is pinned to whatever the OS was on the first visit, with no way back to "system". Three reviewers found this independently | `AppShell.tsx:17-21,127-130`; `app/theme-script.tsx:41` | `dark-mode-toggle`, `dark-mode`           | S      |
| P2-24 | Every scrollbar is forced thin, and the WebKit fallback is dead code                                                                  | `src/styles/app.css:417-441`                            | `customize-scrollbar-color-and-thickness` | S      |
| P2-25 | All type is sized in px, so the browser's font-size setting is ignored                                                                | `src/styles/tokens.css:350-355` plus 5 literals         | `respect-os-text-scale`, `typography`     | M      |
| P2-26 | Nothing responds to `prefers-contrast: more`; cards are separated by a 1.2:1 keyline                                                  | `tokens.css:118-129`                                    | `color`                                   | S      |
| P2-27 | The global `:focus-visible` rule squares off the Roadmap's pill switch                                                                | `app.css:160-164` vs `recipes.css:190-199`              | `accessibility`                           | S      |
| P2-28 | The cascade depends on import order and hand-counted specificity. `@layer` and `:where()` would make both explicit                    | `app/globals.css:44-129`                                | `css` §2                                  | M      |
| P2-29 | The dark palette is written twice (data-theme and media query), and has already drifted once. Use `light-dark()`                      | `tokens.css:79`, `:432-544`                             | `dark-mode`                               | M      |

**Platform and security**

| ID    | Finding                                                                                                                                                   | Where                                                                                        | Guide                                     | Effort |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------- | ------ |
| P2-30 | The client dataset mirror stays in `localStorage` after logout, and the cockpit has no sign-out control (**runtime:** mirror intact after `/auth/logout`) | `src/state/persistence.ts:32,809-810`; `server/auth/gate.ts:487-526`; `AppShell.tsx:243-267` | `privacy`, `security` (`Clear-Site-Data`) | S      |
| P2-31 | No COOP, CORP or `Permissions-Policy` (**runtime** headers)                                                                                               | `server/auth/gate.ts:367-376`                                                                | `security` §3.4–3.5                       | S      |
| P2-32 | The CSP reports nothing (no `report-to`, no `'report-sample'`), and `base-uri` is `'self'` rather than `'none'`                                           | `gate.ts:322-337`                                                                            | `security` §2.2, §3.2                     | S–M    |
| P2-33 | No Trusted Types, not even report-only                                                                                                                    | `gate.ts:322-337`                                                                            | `trusted-types`                           | S      |

### P3: polish (26)

- **Fonts.** Nine font files (174 KB, as much as the JS) are preloaded on every
  route, including a weight only the PNG export uses. Preload 2–3 cuts.
  `app/fonts.ts:41-152` (`optimize-preload-priority`).
- **Head metadata.** There is no `<meta name="color-scheme">` (**runtime:** absent),
  and `themeColor` still carries the old palette. `app/layout.tsx:51-56`
  (`dark-mode`).
- **Reduced motion, colour transitions.** The reduced-motion rules also switch off
  colour-only transitions. `recipes.css:217-221`, `ui.css:63-68,287-293` (`motion`).
- **Reduced motion, JS scroll.** A JS `scrollIntoView({behavior:'smooth'})` ignores
  reduced motion. `src/views/Demand/index.tsx:468` (`motion`).
- **Card expansion latency.** Expanding a card costs 232 ms at 4× CPU, the only
  interaction over 200 ms. Edit-path recompute and missing `content-visibility` on
  cards (`ProjectEstimateGrid.tsx:216-220,388`, `ProjectCard.css:6-15`) did not
  reproduce on seed data. Re-measure on the live dataset before acting
  (`break-up-long-tasks`, `defer-rendering-heavy-content`).
- **Reflow at 200% zoom.** At 640 px the page scrolls sideways: 120 px on the Cockpit
  heatmap and 19 px on the Capacity add form (**runtime**). Contain the heatmap in
  its own scroller, and let the form wrap.
- **Heatmap focus ring.** The ring is clipped by its scroll container.
  `GapHeatmap.css:50-59` (`single-line-overflow`).
- **Search controls.** Search and filter are not in a `<search>` element, and some
  inputs have only a placeholder as their visible label. `EstimatesToolbar.tsx:51,56`,
  `Capacity/index.tsx:242` (`html` §1, `forms`).
- **Landmarks.** Landmarks are overused: about 9 regions on Demand, plus a region
  per quarter on Data. `EstimatesSections.tsx:102,135`, `Data/Panel.tsx:39`
  (`accessibility` §1).
- **Table naming.** Naming is inconsistent: `aria-label` instead of `<caption>`, a
  45-word caption, a rowspan. `GapHeatmap.tsx:180-183`, `SkillRail.tsx:82-87`,
  `CombinedTeamModal.tsx:222,242` (`accessibility` §1, §3).
- **Lists in Safari.** Lists lose their semantics in Safari under
  `list-style: none`/flex; add `role="list"`. `ExposureRail.tsx:43`,
  `FundingLedger.tsx:64`, `GapHeatmap.tsx:440`.
- **Register tables.** The Skill and WO register tables have no name.
  `SkillProfilesPanel.tsx:172`, `SowRegistryPanel.tsx:279`.
- **Sideways scrollers.** Sideways-scrolling regions are not focusable or named.
  `RoadmapField.tsx:173`, `portfolioLedger.css:104-110` (`responsive-table`).
- **Rail headings.** Rail headings are not balanced. `cockpit.css:152,269`
  (`improve-text-layout-and-legibility`).
- **Full-page states.** State pages (not-found, denied, no-access, boot, error) have
  no `<main>`. `app/not-found.tsx:36` and siblings.
- **Error document title.** `global-error` renders a document with no `<title>`.
  `app/global-error.tsx:68-79`.
- **Loading message.** The boot "Loading…" sits in a status region inside an
  `aria-busy` container, so it is not reliably announced. `src/components/Boot.tsx:46-50`.
- **Announcer.** It has no debounce, swallows a repeated identical message, and keeps
  the last message forever. `src/components/announce.ts:46-48`.
- **Route-change focus.** On route change focus goes to `<main tabindex=-1>` rather
  than the page's `h1`. `AppShell.tsx:146-150,270`.
- **Toggle.** It re-implements Enter/Space on a native `<button>`. `ui/Toggle.tsx:17-22`.
- **Menu highlight.** The danger tone shows on hover only, and hover and keyboard can
  highlight two different items. `Menu.css:87-89,132-143`.
- **Roadmap "today".** It is computed in UTC, so near midnight on the 1st the marker
  shows the previous month. The export filename has the same issue.
  `roadmapModel.ts:533-548`, `persistence.ts:855`.
- **Import control.** The real file input is hidden and proxied by a button; style it
  with `::file-selector-button` instead. `DatasetPanel.tsx:117-133`.
- **PNG export.** A failed export says nothing, and a canvas-only font weight may not
  be loaded before drawing. `Roadmap/index.tsx:119-141`, `src/lib/canvasImage.ts:69-70,147-153`.
- **Fetch Metadata.** The mutating APIs have no `Sec-Fetch-Site` check (defence in
  depth; SameSite=Lax already applies). `gate.ts:442-560`.
- **Scan leftovers.**
  - `AbortSignal.timeout()` would replace the timer pairs at `persistence.ts:330,398`.
  - Pass `{ cause }` in `db/pg.ts:189`.
  - `toSorted()` fits 12 places in `scripts/*.mjs`. Bumping tsconfig `lib` to ES2023
    would let `src/` use it too.

## Checked and fine

- **Performance.**
  - CLS is 0 everywhere, and no long task runs during load.
  - Fonts are self-hosted with metric-adjusted fallbacks (`size-adjust`,
    `ascent-override`).
  - The PNG exporter is code-split.
  - `d3` and `@carbon/*` never reach the browser.
  - Autosave is debounced, and the Capacity grid keeps its cell callbacks stable.
- **Security.**
  - The CSP uses a fresh nonce, `strict-dynamic`, `object-src 'none'` and
    `frame-ancestors 'none'`.
  - `__Host-` session cookie with SameSite=Lax; `nosniff`; `no-referrer`.
  - The only DOM sink is a constant, nonce'd theme script.
  - There are no `unload` handlers, and no speculation rules, which is correct for an
    SPA behind auth.
- **Accessibility.**
  - The heatmap never relies on colour alone: signed figures, weight and rank carry
    the same fact.
  - Most tables have a `<caption>` and `scope`.
  - Selects are native.
  - Search fields use `type="search"`, and numeric cells use
    `type="text" inputMode="decimal"`.
  - There is a skip link.
  - One central polite announcer.
  - Banner roles follow urgency.
  - The menu keyboard model is complete.
  - The global `:focus-visible` ring is at least 6:1.
  - Reduced-motion guards are on every animation, and smooth scroll is gated.
- **CSS.**
  - `text-wrap: balance` is applied only to headings.
  - `scrollbar-gutter: stable`.
  - `field-sizing` sits behind `@supports`.
  - `color-scheme` is set on `:root`, and dark mode resolves to `dark` (**runtime**).
  - Tabular numerals are used, and the canvas export uses `toBlob` and revokes the
    object URL.

## Recommended fix order

1. **Data integrity: P1-01 to P1-04, P2-01, P2-02.** One PR.
   - A shared locale-aware number parser for FTE and money.
   - Currency validation, with a formatter fallback.
   - Treat empty as a rejection.
   - Confirm import, and fix the one-line rail link.
     This is the only group that can put wrong figures into a client conversation.
2. **Keyboard: P1-05, P1-06, P2-06 to P2-14.** The grid key handler, the admin form,
   and the focus-dropping controls.
3. **Forced colors: P1-07, P1-08.** One `@media (forced-colors: active)` block per
   affected sheet.
4. **Names and announcements: P1-09, P2-03 to P2-05, P2-15 to P2-22.**
5. **Hardening: P2-30 to P2-33.** Clear data on logout and add a sign-out control,
   then the missing headers, then CSP reporting, and Trusted Types report-only first.
6. **Design-system modernization, when tokens are next touched: P2-23 to P2-29.**
   - px → rem
   - `light-dark()`
   - `@layer`
   - scrollbars
   - `prefers-contrast`

## Fix status (branch `claude/mwg-fixes`)

Every P1 and P2 is addressed, and most P3s are too. Where a fix differs from the
sketch above, or stops short of it:

- **P1-01:** a shared parser, `src/lib/parseNumber.ts`. While a field is being
  edited it shows the locale's decimal separator, so an `it-IT` browser reads
  `0,125`.
- **P1-02:** the client validates the code, and the formatter falls back to
  `EURO 381,700` instead of throwing. **No server-side refusal in
  `db/wire.ts`, deliberately.** If the live store held a value that failed a
  new rule, every save would be refused: the same symptom as the November
  save outage.
- **P1-03 and P2-01:** a rejected or clamped entry reverts and announces why
  ("Not saved: …"). It does not keep the draft, and it sets no `aria-invalid`,
  because the typed text is gone once it reverts.
- **P1-05:** a cell you tab or arrow into has its whole value selected, and the
  arrow keys move on at once. Once you place a caret, the arrows move the caret.
- **P2-09:** Enter commits and keeps focus in the cell. The e2e concurrency
  spec caught a knock-on effect: cells re-synced from the store only when
  unfocused, so after a 409 the losing tab kept showing its refused value. The
  FTE cell, MoneyInput and `useCommittedDraft` now re-sync whenever there is no
  uncommitted typing.
- **P2-23:** the theme control is one native select (System, Light, Dark).
  Three pill buttons and Sign out made the nav wrap onto a second row on the
  Cockpit at 1280 px.
- **P2-08:** Modal is a native `<dialog>`. Where `showModal()` is missing (jsdom)
  it falls back to the `open` attribute.
- **P2-14:** the dead sticky-header CSS and its measuring effect are removed, not
  repaired.
- **P2-28, not done.** No `@layer` yet. Layered rules lose to every unlayered
  rule, so moving `tokens.css`, `recipes.css` or the `app.css` reset into a layer
  needs a diff of the built CSS first. `app/globals.css` says so in a comment.
- **P2-29:** colours use `light-dark()`, with 234 token comparisons and 0
  mismatches. The three shadow tokens stay in per-theme blocks, because
  `light-dark()` takes colours only.
- **P2-30:** sign-out clears the local mirror (`clearLocalMirror()`), and the
  logout response sends `Clear-Site-Data: "storage"`. The theme choice resets
  too.
- **P3 fonts, skipped.** `next/font/local` preloads every file in a loader.
  Splitting the rare weights out would give them a second family name.
- **P3 card expansion, skipped.** No `content-visibility` was added. Cards hold
  drag-and-drop indicators, scroll targets and focus jumps.
- **P3 announcer, partial.** A repeated message now announces, and the region
  clears after 5 s. There is no debounce, because two suites assert synchronous
  announcements.
- **P3 combined-team table naming, partial.** It has a short caption, but its
  long explanation is not linked, because DataGrid takes no description.
- **P3 landmarks on Data, partial.** Business-day quarters are no longer
  regions. Each panel stays one, as a page-level section.

## Also found: dev-dependency advisories

`npm ci` reported `ws` 8.21.0 (high: DoS, GHSA-37g9-w4hg-h9qr, via `jsdom`) and
`minimatch` 11.0.9 (low, via `@typescript-eslint`). Both are dev-only and neither
ships. They are fixed in [PR #31](https://github.com/gmeroni/unified_foundry_resource_management/pull/31),
which is lockfile-only.

---

Guidance from Google Chrome's Modern Web Guidance (Chrome, Edge, Firefox and MDN
teams). Telemetry was disabled for every call (`~/.mwgrc`, `DISABLE_TELEMETRY=1`).
