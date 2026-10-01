# Redesign progress

Branch `worktree-cockpit-sheet-redesign`. Nothing pushed; nothing merged to
`main`. Updated as work lands — if a line here disagrees with the code, the
code is right and this file is stale.

**Baselines right now:** `npm test` 68 files / 1327 passed / 20 skipped ·
`test:e2e` 67 passed / 1 skipped · typecheck, lint, build clean ·
`design/contrast.mjs` and `design/measure.mjs` clean on all 8 mockups in both
themes.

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
| Shared reconciliation pass | **running** |
| Project Estimates | **blocked** — merge gate |
| Roadmap | **blocked** — merge gate |

Everything not blocked by the merge gate is built. What remains before this is
reviewable as a whole: the reconciliation pass (below), one serial full-suite
and e2e run by the coordinator, and the whole-branch review.

**The merge gate is still shut.** `worktree-cockpit-ui-four` is unmerged
(`c277465`; `main` is still `a017d9e`) and owns `src/views/Demand/**` and
`src/views/Roadmap/roadmapModel.ts`. Estimates and Roadmap cannot start until
it lands. Everything else routes around it.

---

## Commits so far

```
786d185  cockpit: the view rebuilt, the heatmap made a table, a sentence that reads the data
655cd77  type: Geist out, IBM Plex in, via next/font/local
0987fd2  ui: one page container, the IA split in the nav, and the primitives
41caa90  cockpit: the ramp cap broke the ink flip it was meant to make safe
3ad85fc  design: one nav box on every screen, and a better rule than the one I ruled
ff5de24  design: the last three screens, and a theme override that ate its own modifiers
4f7b8f7  design: the gate could not see an input, and the deck drew one meaning two ways
c6913a4  tokens: port the app onto the Stripi system, and take the frost off
ebdb459  design: give the stripi screens a theme toggle, and hide it from shots
6cc81b8  docs: rewrite DESIGN.md for the direction that actually shipped
2334ff5  design: the Stripi dark theme, measured, plus the tokens.css port spec
a4110ab  design: the Stripi direction, on Stripe's own two design languages
f8793dd  gates: the checker could not see a gradient, and it under-reported again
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
- **`npm test` is advisory while a batch is in flight.** The tree carries four
  agents' uncommitted work; the stated baseline is the last *committed* one and
  is not reachable until the batch lands. Agents run only the test files their
  own change touches; the coordinator runs the full suite against each landing.

---

## Open failures in the new app contrast gate

`e2e/contrast.spec.ts` blocks, so `npm run test:e2e` is red until these land.
Four distinct pairs, all 11px weight 600, all within 0.6 of the line.

| ratio | where | pair |
|---|---|---|
| 3.93 | `.summary-drawer__teaser-label` (demand) | faint ink on a lavender tint |
| 4.09 | the same, **dark** | |
| 4.19 | `tfoot .dg__foot.dg__cell--sticky` (demand, capacity) | faint ink on a tinted footer |
| 4.11 | `.contract-hero__cue` (contract) | `--c-text` at `opacity: 0.65` |

**Three of the four are one decision, not three bugs.** The eyebrow recipe
(`src/styles/recipes.css:320`) sets `--c-text-faint`, which measures 5.08 on
white and loses its margin the moment the ground is tinted. The recipe cannot
know its ground. The fix is a colour that survives a tint — and it **must be
measured, not computed**: every hand-computed ratio on this project has been
wrong, and the gate is the only thing that measures this one. Deferred until
the view batch lands and the dev slot is free.

The fourth is contract's and is a design call rather than a lint fix: the 0.65
is a deliberate hidden affordance that firms on hover, and raising it to pass
a gate deletes somebody's intent.

---

## Queued for the reconciliation pass (running)

The mesh's absolute stop positions, the eyebrow-on-tint failure, the hatch
token upstream as `--c-hatch-*`, five Contract sheet renames, a shared
`src/lib/words.ts`, `EmptyState` left-aligned with its dead `icon` prop
dropped, and `.ui-btn--icon { background: transparent }` — which is live
app-wide today: an **enabled** icon button has no background token, so it
falls through to Chromium's `buttonface` (`rgb(107,107,107)` in dark) while
the *disabled* variant correctly declares transparent. Inverted semantics.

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
- **`register="full"` has no consumer**, pending the mesh fix. The acceptance
  table is in `app/states/catalogue.tsx`'s docblock.
- Two stale comments: `recipes.css:297` lists a now-dead `.capacity__stat-label`,
  and `lib/tint.ts`'s docblock says the capacity grid uses a tint it no longer
  uses.

---

## Known and not yet actioned

Carried deliberately. Each is a real thing somebody should do, not a worry.

- **No `--fill-*` tier in the app.** `DESIGN.md` separates 4.5:1 text inks from
  3:1 non-text fills; the app draws bars, chart series and KPI rules in the ink
  tokens. Adding three tokens without rewiring them seeds three dead tokens,
  and rewiring crosses the heatmap, the roadmap bars and the KPI rules. The
  heatmap ramp cap is exactly the failure that tier predicts. **Highest-value
  follow-up.**
- **Pipeline's hatch is not implemented in the app.** `--c-pipeline` points at
  a neutral, per the rule that pipeline takes no hue — but nothing draws the
  hatch that is supposed to carry the meaning instead. Roadmap work.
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
