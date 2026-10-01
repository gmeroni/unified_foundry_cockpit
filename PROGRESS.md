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
| Cockpit | **done** `786d185` |
| Team Capacity | **running** |
| Contract & SOW | queued |
| Data & Settings, `/admin`, error pages | queued |
| Project Estimates | **blocked** — merge gate |
| Roadmap | **blocked** — merge gate |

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
