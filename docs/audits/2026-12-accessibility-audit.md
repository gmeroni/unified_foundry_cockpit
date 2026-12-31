# Accessibility audit, WCAG 2.2 AA (31 Dec 2026)

Scope: every route, with the weight on Project Planning (`/timelines/**`) and Delivery plans
(`/plans/**`), which shipped after `2026-12-modern-web-guidance-audit.md`. Run against a disposable
dev server (seed store, admin session), Chromium only.

## Method

| Check                          | How                                                                                                                                                             |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Name, role, state              | In-page scan of every visible control, table, grid and region; Playwright `ariaSnapshot` of the board, drawer, menus                                            |
| Keyboard                       | Tab walk of every route (focus order, focus ring); scripted Enter / Shift+F10 / Arrow / Escape on the board's grid, menus, pickers, Gantt bars                  |
| Reflow (1.4.10)                | Every route loaded at 320 CSS px; `scrollWidth` vs `clientWidth`, then element-by-element bisect                                                                |
| Target size (2.5.8)            | Bounding boxes with the 24 px spacing exception applied                                                                                                         |
| Boundary contrast (1.4.11)     | Border / fill of every form control vs its backdrop, light and dark, 13 routes                                                                                  |
| Forced colours, reduced motion | `emulateMedia` on the board and Gantt; `document.getAnimations()`                                                                                               |
| Not done                       | A real screen reader; `/plans` with imported data (empty state and `Mapping`/`Burn` source reviewed instead); touch; 200% browser zoom beyond the 320 px reflow |

Text contrast (1.4.3) is already a blocking gate (`e2e/contrast.spec.ts`) and was not repeated.

## Findings

Severity: **P1** blocks a keyboard or screen-reader user from a task; **P2** a clear failure with a
workaround; **P3** polish or a near-miss.

| ID   | Finding                                                                                                                                                                                                                                                                                                                               | WCAG                | Sev | Status                                                                                                                                                                                                  |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A-01 | Row menu, owner picker, status menu and column filter never took focus on open. React `autoFocus` fires at commit, before `Popup` calls `showPopover()`, so focus landed on a hidden element. Shift+F10 opened the menu and left focus on the cell; ArrowDown moved the grid. (`DateInput` had already worked around the same cause.) | 2.1.1, 2.4.3, 4.1.2 | P1  | Fixed, PR #106: children carry `data-autofocus`, `Popup` focuses it after showing. `e2e/timelines-a11y.spec.ts`                                                                                         |
| A-02 | `/timelines/:id/activity` rendered a `<main>` inside the shell's `<main>` (two mains).                                                                                                                                                                                                                                                | 1.3.1               | P2  | Fixed. `e2e/a11y-structure.spec.ts` asserts one main on every route                                                                                                                                     |
| A-03 | Unnamed tables and grids: People table, roster `DataGrid`, Roadmap cover table.                                                                                                                                                                                                                                                       | 1.3.1, 4.1.2        | P2  | Fixed (`aria-label`, new `DataGrid.ariaLabel`, `aria-labelledby`). Same spec asserts every table has a name                                                                                             |
| A-04 | Page scrolled sideways at 320 px: team heatmap (760 px; its absolutely positioned `.hm__sr` spans escaped the clip), People (973 px, same cause in cells), Contract and Roster ledgers (the skills card clipped its table with `overflow: hidden`, hiding columns), Data (`minmax(17rem, 1fr)` wider than the card), People toolbar.  | 1.4.10              | P2  | Fixed (containing block on the scrollers, `min(17rem, 100%)`, wrap, scroll instead of clip). Three ledger scrollers are now focusable regions. `e2e/a11y-structure.spec.ts` loads nine routes at 320 px |
| A-05 | Hand-rolled inputs drew their boundary in the row rule (1.2:1 to 1.7:1): Roster add form, Demand attribute split, description textarea, attribute selects.                                                                                                                                                                            | 1.4.11              | P2  | Fixed: `--c-border-strong`, hover moves to `--c-accent`. Closes the backlog item for the rendered cases                                                                                                 |
| A-06 | Roster "Remove" buttons 22 x 22 and adjacent to other targets.                                                                                                                                                                                                                                                                        | 2.5.8               | P2  | Fixed (24 x 24), asserted                                                                                                                                                                               |
| A-07 | Quiet-until-hover inline editors have no boundary at rest: roster name cells, People table cells, Demand estimate input, estimate role label, attribute name. They look like text until hovered.                                                                                                                                      | 1.4.11              | P3  | **Open, decision.** Fixing means drawing a resting underline or border on every editable cell, which changes the look of the grids                                                                      |
| A-08 | Targets under 24 px that fail the spacing exception at 320 px: top-nav links (21 px high), "Workspace" button (22), small search inputs (23), `ui-btn--sm` (22). At 1280 px the spacing exception holds.                                                                                                                              | 2.5.8               | P3  | Open. Raising `ui-btn--sm` to 24 px touches `ui.css`/`tokens.css` (design-tokens)                                                                                                                       |
| A-09 | Gantt `zoom to` buttons (16 x 24) and dependency chips in the table (`#4 FS`, 18 px high).                                                                                                                                                                                                                                            | 2.5.8               | P3  | Open. Each has a spacing-exempt neighbour at 1280 px                                                                                                                                                    |
| A-10 | Column resize has a keyboard path (arrows) and double-click to fit, but no single-pointer alternative to the drag.                                                                                                                                                                                                                    | 2.5.7               | P3  | Open. Needs a "Column width" control in the Columns menu: new UI, a decision                                                                                                                            |
| A-11 | Gantt scrollbar proxies (`tl-hscroll`, `tl-gantt__hscroll`) are not focusable.                                                                                                                                                                                                                                                        | 2.1.1               | P3  | Open, no loss: bars scroll into view on focus and the keyboard path exists                                                                                                                              |

### Checked and fine

- **Gantt bars (2.5.7).** Arrow keys move a bar a working day, Shift+Arrow moves its end; the change is announced ("Moved #7 to 7 Jan 2027 to 22 Jan 2027."). Dates are also editable in the table and drawer.
- **Row reorder (2.5.7).** Alt+Up / Alt+Down and "Move up / Move down" in the row menu; the grip explains why it is disabled while sorted.
- **Forced colours.** Board, Gantt and Timelines home keep status and progress legible without colour (fill versus outline, flags, dashed violated links).
- **Reduced motion.** No animation runs under `prefers-reduced-motion` on the Gantt.
- **Structure.** One `h1` and no skipped heading level on every route; no duplicate ids, dangling `aria-*` references or positive `tabindex`; the scope dock's `aria-hidden` focusables are `inert` (a scanner false positive).
- **Plans (static).** The burn chart is a labelled `role="img"` beside a ledger table; mapping drag has a "Connect to…" button and Enter/`c` on the row.

## Old audit leftovers

The December guidance audit's P3 items for lists (`role="list"`), register table captions, Toggle, `global-error`
title, sideways scrollers and reduced-motion JS scroll are already fixed in `main`. The 1.4.11 backlog item is
closed for every input a default route renders (A-05) and reduced to A-07. P2-28 (`@layer`) is untouched, by
instruction.

## Regression nets added

- `e2e/timelines-a11y.spec.ts`: popup focus on open and return on Escape.
- `e2e/a11y-structure.spec.ts`: one main, named tables and controls on twelve routes; roster remove target size; no sideways page scroll at 320 px on nine routes.
