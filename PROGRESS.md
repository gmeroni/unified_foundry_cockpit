# Redesign progress

## Picking this up in a fresh session — start here

Working tree is **clean**; 32 commits on `worktree-cockpit-sheet-redesign`,
nothing pushed, nothing merged to `main`. `origin/main` is already a full
ancestor, so there is nothing to rebase.

**Read, in this order:** this file, then `DESIGN.md` (especially the twelve
"Rules that are arguments" — each one cost something), then
`design/BRIEF-stripi.md` if you are touching the mockups.

**The immediate next task is the serial gate run, and it has never happened.**
Every number in this file was measured by one agent against a tree that up to
four others were editing concurrently. Nothing has been gated together.

```bash
npm test                 # last clean: 76 files / 1488 passed / 20 skipped
npm run typecheck && npm run lint && npm run build
npx playwright test      # ~13 min. NOTHING ELSE MAY HOLD A next dev SLOT.
node design/contrast.mjs            # mockups: expect 0 failing, 34 screen-themes
node design/contrast.mjs _selftest  # expect exactly 5 planted failures per theme
```

`design/contrast.mjs` needs a static server first:
`npx serve --listen 4321 design/mockups`. With nothing listening it **hangs on
fetch rather than skipping**, which reads as slow rather than broken. And do
not chain it with `&&` — it exits non-zero by design on `_selftest`.

**After the run:** the whole-branch review, then
`superpowers:finishing-a-development-branch`. Pushing, opening a PR and
merging are the user's calls and have not been authorised.

### Hazards this worktree invented for itself

Five agents shared one checkout. All three of these cost real time:

- **The git index is shared.** `git add <paths> && git commit` commits the
  *index*, not the paths — it swept five of another agent's staged renames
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

**Baselines right now:** `npm test` 73 files / 1432 passed / 20 skipped ·
typecheck, lint, build clean · `design/contrast.mjs` and `design/measure.mjs`
clean on all 8 mockups in both themes · `e2e/contrast.spec.ts` **green**, 1188
pairs per theme. `test:e2e` in full is the coordinator's run.

---

## Where we are

| Phase | State |
|---|---|
| 0 · Product truth, direction | **done** — `PRODUCT.md`, `DESIGN.md` |
| 1 · Mockups, 8 screens | **done** — both themes, three widths, gated |
| 2 · Foundations | **done** — tokens, frost removal, shell, primitives, typeface |
| 3 · The views | **1 of 7** — Cockpit done, Capacity running |
| 4 · Capability | partly, as riders on the views |
| 5 · Verification | continuous; the whole-branch review has not run |

### Phase 3, view by view

| View | State |
|---|---|
| App shell + nav | **done** `0987fd2` |
| Shared page primitives | **done** `1a44c28` |
| Cockpit | **done** `786d185` |
| Team Capacity | **done** `8213e47` |
| Contract & SOW | **done** `02841aa` |
| Data & Settings | **done** `b051b26` |
| States, refusals, `/admin`, error pages | **done** `cdb7e94` |
| Shared reconciliation pass | **done** |
| Project Estimates | **running** — unblocked |
| Roadmap | **done** `36dfa44` |

**The merge gate is open and already absorbed.** `worktree-cockpit-ui-four`
merged to `main` as `eaf7c6f` (PR #11), and `origin/main` is a **full
ancestor** of this branch — verified with `git merge-base --is-ancestor`. So
there is nothing to rebase and no conflict surface: the Demand and Roadmap
work this plan routed around has been in the tree the whole time it was being
routed around. Every view agent was told that directory was owned by an
unmerged branch; that was over-cautious rather than wrong, and the cost was
one dead `--segbar-h` and ~20 unrenamed `variant` call sites, both now in the
Estimates brief.

Six of seven views are committed. What remains: Estimates lands, then one
serial full-suite and e2e run by the coordinator — the first time any of this
is gated together — and then the whole-branch review.

**Three things the serial run has to settle, because nothing has checked them
together yet.** Every number in this file was measured by one agent against a
tree that four others were editing.

1. `e2e/fixtures.ts` has had **two** landmarks re-pinned by two agents in one
   file with no merge (`roadmap` → tablist, and whatever Estimates needs).
   Both must resolve, or a sweep aborts at that navigation and reports
   nothing — which is how a stale landmark hid 378 contrast pairs for a day.
2. `e2e/money.spec.ts`'s `demand` array is being re-derived while its
   `contract` array was re-derived yesterday. Both must hold, and **no euro
   figure may have moved** in either.
3. The app contrast sweep has never run across all seven rebuilt views in one
   pass. It currently scores 1188 pairs per theme; that number should go up
   again with Estimates, and a number that goes *down* means a route stopped
   being reached.

**And a measured bound on what that sweep is worth.** `e2e/contrast.spec.ts`
loads each route once and measures it **at rest**. Driven by hand with every
card on `/demand` expanded, the same probe scores **760 pairs against the 142
the sweep records** — so on that route the gate sees roughly a fifth of the
text, and it found a real failure in the other four fifths. Its own header
says it cannot see behind a click; this is the number attached to that
sentence. Every drawer, dialog, menu, validation message and error state in
the app is in the same blind spot. Closing it means driving interactions
rather than loading pages, which is a different kind of spec and a real cost;
knowing the ratio is the prerequisite for deciding whether to pay it.

**The merge gate is still shut.** `worktree-cockpit-ui-four` is unmerged
(`c277465`; `main` is still `a017d9e`) and owns `src/views/Demand/**` and
`src/views/Roadmap/roadmapModel.ts`. Estimates and Roadmap cannot start until
it lands. Everything else routes around it.

---

## Commits so far

```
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

Five agents share this worktree, each owning one directory:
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
  asked *which* resource.

- **`npm test` is advisory while a batch is in flight.** The tree carries four
  agents' uncommitted work; the stated baseline is the last *committed* one and
  is not reachable until the batch lands. Agents run only the test files their
  own change touches; the coordinator runs the full suite against each landing.

---

## The app contrast gate is GREEN

`e2e/contrast.spec.ts` passes in both themes, **1188 pairs scored per theme**
across six routes (cockpit 189, capacity 437, demand 142, roadmap 38, contract
148, data 234), and the fixture still finds exactly its six planted failures.

The four pairs this section used to list were one decision and not four bugs.
**The eyebrow recipe took `--c-text-muted`.** `--c-text-faint` measures 5.08
on white — half a point in hand, and half a point does not survive a tint, and
a recipe applied by twenty-odd selectors in fifteen files cannot know its
ground. Measured A/B on the same pixel in the same run:
`.summary-drawer__teaser-label` went 3.93 → 9.09 light and 4.09 → 8.51 dark.
`src/styles/recipes.css` carries the whole argument, including why the sticky
footer cell is *not* quoted with an after-number.

`.eyebrow--strong` went with it: it pointed at the token the base rule now
carries and had no call site anywhere.

**The gate had stopped being able to reach a route, and that is the finding
worth keeping.** `e2e/fixtures.ts`'s landmark for `data` asked for a heading
named "Data & Settings". That view's `<h1>` became a computed claim in the
rebuild, so no heading by that name exists any more and *every* sweep aborted
at the sixth navigation, in both themes — not with "data has a failure" but
with "the landmark is not visible". It is a panel head now (`Work Order
registry`). Per-theme pairs went from the 810 in that spec's header to 1188.
A gate that cannot reach a page reports nothing useful about it; that is the
fourth time on this project and the first where a *fixture* was the blind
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
  3.24:1 — on every reorder arrow in the app, while the *disabled* variant
  correctly declared transparent. `data.css`'s scoped stopgap is gone.

Raised by the views and **not** in that pass, each needing a decision rather
than an edit:

- **`.rail` and `.rank*` should join the extraction.** Two screens now draw a
  ranked list on the inverse surface out of one view's sheet. `page.css` says
  a rail is a layout slot and its content is the screen's argument — true of
  the content, not of the furniture.
- **`.dg__band` and `tfoot .dg__foot` wash non-interactive rows in
  `--c-accent`**, the one hue that means *interactive* everywhere else.
  Shared with Demand and Contract, so it is a system-level call.
- **`.ui-banner` has no measure on its flex container**, only on the title and
  detail, so at 3440 the action sits ~1000px from the prose it belongs to.
- **`Toggle`'s off track is `--c-border-strong`**, a steel blue that reads as
  a second on-state beside the indigo; only the knob position separates them.
- **`Toggle` needs `ariaLabel`**, `MoneyInput` needs `id`/`describedBy`, and
  the visually-hidden selector list in `AppShell.css` wants to become a real
  `.sr-only` — it has four consumers and a three-item hardcoded list.
- **The read-only *mode*** (cells as values, not fields) needs `canEdit`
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
  alias table maps them; 20 are under `Demand/`. Staged rename, blocked on the
  merge gate.
- **`/admin` is a fourth page width.** Inline `72rem`, outside the `(cockpit)`
  layout, so it never had the shared container.
- **`divergingTint` / `divergingTintStyle` in `src/lib/tint.ts` are dead.**
  `sequentialTintStyle` in the same file has three live consumers and stays.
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
