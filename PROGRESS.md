# Redesign progress

## Picking this up in a fresh session — start here

Working tree is **clean**; **54** commits on `worktree-cockpit-sheet-redesign`,
nothing pushed, nothing merged to `main`. `origin/main` is `eaf7c6f` and is
already a full ancestor, so there is nothing to rebase.

The "Commits so far" ledger below lists **34** of those 54 — the Stripi era,
down to `f8793dd`. The 20 beneath it are the superseded Carbon/drench phase,
and they are still on the branch. Earlier versions of this file said "32
commits" and meant the ledger, not the branch.

**Read, in this order:** this file, then `DESIGN.md` (especially the twelve
"Rules that are arguments" — each one cost something), then
`design/BRIEF-stripi.md` if you are touching the mockups.

**The serial gate run has now happened — 2026-10-02.** Every number written
in this file before that date was measured by one agent against a tree up to
four others were editing concurrently. The numbers below are the first taken
on a clean, quiet tree with nothing else holding a slot, which is what turns
thirty-three separate claims of green into one.

```bash
npm test                 # 76 files / 1488 passed / 20 skipped          GREEN
npm run lint             # clean                                        GREEN
npm run build            # clean, 14 routes                             GREEN
npx playwright test      # 72 passed / 1 skipped, exit 0                GREEN
                         # 4.0m here, 6.9m on the first run.
                         # NOTHING ELSE MAY HOLD A next dev SLOT.
node design/contrast.mjs            # 0 failing, 36 screen-themes       GREEN
node design/contrast.mjs _selftest  # exactly 5 per theme, all 5 classes GREEN
node design/measure.mjs             # 0 problems, 17 screens            GREEN
```

`npm run build` runs `npm run typecheck` itself — all three `tsc` projects —
so the separate `npm run typecheck` this file used to chain ahead of it is a
second copy of one gate, not a second gate.

**34 screen-themes was stale; the real number is 36** — 18 sheets x 2 themes,
with `03-estimates-cohere` excluded by name as documented below. The alarm
this file wanted is a count that goes _down_, because that means a sheet
stopped being reached. It went up.

`design/contrast.mjs` needs a static server first:
`npx serve --listen 4321 design/mockups`. With nothing listening it **hangs on
fetch rather than skipping**, which reads as slow rather than broken. And do
not chain it with `&&` — it exits non-zero by design on `_selftest`.

**It came back 3 failed / 69 passed / 1 skipped in 6.9m. All three are now
fixed, and the re-run is 72 passed / 1 skipped / 0 failed, exit 0.** None of
the three was a money-model bug, and no euro figure moved in any of them.

**What they cost, as the argument for this gate existing.** Three defects,
all in e2e, all in files whose owning commits reported `npm test`, typecheck,
lint and build clean — because not one of those four gates runs a browser.
`9a01276`'s own message says `e2e/fixtures.ts` was left untouched so the
landmark would resolve: right about that file, and unaware of two others.

1. **`concurrency.spec.ts:69` — the spec, not the app. FIXED.**
   `getByText(MARKER)` became a strict-mode violation when the rebuilt card
   summary started printing project names in its generated prose: the marker
   resolved both to `.fig__n` ("2 projects · Fathom Analytics and Renamed by
   the …") and to the card's own name cell. Both matches proved the rename
   arrived, so it was an ambiguous locator and never a failed assertion — the
   THIRD source of the clash that file's header already documents twice. Now
   `{ exact: true }`, and deliberately not the name cell's class: that file
   commits itself to role and accessible name over CSS, and the prose line can
   never equal the marker exactly because it always carries its own count.
2. **`estimate-edit.spec.ts:58` — the spec, and it was pinning the defect.
   FIXED.** It asked for a `region` named /estimate summary/ and for the
   string `ACTUAL\n€618,480`, and burned its full 90s timeout when neither
   answered. Both were the band `9a01276` removed ON PURPOSE: "Estimate €0 ·
   Actual €618,480 · Variance -€618,480" is correct arithmetic across two
   measurement bases and reads as a catastrophic overrun on a quarter nobody
   has quoted. So this was the app being right and the spec pinning the bug by
   its copy — not the accidental a11y regression it looked like.

   Re-pointed at a reading-order substring of `main`
   (`Internal cost\t€618,480` → `…€611,010`). That is the move
   `money.spec.ts`'s demand-band and contract-hero tests had already made, for
   the same reason — the band is the shared `Band` primitive and its
   `<section>` is named by its own computed claim, so there is no stable
   accessible name to select on — and both of those tests also say in so many
   words not to restore a synthetic name to make a locator look stronger. The
   two euro figures are unchanged.

3. **`money.spec.ts` on `data` — a screen started printing money, no euro
   figure moved. RE-PINNED, deliberately.** `MONEY.data` held the empty array
   from when that view was a settings form; `b051b26` rebuilt it around the
   rate card and the two cost tiers. The nine figures were each traced to
   somewhere that already computes and pins them before the array was touched:

   - `€380 … €1,100` — the band's span claim, `views/Data/index.tsx`
   - `€380 €500 €800 €900 €1,100` — the ladder ascending, `RateLadder.tsx`;
     `rateCount` 5 and `rateSpan { min: 380, max: 1100 }` in
     `views/Data/dataModel.test.ts`
   - `€300,080` = `cost.baselineValue` (375.1 MD × €800) and `€318,400` =
     `cost.flexValue` (636.8 MD × €500) — both in `engine/oracle.test.ts`,
     rendered by the rate-card prose in `dataModel.ts`

   So the screen computes no euro figure of its own, which is the property
   worth pinning about a reference screen. `cockpit`, `capacity`, `demand`,
   `roadmap` and `contract` all pin **unchanged**, as do the funding
   breakdown and both basis specs.

   **€318,400 is seed-only, and the pin says so.** `dataModel.ts` branches on
   `flexValue === 0`; the live store takes that branch because no quarter
   there has ever crossed the man-day pool. See [[cockpit-tiering-dormant]]
   territory — the seed crosses it, so only the seed renders this figure.

**After those:** the whole-branch review, then
`superpowers:finishing-a-development-branch`. Pushing, opening a PR and
merging are the user's calls and have not been authorised.

### Hazards this worktree invented for itself

Five agents shared one checkout. All three of these cost real time:

- **The git index is shared.** `git add <paths> && git commit` commits the
  _index_, not the paths — it swept five of another agent's staged renames
  into one of my commits. Read `git diff --cached --name-status` immediately
  before every commit, or scope with explicit paths.
- **`next dev` is one server per project directory, not per port.** While any
  agent holds it, `npm run test:e2e` aborts at `webServer` for everyone and
  reports **0/0 rather than failing**. `next start` on another port does not
  take the slot. `TaskStop` does not free it — `npx` spawns a grandchild;
  use `Get-NetTCPConnection -LocalPort <n> -State Listen` then
  `Stop-Process -Force`.
- **`.next/` is shared too.** `next build` and `next dev` write it, so a
  build recompiles under whoever is serving.

Also: **do not use `preview_start`** — it runs against the primary checkout
and ignores the config name it is given (it started a second `next dev` on
3000 when asked for an attach-only entry on 5290). Mint fresh cookies;
`.playwright-auth/*.json` is stale and returns a 303 that looks exactly like
a wrong secret. A valid cookie can work through `fetch` and still 303 through
Git Bash `curl`.

---

Branch `worktree-cockpit-sheet-redesign`. Nothing pushed; nothing merged to
`main`. Updated as work lands — if a line here disagrees with the code, the
code is right and this file is stale.

**Baselines, all from the serial run of 2026-10-02:** `npm test` **76 files /
1488 passed / 20 skipped** · lint clean · build clean, 14 routes ·
`design/contrast.mjs` **0 failing over 36 screen-themes**, and its `_selftest`
still finds exactly its 5 planted failures per theme · `design/measure.mjs`
**0 problems over 17 screens** · `npx playwright test` **72 passed / 1 skipped /
0 failed**, exit 0 — three failures on the first run, all three fixed, all three
named above.

The "73 files / 1432 passed" and "all 8 mockups" that stood here predate the
last four views and ten of the sheets.

---

## Where we are

| Phase                        | State                                                                    |
| ---------------------------- | ------------------------------------------------------------------------ |
| 0 · Product truth, direction | **done** — `PRODUCT.md`, `DESIGN.md`                                     |
| 1 · Mockups, 8 screens       | **done** — both themes, three widths, gated                              |
| 2 · Foundations              | **done** — tokens, frost removal, shell, primitives, typeface            |
| 3 · The views                | **done** — 7 of 7, every one committed                                   |
| 4 · Capability               | partly, as riders on the views                                           |
| 5 · Verification             | serial gate run **done** 2026-10-02; the whole-branch review has not run |

### Phase 3, view by view

| View                                    | State                                                                                                        |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| App shell + nav                         | **done** `0987fd2`                                                                                           |
| Shared page primitives                  | **done** `1a44c28`                                                                                           |
| Cockpit                                 | **done** `786d185`                                                                                           |
| Team Capacity                           | **done** `8213e47`                                                                                           |
| Contract & SOW                          | **done** `02841aa`                                                                                           |
| Data & Settings                         | **done** `b051b26`                                                                                           |
| States, refusals, `/admin`, error pages | **done** `cdb7e94`                                                                                           |
| Shared reconciliation pass              | **done**                                                                                                     |
| Project Estimates                       | **done** `9a01276` — it is the `/demand` route, under `src/views/Demand/`; there is no `src/views/Estimates` |
| Roadmap                                 | **done** `36dfa44`                                                                                           |

**The merge gate is open and already absorbed.** `worktree-cockpit-ui-four`
merged to `main` as `eaf7c6f` (PR #11), and `origin/main` is a **full
ancestor** of this branch — verified with `git merge-base --is-ancestor`. So
there is nothing to rebase and no conflict surface: the Demand and Roadmap
work this plan routed around has been in the tree the whole time it was being
routed around. Every view agent was told that directory was owned by an
unmerged branch; that was over-cautious rather than wrong, and the cost was
one dead `--segbar-h` and ~20 unrenamed `variant` call sites, both now in the
Estimates brief.

All seven views are committed, Estimates included (`9a01276`), and the serial
full-suite run has happened. What remains: the whole-branch review, then
`superpowers:finishing-a-development-branch`.

**The three things the serial run had to settle — all three settled,
2026-10-02.**

1. **Both `e2e/fixtures.ts` landmarks resolve.** The sweep reached all six
   routes in both themes and every `smoke.spec.ts` landmark passed, so the
   two unmerged re-pins did not collide. One landmark **did** turn out to be
   dead, but not in that file: `estimate-edit.spec.ts` asks for a `region`
   named /estimate summary/ and nothing answers. Fifth instance.
2. **No euro figure moved.** Five of the six route pins hold exactly, and so
   do the funding breakdown and both basis specs. The one failure is `data`
   gaining nine figures where it pinned none — a screen that started
   printing money, which is a different thing from a figure that changed.
3. **The sweep went up: 1188 → 1346 pairs per theme**, and no route lost
   any. `demand` 142 → 225 and `roadmap` 38 → 113 are the Estimates and
   Roadmap work arriving. Nothing went down, so no route stopped being
   reached.

**And a measured bound on what that sweep is worth.** `e2e/contrast.spec.ts`
loads each route once and measures it **at rest**. Driven by hand with every
card on `/demand` expanded, the same probe scores **760 pairs against the 142
the sweep records** — so on that route the gate sees roughly a fifth of the
text, and it found a real failure in the other four fifths.

**That denominator has since moved to 225** (serial run, 2026-10-02), so the
ratio is no longer a fifth and the honest thing to say is that nobody has
re-measured it. The 760 was taken on the pre-Estimates build; dividing the
old numerator by the new denominator would be modelling, which is rule 5 of
the list at the bottom of this file. Re-drive it before quoting a ratio. Its own header
says it cannot see behind a click; this is the number attached to that
sentence. Every drawer, dialog, menu, validation message and error state in
the app is in the same blind spot. Closing it means driving interactions
rather than loading pages, which is a different kind of spec and a real cost;
knowing the ratio is the prerequisite for deciding whether to pay it.

**The merge gate is open.** A paragraph here used to say it was shut — that
`main` was still `a017d9e`, and that Estimates and Roadmap could not start. It
contradicted the section above, which is the correct one. Re-verified
2026-10-02: `main` is `eaf7c6f`, PR #11 is in, and
`git merge-base --is-ancestor main HEAD` passes. Nothing on this branch is
waiting on another branch.

---

## Commits so far

```
HEAD     fix(gates): the first serial run found three, and none was the money model
7dfed34  docs: a cold-start handoff, because this session is out of context
07b7966  fix(ui): a sticky rail was parking its own heading under the fixed nav
9a01276  feat(estimates): the drawer was the claim, and three words were the bug
c459466  docs: the contrast sweep sees a fifth of /demand, and now there is a number
b6572ad  docs(design): the fold claim was a drawing's number, and the eyebrow curve is confirmed
36dfa44  feat(roadmap): the cover strip was a slab, and two tags printed on top of each other
cc061be  docs: .next/ is a second shared resource and I never named it
b239728  docs(design): a class with no rule behind it is invisible to every gate
e21eec4  feat(gates): make the selector that keeps winning by accident declare its weight
279569b  docs(ui): warn at the trap, not only in the design doc
7989036  fix(ui): the hero's contrast stops depending on how long its headline is
b995459  fix(gates): my toast fix doubled the sweep, so it goes back where it belongs
d05273c  docs: every unblocked view is built; what is left is reconciliation and one serial gate run
8213e47  feat(capacity): surface the orphan check, and stop the grid shrinking as the window grows
cdb7e94  feat(states): eight refusal surfaces, three registers, and the ones nobody could reach
b051b26  feat(data): the settings screen stops asserting things the store does not do
02841aa  feat(contract): name the basis, because the page was printing two of them
29bdb5f  feat(gates): point the pixel probe at the real app, not just the mockups
1a44c28  refactor(ui): shared page primitives, so four views can be built at once
9da6f50  docs: a progress file, because the plan's ledger never existed
786d185  feat(cockpit): the view rebuilt, the heatmap made a table, and a sentence that reads the data
655cd77  feat(type): Geist out, IBM Plex in, via next/font/local
0987fd2  feat(ui): one page container, the IA split in the nav, and the primitives
41caa90  fix(cockpit): the ramp cap broke the ink flip it was meant to make safe
3ad85fc  fix(design): one nav box on every screen, and a better rule than the one I ruled
ff5de24  feat(design): the last three screens, and a theme override that ate its own modifiers
4f7b8f7  fix(design): the gate could not see an input, and the deck drew one meaning two ways
c6913a4  feat(tokens): port the app onto the Stripi system, and take the frost off
ebdb459  feat(design): give the stripi screens a theme toggle, and hide it from shots
6cc81b8  docs(design): rewrite DESIGN.md for the direction that actually shipped
2334ff5  feat(design): the Stripi dark theme, measured, plus the tokens.css port spec
a4110ab  feat(design): the Stripi direction, on Stripe's own two design languages
f8793dd  fix(gates): the checker could not see a gradient, and it under-reported again
```

---

## Running work, and the one resource that is exclusive

**Historical, and still the rule for next time — no agents are running now;
all of them landed.** Five agents shared this worktree, each owning one
directory:
`src/components/ui` + `src/styles` + `app/globals.css` + Cockpit (extraction),
`src/views/Capacity`, `src/views/Contract`, `src/views/Data`, and the
`app/` error / refusal / admin surfaces + `app/states.css`.

**`next dev` allows ONE SERVER PER PROJECT DIRECTORY, not per port.** Giving
each agent a different port was a coordination error of mine: the slot is
exclusive, and while any agent holds it `npm run test:e2e` aborts at
`webServer` for every other agent and reports 0/0 rather than failing. So:

- **The coordinator owns `npm run test:e2e` and the dev slot.** Agents ask for
  the slot; it is granted in turn. Nobody runs e2e.
- **Any shared dev server starts with `e2e/auth.ts`'s published
  `E2E_AUTH0_SECRET`**, so other agents can at least drive it read-only. One
  started with a different secret and every gated route refused the borrower —
  the cookie would not decrypt.
- **`.next/` IS A SECOND SHARED RESOURCE AND NOBODY NAMED IT.** `next build`
  and `next dev` write the same directory, so every `npm run build` run as a
  gate forces a recompile under whoever is holding the dev server. I told
  every agent to run `build` — correctly, it is the only gate that sees a CSS
  syntax error — and one agent ran it six times while another's server was up.
  Build once, and not while somebody else is serving. `next start` on a
  different port does **not** take the dev slot and is the right way to get a
  browser when the slot is held; it serves `.next/`, so do not build while it
  runs.

  This also undercuts an explanation I had been using. Three agents hit a
  `db/schemaParity.test.ts` PGlite boot timeout and one hit a vitest IPC
  crash, and I attributed all four to CPU contention. Some may have been
  `.next/` churning under a running server. I have no measurement either way —
  the point is that "contention tax" was a comfortable answer and I never
  asked _which_ resource.

- **`npm test` is advisory while a batch is in flight.** The tree carries four
  agents' uncommitted work; the stated baseline is the last _committed_ one and
  is not reachable until the batch lands. Agents run only the test files their
  own change touches; the coordinator runs the full suite against each landing.

---

## The app contrast gate is GREEN

`e2e/contrast.spec.ts` passes in both themes, **1346 pairs scored per theme**
across six routes (cockpit 189, capacity 437, demand 225, roadmap 113,
contract 148, data 234), and the fixture still finds exactly its planted
failures. Measured in the serial run of 2026-10-02; it was 1188 with demand
at 142 and roadmap at 38 before Estimates and the Roadmap strip landed.

The four pairs this section used to list were one decision and not four bugs.
**The eyebrow recipe took `--c-text-muted`.** `--c-text-faint` measures 5.08
on white — half a point in hand, and half a point does not survive a tint, and
a recipe applied by twenty-odd selectors in fifteen files cannot know its
ground. Measured A/B on the same pixel in the same run:
`.summary-drawer__teaser-label` went 3.93 → 9.09 light and 4.09 → 8.51 dark.
`src/styles/recipes.css` carries the whole argument, including why the sticky
footer cell is _not_ quoted with an after-number.

`.eyebrow--strong` went with it: it pointed at the token the base rule now
carries and had no call site anywhere.

**The gate had stopped being able to reach a route, and that is the finding
worth keeping.** `e2e/fixtures.ts`'s landmark for `data` asked for a heading
named "Data & Settings". That view's `<h1>` became a computed claim in the
rebuild, so no heading by that name exists any more and _every_ sweep aborted
at the sixth navigation, in both themes — not with "data has a failure" but
with "the landmark is not visible". It is a panel head now (`Work Order
registry`). Per-theme pairs went from the 810 in that spec's header to 1188.
A gate that cannot reach a page reports nothing useful about it; that is the
fourth time on this project and the first where a _fixture_ was the blind
spot rather than the probe.

---

## The reconciliation pass: done

All seven landed. No commit; the tree carries them.

- **The mesh's vertical axis is absolute.** `--mesh-ref: 322px` on `.hero`;
  every stop's radius and centre is `calc(var(--mesh-ref) * <its old
percentage>)`, horizontal untouched. Hero height no longer moves the
  eyebrow's ratio **at all** across a 451px spread — 4.84 at every compact
  height, 5.01 at every full one, where before it fell 4.84 → 4.40. `DESIGN.md`
  has the before/after table and the horizontal residual that is left.
- **The eyebrow recipe takes `--c-text-muted`.** See above.
- **`--c-hatch-*` is in `styles/recipes.css`**, with the `.rail` lazy re-point.
  Contract's four wearers consume it; it was never Contract's to own.
- **Five Contract sheets renamed** to the regions they style. `contract.css`
  declares what the five override, so it stays first in `app/globals.css`'s
  import block and the constraint is written above the block, where a filename
  cannot carry it.
- **`src/lib/words.ts`**, with `src/lib/words.test.ts`. Four view models
  collapsed onto it, not two: Capacity's and Data's copies were the same
  functions over a longer word list. The shared copy takes TWELVE, so
  `countWord(11)` reads "eleven" on the Cockpit and in Contract where it read
  "11". One test pinned the old cap and was pinning a cap rather than a
  behaviour.
- **`EmptyState` is left-aligned and has no `icon` prop.** Six call sites,
  none passed one, and the badge spent the system's one indigo on something
  non-interactive. `.dg__empty`'s `text-align: center` went with it, or the
  `<td colSpan>` would have re-centred the block.
- **`.ui-btn--icon` declares `background: transparent`.** It was falling
  through to Chromium's `buttonface` — `rgb(107,107,107)` in dark, glyph at
  3.24:1 — on every reorder arrow in the app, while the _disabled_ variant
  correctly declared transparent. `data.css`'s scoped stopgap is gone.

Raised by the views and **not** in that pass, each needing a decision rather
than an edit:

- **`.rail` and `.rank*` should join the extraction.** Two screens now draw a
  ranked list on the inverse surface out of one view's sheet. `page.css` says
  a rail is a layout slot and its content is the screen's argument — true of
  the content, not of the furniture.
- **`.dg__band` and `tfoot .dg__foot` wash non-interactive rows in
  `--c-accent`**, the one hue that means _interactive_ everywhere else.
  Shared with Demand and Contract, so it is a system-level call.
- **`.ui-banner` has no measure on its flex container**, only on the title and
  detail, so at 3440 the action sits ~1000px from the prose it belongs to.
- **`Toggle`'s off track is `--c-border-strong`**, a steel blue that reads as
  a second on-state beside the indigo; only the knob position separates them.
- **`Toggle` needs `ariaLabel`**, `MoneyInput` needs `id`/`describedBy`, and
  the visually-hidden selector list in `AppShell.css` wants to become a real
  `.sr-only` — it has four consumers and a three-item hardcoded list.
- **The read-only _mode_** (cells as values, not fields) needs `canEdit`
  threaded from `app/(cockpit)/layout.tsx`, which already computes it one line
  from the `isAdmin` it does thread. The refusal bar is the event, not the
  mode.
- **The refusal bar's correct home is a slot in `AppShell` above `<main>`.**
  It sits in normal flow today, so a reader 3,000px down a roster does not see
  it; the second channel is already in the sticky chrome.
- Two stale comments: `recipes.css` lists a now-dead `.capacity__stat-label`,
  and `lib/tint.ts`'s docblock says the capacity grid uses a tint it no longer
  uses. A third found during the pass: `.contract-hero__label` is in the
  eyebrow recipe's selector list and renders nowhere — the Contract hero was
  rebuilt around `PageHero`.
- **`listOf` (Capacity) and `listPhrase` (Data) are the same function under
  two names** and are the next `src/lib/words.ts` extraction. Left out
  deliberately: the hand-back named three functions, and a rename across two
  more directories is not a pure move.

---

## Known and not yet actioned

Carried deliberately. Each is a real thing somebody should do, not a worry.

- **Seven real client project names stay in the Roadmap comments. DECIDED —
  KEEP THEM, and do not "fix" this.** `roadmapModel.ts`, `RoadmapRow.tsx` and
  `index.tsx` explain the name-stem heuristic by naming the live initiatives it
  exists for, which is what makes the heuristic reviewable. The minifier strips
  comments, so `check:seed` is right that they are not a chunk leak. The eighth
  occurrence was different in kind — a rendered `title` tooltip, which DID ship
  in a public chunk — and that one is fixed in `72967b4`. The two cases are not
  the same decision and the gate correctly separates them.

- **No `--fill-*` tier in the app.** `DESIGN.md` separates 4.5:1 text inks from
  3:1 non-text fills; the app draws bars, chart series and KPI rules in the ink
  tokens. Adding three tokens without rewiring them seeds three dead tokens,
  and rewiring crosses the heatmap, the roadmap bars and the KPI rules. The
  heatmap ramp cap is exactly the failure that tier predicts. **Highest-value
  follow-up.**
- ~~**Pipeline's hatch is not implemented in the app.**~~ Done: `--c-hatch` in
  `styles/recipes.css`, four wearers on Contract. **Roadmap still has none** —
  its unpriced segments are drawn by `roadmapImage.ts`'s canvas `hatch()` for
  the export and by nothing in the DOM. That is the remaining half.
- **The 1.4.11 boundary fix is not universal.** The shared field, select and
  data input moved to `--c-border-strong`; ~7 per-view hand-rolled inputs still
  draw their boundary in the row rule at 1.23:1. Most are under `Demand/`.
- **26 call sites still say `variant="subtle"` / `"danger"`.** A three-entry
  alias table maps them; 20 are under `Demand/`. Staged rename, **no longer
  blocked** — the gate is open and `Demand/` has been in the tree all along.
- **`/admin` is a fourth page width.** Inline `72rem`, outside the `(cockpit)`
  layout, so it never had the shared container.
- ~~**`divergingTint` / `divergingTintStyle` in `src/lib/tint.ts` are dead.**~~
  Both are already gone from the file, and `tint.ts`'s header argues the
  absolute ramp that replaced them. `sequentialTintStyle` stays, with **two**
  live consumers rather than three — and its `hue` and `ceiling` parameters
  have gone with the docblock that explained them by naming the capacity grid,
  which does not import the module. That was the stale comment listed two
  sections up; it is fixed rather than carried.
- **`.heat-cell__sd-tag` is improved, not solved** — 3.85 on the demand ramp.
  Opacity cannot close it; the answer is a lower cap or a tag told apart by
  weight.
- **`.ui-banner`, `Field`/`SearchField` and `.layout` have few consumers.**
  `.layout` got its first in the Cockpit and was broken on contact, which is
  what an unexercised branch does.
- **The deck's form components are written twice** — `06-data-stripi`'s style
  block duplicates `08-system-stripi`'s. Deliberately not reconciled: the app
  is the destination and `src/components/ui/` supersedes both.
- **`03-estimates-cohere` is excluded from the contrast sweep.** It is the
  losing bake-off candidate, kept as dated evidence, and its six failures are
  drawn from Cohere's own published tokens. Check it by name.

---

## Things this work established, the hard way

Short list; the long version is `DESIGN.md`'s "Rules that are arguments" and
the commit messages.

1. **A gate that cannot see a thing reports zero, not a warning.**
   `design/contrast.mjs` has been wrong eight times. Three of those it was
   structurally unable to see the failure: a gradient ground, element opacity,
   an `<input>` value. The app's own contrast checks are token arithmetic and
   have the same gradient blind spot — a rendered-pixel gate is being built.
2. **A CSS syntax error is invisible to three of the four gates.** Test,
   typecheck and lint were all green while every page 500'd.
3. **Specificity failures all look alike**: a rule correct in isolation
   outranking a rule correct in intent. Four in the mockup stylesheet, one in
   the shell. `:not(a):not(b)` sums its arguments.
4. **Generated prose is a correctness surface.** Four sentences on the Cockpit
   were true and wrong, including one that sent the reader to staff a quarter
   with nothing to staff against.
5. **Measure, do not model.** Every time a number here was computed by hand
   instead of read off a pixel, it was wrong.
