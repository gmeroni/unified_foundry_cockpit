# UX audit: the Financials workspace (December 2026)

**Scope.** Team (`/`, the gap heatmap, and `/?view=roster`), Quotations
(`/demand`), Contracting (`/contract`), Roadmap (`/roadmap`) and Financials
settings (`/data`). It was walked as the delivery lead in PRODUCT.md would walk
it, at 1440 and 1920 wide, in light and dark. The data was the committed demo
seed plus two staged shapes: the 2026-09-11 incident (every roster row moved to
Q4.26, every cell left in Q3.26) and a quarter with demand and no roster.

**Method.** This is an impeccable critique, run as two isolated assessments.
Assessment A was a design review of screenshots and source. Assessment B was the
`impeccable detect` scan of the five feature folders. One author then put the
two together and checked each claim against the code before ranking it.

**Evidence.** Screenshots live outside the repository under `C:/tmp/ux-financials/`:

- `seed-<page>-<width>-<theme>.png`: the seed, every page.
- `orphan-<page>-1440-light.png`: the incident shape.
- `polish-<page>-1440-<theme>.png`: the pages after the fixes below.

They are not committed. Every finding below names its file.

**What the captures did not cover.**

- A fully empty dataset. The capture's second store write timed out on the dev
  server, so the empty-dataset walk rests on code reading
  (`EmptyState` branches) and not on screenshots.
- 3440 ultrawide. There is no capture at that width.

## Score

| #   | Heuristic                       | Score     | Key issue                                                                                                                                                                                                                                       |
| --- | ------------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Visibility of system status     | 3         | The Saved pill and the quarter eyebrows work. Which pages the quarter scopes is still not legible (Contracting says "Q3.26" with no picker; Roadmap says "Full horizon").                                                                       |
| 2   | Match with the real world       | 2         | Arithmetic that did not hold up: the hero said "one hire each" for roles short by 1.97 and 1.83 FTE, and a trend reading −4.65 → −4.15 was labelled "Better by the end". Engine vocabulary ("foot", "project-quarters") appears in reader copy. |
| 3   | User control and freedom        | 2         | Settings writes on blur, for everyone, and an export is "the only undo this screen has" (its own hero says so).                                                                                                                                 |
| 4   | Consistency                     | 2         | The picker says "Q3 2026" and every other surface says "Q3.26". Not priced is "—" on a quotation card but "€0" in the Quotations hero and ledger.                                                                                               |
| 5   | Error prevention                | 1         | No Financials page reads the person's grant. A view-only user gets live inputs and is refused only after the edit (`src/state/writeScope.ts`).                                                                                                  |
| 6   | Recognition over recall         | 3         | Legends are thorough. The quotation row's "+" (include in the combined team, `ProjectCard.tsx`) reads as "add". The Roadmap's funding codes had no key (fixed).                                                                                 |
| 7   | Flexibility and efficiency      | 3         | The keyboard grids, search, expand/collapse all and `?view=` deep links are strong.                                                                                                                                                             |
| 8   | Aesthetic and minimalist design | 1         | Every page restates its claim three to five times. Contracting explains "€0 because no project carries a client estimate" in the hero, the caution banner, the year foot, the quarter foot and the Work Order foot.                             |
| 9   | Error recovery                  | 3         | Refusal copy comes from one function and states the cause and the remedy.                                                                                                                                                                       |
| 10  | Help and documentation          | 3         | Inline footnotes everywhere, if anything over-supplied.                                                                                                                                                                                         |
|     | **Total**                       | **23/40** |                                                                                                                                                                                                                                                 |

**Design specificity.** The work is authored, not generic. It has the mesh hero
over a navy figure card, computed claim headlines, keyline product tables, a
hatch for pipeline and navy claim rails. It breaks its own contract (DESIGN.md,
"Marketing language above the fold. Product language everywhere a figure
lives") in two ways:

- The persuasion register spreads down the page, and every band argues again.
- Two working surfaces, Quotations and Settings, do not open on their
  instrument.

**Detector (Assessment B).** It made three `side-tab` warnings and nothing else:

- `src/features/team/roster/capacity.css:491` is the quarter column's 2px rule
  in a dense grid. It is a structural separator and the warning is a false
  positive.
- `src/features/demand/ProjectAttributeBar.css:150` and `:258` are 3px
  tone-coded rules on attribute chips. They are not decoration, because the tone
  is restated in the chip's text. They can stay.

Contracting, Roadmap and Settings scanned clean.

## Ranked fix list

`SHIPPED` means fixed in this pass. `POLISH` means scope-safe and not yet done.
`DECISION` changes what users see beyond copy and layout, or moves a pinned
figure, so it is the product owner's call.

### Team (`/`, `/?view=roster`)

1. **SHIPPED (PR #112). The orphan warning did not reach the landing view.**
   `OrphanBanner` lived in the roster body. On the incident shape the gap view
   opened on "Nobody is staffed in Q3.26" beside 142 cells that staffed it
   (`orphan-gap-1440-light.png`). It now renders on the Team page above either
   view, and its action opens the roster view on the broken quarter. Both
   backlog items (this warning, and the "not staffed yet" panel, which already
   existed as `UnstaffedQuarter.tsx`) are closed.
2. **SHIPPED (PR #112). An unstaffed quarter still had a red worst cell.** The
   hero blanked supply and net gap but printed "−4.3 FTE" under "Worst cell"
   beside "no roster, so no gap to state".
3. **SHIPPED (PR #121). Hire arithmetic.** The lede said "three roles are short in
   consecutive months — one hire each", over roles short by 1.97 and 1.83 FTE.
   The rail beside it said "the fix is two hires, not five". The copy now counts
   standing gaps and roles to staff, and claims no head count the data cannot
   support (`cockpitModel.ts`, `ShortfallRail.tsx`).
4. **SHIPPED (PR #121). "Better by the end" over a −4.15 FTE month.** The footer's trend
   cell now states a direction and a size ("Up 0.5 by the end")
   (`GapHeatmap.tsx` `trendWord`).
5. **SHIPPED (PR #126). The orphan banner's prose is a wall.** On the incident shape the
   detail paragraph lists every week of three people before the cell grid lists
   them again (`capacityModel.ts` `orphanReport`). Past three cells a person
   now reads "holds N FTE-weeks across N week cells, first to last", and the
   grid carries the weeks.
6. **POLISH. The roster view keeps the gap view's hero.** "July is short three
   skills" sits over the weekly grid, so the roster's own claim lives in the
   rail and the grid starts about 520px down (`TeamHero.tsx`).
7. **POLISH. The rail ranks cells, not roles.** Rows 01/04 and 02/03 are the
   same role in adjacent months. Rank by role with the months inline.
8. **POLISH. The Add resource form is preset to Platform / Solution
   Architect.** This invites mis-filed people. Use a "Choose a skill"
   placeholder and keep Add disabled until one is chosen. Input semantics belong
   to a11y-audit: coordinate first.
9. **SHIPPED (PR #121).** `trendWord`'s "Closing every month" and "Widening
   every month" assumed a shortfall, so a growing surplus read as "Closing".
   They now use the same direction-and-size wording ("Up 0.4, every month").

### Quotations (`/demand`)

10. **DECISION. Not priced is shown as money.** With no client estimate the
    hero reads "Quarter estimate €0", the ledger reads "Client estimate €0", and
    a red "Variance −€618,480" sits beside it. PRODUCT.md says "Not priced yet
    is an em dash, never €0". The band's own caption calls the variance "the
    cost restated rather than an overrun", yet `QuarterLedger.tsx` paints it as
    a deficit. These figures are pinned on purpose in `e2e/money.spec.ts`
    (`demand`) and `quarterScopeEscape.test.tsx`, and those pins say a figure
    leaving the page is a deliberate re-pin. That makes this the owner's call,
    not polish. Recommended: em dash for the estimate and the variance when 0 of
    N are priced, and no deficit ink on a variance that only restates the cost.
11. **POLISH. The list starts about 1000px down at 1440.** The hero, the band
    claim and the ledger all say "no client estimate" before the first card.
    Move the quarter ledger band below the list, or fold its figures into the
    hero.
12. **POLISH. The "+" on every card is unlabelled.** It toggles "include in
    the combined team" (`ProjectCard.tsx`). Give it a text label or a pressed
    chip ("Combine").
13. **POLISH. The "Five skills carry 88%" rail renders half-width.** Its right
    half is empty at 1440 and 1920 (`seed-demand-1440-light.png`). Pair it with
    the roll-up table.
14. **POLISH. The "off list" badge has no visible explanation.** It lives in
    the tooltip only.

### Contracting (`/contract`)

15. **SHIPPED (PR #121). A double hairline between the year ledger and the banner.** Two
    soft bands in a row each drew a rule, with a margin between them. The seam
    was fixed for funding over year only (`fundingLedger.css`). It is now one
    rule in `components/ui/page.css` (`.band--soft + .band--soft`), so every
    pair of soft bands shares one line.
16. **POLISH. Five explanations of one zero.** With no client estimate,
    replace the caution banner and the three ledger footnotes with one
    sentence. The hero already carries the argument. Same finding as Roadmap
    (19).
17. **POLISH. "Thousands of euro" sits over "0.0" values and an "€0" total in
    the same table** (`PortfolioRead.tsx`).
18. **POLISH. The Override input's placeholder reads "€0"**, which looks like
    a value. Use an empty placeholder or "No override".

### Roadmap (`/roadmap`)

19. **POLISH. The same four counts appear three times:** hero, states table,
    rail table. The rail says "Descoped or archived" where the table says
    "Descoped". Keep one table.
20. **SHIPPED (PR #121). The funding codes had no key.** CO / GR / VA / DA sit in every
    row's name, in the funding colour, and only a hover title explained them.
    The legend now keys the sources the rows wear.

### Financials settings (`/data`)

21. **POLISH. The controls start about 1180px down, all collapsed.** A hero, a
    read-only rate ladder (which repeats panel 02) and a save-cost strip come
    first. Import / Export / Reset is panel 06, at the bottom. Open on the
    panels, keep the save-cost strip and drop the duplicate ladder.
22. **POLISH. Engineering copy.** "Twelve controls are switched off … eight
    blocked removals and four ends of a reorder" (`dataModel.ts`).
23. **DECISION. Global edits with no undo.** Rate-card and skill edits write
    for everyone on blur, and an export is the only way back. A confirm that
    states the blast radius ("moves €X across N projects"), or an undo of the
    last write, would change what users can do.

### Cross-page

24. **DECISION. View-only grants see editable controls.** No Financials page
    reads the grant. The store refuses the edit after it is typed
    (`writeScope.ts`), so a viewer meets live inputs, Add buttons and rate
    fields that all fail. PRODUCT.md already says hiding the control is
    presentation and the endpoint decides, so this is scope-safe in principle.
    But it touches every input on five pages and the a11y-audit stream owns
    input semantics. It needs one owner and the user's go-ahead on how a
    read-only page should look (disabled controls, or plain text).
25. **POLISH. One quarter label.** The picker says "Q3 2026" and every other
    surface says "Q3.26".
26. **POLISH. Repeated claims.** One claim per band, and rail tables that do
    not restate tables (Contracting 16, Roadmap 19, the Team rail 7). This is
    the biggest single lift to heuristic 8.

## Personas

- **The lead on a 3440 screen, forty visits a day.** Restated claims cost this
  reader the most: three paragraphs to scroll past before the grid, on every
  visit. The half-width Quotations rail and the space under the gap table
  already waste width at 1920. Ultrawide was not captured.
- **A teammate with a view-only grant.** Every roster cell, override field,
  rate and Add button looks editable, and the first keystroke is refused after
  the fact (24).
- **The same teammate reading the copy.** It uses the engine's vocabulary
  ("foot", "project-quarters", "tolerance band", "net pipeline") without a
  plain-language line beside it.
