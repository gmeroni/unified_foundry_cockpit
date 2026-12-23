# Porting `design/mockups/stripi.css` into `src/styles/tokens.css`

The mockups were built so that their token file becomes the real one. This is
the mapping, plus the contract the real file has to satisfy that the mockups
never had to.

## The contract — three tests read this file, two of them as text

1. **`scripts/tokens.test.mjs`** — `tokens.css` has THREE theme blocks: `:root`,
   `[data-theme='dark']`, and a `@media (prefers-color-scheme: dark)` block
   scoped `:root:not([data-theme='light']):not([data-theme='dark'])`. The test
   asserts the two dark blocks **declare exactly the same properties with
   exactly the same values**, and that no dark token lacks a light default. The
   media block is the JS-off / CSP-blocked fallback; it is not redundant, and
   the sync test has already caught one real drift.
2. **`scripts/tokens.test.mjs`, again** — it parses the canvas exporters and
   asserts every literal equals its `:root` token: 4 in `src/domain/funding.ts`,
   8 in `src/features/demand/projectsSummaryImage.ts`, 13 in
   `src/features/roadmap/roadmapImage.ts`. **When the palette changes the suite
   names exactly which literals to update and fails until you do.** Do not add
   a runtime token→canvas bridge: that existed, shipped a real bug (a
   dark-theme user exported a light deck slide with dark-palette bars) and was
   deleted. `src/lib/canvasImage.ts` records it. An export is a deck slide and
   a slide is light whatever theme its author is in.
3. **`src/components/saveStatusContrast.node.test.ts`** — reads `tokens.css` AND
   `AppShell.css` as text, looks rules up by literal selector, and throws
   `no rule for ${selector}`. It pins `--fs-xs: 11px`, asserts light and dark
   `--c-surface` differ, and **composites `--glass-bg` over `--c-bg`**. Killing
   the frost therefore breaks this test by construction; update it in the same
   change. Keep its contrast assertions — they have caught five real failures.
4. **`src/features/roadmap/roadmapLabelContrast.node.test.ts`** — `.rm-bar__label--dark`
   and `--light` must take `color` and `--rm-halo` from `var(--…)` tokens
   (`expect(value).toMatch(/var\(--/)`) and clear **4.5:1 against the fill and
   against the halo, in both themes**. This is the hardest single constraint on
   the palette.

## Census, not assertion

64 tokens are declared in `:root`. Counted consumers (`var(--x)` outside
`tokens.css`) across `src/ app/ scripts/ e2e/`:

**Dead — zero consumers, delete:** `--c-baseline`, `--c-status-planned`,
`--c-status-progress`, `--c-status-completed`, `--c-status-removed`,
`--sidebar-w`. (The plan predicted exactly these six and was right.)

**One consumer, keep and repoint:** `--c-flex`
(`Demand/ProjectEstimateGrid.css`), `--topbar-h` (`AppShell.css`).

**Frost, to be removed with `glass.css`:** `--glass-bg` (9 uses across
`ui/ui.css`, `app.css`, `glass.css`, `Demand/ProjectCard.css`), `--glass-blur`
(6), `--sh-glass` (5, incl. `Cockpit/KpiStrip.css`), `--glass-border` (3),
`--glass-highlight` (1). Every one of those call sites needs a replacement in
the same change, not a dangling `var()`.

**`--c-accent` has 130 consumers** — the third most-used token in the app.

## Correction to the plan: done-criterion 6 is obsolete

The plan's criterion reads _"`--c-accent` does not exist. Every chromatic pixel
on screen is data."_ That was **SHEET's** argument — a drawing has no brand
colour. Stripi is the opposite kind of system: it has one signature indigo and
spends it on exactly one meaning. So `--c-accent` does not get deleted, it gets
**repointed to `--primary` `#533afd`**, and the discipline that mattered is kept
a different way: indigo means _interactive_ and nothing else wears it.

**The test suite settles this independently of the design argument.**
`roadmapImage.ts`'s pinned constant map includes `ACCENT: '--c-accent'` and
`ACCENT_WEAK: '--c-accent-weak'`, and `tokens.test.mjs` fails with _"a constant
this test pins is no longer in roadmapImage.ts"_ if either disappears. Deleting
`--c-accent` was never available without also rewriting the deck exporter and
its test. Same for `PIPELINE: '--c-pipeline'` and `NEUTRAL_WEAK:
'--c-neutral-weak'` — both must keep existing as tokens with values, which is
why "pipeline takes no hue" has to be implemented as _pointing the token at a
neutral plus adding the hatch_, not as removing the token.

The collision the criterion was really aimed at is gone regardless.
`--c-accent #5b5bd6` and `--c-fund-core #3b5bdb` were 12° apart in one family,
and `--c-status-progress` was byte-identical to `--c-fund-core`. Under this
port, three of those four tokens no longer exist and `--fund-core` has been
re-hued to `#2a5b9e` — _after_ the same collision reappeared in the mockups
between `--fund-core` and `--primary-deep`, which is how little it takes.

## The light mapping

| `tokens.css`              | becomes              | note                                    |
| ------------------------- | -------------------- | --------------------------------------- |
| `--c-bg` `#f3f4f8`        | `#ffffff`            | the page is white; depth is a keyline   |
| `--c-surface` `#fdfdfe`   | `#ffffff`            | must still differ from dark — test 3    |
| ↑                         | **check the export** | see below                               |
| `--c-surface-2`           | `#f6f9fc`            | `canvas-soft`, the band ground          |
| `--c-border`              | `#e3e8ee`            | `hairline`                              |
| `--c-border-strong`       | `#6b8fb5`            | `hairline-input`; 3.38:1, WCAG 1.4.11   |
| `--c-text`                | `#0d253d`            | `ink`                                   |
| `--c-text-muted`          | `#273951`            | `ink-2`                                 |
| `--c-text-faint`          | `#616f88`            | `ink-mute`, darkened from Stripi's 4.49 |
| `--c-accent`              | `#533afd`            | `primary`                               |
| `--c-accent-weak`         | `#b9b9f9`            | `primary-subdued`                       |
| `--c-accent-text`         | `#ffffff`            |                                         |
| `--c-deficit`             | `#a8113f`            | text ink, 7.46                          |
| `--c-deficit-weak`        | `--tint-deficit-1`   | and the 2/3 steps are new               |
| `--c-surplus`             | `#0e6027`            |                                         |
| `--c-surplus-weak`        | `--tint-surplus-1`   |                                         |
| `--c-warn`                | `#684e00`            | text ink                                |
| `--c-neutral`             | `#616f88`            |                                         |
| `--c-pipeline`            | **no hue**           | pipeline is `.hatch`; see below         |
| `--c-fund-core`           | `#2a5b9e`            | re-hued off `--primary-deep`            |
| `--c-fund-growth`         | `#0f766e`            |                                         |
| `--c-fund-value`          | `#8a5a2b`            |                                         |
| `--c-fund-da`             | `#7c3aed`            |                                         |
| `--r-sm` 8                | 6                    |                                         |
| `--r-input` 10            | 6                    |                                         |
| `--r-card` 16             | 12                   | 16 on a flat opaque card reads consumer |
| `--r-pill`                | 9999px               |                                         |
| `--glass-*`, `--sh-glass` | deleted              | with `glass.css`                        |

**New, and they do not exist today:** the `--fill-*` set (3:1 non-text, distinct
from the 4.5:1 inks — conflating them is what made an earlier round's charts
muddy), the six-step divergent tint ramp, the on-dark deficit/surplus pair,
duration and easing tokens (13 ad-hoc durations today, zero tokens), a z-index
ladder (today it runs ad hoc from −2 to 200), a breakpoint scale
(1280/1920/2560), `--sp-8: 64px` and `--sp-9: 96px`, and `--sh-3`.

On `--sh-3`, correcting the plan: it says the token "has never existed", which
is true, but the call site is `demand.css:222` and it reads
`box-shadow: var(--sh-3, var(--sh-2))` — a deliberate forward reference with a
fallback, not a dangling one. Nothing is broken today; defining `--sh-3` makes
an intent real rather than repairing a fault. Verified, because the plan's
line number was wrong by one and its framing was wrong by more.

`font-variant-numeric: tabular-nums lining-nums` moves to `:root` rather than
being re-declared per component. That omission is why the heatmap — a bespoke
div grid, not a `DataGrid` — is the one surface entirely about comparing
magnitudes down a column and is set in proportional figures.

## The one place the white page is a risk, and it is off-screen

Both canvas exporters pin `CANVAS_BG: '--c-bg'` **and** `CARD: '--c-surface'`.
On screen, a white card on a white page is fine — Stripe Apps' whole depth
model is a keyline and this direction follows it. **A deck slide is not a
screen.** If both resolve to `#ffffff` the exported PNG is a white card on a
white canvas, and whether it still reads depends entirely on whether the
exporter actually strokes `BORDER`. It pins a `BORDER` constant, so it probably
does — _probably_ is not good enough for the artefact this app exists to
produce. Generate a roadmap PNG and a projects-summary PNG and **look at them**
before accepting this row of the mapping. If the card vanishes, the fix is
`--c-bg: #f6f9fc` (the band ground) rather than weakening the card, because a
tinted page is a smaller deviation from Stripi than an invisible card is from
usable.

This is the kind of thing that only shows up in the output: `npm test` will
pass either way, since the test compares literals to tokens and both would
agree perfectly on being white.

## Two things the mockups decided that the token file must carry

- **Pipeline takes no hue at all.** `--c-pipeline`/`--c-pipeline-weak` are a
  cyan today. Under this direction contracted-vs-pipeline is a _fill pattern_,
  so that indigo keeps meaning "interactive". Keep the token names if their
  call sites need a colour, but point them at neutrals and add the hatch.
- **`--fill-warn` cannot be a saturated yellow.** It measured 1.68:1 against a
  declaration that it owes 3. A saturated yellow cannot reach 3:1 on white —
  arithmetic, not tuning. It is `--lemon #9b6829`, 4.77:1.

## Dark — built and measured, now in `stripi.css`

Navy, not grey: `--canvas #0f1133`, `--canvas-soft #0b0c23`,
`--brand-dark #2d3180`. **Take the values from
`design/mockups/stripi.css`'s `[data-theme='dark']` block, not from this
file.** Transcribing a palette is how drift enters — one agent's legend swatch
was still mixing at 40% after the cells had moved to 46%, two hand-written
copies of one intent. Read the source.

What the dark build _decided_, which is not recoverable from the values:

**Lightness ordering is preserved, not inverted.** In light, `canvas` (white)
sits above `canvas-soft`, so a card pops out of a soft band. Dark keeps that
relationship — `canvas-soft` is darker than `canvas`. No rule in the system had
to learn a second behaviour, and no component needs a dark-only override for
depth.

**`--brand-dark` goes up, not down.** It is the rail and the lead figure, and
on a dark ground the raised surface is the _lighter_ one. It ends lighter than
the page (1.62:1 against canvas, white on it 11.27). The token keeps its name
and its job and reverses its direction of travel.

**One indigo cannot do both jobs on a dark page.** A link owes 4.5 against
`#0f1133` → luminance ≥ .208. The same colour under a white button label owes
4.5 → luminance ≤ .183. **No value exists in that gap at any page darkness.**
So `--indigo-200/400/500/600/700` are frozen rungs holding Stripi's five
published indigos, and `--primary`, `--primary-deep`, `--primary-press`,
`--primary-soft`, `--primary-subdued` are _roles_ pointing at rungs. In dark
the resting pill drops to `--indigo-400` because `--indigo-500` misses 1.4.11
at 2.95 on navy; that collided with hover, so the progression deepens on the
way down rather than brightening. **`tokens.css` inherits this structure — it
is not a mockup convenience.**

**`--ink` was doing two jobs.** "Darkest text" and "inverse surface" are one
value in light and two in dark: `.q { background: var(--ink) }` is the quietest
mark on a white page and rendered forty near-white shouting pills on navy, with
every pair passing contrast. Hence `--surface-inv`. **Audit the app for
`background: var(--c-text…)` — every such call site has this latent bug**, and
no contrast test will ever find it.

**The binding ground for muted text inverts.** In light, `--canvas-soft` is the
_harder_ ground for `--ink-mute` (4.80 vs 5.08 on canvas); in dark it is the
_easier_ one (5.62 vs 5.34), because a darker ground helps light ink. Any test
that assumes the soft band is always the binding pair is testing the wrong pair
in one of the two themes.

**All four funding hues had to move.** The light values fail or scrape on navy
— `--fund-core #2a5b9e` measures 2.69 against the 3:1 a legended swatch owes.
Hue was held except `--fund-da`, which moved ~12° toward purple because at
dark-page lightness it had become the same colour as the new `--primary`.
Interactive outranks a funding category.

**The tint ramp is not redeclared and must not be.** It is `color-mix()` over
`var(--deficit)` and `var(--canvas)`, so it flips with them and the 15/30/46 vs
12/24/38 asymmetry survives by construction rather than as a second set of
numbers to keep in sync. It does cap earlier: `--ink` crosses 4.5 at **53% in
dark against 62% in light**, so a fourth step is available in light and is not
available in dark.

**The `-on-dark` tokens collapse.** `--deficit-on-dark` and friends were
invented for the navy rail _inside the light theme_. On a navy page that
distinction names nothing, so dark aliases `--deficit: var(--deficit-on-dark)`
and so on. They stay declared — `.rail .neg` still resolves — but they are one
value with one job there.
