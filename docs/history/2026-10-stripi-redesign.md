# Redesign progress — retired

**This file is a historical record and is no longer maintained.** It tracked the Stripi
redesign while that work was a branch being handed between sessions. The branch merged to
`main` on 2026-10-06 — `084ca1d`, with the gradient and format passes on top — so every
"nothing pushed", "1 of 7" and "the review has not run" line it used to carry was describing a
world that no longer exists. Those sections are gone rather than corrected a third time.

**Why it was not deleted.** Ten source files cite it for the ARGUMENT behind a decision rather
than for status: `src/lib/tint.ts`, `src/views/Demand/demandModel.ts`,
`src/views/Roadmap/roadmapRead.ts`, `e2e/fixtures.ts`, `src/styles/recipes.css` and five more.
Deleting the file would leave ten pointers aimed at nothing — which is the same defect those
citations exist to prevent. What survives below is the decision record they reach for, plus the
hazards, which are about this repository rather than about that branch.

**Live work moved to `docs/backlog.md`**, where the rest of the backlog already lives. If a
branch needs a handoff again, write one for that branch — do not re-open a status section here.

---

## Hazards this worktree invented for itself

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

All seven landed, and they are committed — that sentence used to say "no commit; the tree
carries them", which was true for about a day in September.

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

## Known and not yet actioned — moved

This section listed the live follow-ups. They are in `docs/backlog.md` now, under "From the
Stripi redesign", together with the two deliberate non-decisions (the duplicated deck form
components, and `03-estimates-cohere` being excluded from the contrast sweep by name).

Two entries that were here are closed rather than moved: the pipeline hatch landed on Contract
as `--c-hatch`, and `divergingTint` / `divergingTintStyle` are gone from `src/lib/tint.ts`
along with the dead `hue` and `ceiling` parameters.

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
