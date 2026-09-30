# Design

<!-- impeccable:design-schema 1 -->

The durable visual system for the Unified Foundry cockpit. `PRODUCT.md` owns product
truth; this file owns how it looks and why. Where a rule here is an argument rather
than a value, the argument is written down — this repo's convention, and `AGENTS.md`
names source-file header comments as its own instructions.

---

## The direction contract

**THESIS.** A drawing has no brand colour; every colour it carries is data. This
surface refuses the arrangement its category always ships — the SaaS analytics
dashboard of card grid, KPI tiles, percentage delta chips, one accent hue and frosted
glass — which is precisely what this app was. It also refuses that arrangement's
predictable opposite, the near-black terminal in neon monospace.

**OWN-WORLD.** An ISO engineering drawing sheet: a hard frame inset from the board,
zone markers down every margin, a title block bottom-right, a revision table down the
left. Two line weights that mean things — thin divides, thick bounds. Zero radius,
zero shadow, zero fill that is not data. Light is a sheet on a drawing board; dark is
a **cyanotype**, Prussian blue with pale blue lines, not a grey inversion. Every
figure is set in tabular monospace; every annotation in condensed uppercase.

**STORY.** The delivery lead opens the tool minutes before a steering committee and
needs two answers: am I short of engineers in September, and how much of this is
actually signed. The sheet dimensions only what is out of tolerance, so the shortfall
is the only annotated thing on screen.

**FIRST VIEWPORT** (3440, the quarter overview). Frame inset 24px, 2px, with A–H and
1–6 zone markers in the margins. A datum strip across the top carrying four headline
figures in mono, no boxes. The dimensioned field occupies the centre and about 70% of
the sheet: one band per skill, a chain-dash zero datum, a ±0.5 FTE tolerance corridor,
and the gap drawn from the datum. Bars inside the corridor are neutral and carry no
annotation at all. Bars that break it get extension lines, an arrowheaded dimension
line and the figure. The top-deficits list docks to a right rail rather than sitting
below. Title block bottom-right; revision table down the left margin.

**FORM.** The ISO engineering drawing sheet. Position 3 on the grounded shortlist of
seven; assigned by `concept-seed.mjs`, seed key `16c7d4f6`, scope `direction`, mode
`operate`. The roll deliberately overruled the model's own top-ranked candidate.

---

## Colour

### The strategy

**Restrained ground; hue spent only on meaning.** The incumbent spent colour twice —
a three-radial mesh gradient, glass tints and an indigo accent on every interactive
thing, all competing with the tokens that actually mean something. The deficit red
could not land. Here there is **no `--c-accent` at all**: selection, focus and current
nav are expressed as line weight and geometry, which returns the whole hue budget to
data and dissolves two collisions the incumbent carried (`--c-accent` sat 12° from
`--c-fund-core`, and `--c-status-progress` was byte-identical to it).

**Dark is not a duty.** The cyanotype is a first-class theme. Light is the default
because the failure modes are asymmetric: a dark UI projected in a bright meeting room
is unreadable, a light UI in a dark office is merely harsh — and the print sheet wants
light. The toggle persists per browser.

### Verified values

Every pair below was computed, not estimated. Text ≥ 4.5:1, rules ≥ 3:1, against both
the sheet and the recessed sheet-2, in both themes. Both palettes return **zero
failures**; the scripts live in the Phase 0 record.

| Token | Light | Cyanotype |
|---|---|---|
| `--c-board` | `#d9dcdf` | `#06182e` |
| `--c-sheet` | `#fcfcfb` | `#12365c` |
| `--c-sheet-2` | `#f0f1f0` | `#17406b` |
| `--c-ink` | `#15181b` | `#eaf2fb` |
| `--c-ink-muted` | `#4c5257` | `#a8c0da` |
| `--c-ink-faint` | `#64696e` | `#96b1ce` |
| `--c-line-thin` | `#848b90` | `#6d93bb` |
| `--c-line-thick` | `#4a4f54` | `#cfe0f2` |
| `--c-deficit` | `#c0182b` | `#ff8f96` |
| `--c-surplus` | `#17705c` | `#5fd3b2` |
| `--c-neutral` | `#5a6066` | `#a8bdd4` |
| `--c-warn` | `#8f5a00` | `#f0b64e` |
| `--c-pipeline` | `#2a5ca8` | `#7fc4ff` |
| `--c-flex` | `#646a70` | `#9db4cc` |
| `--c-fund-core` | `#2a5ca8` | `#7fc4ff` |
| `--c-fund-growth` | `#17705c` | `#5fd3b2` |
| `--c-fund-value` | `#8f5a00` | `#f0b64e` |
| `--c-fund-da` | `#6b3fa0` | `#c9a8f0` |

**Deleted, because nothing renders them:** all four `--c-status-*`, and
`--c-baseline`. Verified — zero consumers outside `tokens.css`. `--c-flex` stays; it
has exactly one, at `ProjectEstimateGrid.css`. Also gone: `--c-accent`,
`--c-accent-weak`, the entire `--glass-*` group, and the dead `--sidebar-w`.

### The rule that keeps AA reachable: colour is never alone

Ten live meanings against four state hues. The remainder ride other channels, the way
a nautical chart carries forty classes on a pale ground — hue × pattern × weight ×
glyph, never hue alone.

| Meaning | Channel |
|---|---|
| deficit / surplus / neutral / warn | **Hue.** A diverging scale; hue is the right channel and these are what you scan for. |
| contracted vs pipeline | **Fill pattern** — solid vs 45° hatch at 3px pitch. Hue is the weaker of the two. |
| baseline vs flex tier | **Rule weight** — single vs double underline beneath the figure. |
| funding source | **Two-letter code** — `CO` `GR` `VA` `DA` — always present. |
| project status | Reserved: open ring / half / filled / struck. **Designed, not built** — there is no status field, and adding one is a separate branch. |

**Ruling — funding hue is contextual, and this costs something.** Eight
simultaneously-distinguishable hues at AA on two grounds does not fit: the space
between pipeline blue (216°) and `fund-da` violet (267°) is 51° wide, and every
candidate `fund-core` tested either failed AA on the light sheet or collided with one
neighbour. So:

- Where funding appears **beside state colour** — the roadmap bar's rail, the project
  card's chips — funding renders as the **code in ink**, not as a colour band.
- Where funding appears **alone and legended** — the Funding Breakdown, the
  funding-split bar — the four hues above are used freely. They are mutually distinct
  and AA; they only ever collided with the state set.

*What this costs if wrong:* funding is less scannable on the Roadmap than it is
today. The mockups are where that gets judged, because it is a thing you have to see.

---

## Type

**IBM Plex**, self-hosted, loaded through `next/font/local` over the `@fontsource`
woff2 files — for `size-adjust` fallback metrics and preload, which the current
`@import` route does not give. No CDN, ever.

- `--font-sans` — IBM Plex Sans. Prose, labels, copy.
- `--font-condensed` — IBM Plex Sans Condensed, 10–11px, uppercase, `0.08em`. Every
  annotation, column head and zone marker. ISO 3098 lettering is narrow.
- `--font-mono` — IBM Plex Mono. **Every figure, everywhere.**

Chosen for the one reason no other face satisfied: true OpenType `tnum`/`lnum`, a
condensed cut in the same family, and an engineering heritage doing literal work. Two
reviewers converged on it independently. **Geist goes** — it is Vercel's own face,
shipped by `next dev` and v0, and therefore the most common AI-scaffold signature
there is.

Scale, fixed and stepped at breakpoints (never fluid — a clamped heading shrinks in a
rail and looks worse): `12 / 13 / 15 / 17 / 21 / 28 / 36`. The 36 tokenises the hero
figure currently hand-rolled as `34px` and `clamp(34px, 4.6vw, 48px)` in two files.
Weights 400/500/600/700 — `h1`'s `650` goes, a variable-font trick Plex's static cuts
do not have.

`font-variant-numeric: tabular-nums lining-nums` is declared once on `:root`. Declaring
it per component is how the heatmap ended up without it.

---

## Space, shape, depth

- **Space** `1 / 2 / 4 / 8 / 12 / 16 / 24 / 32 / 48 / 64 / 96`, and the step itself is
  responsive: `clamp()` between breakpoints, tight at 1280, loose at 3440.
- **Radius: zero.** Everywhere. A drawing has corners.
- **Depth is line weight, not shadow.** Thin (1px) divides; thick (2px) bounds and
  totals. One elevation shadow survives, for overlays only.
- **Rows** 32px dense / 40–44px standard, against the incumbent's ~24px — below the
  legible floor for a data-dense table, which is half of why it reads as cramped.

---

## Layout

**No page-level max width.** The incumbent capped content at 1480px and again at
1240px, so a 3440 monitor showed the app using barely a third of the screen while the
heatmap scrolled sideways inside it. Of 35 media queries in that codebase, six were
width queries and **every one was `max-width`** — nothing was ever built to expand.

Breakpoints `1280 / 1920 / 2560`. Reclaimed width becomes a **second region**, never a
wider grid: a grid stops being readable past roughly **1600–1800px** because the eye
must travel from a sticky row label to a trailing total.

| View | 1280 | 2560–3440 |
|---|---|---|
| Cockpit | single column | heatmap full width, deficits dock to a right rail |
| Capacity | stacked areas | area sections **side by side** when ≥2 — compare rosters |
| Estimates | one card per row | one card per row; width becomes a persistent demand-by-skill rail |
| Roadmap | scrolls | full width, ~55 month columns before scrolling |
| Contract | stacked | hero + WO table ≤1700px; breakdowns promoted into an always-visible rail |
| Data | ~1000px | **~1000px.** The one view that keeps a fixed measure at every width. Prose and forms, not data. |

**The apparatus is progressive.** At 1280 the frame thins to 1px, zone markers drop,
the revision table folds into the title block, and rows hold at the 32px step. The
full ceremony appears at 1920+. Otherwise the frame, markers, title block and revision
table would cost ~380px horizontal and ~180px vertical on the screen that can least
afford it.

---

## Components

Every interactive component ships **all seven** states: default, hover, focus, active,
disabled, loading, error. A component with four is not done.

- **Buttons** are framed labels: 1px `--c-line-thick`, zero radius, 11px condensed
  uppercase. Primary takes a 2px frame and an ink fill. **Disabled takes a 1px dashed
  frame** — ISO's phantom line, which means "shown for reference, not to be
  manufactured" — and its label still owes AA, because a disabled label is still
  information.
- **Focus** is geometry, not colour: a 2px solid ink box with 4px corner ticks outside
  it. Never `outline: none` without a replacement.
- **Editable cells** carry no chrome at rest. Hover draws a 1px dashed box — a field to
  be filled. Focus draws the solid box with ticks. Commit underlines the figure.
- **Grids** stay **opaque**. Stated three times in the incumbent as a contract and it
  survives: `--c-sheet` and solid semantic inks, never a translucent fill.
- **Overlays escape their container** — `<dialog>`, the popover API, or a portal. The
  existing `Menu` already portals to `document.body`; it did so because `.card`'s
  `backdrop-filter` created a stacking context. Killing the frost removes the cause;
  the portal stays because it is correct.
- **The title block is the save indicator.** `REV:` increments a letter on every
  committed save. A save notification arrives as a new row at the top of the revision
  table, tinted for three seconds, then settling in permanently — so **the toast and
  the audit log are the same object**, on an app whose README spends four paragraphs
  on two tabs overwriting each other.
- **Read-only is a real state.** A viewer sees values, not inputs, and one line in the
  title block says why. Presentation only: `PUT /api/state` still answers 403, and if
  the two ever disagree the endpoint decides.

---

## Motion

`MOTION_INTENSITY: 7`. Heavy, and earned — **motion is how the app shows what
changed**, which is the same job the product does. A drawing is a record of change.

- **The quarter switch is the headline.** View Transitions: heatmap cells morph
  between values, roadmap bars slide along the month axis, totals count. The animation
  answers "what changed between Q3 and Q4", which the tool otherwise never answers.
- **Dimension lines draw in** when a gap breaks tolerance, directing the eye.
- **Edits ripple in dependency order** — row total, month total, run rate, project
  actual, KPI — showing the blast radius of one cell.
- **Rows reorder with FLIP**, never a jump-cut.

Rules: compositor only (`transform`/`opacity`); **never `transition: all`** (the
incumbent has zero instances and that record holds); interruptible, because nobody
waits for choreography; **`window.addEventListener('scroll')` is banned** — use
`animation-timeline` or a Motion hook.

`prefers-reduced-motion` is **a second design, not a fallback**: every motion has a
reduced variant that still communicates the same change. The quarter transition
becomes an instant swap with changed cells briefly outlined; the save pulse becomes a
static colour, never a frozen mid-frame.

---

## Rules that are arguments

Carried forward deliberately. Losing these to a rewrite is how the reasoning dies.

1. **Frost on the chrome, crisp on the data** — retired, because the frost is retired.
   Its successor: **no translucency anywhere.** `backdrop-filter` is gone, which is
   also what makes headless screenshots stop hanging and gives this repo visual
   regression tests for the first time.
2. **The dark palette is written twice** — `[data-theme='dark']` and a
   `prefers-color-scheme` block — and a test enforces identical property sets. The
   media block is the fallback for JS-off and for a CSP that forgot to nonce the theme
   script. It has already drifted once for real.
3. **`-webkit-backdrop-filter` before `backdrop-filter`** — moot now, but the general
   rule stands: Lightning CSS keeps the last authored of a prefixed/unprefixed pair,
   and getting that order wrong silently deleted the standard property in seven rules.
4. **The canvas exporters hold hardcoded light literals, on purpose.** Resolving them
   from live CSS was tried and shipped a measured bug — a dark-theme user exported a
   slide with dark-palette pastels on a light card. A deck slide is light whatever
   theme its author is in. `scripts/tokens.test.mjs` pins all 25 literals to their
   `:root` tokens, so drift fails the suite instead of reaching a deck.
5. **Roadmap bar labels take both `color` and `--rm-halo` from tokens**, and clear
   4.5:1 against the fill *and* the halo, in both themes.
   `roadmapLabelContrast.test.ts` enforces it, including that neither is a literal.
6. **Colour is never the only channel** carrying a meaning. See the channel table.
7. **Sentence case**, not Title Case, on every heading and button — the house voice,
   consistent across README, commits and error copy.
