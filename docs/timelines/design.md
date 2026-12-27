# Timelines: design direction

This document binds the look, layout, states, motion, accessibility and copy of the
Timelines module (`/timelines`): planning boards, an editable Gantt and the quotation
burn strip, inside the cockpit's Stripi system. Four frontend agents build from it
without asking questions, so where it says a number, use the number.

It was written unattended (the user asked for no stops), from `research-local/plan.md`
§3, §5.4 and §7, DESIGN.md, PRODUCT.md, `src/styles/tokens.css`, the house primitives,
the read-only Plans Gantt, the UF and monday research, and the impeccable and
modern-web-guidance guides. Every judgement call is taken here and listed in §13.

**Precedence.** `src/styles/tokens.css` and the house primitives win over this file for
values that already exist; this file wins over plan.md §7 where §13 records a
deviation; plan.md wins everywhere else.

**Ownership** (plan §11, wave 2). Table agent: `Table/**`, `ui/{ColumnFilterMenu,
PersonPicker,DateInput,Avatar,StatusBadge,StatusMenu}`. Gantt agent: `Gantt/**`,
`ui/{Legend}` swatch classes, print CSS. Shell agent: `Home`, `Portfolio`, `Board`,
`Panel`, `Commercial`, `People`, `Activity`, `ui/{Drawer,Tooltip,Splitter,
ShortcutsDialog,SavePill,TlToasts,ContextMenu,icons}`, `app/(timelines)/**`,
`TimelinesShell.tsx`. Lead: the `--tl-*` tokens in `tokens.css` and the sheet imports in
`app/globals.css`.

---

## 1. Direction contract

### 1.1 What Timelines inherits from Stripi, unchanged

| Rule                                       | In Timelines                                                                                                                                                                                                                                            |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product language everywhere a figure lives | Every Timelines surface is product language: dense, sober, 8px grid. No mesh, no marketing hero, no navy rail.                                                                                                                                          |
| Depth is a keyline                         | Containment is 1px `--keyline`. Shadows (`--sh-2`, `--sh-3`) only on things that float over content: the top nav, popovers, menus, tooltips, the drawer, the selection bar, toasts.                                                                     |
| One indigo, meaning interactive            | `--c-accent` only on buttons, links, focus rings, selection, the drag ghost and the drop marker. Never on the today line, group colours, status, bars or headings.                                                                                      |
| 8px grid                                   | Spacing from `--sp-*` only (2/4/8/12/16/24/32/48/64/96). Row heights 32/36, header 56, toolbar 40, strip 56.                                                                                                                                            |
| Type scale 11/12/14/16/20/28               | `--fs-xs`…`--fs-2xl`. IBM Plex Sans through `--font-sans`, self-hosted by `app/fonts.ts`; no CDN. h1 28/300 −0.02em (house). Everything else 600/500/400. Read text never below 12px; 11px only for weekday letters, the today pill and keyboard hints. |
| Radii 6/12/pill                            | `--r-sm` 6 for bars, chips, inputs, cells; `--r-card` 12 for the board scroller, strip, drawer, popovers; `--r-pill` for the top nav, SavePill, selection bar.                                                                                          |
| No translucency                            | No `backdrop-filter`, no rgba overlays. Every tint is an opaque `color-mix()` over a surface token. The scrim is the house `--c-scrim` token.                                                                                                           |
| Dark is navy, not an inversion             | Tokens flip through `light-dark()`; lightness ordering is kept; group colours have their own dark arms tuned for `#0f1133`.                                                                                                                             |
| Colour is never the only channel           | Status = word + icon + bar shape. Late = flag + date + word. Violated link = dash + colour + "Not met". Critical = double keyline. Group = name + swatch + colour.                                                                                      |
| Tabular figures                            | Inherited from `body`. Dates, %, MD and counts right-aligned or fixed-width.                                                                                                                                                                            |
| Sentence case, plain declarative copy      | See §11.                                                                                                                                                                                                                                                |

### 1.2 One dominant element per screen

| Screen           | Dominant element                        | Everything else                    |
| ---------------- | --------------------------------------- | ---------------------------------- |
| Home, List       | The board table                         | h1 claim, toolbar                  |
| Home, Portfolio  | The portfolio Gantt                     | filter bar                         |
| Board, Split     | The Gantt pane (≥55% of width at 1280+) | header, strip, toolbar, table pane |
| Board, Table     | The table                               | header, strip, toolbar             |
| Item drawer      | The field list                          | header, tabs                       |
| Commercial panel | The burn-up chart                       | figure grid, quotation table       |
| People           | The people table                        | toolbar                            |
| Activity         | The change list                         | filters                            |

### 1.3 The signature move: the blast-radius ripple

DESIGN.md's motion contract says "Motion is how the app shows you what changed" and
"cells that recalculate ripple in dependency order, showing the blast radius of one
edit". Timelines is the first surface where that sentence is literally the product:
the scheduling engine moves successors. So:

> **When one date moves other bars, they travel to their new dates in dependency
> order, one generation after another, and each leaves a dashed ghost where it was.**

- Trigger: any command whose result moves rows other than the one edited (a `cascade`
  event: an Automatic board, flexible or strict links), an undo or redo of one, and remote changes from
  the sync (every 15 s alone, within about a second while someone else is on the plan, RQ-0022).
- Order: the edited bar moves first; each moved successor animates after a delay of
  `min(depth, 10) × 40ms`, where depth is its topological distance from the edited
  row. Each bar animates `transform: translateX(old − new)` → `0` over 200ms,
  `cubic-bezier(0.16, 1, 0.3, 1)` (FLIP). Total never exceeds 600ms; beyond depth 10
  the rest move together.
- Ghost: every moved bar leaves a before-ghost, a 1px dashed `--tl-moved` outline at its
  old geometry, radius 6, no fill. Held 1600ms, then `opacity` → 0 over 250ms.
- Arrows: the SVG layer fades to `opacity: 0` in 80ms when the ripple starts, re-routes
  to the final geometry, and fades back in over 120ms when the last bar lands. Arrows
  are never animated along their paths.
- Remote changes: bars changed by someone else slide 200ms with no stagger and leave
  the same ghost. The row is not otherwise flagged.
- Words: the ripple is never the only report. The `cascade` toast ("3 items moved to
  keep their dependencies", with Undo) and the announcement say the same.
- Reduced motion: no translation. Bars render at their new dates at once, the ghosts
  appear for 1600ms and fade with `opacity` (state, not movement), and arrows swap
  without a fade.
- Table view has no bars; there the toast carries the change alone.

The comp for the Gantt shows this frame: one bar just dragged, two successors landed,
their dashed ghosts still visible one and two generations back.

### 1.4 What Timelines does not borrow from monday

Monday's workflow (groups of items, split table and Gantt, side panel, selection bar,
group footer roll-ups) is the model. Its look is not: no filled status pills, no
coloured group header bars, no rainbow status palette, no avatars stacked as the
primary owner signal. Status here is shape plus word, and red means late.

**Amended by RQ-0006 (Colour by).** Each person chooses, per board, what a bar's hue
follows: **Status** (the default), **Group** (the board as it was before) or **None**
(slate). Status mode spends four hues, each an alias of a checked group hue (§2.2): To
start slate, In progress blue, Completed green, On hold olive. It is not a rainbow: no
red, rose, indigo or amber, so red still means late only, and shape and word stay the
primary signal (§4.4, §6.7). Colour is never the only way to read a status.

---

## 2. Tokens

### 2.1 How they are written (read before editing tokens.css)

`tokens.css` declares **every colour once**, on one line, as
`light-dark(<light>, <dark>)` in `:root`, with each arm a literal or a `var()`. The
`[data-theme='dark']` block and the `@media (prefers-color-scheme: dark)` block carry
**only the three shadow tokens**, and `scripts/tokens.test.mjs` fails if those two
blocks ever declare different sets. So the `--tl-*` colours go in `:root` only, never in
either dark block. (Plan §7.5 and DESIGN.md rule 2 describe the retired double-write;
§13 records the deviation.) Tokens that are a `color-mix()` over other tokens are
written as the whole value, not inside `light-dark()`, and flip by construction, like
the house `-weak` companions. One declaration per line, always: the token tests parse
line by line. Add the block after the funding hues, under a comment headed
`---- Timelines ----` that repeats the argument for the group set (8 categorical hues,
none red, none indigo or violet-blue, each ≥3:1 on every row ground in both themes).

### 2.2 The tokens

Contrast is WCAG 2 relative luminance, computed from the literal values. "Row grounds"
means `--c-surface`, `--c-surface-2`, `--tl-row-hover`, `--tl-row-selected` and
`--tl-weekend`; the lowest of them is quoted. Pairs read light / dark. Non-text marks
owe 3:1, text 4.5:1.

| Token                | Value                                                             | Light   | Dark    | Job                                                                  | Measured                                                                                                           |
| -------------------- | ----------------------------------------------------------------- | ------- | ------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `--tl-group-1`       | `light-dark(#2160a8, #74a7e6)`                                    | #2160a8 | #74a7e6 | blue: bars, bracket, swatch, avatar edge                             | surface 6.36 / 7.33; lowest row ground 5.26 / 4.97; vs own track 4.56 / 5.00                                       |
| `--tl-group-2`       | `light-dark(#835530, #cf9a6c)`                                    | #835530 | #cf9a6c | brown, same jobs                                                     | 6.35 / 7.40; 5.25 / 5.02; 4.61 / 5.13                                                                              |
| `--tl-group-3`       | `light-dark(#0a7266, #4dbfae)`                                    | #0a7266 | #4dbfae | teal, same jobs                                                      | 5.81 / 8.17; 4.81 / 5.54; 4.21 / 5.49                                                                              |
| `--tl-group-4`       | `light-dark(#7d4e85, #c79bd0)`                                    | #7d4e85 | #c79bd0 | plum, same jobs                                                      | 6.36 / 7.86; 5.26 / 5.33; 4.60 / 5.30                                                                              |
| `--tl-group-5`       | `light-dark(#3d7a22, #8ac46c)`                                    | #3d7a22 | #8ac46c | green, same jobs                                                     | 5.24 / 8.88; 4.34 / 6.02; 3.89 / 5.86                                                                              |
| `--tl-group-6`       | `light-dark(#00708c, #52c0dc)`                                    | #00708c | #52c0dc | cyan, same jobs                                                      | 5.68 / 8.65; 4.70 / 5.87; 4.12 / 5.64                                                                              |
| `--tl-group-7`       | `light-dark(#6a6b10, #c4c25c)`                                    | #6a6b10 | #c4c25c | olive, same jobs                                                     | 5.64 / 9.77; 4.67 / 6.63; 4.14 / 6.26                                                                              |
| `--tl-group-8`       | `light-dark(#4e5c74, #a5b0c8)`                                    | #4e5c74 | #a5b0c8 | slate, same jobs; also the fallback for a null colour                | 6.76 / 8.40; 5.59 / 5.70; 4.87 / 5.53                                                                              |
| `--tl-status-todo`   | `var(--tl-group-8)`                                               | #4e5c74 | #a5b0c8 | Colour by: Status, To start (bars and the table's status icon)       | as `--tl-group-8`; e2e/contrast.spec.ts re-measures every status hue on every row ground and its track             |
| `--tl-status-prog`   | `var(--tl-group-1)`                                               | #2160a8 | #74a7e6 | Colour by: Status, In progress                                       | as `--tl-group-1`                                                                                                  |
| `--tl-status-done`   | `var(--tl-group-5)`                                               | #3d7a22 | #8ac46c | Colour by: Status, Completed                                         | as `--tl-group-5`                                                                                                  |
| `--tl-status-hold`   | `var(--tl-group-7)`                                               | #6a6b10 | #c4c25c | Colour by: Status, On hold                                           | as `--tl-group-7`                                                                                                  |
| `--tl-row-hover`     | `color-mix(in srgb, var(--c-text) 6%, var(--c-surface))`          | #f0f2f3 | #1c1e3f | hovered row, both panes                                              | 1.12 / 1.14 vs surface (state hint; the row's own content carries everything)                                      |
| `--tl-row-selected`  | `var(--c-accent-weak)`                                            | #eae7ff | #2f2f5f | selected rows (selection is interaction, so indigo)                  | text 12.88 / 10.25; muted 9.70 / 7.53; focus ring 5.12 / 4.98                                                      |
| `--tl-weekend`       | `color-mix(in srgb, var(--c-border) 40%, var(--c-surface))`       | #f4f6f8 | #1d2046 | non-working day columns, day and week scales                         | 1.08 / 1.17, decorative: weekday letters and the date rules carry the fact; letters in faint ink on it 4.68 / 4.55 |
| `--tl-grid`          | `var(--c-border)`                                                 | #e3e8ee | #313663 | month gridlines, row rules                                           | 1.23 / 1.60, decorative                                                                                            |
| `--tl-grid-week`     | `color-mix(in srgb, var(--c-border) 50%, var(--c-surface))`       | #f1f4f7 | #20244b | week lines on the day scale                                          | 1.10 / 1.23, decorative                                                                                            |
| `--tl-grid-strong`   | `color-mix(in srgb, var(--c-border-strong) 50%, var(--c-border))` | #a7bcd2 | #474d7d | year boundaries                                                      | 1.95 / 2.29, decorative but heavier than month                                                                     |
| `--tl-today`         | `var(--c-text-muted)`                                             | #273951 | #c3c9e0 | today line, today pill text                                          | 11.73 / 11.10                                                                                                      |
| `--tl-link`          | `var(--c-text-faint)`                                             | #616f88 | #8189af | dependency arrows at rest                                            | 5.08 / 5.34 surface; lowest row ground 4.20 / 3.62                                                                 |
| `--tl-link-active`   | `var(--c-text)`                                                   | #0d253d | #e6e9f6 | arrows of the hovered or focused bar (2px)                           | 15.57 / 15.11                                                                                                      |
| `--tl-link-violated` | `var(--c-deficit)`                                                | #a8113f | #ff9ab5 | violated arrows (dashed 4 3)                                         | 7.45 / 9.18; selected 6.17 / 6.23                                                                                  |
| `--tl-late`          | `var(--c-deficit)`                                                | #a8113f | #ff9ab5 | flag icon and late end date (text tier)                              | 7.45 / 9.18; hover 6.64 / 8.07; selected 6.17 / 6.23                                                               |
| `--tl-critical`      | `var(--c-text)`                                                   | #0d253d | #e6e9f6 | critical-path double keyline                                         | 15.57 / 15.11; selected 12.88 / 10.25                                                                              |
| `--tl-baseline`      | `var(--c-text-faint)`                                             | #616f88 | #8189af | baseline ghost bar (4px) and variance tick                           | 5.08 / 5.34; lowest row ground 4.20 / 3.62                                                                         |
| `--tl-moved`         | `var(--c-text-faint)`                                             | #616f88 | #8189af | before-ghost of the ripple (dashed 1px)                              | same as above                                                                                                      |
| `--tl-ghost`         | `var(--c-accent)`                                                 | #533afd | #a099fa | drag ghost outline, drop marker line and ring, link-drag target ring | 6.19 / 7.34 surface; 5.12 / 4.98 on its fill                                                                       |
| `--tl-ghost-fill`    | `var(--c-accent-weak)`                                            | #eae7ff | #2f2f5f | drag ghost fill                                                      | ground for the ghost outline                                                                                       |
| `--tl-guide`         | `var(--c-border)`                                                 | #e3e8ee | #313663 | indent guides                                                        | decorative; `aria-level` and indent carry depth                                                                    |
| `--tl-conflict`      | `var(--c-warn-weak)`                                              | #eae6db | #2d2634 | 4s highlight on a cell whose value was replaced by a remote edit     | body text on it 12.48 / 12.06                                                                                      |
| `--tl-skeleton`      | `var(--c-border)`                                                 | #e3e8ee | #313663 | skeleton blocks                                                      | 1.23 / 1.60, decorative; `aria-busy` + status text carry loading                                                   |

The group hues avoid the deficit family (red, rose, pink), indigo and violet-blue
(interactive), and amber (`--c-warn`). Against the deficit ink they differ by hue, not
luminance (1.03–1.42), which is why late is a flag and a word, never a bar colour. The
four `--tl-status-*` tokens are aliases, not new values, for the same reason.
Plum sits 45° from both indigo and the dark deficit pink; it is legible as data because
indigo never fills a bar. Default assignment cycles 1→8 in group order, so neighbours
always differ in hue family; the importer assigns the same cycle to UF phases.

### 2.3 Component variables (in the Timelines sheets, not tokens.css)

These are per-element because a custom property declared on `:root` resolves its own
`var()`s there; a track mixed from the row's group colour must be declared on the bar.

```css
.tl-row {
  --tl-bar: var(--tl-group-8);
} /* set per group: data-group="3" → var(--tl-group-3) */
.tl-bar {
  --tl-bar-track: color-mix(in srgb, var(--tl-bar) 22%, var(--c-surface));
  --c-hatch-ink: var(--tl-bar); /* re-point the house hatch, do not redraw it */
  --c-hatch-gap: var(--c-surface);
}
.tl-portfolio-board {
  --tl-bar: var(--c-text-muted);
} /* board summary rows are ink, not a group */
.tl-legend {
  --tl-bar: var(--c-text-muted);
} /* legend swatches use the real bar classes */
```

Geometry variables, declared once on `.tl-board`: `--tl-row-h: 32px`,
`--tl-group-h: 36px`, `--tl-head-h: 56px`, `--tl-head-top: 24px`, `--tl-bar-h: 20px`,
`--tl-ms: 14px`, `--tl-split: <px from ViewPrefs.splitWidth>`, `--tl-ppd: <px per day>`.

### 2.4 Browser surfaces, themed

Scoped to `.tl-root` (the Timelines layout wrapper):

- `::selection { background: var(--c-accent-weak); color: var(--c-text); }`
- `caret-color: var(--c-accent)` on every text input; `accent-color: var(--c-accent)` on
  native checkboxes and the time-scale select.
- Scrollbars: inherit the house `scrollbar-color: var(--c-border-strong) transparent`;
  never `scrollbar-width: thin` (house rule, app.css). The board scroller reserves
  `scrollbar-gutter: stable both-edges` so the header and body columns never jump.
- Focus: the house rings only. `.focus-ring` (2px `--c-accent`, offset 2) on buttons,
  bars and handles; `.focus-ring-inset` on grid cells and menu rows; `.focus-ring-field`
  on text inputs. Add Timelines selectors to the lists in `recipes.css` rather than
  hand-rolling an outline (the lead owns that edit; agents name their selectors in the
  PR).
- Numerals: tabular from `body`; never switch Timelines cells to `--font-mono`.
- Links: underline offset 3px on hover (house topnav value).

---

## 3. Screens

All widths below are CSS px at the named viewport. The page frame is the house frame:
content column `min(--page-max, 100%) − 2 × --page-gutter`, and `--page-wide` from 2560.
`wordmark.left === h1.left` on every Timelines page (DESIGN.md), except a board, where
row 1 opens with the back link (§3.3) and the link's text holds that edge instead.

### 3.1 Shell top bar (`TimelinesShell.tsx`)

Reuses the `.topnav`, `.topnav__brand`, `.topnav__nav`, `.topnav__link`,
`.topnav__tools`, `.topnav__theme` classes and markup shape of `AppShell.tsx`, so it is
pixel-identical to the cockpit bar: a 56px opaque pill, sticky at `top: 12px`, `--sh-2`.
It carries navigation only. No save state, no board controls.

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ Unified Foundry   Boards   People                    Cockpit   System ⌄   Sign out │
└───────────────────────────────────────────────────────────────────────────────┘
  wordmark (house)  one <nav aria-label="Timelines">     tools cluster
```

- Links: "Boards" → `/timelines` (current on home, board and activity pages,
  `aria-current="page"` only on `/timelines` itself, `aria-current="location"` on
  board pages); "People" → `/timelines/people`, rendered only for write access.
- Tools: "Cockpit" (plain link to `/`, rendered only when the cockpit role ≥ viewer),
  the house theme select, "Sign out" (`/auth/logout`, clears the local mirror first).
- One navigation landmark only; a breadcrumb would add a second and is not used.

### 3.2 Home: `/timelines` (List | Portfolio)

```
1440 · content 1376
54 items are overdue across 9 boards                                   h1 28/300, 40
16 boards · 467 items · 31 due in the next 14 days                     14 muted, 20
                                                                          16
│ List │ Portfolio │  ⌕ Find a board     ☐ Show archived (2)   [+ New project plan]  ⋯   40
                                                                          12
┌───────────────────────────────────────────────────────────────────────────────┐ r12 keyline
│ ⠿  Board ↓           Key contacts  Dates                  % done        Overdue  Due in 14 d  Items  Quotations          ⋯ │ 40
├───────────────────────────────────────────────────────────────────────────────┤
│ ⠿  Harbour Intake    (PA)(PB)(PC)  12 Jan – 30 Apr 2027   ▮▮▮▮▯▯ 46%    ⚑ 13         4     42  [Harbour Intake T1 · WO06]  ⋯ │ 44
│ ⠿  Claims Portal     Not set       03 Feb – 18 Jun 2027   ▮▯▯▯▯▯ 12%       0         2     31  —                   ⋯ │
└───────────────────────────────────────────────────────────────────────────────┘
```

- Built on `DataGrid` (flat rows, sticky header, sticky Board column).
- Columns (min width, align): grip 32 (writers only) · Board 240+, left, link, 14/500 ·
  Key contacts 160: one 20px avatar per filled UF Key Contact role in role order
  (Functional, Backend, Frontend), each titled "{Role}: {name}", muted "Not set" when none;
  sorts by the first filled contact's name (RQ-0018) · Dates 184 · % done 136: house `.meter` 64×6 + figure ·
  Overdue 96 right: flag icon + count in `--tl-late` when > 0, "0" in muted ·
  Due in 14 d 104 right · Items 72 right (leaf count) · Effort MD 88 right (sum of
  leaf effort over every status, the commercial strip's Planned MD rule; "—" when no
  leaf is estimated; tooltip "{N} items have no estimate") · Quotations 240 (cockpit readers
  only; the column is absent from the DOM otherwise): outline chips "{name} · {WO}",
  two visible then "+N" · row menu 40.
- Default order is the shared board order. Header sort buttons override it for the
  viewer only and disable the grip with the reason in its tooltip.
- Reorder: grip drag (drag-and-drop.md: dedicated handle, pointer capture, drop line,
  Esc cancels) with twins "Move up" / "Move down" in the row menu.
- Archived rows (toggle on): muted ink, an "Archived" quiet chip after the name, row
  menu offers "Restore board".
- Row menu (writers): Open, Rename, Duplicate…, Move up, Move down, Archive board,
  Delete board…. Readers: Open, Export CSV.
- Home "⋯" (right of New project plan): Deleted boards (writers), Workspace settings (admin).

**Portfolio** replaces the table with a read-only Gantt (§4) of every board:

```
│ List │ Portfolio │  Boards ⌄  Owner ⌄  Co-owner ⌄  Status ⌄   [Hierarchy|Tabular]  ☑ Dependencies  [1][2][3]   − Month ⌄ +  Today  Fit
┌ gutter 280 ──────────────┬┬ timeline ───────────────────────────────────────────────┐
│ Name                     ││ 2027                                                    │ 56
│ ▸ Harbour Intake  42     ││   ┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓   (ink bracket)        │ 36
│ ▾ Claims Portal   31     ││        ┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓               │ 36
│    ▾ ■ Discovery         ││        ┏━━━━━━━┓  (group colour)                         │ 36
│        #1 Stakeholder map││        ██████                                            │ 32
```

- Gutter: name only, chevrons, leaf count after board names. No checkboxes, no grips,
  no handles, no row menu beyond "Open board". Board rows and group rows with items
  carry a chevron ("{name}, expand/collapse board|group", `aria-expanded`); a group
  with no items keeps the chevron's space so labels line up.
- Levels 1 2 3: the board's own "Show levels" group (§3.3, `ui/LevelButtons.tsx`),
  for readers and writers. 1 = boards only, 2 = + groups, 3 = + items (sub-items are
  never listed). A press applies to every live board whatever the filters, and
  rewrites the per-user `portfolioCollapsed` pref (board and group ids, localStorage,
  no server call). A chevron afterwards toggles its own row and the pressed button
  clears, as on the board (RQ-0009).
- Columns (RQ-0020): a "Columns" button at the end of the toolbar opens the board's Columns
  menu (§5.2) over six columns: Owner, Co-owner, Status, Start, End, % done. A shown column
  is a header cell and a value on every line between the name cell and the timeline; the
  band is sticky-left and the timeline offset grows by its width. Board lines print the
  rolled-up value, and in Owner the board's UF Key Contacts (names joined, titled "Key
  contacts: {name} ({Role}), …"; the name cell shows them as avatars when Owner is off;
  RQ-0018); group and item lines their own. Owner and co-owner filters act on rows only. A shown Status or Owner replaces the badge or avatar in the name cell. What is off
  is the per-user `portfolioHiddenColumns` pref (localStorage, no server call; readers get
  it); the factory set hides all six, so the view is unchanged until opened. No Reset widths row.
  The band keeps the person's order (`portfolioColumnOrder`, same rules and menu as the board:
  a column switched on joins the right end; drag or Alt+↑/↓ reorders). An empty order with every
  column off is the untouched factory set; "Show default columns" writes exactly that.
- Hierarchy / Tabular (RQ-0019): a segmented switch ("Portfolio layout", tab pattern) after the
  filters sets the per-user `portfolioMode` pref (localStorage, no server call; readers get
  it); Hierarchy is the default and is everything above. Tabular is one flat 32px row per
  LEAF task of every live board (any level, so sub-items are listed here): Project, L1, L2, L3
  cells (ancestors placed by level, empty above the leaf's own level; a Project equal to the row
  above is muted) in the sticky-left block, then the band columns, then the bar on the same
  axis. The Boards, Owner, Co-owner and Status filters are shared with Hierarchy and a row shows
  when it matches all of them; an unfiltered board with no rows keeps one Project-only row.
  Levels are disabled (nothing folds) and `portfolioCollapsed` is untouched. Project, Owner,
  Start, End and Status headers sort (`aria-sort`): ascending, descending, then the default
  board order; empty values last; session only, never stored. The band follows the Columns
  choice, except that the untouched factory set (all off, never arranged) shows Owner, Status,
  Start and End. The menu then shows those four as on, so the first click edits them, and
  switching the last one off leaves the band empty.
- Board rows use the group-row geometry (36px) with an ink bracket; groups and items
  keep their colours. Boards start collapsed per user (seeded from UF `planClosed`).
- Windowing without scroll listeners: each board block is one element with
  `content-visibility: auto; contain-intrinsic-size: auto <rows × 32>px`
  (defer-rendering-heavy-content.md). Each block owns its own arrow SVG (no
  cross-board links exist).

### 3.3 Board: `/timelines/[boardId]`

The board page is a fixed stage: the page does not scroll; the board scroller fills
the remaining height. Page grid: `height: calc(100dvh − var(--nav-dock) − var(--sp-3))`,
rows `auto auto auto 1fr`, body `min-height: 320px`.

```
1440 × 900 · content 1376
Harbour Intake ⌄                                          ● All changes saved    ⋯     40
Ends 30 Apr 2027 with 13 items late · 46% done   Functional (PA) Person A  Backend (PB) Person B  Frontend Not set   20
                                                                                      12
┌ strip (cockpit readers with ≥1 link), r12 keyline, 56 ──────────────────────────────┐
│ Forecast finish 12 Mar 2027 · 3 weeks late vs plan  120 MD   134 MD   61 MD   58 MD   6.5 MD/wk  [Harbour Intake T1 · WO06] [Burn-up] │
│                                                     Quoted   Planned  Earned  Burned  Burn rate                                       │
└─────────────────────────────────────────────────────────────────────────────────────┘
                                                                                       8
↶ ↷ │Split│Table│Gantt│ ⌕ Search this board   Filters ⌄  Levels 1 2 3  [+ New item] ┊ − Week ⌄ +  Today  ▦  ⤢  Baseline ⌄  View ⌄   40
                                                                                       8
┌ board scroller, r12 keyline ──────────────────────────────────────────────────────┐
│ ☐  ID   Name             Owner     Status    ┃ December 2026        │ January 2027  │ 24
│                                              ┃ 7    14   21 [Today]  28│ 4   11   18 │ 32
├──────────────────────────────────────────────╂─────────────────────────────────────┤
│ ⠿☐ ⌄ ■ Discovery · 6     PA        ◐ Auto    ┃  ┏━━━━━━━━━━━━━━━━━━━━━┓             │ 36
│ ⠿☐ #1 │ Stakeholder map  PA Person ● Completed┃  ████████  Stakeholder map           │ 32
│ ⠿☐ #2 │ Current state    PB Person ◐ In prog. ┃       ▐██▒▒▒▒▒▒▒▒▌──┐ Current state   │ 32
│ ⠿☐ #3 │ Sign-off ◆       PA Person ○ To start ┃                   └▶◆ ⚑ 18 Dec Sign-off│ 32
│        + Add item                            ┃                                     │ 32
│        12 Jan – 30 Apr · 46% · 120 MD ▮▮▯▯    ┃                                     │ 32
└──────────────────────────────────────────────┸─────────────────────────────────────┘
  table pane 640 (sticky left)                 splitter    gantt pane 728
```

**Header** (no eyebrow, no breadcrumb):

- Row 1, 40px: the back link, then h1 board name (28/300, house h1), then a 24×24 "Switch board" button
  (chevron) opening a menu of boards with leaf counts; right-aligned: SavePill (or a
  "View only" quiet chip for readers), then the board "⋯" menu (house `Menu`, align end).
- The back link (amended 2026-12-22, RQ-0001): "← Boards" to `/timelines`, or
  "← Portfolio" to `/timelines?view=portfolio` when the board was opened from
  Portfolio (`?from=portfolio`, kept through reload, `?view=`, filters, "Switch
  board" and Activity). Accessible name "Back to boards" / "Back to portfolio". A
  plain link, not a `<nav>`, so §3.1's one landmark holds, and not a breadcrumb: one
  step back, no trail. 14px `--c-text-muted`, a 32px target, never shrinks; the h1
  ellipsizes first, and below 600px the link drops its word and keeps the arrow. Readers see it too. The missing and failed
  states return to the same tab.
- Rename inline (writers): click the name or choose Rename. The h1 swaps for an input
  with identical metrics; Enter commits (IME-safe, ime-safe-enter-submit.md), Esc
  restores, blur commits. Trimmed; an empty name is refused; a duplicate gets " (2)".
- Row 2, 20px: the claim, 14px `--c-text-muted`, computed (same sentence logic as
  `timelineHead`): see §11.2. % follows after " · ". Then the UF Key Contacts (RQ-0018):
  Functional, Backend, Frontend, each a muted label, a 20px avatar and the name, or
  muted "Not set"; read-only (writers change them in Board settings). They wrap below
  the claim when the row is too narrow.
- A writer with cockpit access and no links sees a ghost button "Link a quotation" at
  the end of row 2 instead of a strip.

**Toolbar**, one 40px row, controls 32px tall, `gap: var(--sp-2)` inside a group and
`var(--sp-5)` between groups; `container-type: inline-size; container-name: tl-tools`.

- Left group (always): Undo, Redo (icon buttons, disabled per `canUndo`/`canRedo`) ·
  view switch, house `SegSwitch` (tablist; Split, Table, Gantt; `?view=` with
  `router.replace(…, {scroll:false})`) · `SearchField` 240px, placeholder
  "Search this board", hint chip "/" inside the field · "Filters" (menu button opening
  a popover with Owner, Co-owner and Status pickers) · "Clear filters (N)" ghost,
  only when any filter, search or column filter is active · Levels: three 32×32
  buttons "1" "2" "3" in a `role="group"` labelled "Show levels", `aria-pressed` on the
  depth currently shown when uniform · "New item" primary (writers only; the one filled
  pill on the screen; adds an item at the end of the focused row's group, or the last
  group).
- Right group, separated by a 1px `--c-border` seam. In the Table view it holds only the
  "Colour by" select and "Legend" (inline from 1100px, in a "View" menu below). In Split
  and Gantt:
  Zoom out, scale select (house `Select`, sm: Day, Week, Month, Quarter, Year), Zoom in ·
  "Today" (secondary sm) · Go to date (icon button, calendar; opens a DateInput popover
  with "Go") · Fit (icon button) · Baseline select ("No baseline", saved names, a
  separator, "Save baseline…", "Delete baseline…"), which a chip "Ghosts: version of {when}"
  with a clear button replaces while the time machine previews a version (§3.7) · and either the inline "Colour by"
  select (Colour by status, Colour by group, No colour), toggles "Critical path" and "Dependencies"
  (house `Toggle`) plus a "Legend" ghost button when `@container tl-tools (min-width:
1500px)`, or a "View" menu button holding the three Colour by choices, the same two
  toggles as `MenuToggleItem`s, "Legend" and "Keyboard shortcuts" below that width.
  Colour by is the person's own view (ViewPrefs, per board), so readers get it too.
- Below `@container tl-tools (max-width: 1100px)` the search field collapses to an icon
  button that expands it in place, and "New item" drops its label to "+" with an
  accessible name.
- Presence (RQ-0022), at the end of the right group after a 1px seam (so it wraps with that group), only when someone else is on the
  plan: one 24px pill per other person with their initials (first and last word of
  the activity log's name), 12px/600 `--c-text-muted` on `--c-surface-2`, 1px
  `--c-border-strong`; name in `title`. At most four, then a "+n" pill whose `title`
  names the rest. No per-person colour: status owns colour on a board. A screen reader
  hears one sentence, "Also on this plan: Ann Lee, Bob Ray"; the pills are
  `aria-hidden`. They appear within 15 s of the other person opening the plan and go
  within 45 s of them leaving (30 s presence window plus a hold).

**Body**: one 2D scroller (`overflow: auto; overscroll-behavior: contain;
scroll-axis-lock: none`, 2d-panning.md), `--r-card`, `--keyline`, `--c-surface` ground.
Inside it, two real blocks side by side in a **flex row** (`display: flex;
inline-size: max-content; min-inline-size: 100%`): the table pane (the treegrid), the
1px splitter and the Gantt pane (the bar group). Not a grid: a sticky grid item is
held inside its own grid area, so a grid column exactly the table's width left the
pane no room to stick and the whole pane slid left under the board's sideways scroll
while its sticky ID and Name cells stayed put (RQ-0011; the table rows are flex for
the same reason, table.css). Both panes render the same row list in the same order at
the same fixed heights (32/36), so rows align by construction and vertical scroll is
shared because there is only one scroller. The roles stay on real boxes: no
`display: contents` on an element with a role, which some engines still drop from the
accessibility tree. The table pane is the sticky opaque gutter
(`position: sticky; left: 0`, house `.pt-g` rule, `z-index` above bars), pinned at the
scroller's left edge.

**One horizontal bar per side** (RQ-0011). In Split and Gantt on a fine pointer
(`(hover: hover), (pointer: fine)`) the scroller is `overflow-x: hidden`: still a
scroll container, so `scrollLeft`, sticky and the native vertical bar all work, but
its native horizontal bar, which ran under the table too, is gone. The table keeps its
own proxy bar under its scrolling columns (`.tl-hscroll`, `--tl-tx`), and the Gantt
gets one from the splitter to the board's right edge (`.tl-gantt__hscroll`,
`GanttHScroll.tsx`), whose range equals the scroller's so it maps 1:1 to
`scrollLeft`. Sideways wheels and Shift+wheel over the Gantt are moved by its wheel
handler, because `overflow-x: hidden` blocks the browser's own. Coarse pointers keep
`overflow-x: auto` and the native bar, and get no Gantt proxy: touch pans natively.
Table view and print are unchanged.

**One scroll listener, on purpose.** The board had none (plan §7.5). The Gantt proxy
needs one on the scroller to follow every way the Gantt moves (pan and its glide,
Today, Go to date, zoom, focus): passive, rAF-throttled, no React state, one
`scrollLeft` write only when the two differ, and its own echoes dropped. Nothing else
may listen to scroll; the view memory still reads `scrollLeft` on `scrollend`. Both
headers are `position: sticky; top: 0` and resolve against the one scroller. Each Gantt
row is one element spanning the time area with its bars absolutely positioned inside.
Fixed row heights mean names do not wrap: a long name truncates with an ellipsis and
keeps its full text in `title`, the bar's label and the drawer. Row hover is one piece
of view state (`data-hover` on both panes' rows), set from `pointerenter` on either.

- Split (default): table pane 400px below 1280, 576px at 1280–1439, 640px at 1440–2559, 720px from 2560. Split mode uses compact column widths (Name 232, Owner 108, Status 144, End 88; Name may shrink to 160) so 1440 shows ID, Name, Owner, Status and End, and 1280 shows ID, Name, Owner and Status.
  The table pane shows the user's visible columns in order while they fit at their
  minimum widths (Name flexes, min 160 here); leftover width grows the fixed columns to
  their defaults, then Name; the columns that do not fit are not rendered, and the header's right end shows a "+N columns" ghost button that opens the
  Columns menu with "Switch to Table view to see every column" as its footer.
- Table: the scroller is a normal 2D table; gutter, ID and Name are frozen.
- Gantt: the gutter is the Name column alone (min 200, default 280) and the splitter
  stays.
- Splitter between the panes: see §6.9.

**Selection bar** (when ≥1 row is selected): a `popover="manual"` element in the top
layer, centred at the bottom of the viewport, 24px up, 48px tall, `--r-pill`, keyline,
`--sh-2`. Toasts stack 64px higher while it is open.

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│ 3 selected │ Copy  Cut  Duplicate  Delete │ Owner ⌄  Co-owner ⌄  Status ⌄  Tags ⌄  Shift dates ⌄ │ ✕ │
└─────────────────────────────────────────────────────────────────────────────────┘
```

Readers see "3 selected │ Copy │ ✕". Each bulk action is one undo step. "Shift dates"
opens a popover: "Shift 3 rows by" + stepper (1–365) + "working days" + a two-option
radio group "Later" / "Earlier" + primary "Shift dates".

**Item drawer** and **toasts**: §6.1 and §6.12.

### 3.4 People: `/timelines/people` (writers)

```
23 people across 5 areas                                              h1, 40
│ ⌕ Find a person │                              [Add area]  [+ Add person]          40
┌──────────────────────────────────────────────────────────────────────────────────┐
│ Name               Full name          Role          Kind      Colour  Active  Used in          ⋯ │ 40
├ Delivery · 6 people                                              Rename  Delete area ┤ 36 area row
│ (PA) Person A      Person Alpha       Lead          Member    ■       ●━━    14 rows · 3 boards ⋯ │ 40
│ (PV) Vendor One    —                  Developer     Vendor    ■       ━━○    0 rows           ⋯ │
├ No area · 2 people ─────────────────────────────────────────────────────────────┤
```

- `DataGrid` with area group rows (36px, 14/600 name, count muted, inline "Rename" and
  "Delete area…" ghost buttons; "No area" last and has neither).
- Name, Full name and Role edit inline (text, commit on Enter or blur); Area is a
  `Select` in an expanded row editor reached from the row menu; Kind is a `Select`
  (Member, Vendor); Colour opens an 8-swatch popover (radio group of 32×32 swatches
  labelled "Blue", "Brown"…); Active is the house `Toggle`.
- Inactive people: muted ink, "Inactive" quiet chip; they stay assigned where they are.
- Delete runs through the reassign dialog (§11.7). Deleting an area keeps its people.

### 3.5 Activity: `/timelines/[boardId]/activity`

```
48 changes in the last 7 days                                          h1, 40
← Harbour Intake                                                       link, 20
│Today│7 days│30 days│90 days│   All rows ⌄                                         40
Thursday 17 December                                                   h2 16/600
14:02  (PA) Person A changed End on #12 Current state from 12/12/26 to 19/12/26
13:40  (PB) Person B shifted 14 rows by 3 working days
09:15  Former user deleted #31 Old spike
                                           [Show older changes]
```

- Entries are a `<ol>` per day, 40px rows: time (12 muted, tabular) · avatar · sentence
  (14). From values in `<del>` (muted, line-through), to values in `<ins>` (no
  underline, 500 weight). Row names link to the board with the row focused.
- Range is a group of `aria-pressed` buttons, not `SegSwitch` (a tablist): one list
  redraws and there are no panels (DESIGN "The view switch"). Row filter is the
  "#num name" combobox. Both live in the URL.
- "Show older changes" loads the next page; while loading it shows the house
  `.is-loading` button state.

### 3.6 Commercial strip and panel (cockpit readers only)

Rendered only when `access.cockpit` is true; otherwise no element, no chip, no request.

```
┌─────────────────────────────────────────────────────────────────────────────────────┐
│ Forecast finish 12 Mar 2027 · 3 weeks late vs plan │ 120 MD   134 MD    61 MD    58 MD    6.5 MD/wk │ chips │ [Burn-up] │
│  16/600; "3 weeks late" in --c-deficit             │ Quoted   Planned   Earned   Burned   Burn rate │       │           │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

- One headline (16/600 `--c-text`; the slip phrase alone takes `--c-deficit` when late,
  `--c-surplus` when early). Variants in §11.9.
- Five supporting figures, each two lines: figure 14/600 tabular, label 12 muted under
  it. The label names the quantity; its source is the figure's `title` and accessible
  description ("Quoted: from 2 linked quotations"). Unpriced or unknown is "—" with the
  accessible text "not priced yet" or "no rate yet". The three MD quantities and Earned
  are never merged or left unlabelled.
- Chips: outline chips "{quotation} · {WO this quarter}" (house `.chip`, not filled);
  pipeline quarter = dashed outline and the word "Pipeline"; stale link = dashed muted
  chip "Quotation removed" or "{name} · Archived". Two visible, then "+N".
- "Burn-up" (secondary sm) opens the commercial panel.
- At < 1280 the five figures leave the strip (headline, chips and button remain) and
  live only in the panel.

**Commercial panel**: the Drawer (§6.1), 640px (720 from 1920), `closedby="any"`.

```
┌ 640 ─────────────────────────────────────────────┐
│ Forecast finish 12 Mar 2027 · 3 weeks late vs plan   ✕ │ h1 20/600
│ ┌ burn-up 592 × 280 ───────────────────────────┐ │
│ │ Quoted 120 MD ─────────────────────────────── │ │
│ │ Backlog 104 MD ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ │ │
│ │          ┌──┘ actual (solid, stepped)         │ │
│ │   ┌──┘·····  planned (dotted)     │Plan end   ┊Forecast finish │
│ └──────────────────────────Today─────────────────┘ │
│ Figures (2 columns of label · value rows)          │
│ Linked quotations (table)                          │
│ Also in this delivery group (list)                 │
└────────────────────────────────────────────────────┘
```

- Burn-up: copied from `src/features/plans/BurnUpChart.tsx` into
  `Commercial/TlBurnUpChart.tsx` (D23), same encoding: actual solid heavy stepped with
  a filled end dot, planned muted dotted, Backlog and Quoted as labelled hairline rules,
  Today and Plan end as vertical rules labelled in the top margin. Added: a "Forecast
  finish {date}" vertical rule, dashed, in `--c-text`. No forecast line (house decision
  in DESIGN.md "The burn-up"). Text alternative sentence plus a visually hidden table of
  the weekly points.
- Figures: Quoted MD, Quoted € (labelled "information only"), Planned MD (with
  "{N} items have no estimate" when > 0), Earned MD, Burned MD, In flight MD, Backlog MD,
  Remaining MD, Burn rate and its source, Plan end, Forecast finish, Board planned MD,
  Left, Over.
- Linked quotations table: Name · WO by quarter ("Q1 26 WO06 · Q2 26 Pipeline") · Quoted
  MD · state chip (Archived, Descoped, Quotation removed) · "Unlink" (writers).
  Below it the "Link a quotation" combobox (writers): searches name and WO; a quotation
  linked elsewhere shows "Also on {board}" in ink rather than a disabled option.
- "Also in this delivery group": other boards (links) and other tranches (text), with
  the sentence in §11.9.

- **Time machine toggle**, last in the toolbar in every view: a ghost small button with the
  history icon and the label "Time machine", `aria-pressed`, indigo ink and `--c-accent-weak`
  while pressed. The board menu's "Time machine" item toggles the same panel (§3.7).

### 3.7 Time machine panel (`time-machine/`)

Docked, non-modal, beside the board: `/timelines/[boardId]?panel=time-machine` (kept through
`?view=` and `?from=`; the old `/time-machine` address redirects here). The board body
(`.tl-board__body`) is a grid of the scroller (`1fr`) and the panel, gap `--sp-3`. The panel is an
`<aside aria-label="Time machine">`: `--c-surface`, `--keyline`, `--r-card`, **no shadow**.

- **Widths.** 360 collapsed. 720 expanded: the list keeps 360 and the detail pane opens beside
  it. Expand is offered only when `bodyWidth − 720 − 12 ≥ 960`, measured on the body; narrow the
  window while expanded and the panel renders collapsed, widen it and it expands again. The
  preference is `UserPrefs.timeMachineExpanded`.
- **The table pane yields.** While open the split rules read the board's own width
  (`splitBasis`), and the table pane is the stored width capped at the default for that width
  (`panelSplit`): about 400 at a 1440 viewport. The stored width is never rewritten.
- **Header 56.** h2 "Time machine" 16/600, "The board before each editing session, last 30
  days" 12 `--c-text-faint`, Expand or Collapse, Close.
- **The list is a graph.** Rows 40, day headings 32, restore events 32, graph gutter 56; lane 0
  at x=20, lanes 16 apart, at most three. A restore makes the sessions it threw away a dashed
  side branch that forks from the restored version (8 px arc, never a diagonal) and ends in a
  12 px cap; a restore whose target aged out forks below the list. Baselines are tags on the
  session they were saved during. The SVG is `aria-hidden`; the rows say it all in text
  ("…, dropped by Person A's restore"). Picked version: `--c-accent` node with a focus-ring halo
  and a `--tl-row-selected` row. Indigo marks nothing else in the panel.
- **Keys.** Up and Down move the pick between versions (day and event rows are skipped; the
  pick follows focus), Home and End jump, Esc clears it.
- **Ghosts.** A pick draws that version's row dates as the Gantt's baseline ghost bars (same
  bar, same variance tick), ahead of any picked baseline, which is untouched and returns when
  the pick clears. The tooltip reads "Version of {when}: ends N working days earlier|later".
  Ghosts morph between picks with `transform` only (`--dur-4`, `--ease-out`); under reduced
  motion they swap in place. Table view has no Gantt: the footer says so.
- **Footer (collapsed) and detail pane (expanded).** Title, date, row count, a one-line summary
  ("Restoring this version changes 6 rows and removes 4."), **Restore this version…** (secondary: the board
  already has its one filled pill) and "Show what changes". A viewer previews but is told
  restoring needs edit access. An archived board says to restore it first. A pick that left the
  list says "That version is older than 30 days now."
- **Restore** is unchanged: the danger confirm, a toast and a panel result with Undo restore,
  refusals listed; the pick clears afterwards. The list reloads when the board revision moves,
  at most every 5 s, and keeps its rows on screen while it does.

---

## 4. Gantt specification

### 4.1 Axis and scales

- Pixels per day = scale base × zoom. Bases: day 28, week 10, month 4.2, quarter 1.6,
  year 1.1. Zoom 0.4–8, ×1.4 or ÷1.4 per step (Ctrl+wheel, the − / + buttons, `-` and
  `=` while the Gantt has focus). Changing scale resets zoom to 1. Zoom keeps the date
  under the pointer (wheel) or the centre (buttons) fixed.
- The axis spans every row of the board (never just visible rows), padded by 14 days
  each side, and always contains today: collapsing or filtering never moves a bar
  (DESIGN.md "The Gantt").
- Fit: picks the scale and zoom that fit the board span into the pane width, within UF
  clamps (day 14–64, month 1.5–32, year 0.3–12 px/day, week and quarter interpolated).
- On open: scrolled so today sits at 30% of the pane width when today is inside the span;
  otherwise at the span start. Scroll position is restored per view and zoom
  (`ViewPrefs`), read from `scrollLeft` when the view changes, never from a scroll event.
- Bar x = `(day(start) − day(axisStart)) × ppd`; width = `(day(end) + 1 − day(start)) ×
ppd`, calendar days, inclusive. Minimum drawn width 6px. A single-date task draws one
  day wide.

### 4.2 Two-row header per scale (56px: 24 + 32)

| Scale   | Upper row (24)                                            | Lower row (32)                                                                          |
| ------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Day     | Month, "December 2026" → "Dec 2026" → "Dec" by band width | Day number (12/500) over weekday letter (11, faint); non-working days on `--tl-weekend` |
| Week    | Month                                                     | Monday's day number, "14"; accessible text "Week of 14 December"                        |
| Month   | Year                                                      | Month, "December" when ≥ 96px, else "Dec", else "D"                                     |
| Quarter | Year                                                      | "Q4"                                                                                    |
| Year    | Year                                                      | Month initial                                                                           |

- Upper-row labels are `position: sticky; left: var(--tl-split)` within their band, so the
  month name stays visible while its band scrolls. Year and month labels are buttons:
  click zooms in (year → month scale on that year, month → day scale on that month),
  `aria-label="Zoom to December 2026"`, cursor `zoom-in`.
- Header background is `--c-surface`, opaque, bottom rule `--keyline`. The table
  header is the same 56px so both panes' first rows align; its labels sit on the
  bottom row (12/600 muted, sentence case).

### 4.3 Calendar marks

- Month gridlines 1px `--tl-grid` full body height; year boundaries 1px
  `--tl-grid-strong`; week lines 1px `--tl-grid-week` on the day scale only.
- Non-working days (board mask) on day and week scales: one background element per body
  with a repeating gradient sized `7 × ppd`, offset by the axis start weekday, in
  `--tl-weekend`. Hovered and selected rows paint their opaque band over it for that row
  only, by design.
- Today: 1px solid `--tl-today` from the header's bottom edge to the body's end, under
  bars and above gridlines. In the header's lower row a pill: "Today" 11/600
  `--tl-today` on `--c-surface`, 1px `--c-border-strong`, `--r-sm`, 18px tall,
  centred on the line; near the right edge it hangs left of the line (house `.pt-mark--flip`).
- Go to date: smooth `scrollTo` (instant under reduced motion) placing the date at 30%,
  plus a temporary 1px dashed `--c-text` line with a pill showing the date; it fades
  (`opacity`, 250ms) after 3s. Never a second permanent line.

### 4.4 Rows and bars

Item and subitem rows 32px; group rows 36px. Bars 20px tall, vertically centred
(`top: 6px` in a 32px row). With a baseline shown, the bar moves to `top: 4px` and the
ghost takes `top: 26px` (`top: 30px` under a group bracket). Radius `--r-sm` (6),
clamped to half the height and width.

| State                                    | Drawing (`.tl-bar--*`)                                                                                                                                                                                                                               |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| To start                                 | `background: var(--c-surface)`; `border: 1px solid var(--tl-bar)`; no fill                                                                                                                                                                           |
| In progress                              | `background: var(--tl-bar-track)`; border as above; inner fill `.tl-bar__fill` width `max(3px, pct%)` in `var(--tl-bar)`, left edge follows the radius, right edge square                                                                            |
| Completed                                | `background: var(--tl-bar)`; border as above                                                                                                                                                                                                         |
| On hold                                  | fill to % solid as In progress; the remainder `background: var(--c-hatch)` with the re-pointed ink and gap (§2.3); border as above                                                                                                                   |
| Late (any status but Completed)          | bar unchanged, no ring. After the end: 4px gap, flag icon 12px in `--tl-late`, the end date 12/600 in `--tl-late`, then the name                                                                                                                     |
| Milestone (leaf)                         | 14px diamond (10px square rotated 45°) centred on the end date's day (start if no end). Completed: solid `--tl-bar`; On hold: hatch; otherwise `--c-surface` with 1.5px `--tl-bar` border. Late flag and date as above                               |
| Container (group or item with sub-items) | summary bracket, not draggable, no handles in the DOM. Group: 6px bar at `top: 14px` in the 36px row, track tint plus solid fill to %, end caps 2×12px in `--tl-bar` hanging down from each end. Item container: 4px bar at `top: 12px`, caps 2×10px |
| Baseline ghost                           | 4px bar at the baseline dates in `--tl-baseline`, radius 2. Variance ≥ 1 working day: a 2×8px tick in `--c-text-muted` at the baseline end                                                                                                           |
| Critical path                            | `::after` at `inset: -3px`, `border: 3px double var(--tl-critical)`, radius `calc(6px + 3px)`; on milestones the same ring on the rotated square. Leaves only                                                                                        |
| Focus                                    | `.focus-ring` (2px `--c-accent`, offset 2px), offset 5px when the critical ring is present. Always visible on `:focus-visible`                                                                                                                       |
| Hovered                                  | resize grips and the link handle appear; the bar's arrows go active; the tooltip opens after 400ms                                                                                                                                                   |
| Selected row                             | the row band is `--tl-row-selected` across both panes                                                                                                                                                                                                |
| Dragging                                 | see §4.7                                                                                                                                                                                                                                             |
| Read-only                                | identical drawing; no handles, no `draggable`, cursor default                                                                                                                                                                                        |

`--tl-bar` is set on the row box by the person's Colour by mode: `data-group` (Group,
and slate for None) or `data-hue="status-…"` (Status, the default; RQ-0006). Every
drawing above reads it unchanged, so the hue never replaces the shape.

The name label sits 6px right of the bar end (after the late flag and date when late),
12px `--c-text-muted`, 500 weight on containers, single line, no truncation of the
visible part; it is `aria-hidden` (the bar's label says it). It never draws inside a
bar: no text sits on a group colour. No start or end date labels at rest (the UF
collisions); dates live in the tooltip, the table and the drawer.

### 4.5 Dependency arrows

One SVG per Gantt body (`aria-hidden="true"`, `pointer-events: none`), drawn under the
bars and above gridlines. Orthogonal paths, square corners, `--tl-link`, 2px for a strict
link and 1px for a flexible or record-only one; arrowheads
are filled triangles 6px long × 6px wide ending exactly at the target edge; every path
leaves and enters with an 8px horizontal stub. Anchors: bar vertical centre; F types
leave the predecessor's right edge, S types its left edge; *S types enter the
successor's left edge, *F types its right edge. Milestone anchors are the diamond's left
and right vertices; container anchors are the bracket ends.

| Type | Route (x1,y1 source anchor; x2,y2 target anchor)                                                                                                                  |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FS   | right 8 → if `x2 − 8 ≥ x1 + 8`: down/up to y2 at `x1 + 8`, right to x2. Else: down to the row boundary between the two rows, left to `x2 − 8`, to y2, right to x2 |
| SS   | left to `min(x1, x2) − 8`, to y2, right to x2                                                                                                                     |
| FF   | right to `max(x1, x2) + 8`, to y2, left to x2 (head points left)                                                                                                  |
| SF   | left 8 → to the row boundary, right to `x2 + 8`, to y2, left to x2                                                                                                |

- Weight: a link's EFFECTIVE strictness (its own, else the board's default; always
  flexible-looking on a Record only board) sets the stroke: strict 2px, flexible 1px.
  The Legend shows both samples (§6.10).
- Violated: `--tl-link-violated`, `stroke-dasharray: 4 3`, deficit head, at the link's weight; the bar
  tooltip says "1 dependency not met"; the drawer row says "Not met" with the reason.
- Hover or focus on a bar: its incoming and outgoing arrows switch to `--tl-link-active`
  at 2px and are re-ordered last in the SVG; other arrows do not dim.
- An endpoint hidden by collapse attaches to its nearest visible ancestor's bracket; an
  endpoint hidden by a filter means the arrow is not drawn.
- The Dependencies toggle hides the SVG (`display: none`). Violations still show in the
  table (Predecessors cell) and drawer.

### 4.6 Tooltip

Shared single tooltip element (§6.2) opened on bar hover (400ms delay) and on bar keyboard
focus (immediately); hoverable, persistent until leave or Esc (WCAG 1.4.13). Content in
§11.10. `aria-hidden="true"`: the bar's accessible name already contains every fact
(tooltip.md: hints the user can afford to miss). Hidden during any drag.

### 4.7 Mouse editing (writers, leaves only)

- Hit zones: each end has a resize zone 12px inside + 12px outside the bar edge (24px);
  for bars under 36px the inner part shrinks so a 12px move zone remains in the middle;
  under 12px wide, only move (resize via keyboard or the drawer). Visible grips appear on
  hover and focus: 2×10px rounded lines in `--c-text`, 3px in from each edge. Link
  handle: a 10px circle in `--c-surface` with 1.5px `--c-text` border, 6px right of the
  bar end, 24×24 hit; it hides on bars under 12px.
- Gesture (drag.md, harden.md): primary button only; `setPointerCapture`; 4px threshold
  before dragging; one pointer only; `pointercancel`, `lostpointercapture` and window
  `blur` end the drag with no write; Esc cancels and animates the bar back (150ms).
- While dragging: the bar itself follows (no clone), snapping to working days as the
  pointer crosses them (no tween between days); a dashed 1px `--tl-ghost` outline with
  `--tl-ghost-fill` marks where it started; a date chip rides 6px above the bar:
  "3 Mar – 7 Mar · 5 d" (11/600 `--c-text` on `--c-surface`, keyline, `--r-sm`).
  The pane auto-scrolls within 24px of its left or right edge. Polling pauses
  (`setDragging(true)`).
- Release: one `setDates` command; then the ripple (§1.3).
- Milestones move as one date; resize does not exist for them.
- Link drag: from the link handle to any other bar; candidate targets get a 2px
  `--tl-ghost` ring; invalid targets (self, ancestor, descendant, cycle) get none and the
  cursor reads `not-allowed`; release creates an FS link with lag 0 and the board's
  default strictness (flexible on a Record only board). Button twin: "Add a task this
  waits for" and "Add a task this blocks" in the drawer.

### 4.8 Keyboard editing

See §9.3 for the model. On a focused bar (writers, leaves): ← / → move one working day;
Shift+← / Shift+→ move the end one working day (resize; never before the start);
Enter opens the drawer. Each change commits immediately as its own undoable command and
is announced (§11.12).

### 4.9 Print (`@media print`)

Landscape, light palette forced (`:root { color-scheme: light }` inside the print
block, so every `light-dark()` resolves light), Fit applied to the page width, toolbar,
strip buttons, selection bar and handles hidden, legend printed inline in the print
header (below),
today line and arrows kept, the time header repeated per page
(`display: table-header-group` on the print header wrapper), `break-inside: avoid` on
group blocks. The page is `A4 landscape` (`@page tl-landscape`, gantt.css); no portrait
option.

**Print / Export PDF… (RQ-0013).** One board-menu item. It sets `document.title` to
"<board> - yyyy-mm-dd" (Chromium and Edge offer it as the PDF file name; the date is in
the workspace zone), calls `window.print()` and restores the title on `afterprint`. The
person chooses "Save as PDF" in the browser dialog. Ctrl+P prints the same page with the
screen title.

- **Print header** (`BoardPrintHeader`, words from `printModel.ts`): board name, "Exported
  <date time>" (the person's date format, 24-hour, workspace zone), View, Filters (one
  per line, column labels, or "No filters"), Columns (labels in screen order), Levels
  ("Level 1 shown", "Levels 1-2 shown", "All levels shown", "Custom collapse (n rows
  collapsed)", or, under a filter, "All matching rows shown (collapse is off while a
  filter is on)", because the row model ignores collapse then), Sort ("Board order" or
  "<column>, ascending/descending"). `display: none` on screen. It replaces the board
  header on paper (back link, rename, save pill and menus are screen chrome).
- **Not printed:** toolbar, selection bar, splitter, toasts, board header, commercial
  strip (money stays off a PDF that travels further than the cockpit audience), item
  drawer, table gutter (grip, checkbox), row-menu column, resize handles, filter
  buttons, proxy scrollbar, add rows (hidden, keeping their box in Split and Gantt so
  the Gantt's blank rows still align).
- **Table view** prints every visible column at the page width: nothing sticky, the
  header row repeated per page, rows never split, each column a fixed share of the
  page width (the same in every row, so header and rows line up) with its text
  wrapping inside. Many columns make narrow ones: hide columns (no scale-to-fit,
  browser floor).
- **Split view** prints ID and Name beside the Gantt (the header says so); the columns
  that travel under `--tl-tx` are not printed, so the cut never depends on the scroll
  position. Row heights stay the row model's, so both panes align.
- **Gantt view** prints as before, axis fitted to the page.
- **The Gantt legend** prints in the print header in Split and Gantt views, not as a
  caption above the Gantt pane: there it pushed the Gantt rows below the table rows.

---

## 5. Table specification

### 5.1 Structure

`role="treegrid"`, `aria-rowcount` (all rows), `aria-colcount`, label "{board} rows".
Rows `role="row"` with `aria-level` 1–3, `aria-posinset`, `aria-setsize`,
`aria-expanded` on containers, `aria-selected`. Cells `role="gridcell"`; headers
`role="columnheader"` with `aria-sort` on the one sorted column. Rows are keyed by row
id so React moves rather than recreates them on sort (sortable-table.md).

### 5.2 Columns

| Key            | Header              | Width default / min | Align | Content and editor                                                                                                                                                                |
| -------------- | ------------------- | ------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (gutter)       | select-all checkbox | 48 fixed, frozen    |       | grip 24×32 hit (16px glyph, writers) + checkbox 16px in a 24×24 hit                                                                                                               |
| `num`          | ID                  | 56 / 48, frozen     | left  | "#12", muted; read-only; Enter or click opens the drawer                                                                                                                          |
| `name`         | Name                | 280 / 160, frozen   | left  | indent 16px per level, guides, chevron 24×24, group swatch, text editor                                                                                                           |
| `owner`        | Owner               | 136 / 104           | left  | Avatar 24 + first name; PersonPicker                                                                                                                                              |
| `coOwner`      | Co-owner            | 136 / 104           | left  | same                                                                                                                                                                              |
| `status`       | Status              | 132 / 112           | left  | StatusBadge + late flag; StatusMenu                                                                                                                                               |
| `start`        | Start               | 96 / 88             | left  | date in the user's format; DateInput                                                                                                                                              |
| `end`          | End                 | 96 / 88             | left  | same; late rows in `--tl-late` 600                                                                                                                                                |
| `duration`     | Duration            | 80 / 64             | right | "5 d", read-only                                                                                                                                                                  |
| `daysLeft`     | Days left           | 88 / 72             | right | "12 d", "−3 d" in `--tl-late`; blank when done or undated                                                                                                                         |
| `pct`          | % done              | 80 / 72             | right | "40%"; stepper (leaves)                                                                                                                                                           |
| `effort`       | Effort MD           | 88 / 72             | right | "0.5", "3", blank = no estimate; select (levels 2–3)                                                                                                                              |
| `predecessors` | Dependencies        | 136 / 96            | left  | "#4 FS, #7 SS +2"; a strict link is marked (owned by the table; reads `effectiveStrictness`); a violated one in `--tl-late` with the flag; click opens the drawer on Dependencies |
| `successors`   | Successors          | 136 / 96            | left  | "#9 FS, #12 SS +1": the rows that wait for this one, same marks as Dependencies; read-only, click opens the drawer on Dependencies; hidden by default (RQ-0007)                   |
| `tags`         | Tags                | 160 / 96            | left  | quiet chips, then "+N"; tag editor                                                                                                                                                |
| `ado`          | ADO                 | 88 / 72             | right | "4521" link with external icon when a base URL is set; numeric editor                                                                                                             |
| `sprint`       | Sprint              | 104 / 88            | left  | "P05.W1W2" from the row's start (else end), read-only; title is the Iteration Path once a pattern is set                                                                          |
| `devops`       | DevOps              | 136 / 104           | left  | "Active · 3 MD", flag on mismatch; cockpit readers only, hidden by default                                                                                                        |
| (menu)         |                     | 32 fixed            |       | "⋯" 24×24, shown on row hover and focus-within, always in the DOM                                                                                                                 |

Default visible order: ID, Name, Owner, Status, Start, End, % done, Effort MD, Duration,
Days left, Co-owner, Predecessors, Tags, Sprint. Hidden: ADO, DevOps, Successors. After ID and
Name the order is the person's (`ViewPrefs.columnOrder`, `table/columnOrder.ts`): a column
switched on joins the right end and one switched off leaves the rest in place, so toggling
never moves another column. Widths drag from a
24px hit zone at each header's right edge (1px line on hover), double-click resets;
stored per user per board (D15). Column visibility via the "Columns" menu, a
multi-select checkbox list that applies live, opened from three places that share one
menu: the labelled "Columns" button in the toolbar (Table and Split; icon only below
1100 px), "Columns…" in the board "⋯" menu, and the header's corner icon. The first
two never scroll away; the corner icon travels with the split pane's columns. None of
them shows in Gantt-only. The menu has two groups: "Shown", top to bottom in the order the
columns read left to right, and "Hidden", in catalogue order; a click moves a column between
them and focus stays on it. A Shown row reorders by dragging its grip (the rows move live; the
move lands on release) or with Alt+↑/↓ on the focused row, announced as "{column}, position
{n} of {total}"; the grip is pointer-only and aria-hidden, the item carries
`aria-keyshortcuts`. The Columns menu is taller than other menus (680 px cap, 32 px rows) so
the list usually fits, and a drag held near its edge scrolls it. Below the groups, "Show
default columns" restores the default set in catalogue order (disabled while the same columns
show in the same order) and "Reset column widths" drops stored widths.
Readers may choose columns too: it is a personal view and sends nothing.

The choice and the order are stored with the board's prefs and also as the person's last set
(`UserPrefs.lastColumns`, with its `order`), which is where a board with no stored prefs starts. A column
added in a release starts hidden for anyone with a stored choice: `columnsVersion` and
`COLUMNS_ADDED` in `viewPrefs.ts`; switched on, it joins the right end like any other.
`columnText` (`Table/columns.ts`) is the plain text of any column, the base the PDF export uses
for the visible set and the person's order (widths stay screen-only).

**Sprint (RQ-0005).** Derived, never stored, so a date change by cell, drawer or Gantt
drag moves it at once. A row's sprint is the one its START falls in (else its end), so a
row that spans periods, quarters or the year end gets the first sprint it touches; a
container reads its derived start. The fiscal calendar is `src/features/timelines/engine/sprint.ts`:
the ISO week-year, 13 periods of 4 ISO weeks (P13 takes week 53), sprints W1W2, W3W4, W5.
When an admin sets the Azure DevOps iteration path pattern (Planning settings > Workspace
settings; tokens `{yyyy}`, `{pp}`, `{sprint}`), the cell's title and the drawer's
"Iteration path" show the filled path, e.g. `Programme\2027\P01\P01.W1W2`. The board CSV
ends with `Sprint` and `Iteration Path` (blank with no pattern); it is still not an
Azure DevOps import file. Sprint was hidden by default before RQ-0005: a saved layout
keeps it hidden until it is turned on from the Columns menu.

### 5.3 Header cells

56px, label on the bottom row, 12/600 `--c-text-muted`, sentence case. Each sortable
header holds a `<button>` with the column name (sortable-table.md: never the `<th>`
itself, never "Sort ascending" as the label); the sort arrow icon shows only on the
sorted column. Three-state cycle: ascending, descending, off. A 24×24 filter button
(funnel) appears on hover and focus, and stays visible, filled, while that column is
filtered. Sticky top; the gutter, ID and Name headers are also sticky left (corner,
`z-index` above both).

### 5.4 Rows and cells

- Font: Name 14px (items 400, containers 500, groups 600); every other cell 12px.
  Values `--c-text`; derived container values `--c-text-muted`. Never `--c-text-faint`
  inside a row: it fails on the selected ground (4.20 / 3.62).
- Row rule 1px `--tl-grid` at the bottom. Group rows: 36px, a 1px `--c-border-strong`
  top rule separating groups, `--c-surface` ground. No coloured left border on group
  rows or anywhere else (craft floor): the group colour appears as a 12×12 swatch
  (radius 2px: a swatch is a mark, not a container) before the name, and on the bracket
  and every bar when the person colours by group. Colouring by status (RQ-0006) adds no
  border or fill to a row either: only the status icon and the Gantt marks take a hue.
- Group header cell content: grip · checkbox · chevron · swatch · name · " · {N}" count
  (muted) · then, in the Status column, the group's StatusBadge ("Auto · In progress"
  when automatic).
- Indent guides: 1px `--tl-guide` vertical lines at each ancestor's chevron centre,
  full row height.
- Chevron: 24×24 button, `aria-expanded`, rotates 0° → 90° (150ms). Collapsed state is
  per user. Collapse is ignored while any filter is active.

| Row state                          | Treatment                                                                                                                                        |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Default                            | `--c-surface`                                                                                                                                    |
| Hover                              | `--tl-row-hover` across both panes; grip and "⋯" appear                                                                                          |
| Selected                           | `--tl-row-selected`; checkbox checked; `aria-selected="true"`                                                                                    |
| Focused cell                       | `.focus-ring-inset` on the cell                                                                                                                  |
| Editing                            | the cell becomes a field: `--c-surface`, 1px `--c-accent` border, `.focus-ring-field` halo                                                       |
| Hover over an editable cell        | 1px `--c-border-strong` inset border, cursor text or pointer                                                                                     |
| Read-only cell (derived or reader) | no hover border, cursor default; derived cells carry `title="Calculated from sub-items"`                                                         |
| Conflict                           | the replaced cell shows `--tl-conflict` for 4s (opaque `::before`, held 3.75s then `opacity` 250ms)                                              |
| Invalid entry                      | 1px `--c-deficit` border, the message in a popover under the cell referenced by `aria-describedby` and announced; the typed text stays until Esc |
| Dragged row                        | lifted: `scale(1.01)`, `--sh-2`, `pointer-events: none`; its slot stays empty                                                                    |

**Someone else on this task** (RQ-0022): a row another person has selected shows a 20px
pill with their initials at the end of its name cell, styled as the toolbar's presence
pills (a second person adds "+": "BR+"), `role="img"`, named "Bob Ray is on this task"
(or "Bob Ray and Cat Doe are on this task"), the same text in `title`. Hidden while the
cell is being edited. It is information, not a lock: both people can still edit.

### 5.5 Cell editors

All editors open on Enter, F2, double-click or typing a printable character (which
replaces the value), commit on Enter (IME-safe), Tab or blur, cancel on Esc, and never
move focus out of the grid on commit.

1. **Text (name)**: input in place, value selected; empty refused; max 255.
2. **Date**: text input in the user's format with a 24×24 calendar button at the cell's
   right. Accepts the six formats of plan §4.6. Calendar popover: §6.3. A single click
   opens the editor with the calendar open; Enter/F2/typing open the text field.
3. **Status**: menu button showing the StatusBadge. Popover menu of `menuitemradio`
   rows, 36px: a 24×10 bar swatch drawn with the real `.tl-bar--*` classes, the status
   icon, the word. Containers get "Auto · {status}" first, a separator, then the four.
   Arrow keys, Home/End, first-letter typeahead, Enter/Space choose, Esc closes
   (menu.md).
4. **% done**: `inputmode="numeric"` field with − and + buttons (24×24) inside the cell
   while editing. ↑/↓ ±5, PageUp/PageDown ±25, Home 0, End 100; typed values round to
   the nearest 5 and clamp to 0–100. Leaves only.
5. **Effort MD**: house `Select` (sm) with "No estimate", 0, 0.5, 1 … 30. Levels 2–3,
   leaves only. Containers show the sum or blank.
6. **Person**: PersonPicker (§6.5).
7. **Tags**: chips plus an input; `;` or Enter adds, Backspace on an empty input removes
   the last, suggestions from the board's tags; 50 per row.
8. **ADO**: numeric input; uniqueness checked on commit.
9. **Predecessors**: no inline editor; Enter opens the drawer on Dependencies.

### 5.6 Add rows and the group footer

- After each group's last row: an add row, 32px: a "+" icon and an input with
  placeholder "Add item" and accessible name "New item in {group}". Enter adds and keeps
  focus in the add row (UF). Writers only.
- Footer roll-up row, 32px, muted 12px, over the visible (filtered) leaves: under
  Start/End the span "12 Jan – 30 Apr", under % done the average, under Effort MD the
  sum, under Status a 100%×6px distribution bar whose segments use the status shapes in
  neutral ink (outline, tint, solid, hatch) with the counts as visually hidden text. In
  Split view, where those columns are not shown, the same facts sit in the Name cell as
  "12 Jan – 30 Apr · 46% · 120 MD" with the bar in the Status cell.
- Board end: an "Add group" ghost button row (writers).

### 5.7 Filters, search, sort

- Toolbar "Filters" popover: Owner and Co-owner multi PersonPickers (area rows tick all
  their people, tri-state), Status checkboxes including "Late".
- ColumnFilterMenu per column (§6.6). Filter state lives in the URL and in ViewPrefs.
- Search (`/`): matches name, `#num`, owner and tags; matching text in names is wrapped
  in `<mark>` with `--c-warn-weak` ground and `--c-text`.
- Filter semantics are plan §3.5's; announcements say "14 of 120 rows shown".
- Sorting disables row drag; the grip shows `cursor: not-allowed` and its tooltip
  carries the refusal copy.

### 5.8 Row drag

Grip only (drag-and-drop.md): capture, one pointer, 4px threshold, Esc cancels with a
150ms return. The real row lifts (no clone); a fixed-position count badge "+5 sub-items"
follows the pointer when the row has descendants. Drop zones by the pointer's position
in the target row: top 28% above, bottom 28% below (first child when the target is
expanded with children), middle inside. Marker drawn on the grid with `::before` (2px
`--tl-ghost` line across the table pane, with an 8px ring at its start for "inside") at
fixed position from custom properties; no marker on a no-op. Depth over 3 shows no
marker and the cursor `not-allowed`; releasing there toasts the refusal. Auto-scroll
within 32px of the top or bottom. Keyboard twin: Alt+↑ / Alt+↓, Alt+Shift+← / → (§9.3).

---

## 6. Component inventory

### 6.0 Reuse map

| Need                   | Use                                                                                                                      | Note                                                                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Buttons                | `Button` (primary, secondary, ghost, destructive, icon; sm, md)                                                          | one primary per band                                                                                                                             |
| Text and search fields | `Field`, `SearchField`                                                                                                   |                                                                                                                                                  |
| Native selects         | `Select`                                                                                                                 | scale, effort, baseline, kind, type                                                                                                              |
| Trigger-button menus   | `Menu`                                                                                                                   | board "⋯", Columns, View, Switch board                                                                                                           |
| Row and context menus  | new `ui/ContextMenu`                                                                                                     | `Menu` has no open-at-point and closes on scroll                                                                                                 |
| Confirmations          | `ConfirmDialog`                                                                                                          | destructive confirms only; Delete person uses `Modal` because it holds a picker                                                                  |
| Plain modal            | `Modal`                                                                                                                  | ShortcutsDialog, Duplicate board                                                                                                                 |
| Tabs and view switches | `SegSwitch`                                                                                                              | Split/Table/Gantt, drawer tabs, List/Portfolio                                                                                                   |
| Switches               | `Toggle`                                                                                                                 | Critical path, Dependencies, Milestone, Active                                                                                                   |
| Banners                | `Banner`                                                                                                                 | board gone, load errors; its 3px leading rule is the house primitive, argued in ui.css from Stripe Apps' Banner, and is not copied anywhere else |
| Empty states           | `EmptyState`                                                                                                             | every empty state in §7                                                                                                                          |
| Icons                  | house `icons.tsx` (Chevron, Close, Calendar, Copy, Download, Grip, More, Search, Shift, Trash, Archive) + `ui/icons.tsx` | new icons: 16×16, 1.5px stroke, `currentColor`, `aria-hidden`                                                                                    |
| Announcements          | `announce()` + the house `Announcer`                                                                                     | one polite live region per page                                                                                                                  |
| Flat tables            | `DataGrid`                                                                                                               | Home list, People                                                                                                                                |
| Tree grid + Gantt      | new `Table/TlGrid`                                                                                                       | copies DataGrid's sticky-column and roving patterns; DataGrid has no tree rows or inline editors                                                 |
| Toasts                 | new `ui/TlToasts`                                                                                                        | house `Toast` has no action slot (§13)                                                                                                           |
| Save state             | new `ui/SavePill`                                                                                                        | house `SaveStatus` reads cockpit persistence; copy its `.savestate` geometry                                                                     |

New icons (`ui/icons.tsx`): StatusToStart (circle outline), StatusInProgress (circle,
left half filled), StatusDone (filled circle, check knocked out), StatusHold (circle with
two pause bars), Flag, Diamond, Link, Unlink, Filter, ZoomIn, ZoomOut, Fit, Baseline,
Critical, Undo, Redo, Indent, Outdent, ArrowUp, ArrowDown, External, Plus, Check,
CloudOff, Keyboard, Columns, Calculated (Σ drawn as paths), Restore.

Every interactive component below ships default, hover, focus, active, disabled,
loading and error states; the table gives the non-obvious ones.

### 6.1 Drawer (`ui/Drawer`)

- Native `<dialog>` opened with `showModal()`; no `role`, `aria-modal`, manual trap or
  `inert` toggling (dialog.md Rule 1); `closedby="any"` with the pointer-position
  fallback where unsupported (light-dismiss-a-dialog.md); visible close button always.
  Opened from script (the row's Enter, double-click, menu), so the browser returns focus
  to the invoking element; when the invoker was a grid cell that has since re-rendered,
  the close handler focuses the row's ID cell.
- Geometry: right-docked, `inset: 12px 12px 12px auto`, width 480 (560 from 1920; the
  commercial panel 640 / 720), `max-width: calc(100vw − 48px)`, `--r-card`, keyline,
  `--sh-3`, `--c-surface`. `::backdrop { background: var(--c-scrim) }`.
  `dialog:modal { overscroll-behavior: contain }` and the backdrop rule from dialog.md.
- Layout: header 48 (row id and path 12 muted, prev/next 32×32, close 32×32) · title h1
  20/600, editable for writers · tabs (`SegSwitch`) · scrolling body · optional status
  line 40 (`role="status"`).
- Fields: a two-column property list, label 120px 12/600 muted, control fills; 40px rows.
  Readers get text, not disabled inputs. Derived fields on containers render as text
  with one note under them: "Calculated from sub-items".
- Dependencies section (item rows only): one section titled "Dependencies" with two
  lists, "Waits for" (links where this row is the successor) and "Blocks" (where it is
  the predecessor). Never "predecessor" or "successor" in the UI. Each row: `#4 Design
review` · type select in plain names (Finish to start, Start to start, Finish to
  finish, Start to finish; values stay FS, SS, FF, SF) · lag stepper (working days) ·
  a Flexible | Strict switch (radio group, one tab stop, arrows move and select) ·
  Remove, with one help line under the row. The switch shows the link's effective
  strictness; choosing writes it explicitly. Help, Waits for: Flexible "Moves this only
  when the link breaks." Strict "Keeps the gap: moves this whenever #4 moves." Blocks:
  the same with the other row named. On a Record only board the switch is disabled and
  the help line reads "Record only: nothing moves automatically (Board settings)".
  Buttons: "Add a task this waits for", "Add a task this blocks". Readers get text.
- Toast suppression: while any modal Drawer is open, outcome messages go to its status
  line (with Undo where the toast would have had it) and global toasts queue until it
  closes (persistent-toast-notifications.md: no toasts behind a modal).
- Animation: §8.

### 6.2 Tooltip (`ui/Tooltip`)

One shared element per Gantt, `popover="manual"` driven by the bar's pointerenter,
pointerleave, focus, blur and Esc. Positioning: inside `@supports (anchor-name: --a)`,
the hovered bar gets `anchor-name: --tl-tip` and the tooltip `position-anchor:
--tl-tip; position-area: block-start; position-try-fallbacks: flip-block,
flip-inline; inset: auto; margin: 0 0 6px` (tooltip.md, position-aware-tooltips.md).
Fallback: `position: fixed` at coordinates from the bar's rect, flipped below when
within 120px of the top; closed on `wheel` and `keydown` in the scroller (not on scroll
events). Card: max-width 320, padding 12, `--c-surface`, 1px `--c-border-strong`,
`--r-sm`, `--sh-2`, 12px text; title line 14/600. Elsewhere (icon buttons) the house
default holds: native `title` plus a visible or accessible label.

### 6.3 DateInput (`ui/DateInput`)

Text field (house `.ui-field` sm) plus a 24×24 calendar button. Calendar popover:
`popover="auto"`, `role="dialog"`, `aria-label="Choose {field}"`, anchored below the
field (anchor positioning behind `@supports`, fixed fallback), 296px wide. Header:
"December 2026" 14/600 with previous and next month buttons (32×32). Grid
(`role="grid"`) of 7×6 day buttons 40×32; non-working days `aria-disabled="true"` in
faint ink, struck through, still focusable so the reason can be read; today has a 1px
`--c-border-strong` ring; the chosen day is solid `--c-accent` with `--c-accent-text`.
Keys: arrows by day, PageUp/PageDown by month, Shift+PageUp/PageDown by year, Home/End
week start/end, Enter chooses, Esc closes and returns focus to the field. Footer: "Today"
and "Clear" ghost buttons. States: disabled (reader: renders text), error (deficit
border plus message), loading (n/a).

End minimum (RQ-0014): an End field on a leaf that is not a milestone passes its row's
Start as `min` and `openAt`. The calendar opens on End when End is set and on or after
Start, otherwise on Start's month with focus on the Start day (today only when neither
exists). Every day before Start is styled and announced like a non-working day
(`aria-disabled`, struck through, ", before the start date"); choosing one, or "Today"
when today is before Start, is refused with "The end date cannot be before the start
date." The Start day itself can be chosen. Typed text is not checked against `min`: the
store refuses it with the same sentence, and the server and database reject a reversed
range regardless. Start has no maximum, because moving Start past End shifts End to keep
the working-day duration. Milestones and containers are unchanged.

### 6.4 Avatar (`ui/Avatar`)

24px circle (20px inside 32px table rows), initials 11/600 `--c-text` on
`color-mix(in srgb, <person colour> 16%, var(--c-surface))`, 1px border in the person
colour (≥3:1 on every ground). Colour is decoration; the name always sits beside it,
or in the accessible name when space forces initials only. Null colour → `--tl-group-8`.
"Former user" renders a dashed-border circle with "?".

### 6.5 PersonPicker (`ui/PersonPicker`)

Combobox: input plus `role="listbox"` popover (anchored, flips). Options grouped by
area (`role="group"` with the area as label, 28px group heading 12/600 muted), each 36px:
Avatar, name 14, role 12 muted. First option "No owner" (or "No co-owner"). Typing
filters on name and full name; no match shows "No one matches “{q}”". Inactive people
appear only when currently assigned, suffixed "(inactive)". Multi mode (filters):
checkbox options, tri-state area rows that tick their people, "Select all" and "Clear"
at the foot. States: loading (workspace not ready) shows two skeleton rows; error shows
"People did not load. Retry" with a retry button.

### 6.6 ColumnFilterMenu (`ui/ColumnFilterMenu`)

Popover anchored to the header's filter button, 280px, max height 360 with internal
scroll. Search field (only when > 8 distinct values), "Select all" tri-state checkbox,
the distinct values with counts (36px rows; blanks listed as "No value"; Status adds
"Late"; dates in the user's format, newest last), and a footer "Clear filter" ghost
button. Changes apply live. Esc closes and returns focus to the filter button. The
filter button reads "Filter {column}" and, when active, "Filter {column}, active".

### 6.7 StatusBadge and StatusMenu (`ui/StatusBadge`, `ui/StatusMenu`)

StatusBadge: icon 14px + word, 12px `--c-text`, no box, no fill. With Colour by: Status
the board table passes `hue` and the icon alone takes `--tl-status-*` (wrapped in
`.tl-status__icon[data-hue]`); the word stays `--c-text`. No hue elsewhere; `Auto · ` prefix in
muted when the container's status is automatic; a Late flag (12px `--tl-late` icon +
"Late" 12/600 `--tl-late`) follows when late, separated by 6px. As a cell trigger it is a
button: hover adds the inset `--c-border-strong` border and a 12px chevron; disabled
(reader) has neither. StatusMenu: §5.5 item 3.

### 6.8 ContextMenu (`ui/ContextMenu`)

Per menu.md and context-menu.md: `popover="auto"` holding `focusgroup="menu nomemory"`
(with the role fallback where unsupported), opened from the row's "⋯" button
(`commandfor` / `command="toggle-popover"`), right-click, Shift+F10 or the Menu key. For
right-click, a zero-size fixed placeholder moved to the pointer is the `source`; for
keyboard, the focused cell. Anchored with `position-area: block-end span-inline-end;
position-try-fallbacks: flip-block, flip-inline`, fixed fallback. Reuses the `.ui-menu`
skin from `Menu.css` (rows, separators, hint text, danger tone revealed on focus).
Shortcut hints are visible text on the right of each row (`<kbd>` 11px muted).

### 6.9 Splitter (`ui/Splitter`)

`role="separator"`, `aria-orientation="vertical"`, `aria-valuenow` = width,
`aria-valuemin="160"`, `aria-valuemax` = 640 (960 from 2560), `aria-label="Resize the
table"`, `tabindex="0"`. Visible: the 1px pane keyline, plus a 4×24 grip of two dots
centred on hover and focus; hit area 24px via `::before`. Pointer drag with capture;
←/→ 16px, Shift+←/→ 64px, Home/End min/max, Enter or double-click resets to the default
for the viewport. Cursor `col-resize`. Stored in ViewPrefs.

### 6.10 Legend (`ui/Legend`)

Popover from the toolbar (or the View menu), 320px, rows 32px: swatch 32×20 drawn with
the real Gantt classes inside `.tl-legend` (DESIGN rule 10: a swatch wearing a class
nothing defines is an invisible bug), then the label (§11.11). Rows: To start, In
progress, Completed, On hold, Milestone, Late, Baseline, Critical path, Strict
dependency (2px line), Flexible dependency (1px line), Not met, Today. Then a "Colour:
{mode}" heading and one solid-bar row per hue of the person's Colour by mode (RQ-0006):
the four statuses, each level-1 group by name, or a one-line note for None. In the Table
view (no bars) only Late and the colour rows are listed. The print header's legend
follows the same mode. A unit test walks the legend and asserts each swatch class,
every colour hue included, appears in a rule of the Gantt sheet.

### 6.11 ShortcutsDialog (`ui/ShortcutsDialog`)

`?` (outside text inputs) or the View menu opens a house `Modal` titled "Keyboard
shortcuts", 640px, two columns of grouped tables (Move, Edit, Rows, View, Gantt bars),
keys as `<kbd>` (12/600, 1px `--c-border-strong`, `--r-sm`, 2px 6px). Content = §9.3.

### 6.12 TlToasts (`ui/TlToasts`)

One region per Timelines page, `role="region"`, `aria-label="Notifications"`, fixed
bottom 24px right 24px (bottom 88px while the selection bar is open), stacked newest at
the bottom, gap 8, max 3 visible. Each toast is `popover="manual"`
(persistent-toast-notifications.md), 320–400px, `--c-surface`, 1px
`--c-border-strong`, `--r-sm`, `--sh-2`, padding 12 16; no coloured border-left and no
tinted ground: tone is the icon (Check, info dot, exclamation) in `--c-text` or
`--c-deficit` for errors, and the first words of the sentence. Contents: message (14),
optional one action (ghost sm button: Undo, Retry, Restore, Sign in, Show), close button
(24×24, "Dismiss"). Announced with `ariaNotify()` where available, else through the
region's own live text; "Actions available" is appended when an action exists.
Durations: info and success 8s, paused while hovered or focused; errors persist. Every
toast action also exists outside the toast (Undo in the toolbar and Ctrl+Z, Retry on the
SavePill, Restore in Deleted items). Error toasts are throttled to one per 30s.

### 6.13 SavePill (`ui/SavePill`)

House `.savestate` geometry (pill, 24px, 11–12px, leading dot or icon,
`--savestate-ink` / `--savestate-fill` pairs). Not a live region (house argument in
SaveStatus.tsx); failures reach the toast region.

| State      | Ink / fill                            | Text                       | Extra                                                                                        |
| ---------- | ------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------- |
| saved      | `--c-text-muted` / `--c-surface`      | All changes saved          | Check icon; `title` "Saved at 14:02"                                                         |
| saving     | `--c-text-muted` / `--c-surface`      | Saving…                    | no spinner                                                                                   |
| offline    | `--c-warn` / `--c-warn-weak`          | Offline: 3 changes waiting | CloudOff icon                                                                                |
| error      | `--c-deficit` / `--c-deficit-weak`    | Not saved: retrying        | "Retry now" button inside the pill                                                           |
| signed out | `--c-deficit` / `--c-deficit-weak`    | Not saved: sign in         | "Sign in" link inside the pill; set by the `signed-out` event until the next successful save |
| reader     | `--c-text-muted` / `--c-neutral-weak` | View only                  | replaces the pill                                                                            |

---

## 7. States

| State                       | Where            | Treatment                                                                                                                                                                                                                                          |
| --------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Loading home                | list             | `aria-busy` on the table, 8 skeleton rows (name bar 40–70% width, 12px tall, `--tl-skeleton`), shimmer only under `prefers-reduced-motion: no-preference` (skeleton.md); a status element outside it says "Loading boards" then "16 boards loaded" |
| Loading board               | page             | header skeleton (bar 280×28, bar 420×14), toolbar rendered with controls disabled, table pane 12 skeleton rows, Gantt pane 12 skeleton tracks at staggered x and widths; status "Loading board" → "Board loaded"                                   |
| Empty board                 | both panes       | Table pane `EmptyState` (§11.6); Gantt pane shows the axis ±8 weeks around today with the today line and one centred sentence                                                                                                                      |
| Filtered-empty              | both panes       | `EmptyState` naming the active filters with "Show all rows" (clears filters and search)                                                                                                                                                            |
| No dated rows               | Gantt pane       | axis around today, centred sentence; table unaffected                                                                                                                                                                                              |
| Load error                  | page body        | house `Banner` critical with the failure-code copy (§11.8) and a Retry button; header shows the board name if known                                                                                                                                |
| Save error                  | SavePill + toast | pill "Not saved: retrying"; one error toast per 30s with "Retry now"                                                                                                                                                                               |
| Offline                     | SavePill + toast | pill "Offline: N changes waiting"; one toast per offline episode                                                                                                                                                                                   |
| Signed out mid-session      | toast            | "Sign in" opens `/auth/login` in a new tab; the queue replays when the session returns                                                                                                                                                             |
| Read-only (reader)          | everywhere       | "View only" chip; no grips, handles, add rows, editors or "New item"; selection and Copy work; drawer shows text                                                                                                                                   |
| Permission downgraded       | live             | edit controls leave the DOM at once, focus moves to the focused row's ID cell, toast (§11.5); level none → route to the access-refused page                                                                                                        |
| Board archived while open   | above toolbar    | `Banner` caution, board read-only, "Restore board" for writers                                                                                                                                                                                     |
| Board deleted while open    | above toolbar    | `Banner` critical, board read-only, "Back to boards"                                                                                                                                                                                               |
| Conflict                    | cell + toast     | `--tl-conflict` flash on the cell, toast naming the field                                                                                                                                                                                          |
| Row deleted elsewhere       | toast            | "Restore" action                                                                                                                                                                                                                                   |
| Stale quotation link        | strip and panel  | dashed chip "Quotation removed" or "{name} · Archived", Unlink for writers                                                                                                                                                                         |
| No DevOps extract / no rate | strip            | headline variants (§11.9), figures "—"                                                                                                                                                                                                             |
| Drag refused                | cursor + toast   | `not-allowed` while hovering the invalid target; toast on release                                                                                                                                                                                  |

---

## 8. Motion

Compositor only (`transform`, `opacity`); never `transition: all`; interruptible (a new
interaction finishes running animations first); every rule carries its reduced variant
next to it, nested in the same selector (motion.md: no global `animation-duration`
override). Easing for entrances `cubic-bezier(0.16, 1, 0.3, 1)`; exits `ease-in`, faster.

| Motion                       | Spec                                                                                                                                                                                             | Reduced motion                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| Blast-radius ripple          | §1.3: 200ms per bar, 40ms × depth stagger, ≤600ms, ghosts 1600ms hold + 250ms fade, arrows 80/120ms                                                                                              | no translation; ghosts and fades only |
| Remote change                | bars slide 200ms, ghosts                                                                                                                                                                         | ghosts only                           |
| Drawer                       | enter from `translateX(24px)`, opacity 0 to rest over 200ms with `@starting-style` and `transition-behavior: allow-discrete` (animate-to-from-top-layer); exit 150ms; backdrop opacity 200/150ms | opacity only, 150ms                   |
| Popovers, menus, tooltip     | `translateY(4px)` + opacity, 150ms in, 100ms out                                                                                                                                                 | opacity only                          |
| Toasts                       | `translateY(8px)` + opacity 160ms in; opacity 150ms out                                                                                                                                          | opacity only                          |
| Chevron                      | `rotate` 150ms                                                                                                                                                                                   | instant                               |
| Row drag                     | lift `scale(1.01)` 100ms; drop FLIP 150ms; Esc return 150ms                                                                                                                                      | no scale, no FLIP                     |
| Bar drag                     | day-by-day snap, no tween; Esc return 150ms                                                                                                                                                      | instant return                        |
| Sort                         | optional FLIP `translateY` 200ms on rows within the viewport                                                                                                                                     | instant                               |
| Today / Go to date           | `scrollTo({behavior:'smooth'})`; marker fade 250ms after 3s                                                                                                                                      | instant scroll; fade kept             |
| Conflict highlight           | hold 3.75s, opacity 250ms                                                                                                                                                                        | same (opacity carries state)          |
| Skeleton shimmer             | 1.6s loop                                                                                                                                                                                        | none (flat tone)                      |
| Zoom, scale change, collapse | no animation (layout)                                                                                                                                                                            | —                                     |

No page-load choreography. Nothing loops except the skeleton shimmer, which stops when
data arrives.

---

## 9. Accessibility

### 9.1 Roles and names

- Table pane: treegrid (§5.1). Gantt pane: `role="group"`,
  `aria-roledescription="Gantt chart"`, `aria-label="{board} timeline"`, one Tab stop
  with roving focus over bars.
- Bars: `role="button"`, `aria-roledescription="task bar"` (containers: "summary bar",
  milestones: "milestone"), `aria-label` from a copied `describeTask` (§11.12),
  `aria-describedby` → one hidden element with the editing instructions (writers,
  leaves only). Handles are not separately focusable (the keyboard model replaces them).
- Arrows `aria-hidden`; the drawer's Dependencies tab is the text twin. The weekend layer,
  gridlines, ghosts and the today line are `aria-hidden`; the today pill's text is
  "Today, 18 December".
- Every icon button has an accessible name equal to its tooltip; dialogs are named by
  their h1.

### 9.2 Focus

- Roving tabindex: exactly one cell in the treegrid and one bar in the Gantt carry
  `tabindex="0"`. Focusing a row in either pane moves the other pane's roving index to
  the same row, so Tab from the table lands on that row's bar.
- After delete: focus moves to the next visible row, else the previous, else the group
  header, else the "Add the first group" button. After undo or redo: the first affected
  row. After a drawer closes: its invoker (or the row's ID cell). After a menu: its
  trigger. After the permission downgrade: the row's ID cell.
- `scroll-margin` on rows equals the sticky header height (56px) and on cells the frozen
  gutter width, so focused cells are never hidden under sticky parts.

### 9.3 Keyboard map (shown by `?`)

| Keys                                                  | Where                    | Action                                                                             |
| ----------------------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------- |
| ↑ ↓ ← →                                               | grid                     | move between cells                                                                 |
| Home / End, Ctrl+Home / Ctrl+End                      | grid                     | row start / end, first / last cell                                                 |
| PageUp / PageDown                                     | grid                     | ±10 rows                                                                           |
| Tab / Shift+Tab                                       | grid                     | next / previous cell; from the last cell, out of the grid                          |
| Enter or F2                                           | grid                     | edit the cell; on the ID cell, a read-only cell or for readers, open the drawer    |
| Esc                                                   | anywhere                 | close the top layer only (editor, popover, menu, drawer), then clear the selection |
| Space                                                 | grid, not editing        | toggle the row's selection                                                         |
| Shift+↑ / Shift+↓                                     | grid                     | extend the selection                                                               |
| Ctrl+A                                                | grid                     | select all rows                                                                    |
| Ctrl+C / X / V / D                                    | grid                     | copy / cut / paste below / duplicate                                               |
| Delete                                                | grid                     | delete the selection (Backspace never deletes rows)                                |
| Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y                        | anywhere but text inputs | undo / redo / redo                                                                 |
| Alt+↑ / Alt+↓                                         | grid                     | move the row within its parent                                                     |
| Alt+Shift+→ / Alt+Shift+←                             | grid                     | indent / outdent                                                                   |
| → / ← on a collapsed / expanded container's name cell | grid                     | expand / collapse                                                                  |
| Ctrl+G                                                | board                    | collapse or expand all groups                                                      |
| Alt+G                                                 | board                    | toggle Gantt-only                                                                  |
| /                                                     | board                    | focus search                                                                       |
| ?                                                     | board                    | keyboard shortcuts                                                                 |
| Shift+F10 or Menu                                     | grid                     | row menu                                                                           |
| ↑ ↓                                                   | Gantt                    | previous / next bar                                                                |
| ← / →                                                 | bar (writer, leaf)       | move one working day                                                               |
| Shift+← / Shift+→                                     | bar (writer, leaf)       | end one working day earlier / later                                                |
| Enter                                                 | bar                      | open the drawer                                                                    |
| − / =                                                 | Gantt                    | zoom out / in                                                                      |
| T                                                     | Gantt                    | scroll to today                                                                    |

Ctrl means Cmd on macOS. Shortcuts never fire while an input, select or text area has
focus, except Esc and Enter.

### 9.4 Announcements (`announce()`, polite)

Moves, resizes, cascades, row moves, selection counts (debounced 500ms), filter results,
sort changes, drag start and cancel, zoom level. Copy in §11.12. Toasts are announced by
their own region; an action never produces both an announcement and a toast with the
same words.

### 9.5 Targets, contrast, modes

- Every target ≥ 24×24 CSS px (2.5.8): checkboxes, grips, chevrons, "⋯", header
  filter buttons, column resizers, splitter, bar resize and link handles, calendar
  days (40×32), toast close.
- Text AA in both themes: values in §2.2; no `--c-text-faint` text inside rows; the
  late date and flag pass on every row ground.
- `prefers-contrast: more`: the house block already re-points borders and muted inks;
  additionally bars gain a 1px `--c-text` outline and gridlines use `--c-border`.
- `forced-colors: active`: bars `CanvasText` borders, completed and fills `CanvasText`,
  hatch `Canvas` / `CanvasText` (house pattern; the Delivery page's plansTimeline.css it came from is gone), selected rows
  `Highlight`, focus `Highlight`, arrows `CanvasText` with violated ones keeping their
  dash, critical ring `CanvasText` double, skeleton blocks opt out with
  `forced-color-adjust: none` and a system colour (skeleton.md).
- The Gantt and the treegrid are two-dimensional content and exempt from 1.4.10 reflow;
  at 200% zoom the toolbar wraps and the board scroller keeps working.

---

## 10. Responsive

Desktop only; minimum supported width 1024. Breakpoints are the house ones (1400, 2560
in media queries) plus container queries on the toolbar and strip.

| Width | Content column        | Table pane (Split) | Gantt pane (≈) | What changes                                                                                           |
| ----- | --------------------- | ------------------ | -------------- | ------------------------------------------------------------------------------------------------------ |
| 1024  | 980                   | 400 (max 640)      | 572            | toolbar: View menu, search as icon, "+" for New item; strip: headline, chips, Burn-up only; drawer 480 |
| 1280  | 1224                  | 576                | 640            | View menu; strip figures shown; ~13 rows visible at 800 tall                                           |
| 1440  | 1376                  | 640                | 728            | View menu below 1500 toolbar width                                                                     |
| 1920  | 1396 (frame cap 1480) | 640                | 748            | the frame caps width (DESIGN layout rule), so 1920 buys height: ~24 rows at 1080 tall; drawer 560      |
| 2560  | 2448                  | 720 (max 960)      | 1720           | `--page-wide` frame; inline toggles and Legend; every strip figure and chip                            |
| 3440  | 2552                  | 720 (max 960)      | 1824           | see below                                                                                              |

What 3440 buys, measured on the frame: the table pane shows ID, Name (≥160), Owner,
Status, Start, End and % done beside the Gantt, so dates are readable without leaving Split; the
Gantt shows ~6 months at week scale (1824 / 10 px per day) or 65 days at day scale; the
toolbar holds every control on one row; at 1440px tall the scroller shows ~36 rows. Two
boards side by side is not offered: a second board halves the axis, which is the one
thing the width is for.

---

## 11. Copy deck

Sentence case. Plain declarative English. Claims, not labels. No hedging, no
exclamation marks. `{N}` and other placeholders are structured values (plural forms
listed as `item|items`); never concatenate fragments across these strings.

### 11.1 Shell and pages

| Key                    | String                                                                                                                                                                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Nav                    | Boards · People · Cockpit · Sign out · Theme (label)                                                                                                                                                                                                                                       |
| Page titles (metadata) | Timelines (rendered "Timelines · Unified Foundry")                                                                                                                                                                                                                                         |
| Home h1, overdue       | {N} item is\|items are overdue across {B} board\|boards                                                                                                                                                                                                                                    |
| Home h1, none overdue  | Every board is on schedule                                                                                                                                                                                                                                                                 |
| Home h1, no boards     | No boards yet                                                                                                                                                                                                                                                                              |
| Home note              | {B} boards · {L} items · {D} due in the next 14 days                                                                                                                                                                                                                                       |
| Home tabs              | List · Portfolio                                                                                                                                                                                                                                                                           |
| Home toolbar           | Find a board (placeholder) · Show archived ({N}) · New project plan                                                                                                                                                                                                                        |
| Home columns           | Board · Key contacts · Dates · % done · Overdue · Due in 14 d · Items · Effort MD · Quotations                                                                                                                                                                                             |
| Home row menu          | Open · Rename · Duplicate… · Move up · Move down · Archive board · Restore board · Delete board… · Export CSV                                                                                                                                                                              |
| Home "⋯" menu          | Deleted boards · Workspace settings                                                                                                                                                                                                                                                        |
| Portfolio filters      | Boards · Owner · Co-owner · Status · Dependencies                                                                                                                                                                                                                                          |
| People h1              | {N} people across {A} area\|areas                                                                                                                                                                                                                                                          |
| People toolbar         | Find a person · Add area · Add person                                                                                                                                                                                                                                                      |
| People columns         | Name · Full name · Role · Kind · Colour · Active · Used in                                                                                                                                                                                                                                 |
| People values          | Member · Vendor · Inactive · No area · {R} rows · {B} boards                                                                                                                                                                                                                               |
| Activity h1            | {N} change\|changes in the last {range}                                                                                                                                                                                                                                                    |
| Activity ranges        | Today · 7 days · 30 days · 90 days · All rows                                                                                                                                                                                                                                              |
| Activity entries       | {actor} changed {field} on #{num} {row} from {from} to {to} · {actor} added #{num} {row} · {actor} deleted #{num} {row} · {actor} restored #{num} {row} · {actor} moved #{num} {row} into {parent} · {actor} shifted {N} rows by {D} working days · {actor} changed {N} rows · Former user |
| Activity foot          | Show older changes · No changes in this range.                                                                                                                                                                                                                                             |

### 11.2 Board header and claim

| Key                   | String                                                                                                                                                                                                                       |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claim, late           | Ends {date} with {N} item\|items late                                                                                                                                                                                        |
| Claim, on schedule    | Ends {date} and is on schedule                                                                                                                                                                                               |
| Claim, ended          | Ended {date} with {N} item\|items late                                                                                                                                                                                       |
| Claim, complete       | All {N} items completed                                                                                                                                                                                                      |
| Claim, undated        | No item has dates yet                                                                                                                                                                                                        |
| Claim tail            | · {P}% done, then the UF Key Contacts: Functional · Backend · Frontend, each {person} or Not set                                                                                                                             |
| Header controls       | Switch board · Link a quotation · View only                                                                                                                                                                                  |
| Board menu            | Rename · Duplicate… · Board settings · Activity · Deleted items · Columns · Export CSV · Export JSON · Print / Export PDF… · Keyboard shortcuts · Archive board · Restore board · Delete board…                              |
| Board settings title  | Board settings                                                                                                                                                                                                               |
| Board settings fields | Name · UF Key Contacts (Functional · Backend · Frontend, each optional) · Planned MD · Budget group · Scheduling · New dependencies are · Working week · ADO feature id · ADO area path · Linked quotations                  |
| Scheduling            | Automatic ("Moving a task reschedules the tasks that wait for it.") · Record only ("Dependencies are recorded and broken ones are flagged. Nothing moves. Imported boards start here, so real dates never shift on import.") |
| New dependencies are  | Flexible ("A task moves only when its dependency breaks, and only as far as needed.") · Strict ("A task keeps its gap: it moves whenever the task it waits for moves."); shown only when Automatic                           |
| Mode help             | Imported boards start on the first option, so real dates never shift on import.                                                                                                                                              |
| Working week help     | Durations and lags count only the ticked days.                                                                                                                                                                               |

### 11.3 Toolbar, view and selection

| Key                   | String                                                                                                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Buttons               | Undo · Redo · Split · Table · Gantt · Filters · Clear filters ({N}) · New item · Zoom out · Zoom in · Today · Go to date · Go · Fit · Legend · View · Critical path · Dependencies · +{N} columns |
| Search placeholder    | Search this board                                                                                                                                                                                 |
| Levels group label    | Show levels                                                                                                                                                                                       |
| Scale options         | Day · Week · Month · Quarter · Year                                                                                                                                                               |
| Baseline select       | No baseline · {name} · Save baseline… · Delete baseline…                                                                                                                                          |
| Save baseline popover | Name (label) · Baseline {d Mon yyyy} (default) · Saves today's start, end, effort, status and % for every row. · Save baseline · Cancel                                                           |
| Tooltips              | Undo (Ctrl+Z) · Redo (Ctrl+Shift+Z) · Search this board (/) · Fit the whole board · Show the critical path: items with no slack · Show dependency arrows                                          |
| Columns menu items    | Columns (toolbar button) · Columns… (board menu) · Shown · Hidden · {column} (checkbox) · Drag to reorder, or Alt+↑/↓ (grip) · Show default columns · Reset column widths                         |
| Columns menu footer   | Switch to Table view to see every column.                                                                                                                                                         |
| Selection bar         | {N} selected · Copy · Cut · Duplicate · Delete · Owner · Co-owner · Status · Tags · Shift dates · Clear selection                                                                                 |
| Shift dates popover   | Shift {N} row\|rows by · working days · Later · Earlier · Shift dates                                                                                                                             |
| Shift result toast    | Shifted {N} row\|rows by {D} working day\|days.                                                                                                                                                   |

### 11.4 Table

| Key             | String                                                                                                                                                                       |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Column headers  | ID · Name · Owner · Co-owner · Status · Start · End · Duration · Days left · % done · Effort MD · Predecessors · Tags · ADO · Sprint · DevOps                                |
| Statuses (D5)   | To start · In progress · Completed · On hold · Late (computed) · Auto · {status}                                                                                             |
| Units           | {N} d · {P}% · {N} MD · {N} MD/week                                                                                                                                          |
| Empty values    | No estimate (effort, accessible) · No owner · No co-owner · No dates · No value (filter list)                                                                                |
| Add rows        | Add item (placeholder) · New item in {group} (accessible name) · Add group · Add the first group                                                                             |
| Derived note    | Calculated from sub-items                                                                                                                                                    |
| Row menu        | Open details · Add item below · Add sub-item · Duplicate · Copy · Cut · Paste below · Indent · Outdent · Move up · Move down · Mark as milestone · Remove milestone · Delete |
| Group menu      | Rename · Change colour · Add item · Duplicate group · Move up · Move down · Collapse all groups · Delete group…                                                              |
| Colours         | Blue · Brown · Teal · Plum · Green · Cyan · Olive · Slate                                                                                                                    |
| Filter menu     | Filter {column} · Filter {column}, active · Search values · Select all · Clear filter                                                                                        |
| Person picker   | No owner · No co-owner · No one matches “{q}” · (inactive) · Select all · Clear                                                                                              |
| Calendar        | Choose {field} · Previous month · Next month · Today · Clear                                                                                                                 |
| % stepper       | Decrease by 5 · Increase by 5                                                                                                                                                |
| Dependency text | #{num} {type} · #{num} {type} +{lag} · #{num} {type} −{lag}                                                                                                                  |
| DevOps cell     | {state} · {N} MD · Completed here, open in DevOps · Done in DevOps, open here                                                                                                |
| Drag badge      | +{N} sub-item\|sub-items                                                                                                                                                     |
| Grip            | Drag to move · Turn off sorting to drag rows                                                                                                                                 |

### 11.5 Toasts: every `TimelinesEvent` kind

| Kind                          | Tone    | Message                                                                                                                                                   | Action                        |
| ----------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `cascade`                     | info    | {N} item\|items moved to keep their dependencies.                                                                                                         | Undo                          |
| `deleted`                     | info    | Deleted {N} row\|rows.                                                                                                                                    | Undo                          |
| `deps-removed`                | info    | Removed {N} dependency\|dependencies that no longer connected valid rows.                                                                                 | —                             |
| `rejected`                    | info    | {reason} (one sentence from §11.7)                                                                                                                        | —                             |
| `conflict`                    | info    | {Field} on “{row}” was changed by someone else. Their value is shown now. (no field or row: "Someone else changed this row. Their values are shown now.") | Use mine (needs `retry`, §13) |
| `deleted-elsewhere`           | error   | “{row}” was deleted by someone else, so your change was not saved.                                                                                        | Restore                       |
| `saved`                       | none    | no toast; SavePill only ("Saving is a record, not a toast", DESIGN.md)                                                                                    | —                             |
| `offline`                     | info    | You are offline. {N} change\|changes are kept on this device and save when the connection returns.                                                        | —                             |
| `signed-out`                  | error   | Your session ended. Your changes are kept on this device; sign in to save them.                                                                           | Sign in                       |
| `permission-changed`, read    | info    | Your access to Timelines is now view only. Changes already saved are kept; anything still unsaved was not.                                                | —                             |
| `permission-changed`, write   | success | You can edit this board again.                                                                                                                            | —                             |
| `permission-changed`, none    | —       | no toast; route to the access-refused page with "You no longer have access to Timelines."                                                                 | —                             |
| `board-gone`                  | —       | no toast; Banner (§11.8)                                                                                                                                  | —                             |
| `error`                       | error   | {message}, or by default: Changes are not saving. They are kept on this device and retried every 30 seconds.                                              | Retry now                     |
| End shifted (view toast, §13) | info    | End moved to {date} to keep {N} working day\|days.                                                                                                        | Undo                          |
| Link created (view toast)     | success | #{pred} now comes before #{succ}.                                                                                                                         | Undo                          |
| Baseline saved                | success | Saved baseline “{name}”.                                                                                                                                  | Show                          |
| Copied                        | info    | Copied {N} row\|rows.                                                                                                                                     | —                             |
| Duplicated                    | info    | Duplicated {N} row\|rows.                                                                                                                                 | Undo                          |

Drawer status line uses the same strings.

### 11.6 Empty states (title / hint / action)

| State                | Title                                   | Hint                                                                                                       | Action                    |
| -------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------- |
| Home, writer         | No boards yet                           | A board is one plan: groups of items on a timeline. Create one, or ask an admin to import the UF projects. | New project plan          |
| Home, reader         | No boards yet                           | Boards appear here when a writer creates them.                                                             | —                         |
| Home search          | No board matches “{q}”                  | Check the spelling, or show archived boards.                                                               | Clear search              |
| Board, writer        | This board has no groups yet            | Groups hold items. Start with one, such as a phase or a workstream.                                        | Add the first group       |
| Board, reader        | This board is empty                     | A writer adds groups and items here.                                                                       | —                         |
| Filtered             | No rows match these filters             | {filter summary, e.g. "Owner: Person A · Status: Late"}                                                    | Show all rows             |
| Gantt, no dated rows | No item has dates yet                   | Add a start and end date in the table, or open an item and set them.                                       | —                         |
| Gantt, empty board   | Bars appear here once items have dates. | —                                                                                                          | —                         |
| Portfolio filtered   | No board matches these filters          | {filter summary}                                                                                           | Show all boards           |
| People               | No people yet                           | Owners and co-owners are picked from this list. Add the first person.                                      | Add person                |
| Deleted items        | Nothing deleted in the last 30 days     | Deleted rows stay here for 30 days.                                                                        | —                         |
| Dependencies         | No dependencies                         | Add a task this waits for to hold it until another is done.                                                | Add a task this waits for |
| Activity             | No changes in this range                | Changes appear here as people edit the board.                                                              | —                         |

### 11.7 Confirms, dialogs and refusals

| Key                        | String                                                                                                                                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Delete board               | Title: Delete “{name}”? · Body: It holds {N} rows. Deleted boards stay in the trash for 30 days, then they are gone for good. · Delete board · Keep board                                                                                                                      |
| Delete group (non-empty)   | Title: Delete “{name}” and its {N} items? · Body: You can undo this straight after, and deleted rows stay restorable for 30 days. · Delete group and items · Keep group                                                                                                        |
| Delete person              | Title: Delete {name}? · Body: {name} is owner on {a} rows, co-owner on {b} rows and key contact on {c} boards. · Reassign to (label) · Nobody: leave those fields empty · Where {new} is already the owner, the co-owner field is cleared. · Reassign and delete · Keep {name} |
| Delete area                | Title: Delete the area “{name}”? · Body: Its {N} people stay, with no area. · Delete area · Keep area                                                                                                                                                                          |
| Delete baseline            | Title: Delete the baseline “{name}”? · Body: The plan itself does not change. · Delete baseline · Keep baseline                                                                                                                                                                |
| Create dialog              | Title: New project plan · Name (label) · Create project plan · Cancel                                                                                                                                                                                                          |
| Duplicate board            | Title: Duplicate “{name}” · Name (label) · {name} (copy) · Groups only · Groups and items · New ids, internal dependencies remapped, no baselines or ADO ids. · Clear on the copy: dates · owners · progress (off) · Duplicate board · Cancel                                  |
| Unlink quotation           | applies at once with Undo: "Unlinked {quotation}."                                                                                                                                                                                                                             |
| Refusal, self link         | An item cannot depend on itself.                                                                                                                                                                                                                                               |
| Refusal, ancestor link     | An item cannot depend on its own group or sub-item.                                                                                                                                                                                                                            |
| Refusal, cycle             | That link would make a loop: #{a} already depends on #{b}.                                                                                                                                                                                                                     |
| Refusal, depth             | Items go three levels deep at most. Outdent it first.                                                                                                                                                                                                                          |
| Refusal, drag while sorted | Turn off sorting to drag rows. Alt+↑ and Alt+↓ still move them.                                                                                                                                                                                                                |
| Refusal, weekend           | Saturdays and Sundays cannot be selected.                                                                                                                                                                                                                                      |
| Refusal, end before start  | The end date cannot be before the start date.                                                                                                                                                                                                                                  |
| Refusal, bad date          | Enter a date like {example in the user's format}.                                                                                                                                                                                                                              |
| Refusal, container dates   | Dates on a group come from its items. Change an item instead.                                                                                                                                                                                                                  |
| Refusal, container %       | Progress on a group is the average of its items.                                                                                                                                                                                                                               |
| Refusal, effort level      | Effort is set on items and sub-items only.                                                                                                                                                                                                                                     |
| Refusal, milestone         | Only items without sub-items can be milestones.                                                                                                                                                                                                                                |
| Refusal, % range           | Use a value from 0 to 100.                                                                                                                                                                                                                                                     |
| Refusal, name              | Every row needs a name.                                                                                                                                                                                                                                                        |
| Refusal, ADO format        | ADO ids are whole numbers.                                                                                                                                                                                                                                                     |
| Refusal, ADO duplicate     | ADO id {id} is already used by #{num} {name}.                                                                                                                                                                                                                                  |
| Refusal, tags              | A row holds up to 50 tags.                                                                                                                                                                                                                                                     |
| Refusal, delete changed    | Not deleted: someone changed “{name}” since your last sync. Check the change, then delete again.                                                                                                                                                                               |
| Refusal, reader            | You have view-only access to Timelines.                                                                                                                                                                                                                                        |

### 11.8 Errors and banners (what happened · is work safe · what to do)

| Case                        | String                                                                                                                                         | Action         |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Board load, network         | This board did not load: the connection dropped. Nothing you saved is affected. Check the connection and retry.                                | Retry          |
| Board load, server          | This board did not load: the server reported an error. Nothing you saved is affected. Retry, and tell the Timelines admin if it keeps failing. | Retry          |
| Board load, unavailable     | Timelines is briefly unavailable. Nothing you saved is affected. Retry in a minute.                                                            | Retry          |
| Board load, unauthenticated | Your session ended. Sign in again to open this board.                                                                                          | Sign in        |
| Board load, forbidden       | You do not have access to this board. Ask an admin for Timelines access.                                                                       | Back to boards |
| Board load, not found       | This board does not exist, or it was deleted more than 30 days ago.                                                                            | Back to boards |
| Save, too large             | This change was too large to save in one go. Nothing was lost; make it in smaller steps.                                                       | —              |
| Save, invalid               | The server refused this change: {message}. Your other changes are saved.                                                                       | —              |
| Home load                   | The board list did not load. Nothing you saved is affected.                                                                                    | Retry          |
| People load                 | People did not load. Owners show as names until they do.                                                                                       | Retry          |
| Commercial load             | Burn figures did not load. The plan is unaffected.                                                                                             | Retry          |
| Banner, archived            | Title: This board was archived by someone else. · Detail: It is read-only until it is restored.                                                | Restore board  |
| Banner, deleted             | Title: This board was deleted by someone else. · Detail: It stays in the trash for 30 days; your saved changes are in it.                      | Back to boards |

### 11.9 Commercial

| Key                                  | String                                                                                                                                                                                            |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Headline, late                       | Forecast finish {date} · {N} week\|weeks late vs plan                                                                                                                                             |
| Headline, early                      | Forecast finish {date} · {N} week\|weeks early vs plan                                                                                                                                            |
| Headline, on plan                    | Forecast finish {date} · on plan                                                                                                                                                                  |
| Headline, board undated              | Forecast finish {date} · this board has no end date                                                                                                                                               |
| Headline, no rate                    | Headroom {N} MD                                                                                                                                                                                   |
| Headline, over quote                 | Over quote by {N} MD                                                                                                                                                                              |
| Headline, nothing burned             | No DevOps effort matched yet · {N} MD quoted                                                                                                                                                      |
| Headline, no extract                 | No DevOps extract imported yet                                                                                                                                                                    |
| Figure labels                        | Quoted · Planned · Earned · Burned · Burn rate                                                                                                                                                    |
| Figure sources (title / description) | from {N} linked quotation\|quotations · sum of board estimates · plan % done × estimates · DevOps stories done · last 4 weeks of closed dates · import history slope · no rate yet                |
| Unpriced                             | — (accessible: not priced yet)                                                                                                                                                                    |
| Chips                                | {quotation} · {WO} · Pipeline · Quotation removed · {name} · Archived · {name} · Descoped · +{N}                                                                                                  |
| Buttons                              | Burn-up · Link a quotation · Unlink                                                                                                                                                               |
| Panel headings                       | Burn-up · Figures · Linked quotations · Also in this delivery group                                                                                                                               |
| Panel figures                        | Quoted MD · Quoted € (information only) · Planned MD · Earned MD · Burned MD · In flight MD · Backlog MD · Remaining MD · Burn rate · Plan end · Forecast finish · Board planned MD · Left · Over |
| Missing estimates                    | {N} item\|items have no estimate, so Planned and Earned undercount.                                                                                                                               |
| Chart labels                         | Actual · Planned · Backlog {N} MD · Quoted {N} MD · Today · Plan end {date} · Forecast finish {date}                                                                                              |
| Chart summary                        | {B} MD burned of {K} MD backlog at {R} MD a week; forecast finish {date}, {N} weeks after the plan end.                                                                                           |
| Link picker                          | Search by name or Work Order · No quotation matches “{q}” · Also on {board}                                                                                                                       |
| Delivery group note                  | This board shares a delivery group with {N} other board\|boards, so burn is counted once for all of them.                                                                                         |

### 11.10 Tooltips

| Target               | String                                                                                                                                                                                                                                                                 |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bar                  | #{num} {name} / {start} – {end} · {N} working day\|days / {status} · {P}% / Owner {person} · Co-owner {person} / Late by {N} working day\|days / Baseline “{name}”: ends {N} working days earlier\|later / On the critical path / {N} dependency\|dependencies not met |
| Milestone            | #{num} {name} / Milestone on {date} / {status} / Late by {N} working days                                                                                                                                                                                              |
| Summary bar          | {name} / {start} – {end} · {N} working days / {P}% done · {done} of {total} items completed                                                                                                                                                                            |
| Header label         | Zoom to {month year} · Zoom to {year}                                                                                                                                                                                                                                  |
| Today pill           | Today, {date}                                                                                                                                                                                                                                                          |
| Derived cell         | Calculated from sub-items                                                                                                                                                                                                                                              |
| Grip, sorted         | Turn off sorting to drag rows                                                                                                                                                                                                                                          |
| Late flag            | Late: past its end date and not completed                                                                                                                                                                                                                              |
| Violated predecessor | Not met: starts {N} working day\|days before #{pred} allows                                                                                                                                                                                                            |
| ADO link             | Open work item {id} in Azure DevOps                                                                                                                                                                                                                                    |

### 11.11 Legend

To start · In progress: filled to % done · Completed · On hold · Milestone · Late: past
its end date and not completed · Baseline · Critical path: no slack · Strict dependency: the
successor keeps the gap · Flexible dependency: the successor moves only when the link
breaks · Not met: the successor starts too early · Today · Colour: status | group | none ·
(Status) To start · In progress · Completed · On hold · (Group) each group's name ·
(None) Every item uses one colour.

### 11.12 Accessible names and announcements

| Key                 | String                                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------- |
| Bar name            | #{num} {name}. {start} to {end}, {N} working days. {status} {P}%. Owner {person}. Late. On the critical path. |
| Bar instructions    | Arrow keys move by one working day. Shift with arrow keys changes the end date. Enter opens details.          |
| Move                | Moved #{num} to {start} to {end}.                                                                             |
| Resize              | #{num} now ends {end}, {N} working days.                                                                      |
| Cascade             | {N} items moved to keep their dependencies.                                                                   |
| Drag start / cancel | Moving #{num}. Escape cancels. · Move cancelled.                                                              |
| Row move            | Moved #{num} into {parent}, position {i} of {n}.                                                              |
| Selection           | {N} row\|rows selected.                                                                                       |
| Filter              | {V} of {T} rows shown.                                                                                        |
| Sort                | Sorted by {column}, ascending\|descending. · Sorting off.                                                     |
| Zoom                | {Scale} scale, zoom {Z}.                                                                                      |
| Splitter            | Table width {W} pixels.                                                                                       |
| Loading             | Loading board · Board loaded · Loading boards · {N} boards loaded                                             |

---

## 12. Do and do not

**Do**

1. Take every colour from a token; the `--tl-group-*` set is the only new palette.
2. Draw status with shape (outline, track + fill, solid, hatch) and say it with a word
   and icon in the table.
3. Keep one 2D scroller per board; table and Gantt panes are two blocks in it, rows at
   fixed heights so they line up.
4. Build overlays in the top layer: `<dialog>` for the drawer, `popover` for menus,
   pickers, tooltip, selection bar and toasts.
5. Gate anchor positioning behind `@supports (anchor-name: --a)` with a fixed fallback.
6. Give every drag a button or keyboard twin and an Esc that writes nothing.
7. Render nothing editable for readers: no grips, handles, editors or `draggable`.
8. Render nothing commercial for timelines-only users: no strip, chip, column or fetch.
9. Use the house focus rings and add selectors to `recipes.css` through the lead.
10. Measure contrast on painted pixels in both themes before calling a state done
    (DESIGN rule 12), and scroll the board in a real viewport (sticky parts).
11. Write every reduced-motion variant next to its motion.
12. Write header comments that argue the non-obvious (house style), e.g. why the Gantt
    has exactly one scroll listener (its proxy bar, §3.3).

**Do not**

1. Do not use `.eyebrow`, uppercase labels or any kicker above a heading.
2. Do not add a coloured `border-left`/`border-right` above 1px anywhere (the house
   Banner is the only one on these screens, reused as is).
3. Do not put indigo on anything that is not interactive: the today line, statuses,
   group colours, headings and figures stay off it.
4. Do not fill chips or pills by status, and do not add a status hue outside Colour by's
   four aliases (RQ-0006: bars and the status icon only, shape and word kept); red means
   late or not met, nothing else.
5. Do not put text on a bar fill or a hatch.
6. Do not use `--c-text-faint` for text inside table rows.
7. Do not add `transition: all`, animate layout properties, or listen to `scroll`.
8. Do not use spinners in content; skeletons only. The only spinner is the house
   button `.is-loading`.
9. Do not open a modal where a popover or inline edit does the job (baseline naming,
   shift dates, filters, colour pick are popovers).
10. Do not show toasts while the drawer is open; use its status line.
11. Do not write dark values in the dark blocks of `tokens.css`.
12. Do not import from `src/features/plans`; copy (D23).
13. Do not pin a computed h1 in tests; pin the tablist, the toolbar's labelled group or
    the treegrid's label (DESIGN "A computed headline breaks every test").
14. Do not show €0 for an unpriced figure; show "—".
15. Do not use a CDN font or a font other than IBM Plex Sans.

---

## 13. Deviations from plan.md §7 and contract gaps

| #   | Plan says                                                                            | This document                                                                                                                              | Why                                                                                                                                                                                               |
| --- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | §7.5: write `--tl-*` dark values twice, in `[data-theme='dark']` and the media block | One `light-dark()` line per token in `:root`; dark blocks untouched                                                                        | `tokens.css` retired the double-write after it drifted; its dark blocks hold only shadows and `tokens.test.mjs` asserts their sets match. DESIGN.md rule 2 is stale on this; the values file wins |
| 2   | §7.4: today line in the accent-ink token                                             | `--tl-today` = `--c-text-muted`, plus a keyline pill                                                                                       | Indigo means interactive and nothing else (DESIGN colour strategy); the house Gantt already draws today in muted ink                                                                              |
| 3   | §7.7: Tab / Shift+Tab in a row menu indents / outdents                               | Alt+Shift+→ / ← in the grid, plus menu items                                                                                               | Tab must leave a menu (menu.md); binding it to restructuring makes the menu a trap and turns a stray Tab into an edit                                                                             |
| 4   | §3.6: splitter 160–640                                                               | 160–640 below 2560, 160–960 from 2560; defaults 400 / 576 / 640 / 720 (the first build used 536, which left no room for Owner beside Name) | At 3440 a 640 cap leaves the table at a quarter of the board while the Gantt has 1800px; 720 fits Start and End beside it                                                                         |
| 5   | §7.5: reuse `Toast` / `useToast`                                                     | `ui/TlToasts`, one region, house geometry, no coloured edge or tint                                                                        | The house toast has no action slot (Undo, Retry, Restore are required by §3.7–3.9) and its info register spends indigo on a non-interactive surface with a 3px coloured edge                      |
| 6   | §7.5: `SaveStatus` if its props fit                                                  | `ui/SavePill` copying `.savestate` geometry                                                                                                | `SaveStatus` reads cockpit persistence events; Timelines has its own queue and states                                                                                                             |
| 7   | §7.2 overlay list                                                                    | `saved` events never toast                                                                                                                 | DESIGN motion: "Saving is a record, not a toast"                                                                                                                                                  |
| 8   | §7.4: arrows only; bars unspecified in colour                                        | Bars take the hue of the person's Colour by mode (Status default, Group, None; RQ-0006); status stays shape                                | Gives the Gantt its data series without colouring status; the 8 hues are contrast-checked on every row ground                                                                                     |
| 9   | §5.4: burn-up "forecast"                                                             | A labelled Forecast finish rule, no forecast line                                                                                          | The house burn-up dropped the forecast line on the user's judgement; the headline date still gets a mark                                                                                          |
| 10  | §3.6: two-row header per scale; house Gantt has a separate marker row                | 56px header (24 + 32), today pill inside the lower row                                                                                     | Keeps the table and Gantt headers equal so row 1 aligns in both panes                                                                                                                             |
| 11  | §7.2 Split shows the table's columns                                                 | Split renders the visible columns that fit, then "+N columns"                                                                              | One `hiddenColumns` list (ViewPrefs) serves both layouts without a contract change, and the Gantt keeps ≥55% of the width (the UF failure was a table that ate the Gantt)                         |
| 12  | §3.13: late applies to containers (UF)                                               | Followed; DESIGN's read-only Gantt marks late on leaves only                                                                               | Plan's acceptance is UF parity                                                                                                                                                                    |
| 13  | D5 labels vs cockpit `STATUS_LABEL` ("Not started", "Done")                          | D5: To start, In progress, Completed, On hold                                                                                              | One vocabulary with UF; the copied `describeTask` takes the module's labels                                                                                                                       |
| 14  | §3.2: portfolio toolbar has − Month ⌄ + · Today · Fit                                | Portfolio fits the whole span to the width on load; no zoom, scale, Today or Fit controls in v1                                            | Cut for the overnight time box. The portfolio is a read-only overview of 16 boards, which fits at a readable scale; a multi-year portfolio would need the controls (backlog)                      |
| 15  | Time machine as its own page (RQ-0004)                                               | A docked panel beside the board, a history graph and ghost-bar preview; the page redirects (§3.7)                                          | Seeing what a restore would move on the board itself, without leaving it; whole-board restore only, no selective revert                                                                           |

**Contract gaps for the state layer** (`src/features/timelines/state/types.ts`), each with the
fallback the views use until it lands:

1. `conflict` carries no retry. Add `retry?: () => void`; until then the toast has no
   "Use mine" action and the user re-enters the value.
2. Moving a start past the end shifts the end with an Undo toast (§3.4), but no event kind
   exists. Add `{ kind: 'end-shifted'; rowName: string | null; end: string; days: number;
undo: () => void }`; until then the view toasts from the `updateField` result.
3. `cascade` carries no moved ids, old dates or depths, which the ripple needs. Add
   `rows: { id: string; from: [string|null, string|null]; depth: number }[]`; until then
   the Gantt diffs the previous and next `rows` maps and computes depth from `deps`.
4. `ViewPrefs` has no scroll memory per view and zoom (§3.6). Add
   `scroll: Partial<Record<string, number>>` keyed `${view}:${scale}:${zoom}`.
