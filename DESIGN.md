# Design

The durable rules. Mockups date; this does not. Where a rule is an _argument_
rather than a value, the argument is written down — losing those to a rewrite
is how the reasoning dies, and this repo has already lost one set of them once.

Values live in `src/styles/tokens.css`, derived from `design/mockups/stripi.css`.
**Read values from those files, never from this one.** A palette transcribed
into prose is a palette that drifts: one agent's legend swatch was still mixing
at 40% after the cells moved to 46%, because there were two hand-written copies
of one intent.

---

## The direction contract

**Stripe, using both of its design languages, on purpose.**

Stripe ships two systems. The **marketing** language — gradient mesh, 300-weight
display with negative tracking, one filled indigo pill, tabular figures, the
navy featured card — comes from a pricing page. The **product** language is the
Stripe Apps UI toolkit the Dashboard itself is built from: dense, sober, an 8px
grid, keylines instead of shadows.

> **Marketing language above the fold. Product language everywhere a figure
> lives.** If you are unsure which language a block is in, ask whether the
> reader is being _persuaded_ or _working_.

This is the same structural bargain the previous direction made under a
different name, and it is the answer to the honest objection against picking a
marketing system for a cockpit. A pricing page applied to an editable grid is
exactly the failure the split exists to prevent.

**The Stripe Apps code cannot be used.** UI extensions render in a sandboxed
iframe inside the Dashboard and "don't support arbitrary HTML". We implement a
published specification; we do not take a dependency.

**What Stripe does not publish:** its colour and `font` token tables are
rendered client-side as swatches and are not in the page source. They are not
reproduced anywhere in this repo and must not be guessed. Colour and type come
from the marketing palette, which is complete.

### Two registers of the hero

- **Full hero** — index and overview. Briefing surfaces.
- **Compact** — capacity, estimates, roadmap, contract. Same mesh, same
  headline, same single pill, figures beside the copy from 1400.

`app/states/catalogue.tsx` is the only `full` in the app — a catalogue is read
once and decided on, not worked in. It could not take the register until the
mesh stopped scaling with the hero; see the mesh section below.

**Which register a surface gets is the rule, and it is unchanged. Which one is
the BASE differs between the mockups and the app, and only the mockups match
the description below.** In `stripi.css` the hero is a full-bleed band and
`.hero--compact` subtracts ~260–310px from it. In the app the hero is a _card
inside a fixed container_, so most of that was vertical padding the card never
had: the base **is** the compact register, `.hero--compact` carries no CSS at
all (`PageHero` writes the class because this section names the register by
it), and `.hero--full` is the addition — measured at 322px → 605px at 1280,
with the headline 41px → 54px.

**A working surface opens on its instrument.** Measured: the full hero put the
roadmap's field at 963px, so on this product's primary 1080-tall viewport the
instrument was one scroll away. Compact plus a matching seam below it
(`.hero--compact + .band`) brought the field, the contract rule and the cover
strip to 1077px — the whole conclusion on one screen. The marketing language
earns the top of a briefing surface; it does not earn the top of a surface
somebody opens forty times a day to change a number.

**Correction: 1077 was measured on the mockup's five lanes, and the app has
eight.** Rebuilt against real data the field ended at **1247** at 1280, so the
cover strip sat ~170px _below_ a 1080 fold. The rule above is unchanged; only
the number it was justified with was a drawing's.

**Then the lanes went, and the claim moved with them.** The roadmap is now one
row per bar — a name in a sticky gutter, one column per month — and it is
taller than the lane-packed field on purpose, accepted as the price of names
that wrap instead of truncating. It does not fit a 1080 screen and no longer
claims to. What the rule means on this surface now: the field starts directly
under the compact hero and its head, the legend sits **above** it (a key one
scroll below 23 rows is one scroll too far from the first mark it explains),
and the month header is sticky so the axis travels with the rows however far
they scroll. The instrument opens first and keeps its ruler; it does not
promise to end above the fold.

---

## Colour

### The strategy

Restrained ground; colour reserved for meaning. Exactly one chrome hue —
indigo — and it means **interactive** and nothing else. Every other chromatic
pixel is data.

### Text and fill are different thresholds

A label owes **4.5:1** and takes `--deficit` / `--surplus` / `--warn`. A bar, a
chart series or a swatch is a non-text graphic owing **3:1** and takes the
`--fill-*` set. Using a text ink for a bar made an earlier round's charts muddy;
using a fill for a label fails AA. They are different tokens because they are
different jobs.

One qualifier, learned by rendering: this is true of a **multi-series chart**
and false of a **single-semantic meter or background tint**, where the deeper
ink is both legible and the only thing separating the product language from the
mesh. Without the qualifier the rule drives you into the collision below.

### The rule the mesh cost two pigments to learn

> **No chrome pigment may collide with a semantic. When they want the same
> colour, the decoration yields.**

`--fill-deficit` and `--ruby` were once the same hex — the tool's most urgent
signal specified as literally the hero's decorative pigment. Splitting the
tokens fixed a **token identity** and left the failure standing, because what a
reader sees beside a heat cell is not a token, it is a **composite**. Sampled
off the rendered canvas at 3440, the mesh where the layout reserves the figure
column composited to `#f4aec8`; the middle step of the shortfall ramp is
`#e5b8c5`. **1.02:1 apart, five degrees of hue** — and geometric rather than
incidental, since the hot stops centred at 96% and 88% while the figure column
occupies 76%–98%.

The mesh lost its ruby and magenta stops. Same centres, same radii, no new hex.

### The divergent ramp

Six steps, mixed over the canvas, asymmetric on purpose:

> **Deficit 15/30/46, surplus 12/24/38. A shortfall is a decision and a surplus
> is not; the ramp says so.** This reads as two ramps that happen to differ, so
> it is written down — otherwise the next person symmetrises it.

**The figure inside a tinted cell is the body ink at every step.** Colouring the
figure to match its cell caps the ramp near 26% to hold 4.5:1, and the fill is
already redundant with the sign, so uniform ink costs nothing and buys the whole
ramp. The ramp is `color-mix()` over the ink and canvas tokens so it flips with
the theme by construction, not as a second set of numbers to keep in sync.

It caps earlier in dark: the ink crosses 4.5 at **53% in dark, 62% in light**. A
fourth step exists in light and does not exist in dark.

### Colour is never the only channel

| Meaning                 | Colour                                                    | The other channel                                       |
| ----------------------- | --------------------------------------------------------- | ------------------------------------------------------- |
| Deficit / surplus       | ramp step                                                 | the sign, and the figure itself                         |
| Pipeline / uncontracted | **none at all**                                           | 45° hatch on bars; dashed outline and the word on chips |
| Descoped                | none                                                      | strike-through                                          |
| Rate tier               | none                                                      | rule weight                                             |
| Funding source          | only where alone and legended (the Contract Funding band) | the two-letter code `CO GR VA DA`                       |
| Below threshold         | ramp step                                                 | rank order — worst first                                |

Pipeline taking no hue is what keeps indigo meaning "interactive". Note that
`--c-pipeline` must still _exist_ as a token with a value — `roadmapImage.ts`
pins it — so the rule is implemented by pointing it at a neutral and adding the
hatch, not by deleting it. The hatch is implemented: `--c-hatch` in
`src/styles/recipes.css`, one gradient with the ground and ink as variables. A
custom property resolves where it is declared, so a surface that re-points the
two colours must also declare `--c-hatch` there (`.rail` shares the `:root`
declaration's selector list; `.ct-hb` restates it with the shared pitch
variables). Re-pointing the colours alone changes nothing.

### Two tokens that cannot be what the brand says

- **`--fill-warn` cannot be a saturated yellow.** It measured 1.68:1 under a
  declaration that it owes 3. A saturated yellow cannot reach 3:1 on white —
  arithmetic, not tuning. Carbon solves this with a dark glyph inside the
  swatch; that only works if every series gets one, and a keyline on a single
  series breaks the chart grammar. So it darkens.
- **`--hairline-input` cannot be Stripi's `#a8c3de`.** 1.82:1, where WCAG 1.4.11
  asks 3:1 of exactly that boundary — and on a grid of 200 cells it is also the
  only thing separating "you may type here" from "this is a total".

Stripi's own `ink-mute` is 4.49:1 on Stripi's own `canvas-soft`: the brand
misses AA on its own second surface by 0.01. Darkened.

### Dark is navy, and it is not an inversion

Stripi's document describes a dashboard track that flips polarity, and
`#1c1e54` was already this deck's card and rail.

- **Lightness ordering is preserved.** The soft band recesses and the card pops
  in both themes, so no component needs a dark-only rule for depth.
- **`--brand-dark` goes up, not down.** It is the rail and the lead figure, and
  on a dark ground the raised surface is the lighter one. It keeps its name and
  its job and reverses its direction of travel.
- **The binding ground for muted text inverts.** In light the soft band is the
  harder ground; in dark it is the easier one, because a darker ground helps
  light ink. A test assuming the soft band is always binding tests the wrong
  pair in one theme.
- **The mesh keeps its own pigments** — same centres, same radii, the same
  hexes, only peak alpha changes, so each stop tints the navy instead of
  painting on it. No new pigment enters in dark, so the collision rule above
  cannot be broken by a theme.

### Hero contrast WAS a function of content length. The mesh's vertical axis is absolute now

The mesh's stops were sized and positioned in **percentages of the hero** on
both axes, so a taller hero dragged the hot band down onto the eyebrow's row —
and the eyebrow sits at a fixed distance from the top, because the padding is
fixed. Since this direction computes its headlines from live data, a skill
profile long enough to force a fourth line could fail the gate on a page
nobody edited. **A contrast result must not be a function of a row in a
database.**

**The vertical axis now resolves against `--mesh-ref`, a fixed 322px declared
on `.hero`.** Horizontal stays in percentages, which was never the bug: the
mesh _should_ travel with the width, because the no-text zone on the right
fifth is defined as a fraction of the column. Same six centres, same six
radii, same six hexes, no ink brightened — the acceptance test is the table,
dark at 1280, hero height the only variable:

| hero height   | before   | after |
| ------------- | -------- | ----- |
| compact 322px | 4.84     | 4.84  |
| compact 332px | 4.84     | 4.84  |
| compact 375px | 4.70     | 4.84  |
| compact 418px | 4.62     | 4.84  |
| full 661px    | 4.45     | 5.01  |
| full 717px    | **4.40** | 5.01  |
| full 773px    | **4.40** | 5.01  |

**Height no longer moves it at all** — to the hundredth, across a 451px
spread. The 4.84 / 5.01 step that remains is the two registers' top padding,
so the **full register is now the safer one**, which inverts the reason
`app/states/catalogue.tsx` was held at compact. It takes `full` now and is the
app's only consumer of that register.

**The residual is HORIZONTAL and it is the no-text zone, restated as a
number.** The eyebrow is `width: fit-content`, so a longer eyebrow reaches
further right into the indigo stop. Measured at 1280, same element, text
length the only variable:

| eyebrow width     | dark | light    |
| ----------------- | ---- | -------- |
| ~1 phrase         | 5.41 | 10.14    |
| ~4                | 4.97 | 9.61     |
| ~8                | 4.94 | 6.83     |
| ~14 (full column) | 4.89 | **3.15** |

Dark degrades gently and light falls off a cliff, because in light the scrim
is the only thing holding the top of the field and it runs out before the
indigo stop does. No live eyebrow is near the right-hand end of that table —
the longest in the app is Capacity's, at 4.76 dark — but **an eyebrow is
computed prose too**, so this is the same defect one axis along, bounded
rather than closed. If a screen wants a full-width eyebrow, the scrim extends;
the text does not get brighter.

**Independently confirmed on a built view.** The Roadmap's eyebrow is 31
characters and measures **10.22 light / 4.97 dark at 1280**, which lands on
the four-phrase row above to the hundredth in dark. Two different people
measuring two different strings on two different screens and landing on the
same curve is what makes this a property of text _length_ rather than of
anything about those pages.

It is also the thinnest margin on that screen at 0.47 over AA, and it moves on
data: "Full horizon · Q3.26 · 3 months" on the committed seed becomes "Full
horizon · Q2.26 to Q3.28 · 30 months" on a long one — five characters further
along the curve. Still inside the table's range, and still the one string on
that page that can walk toward the cliff without anybody editing it.

### The mesh was a strip. It is six blooms now, and the scrim is gone

Every stop above had a vertical radius of 0.6–0.95 of `--mesh-ref` and went
transparent at 55–62%, so all of the colour was spent in the top ~190px of the
card; with percentage horizontal radii the ellipses ran to ~10:1 at 2560. It
read as a compressed band, not a mesh.

The replacement keeps the four pigments the collision rule left — cream,
peach, lilac, indigo — and changes three things:

- **Round blooms.** Vertical radii are 0.95–1.55 of the ruler, so a compact
  hero is covered top to bottom. `--mesh-ref` still owns the vertical axis.
- **An eased fade.** Six stops per bloom (1 / .88 / .62 / .33 / .1 / 0). A
  two-stop radial is a linear alpha ramp and reads as a rim where it hits
  zero; the six stops approximate an ease, so no bloom has an edge.
- **Hues zoned by what sits on them.** Indigo is parked off the top-right and
  bottom-right corners, behind the opaque figure cards; the copy column sits
  on peach over cream. That is what made the white scrim unnecessary. Warm
  stays in the left half because peach over lilac composites to a dusty rose,
  and rose beside the figure column is the collision above.

**The alphas are custom properties and the geometry is written once.** Dark
re-points eight `--mesh-*` values on `.hero`; it cannot move a centre. The
media-query fallback is eight lines instead of a third copy of the mesh.

**The CTA row is the binding text, and where it lands is data.** The indigo
link owes 4.5 against a ground it is close to in both themes — luminance
≥ .58 under it in light, ≤ .044 in dark — and the row rises with a one-line
headline and no lede. The first version of this mesh centred the dark glow on
the CTA row: the e2e contrast gate failed it at **4.40** on the Cockpit, and a
short headline took it to **3.81**. The same lesson as `--mesh-ref`, on the
horizontal half of the hero: **the lower-left stays quiet in both themes**,
because a headline length must not decide whether the link passes. The glow
sits high, behind the eyebrow and headline; cream holds the bottom-left.

**Below 1100 the cool layers drop to a fifth (`--mesh-cool`).** The figure
column is what makes full-strength indigo safe; in the one-column layout the
copy runs the full width and a long link reaches 93% of a 400px hero. Before
the factor: eyebrow 4.35 and link 3.44, light, at 400.

Measured off the painted pixels, harness at 400–2560, both registers, CTA row
from highest to lowest: indigo link **4.63 light / 5.05 dark** at worst
(the old mesh: 4.06 / 5.69), eyebrow **8.29 / 5.66** (old: 7.51 / 4.67). The
eyebrow-length table, same harness, old mesh → new:

| eyebrow width at 1280 | dark        | light        |
| --------------------- | ----------- | ------------ |
| 4%                    | 5.36 → 7.26 | 10.39 → 8.59 |
| 19%                   | 4.84 → 5.87 | 10.22 → 8.37 |
| 38%                   | 4.70 → 5.44 | 9.70 → 8.00  |
| 51% (full column)     | 4.63 → 5.42 | 8.27 → 6.35  |

Dark gains margin at every length while the field gets louder; light trades
some of its surplus for colour and keeps ≥ 6.35. **The no-text zone grew in
light:** bare-field `--c-text` measures 3.96 from 50–80% and 3.22 past 90%, so
the rule is now "body copy stays in the left column", which it already does
at every width from 1100. A view that puts copy in the right column lowers
`--mesh-hot` for itself.

### One indigo cannot do both jobs on a dark page — _if the label is white_

A link owes 4.5:1 **against** the navy page, needing luminance ≥ .208. The same
colour carrying a **white** button label owes 4.5:1 the other way, needing
≤ .183. No value exists in that gap at any page darkness — set the page to pure
black and the constraints still cross.

**The premise is the white label, and it is contingent.** The mockups hit this
wall because `.btn--p` hard-codes `color: #fff`. The app does not: it has
`--c-accent-text`, which inverts with the theme, so a light indigo carrying
_navy_ text is both a 7.34 link and a 7.34 button. **The constraint dissolves
the moment the label is allowed to invert too.** Stated as a law in an earlier
draft of this file; it is a law about two-colour systems with a fixed label,
which is a smaller claim and the honest one.

The ladder and the role indirection stay regardless — they carry the hover
state and the dark accent, and they are what stopped a default and a hover
button rendering identically. But do not split the pill's role from the link's
role in the app unless something forces it.

So the five `--indigo-*` rungs are **frozen** at Stripi's published values and
never change, and `--primary`, `--primary-deep`, `--primary-press`,
`--primary-soft`, `--primary-subdued` are **roles** that point at a rung. In
dark the resting pill drops a rung; that collides with hover, so the whole
progression _deepens_ on the way down rather than brightening. Lightening is not
available — a lighter indigo cannot carry a white label at all.

---

## Type

**IBM Plex Sans stands in for Söhne.** Söhne is proprietary; the documented open
fallback is Inter from a CDN, which is forbidden here (it hangs the screenshot
harness, which is what gives this repo visual regression tests at all). Plex
Light carries the same editorial air at weight 300 with negative tracking. If
the direction ships for real, license Söhne.

- **Display is weight 300 with negative tracking.** Bumping to 400 collapses the
  whole direction; the thin tracking is the typographic signature. The only
  place it reaches inside a working surface is a figure at `--fs-2xl` (28px) —
  the Contract banner's Total portfolio (`.ct-hero__v`) and, a step quieter,
  each funding tile's amount (`.ct-ft__v`) — where 300 still reads as a figure
  and the banner stays the one dominant element on its page.
- **Tabular lining figures on every numeric cell**, declared at `:root` rather
  than per component — that omission is why the gap heatmap, a bespoke div grid
  rather than a `DataGrid`, was the one surface entirely about comparing
  magnitudes down a column and set in proportional figures.

  **Correction, measured: with this face the property is inert.** Ten of each
  digit at the computed font on six numeric surfaces gives a spread of 0 — and
  the spread is still 0 with `font-variant-numeric` forced to `normal`, in both
  Plex Sans and Plex Mono. **IBM Plex ships uniform-width lining figures by
  design.** The plan chose Plex _for_ its `tnum` support; the outcome is right
  and the reason was slightly wrong — the guarantee comes from the face, not
  from the property. Keep the declaration anyway: it is the correct guard the
  day the face changes again, and it costs nothing. Six narrower
  re-declarations elsewhere are redundant for the same reason and are harmless.

- **Plex is not a variable font on `@fontsource`**, so a weight with no cut is
  synthesised and looks wrong. `h1 { font-weight: 650 }` was a variable-font
  trick that survived into this direction and smeared at 28px. Nine static cuts
  ship: Sans 300/400/500/600/700, Mono 400/500/600/700. Two of those — Mono 500
  and 600 — exist only because a DOM walk and a read of the canvas exporters
  found them; a grep would not have. Cost: 174KB against Geist's 58KB, paid
  deliberately, and now preloaded from the document with metric-matched
  fallbacks rather than discovered after the stylesheet parses.

- **The scale has no display step yet, so the 300-weight signature is not
  visible in the app.** It tops out at 28px, where 300 reads as an editorial
  title; below ~22px it reads as faint, which is why h2/h3/h4 stay at 600. The
  mockups' signature lives at 40–72px in a hero the app does not have yet. The
  display step arrives with the hero, not before — adding a 36px token nothing
  renders would be a dead token.
- **Type steps at breakpoints; space flows between them.** Fluid headings in
  product UI shrink in a sidebar and look worse.
- `--fs-xs: 11px` is pinned by `saveStatusContrast.test.ts`.
- **Read text has a floor, and the Roadmap states it.** Anything a person must
  read there is `--c-text` or `--c-text-muted` at `--fs-sm` (12px) or above —
  names are `--fs-md` (14px), weight 500 — and the sheet does not use `--fs-xs`
  at all. The muted step measures ~11:1 on the field, so it is a register and
  not a fade: a quieter row is said by weight of ink, never by making its name
  harder to read. `--c-text-faint` is decoration on that screen. Other sheets
  still set footnotes and sub-lines in faint at `--fs-sm`; that is how they were
  built, not a licence for new read text.

---

## Space, shape, depth

Spacing is Stripe's published scale: 2 / 4 / 8 / 16 / 24 / 32 / 48, plus 64 and
96 for ultrawide region gutters. Layout is modelled as **stacks** rather than
ad-hoc flex, which is why Apps screens stay on one rhythm.

**Depth is a keyline, not a shadow.** Stripe Apps has no elevation scale;
containment is 1px. The two shadow tokens belong to the marketing surfaces — the
figure card, the mesh-edge lift — and appear nowhere else. No translucency
anywhere: `backdrop-filter` is gone, which is also what stops headless
screenshots hanging.

Radii tighten: a flat opaque card at 16px reads consumer, and this is an
instrument.

---

## Layout

> **Reclaimed width becomes a second region, never a wider single grid.** A grid
> stops being readable around 1600–1800px, because the eye has to travel from a
> sticky row label to a trailing total.

`.layout` — content, then a rail at 1400, then a wider rail at 2560 with content
capped at 1800. **The frame never depends on what a page holds**: at 2560+ every
route takes the wide frame (`--page-wide`) and anything that is not a two-region
grid caps at 1800 and aligns left, leaving the right empty. It used to widen
only for a page containing `.layout`, so Data & Settings, the plans timeline and
the plans loading state rendered 752px narrower and 376px further right than
the page before them (docs/audits/2026-12-layout-alignment-audit.md). `.band__cols` — copy left, figures right, same 1800 cap, for any
band **outside** `.layout` that holds a table. `.meas` — 1240, for a reference
table, because a token table is not a data grid.

**"Copy left, figures right" undercounts the band by two slots.** All three
mockups put a third thing in the left column — tags on Capacity, a quarter
strip and a legend on Contract — and two of them put a full-width `Banner`
_above_ the two columns. The shared `Band` therefore has `children` (extra
left-column content) and `lead` (full width, above). A rule derived from one
screen described one screen.

**The 1800 cap is about ROWS.** A gantt's label sits directly above its own mark,
so the cap buys it nothing and costs it axis; a field whose labels are local to
their marks takes the full width. Capping a time axis at 1800 on a 3440 screen
defeats the point.

**An editable Gantt takes the width.** The Project Planning board keeps its left
edge on the frame (so `wordmark.left === h1.left` still holds) and bleeds to the
viewport's right gutter: ~1616px at 1920, ~2930px at 3440, against the shell's
1480/1800. It is CSS only, in `src/views/Timelines/timelines.css`, at the (0,4,0)
specificity `scripts/specificity.test.mjs` records. Every other page keeps the
cap.

### The ultrawide dividend is not always an axis

The plan predicted the roadmap would use 3440 to fit a horizon that otherwise
scrolls. Measured, that was capacity mistaken for payoff: the horizon is fifteen
months and fits uncompressed at **1280**, with room for thirty. What ultrawide
actually buys that screen is **height** — the section head and its toolbar
share one row from 1400 (the mockup argued 2000; measured on the rendered row
they already fit at 1280, and 1400 is held for the wider strings live data
produces and is where `.layout` splits anyway), and the closing band goes from
one region to three. The 692px that was measured for this was on the
lane-packed field; with one row per bar the page is taller at every width, so
treat it as the direction of the dividend and not a number.

**A height dividend is a legitimate answer to "too dense".** Do not assume the
win is horizontal.

And there is a third case, from Capacity: sometimes it is **neither axis nor
height, but room inside a single instrument.** That screen gets _taller_ from
1920 to 3440. What the width buys is the grid going from ~1222px to 1800 and
the name column from ~183px to 270px — the difference between "Solution Archi…"
and the skill. Seventeen week columns fit at 1280, so nobody should claim that
grid needs an ultrawide to fit. It needs one to be comfortable.

**The rail sits beside the roster at every width from 1400.** The page used to
cancel `.layout`'s split between 1400 and 2559 and stack the rail under the
roster; that override is deleted. The cost is the name column — measured 129px
at 1400, 139 at 1920, 270 from 2560 — and it is paid by the one thing that cost
width for nothing: the remove button leaves the flow between 1400 and 2559
(positioned over the cell's edge, still shown on hover and focus). The rail is
the claim plus a staffed-supply skill table, so the question the grid cannot
answer — which _skill_ is thin, and in which weeks — is read beside the cells it
is worked out from, and the first cell you can type in is under the hero, not a
band below it.

Two rosters side by side at 3440 is not available: 1800 ÷ 2 puts a week column
under the minimum cell box. They stay stacked.

### A folded list is its own table of contents

Financials Settings used to be the one exception to the region rule: a 1240
form measure and a rail holding a table of contents and the save-cost card.
When its six panels became one-line disclosures, the closed panels _were_ the
table of contents, so the rail printed the same six names beside themselves.
And the measure never held: `.meas` is `margin-inline: 0 auto`, an auto margin
on a grid item turns off stretch, and the column shrink-wrapped to its widest
open panel — 680px of a 946px track at 1536 with only the Work Order registry
open, its Owner, Start and End on three lines.

The rail is gone (2026-12-22). The save-cost card is a strip above the panels,
and from 1400 the second region is **inside each open panel**: description and
footnote in a left column, controls on the right. The strip and the panels
split on the band's line (`.band__cols`' 400px copy column, less a card's
padding and keyline), so the band's table, the strip's figures and every
panel's controls start at one x. The controls keep the ~900px they were tuned
at; the page gets shorter rather than the fields getting longer. Below 1400
a panel stacks and its controls take the full width. **`.meas` is not a grid
item's width**: put it on a block, or set the track.

### A computed headline breaks every test that pinned the page title

Four views have now had to move their e2e landmark for the same reason: their
`<h1>` stopped being a constant and became a claim about the data, so
`getByRole('heading', { name: 'Contract & WOs' })` and its three siblings
match nothing. Nobody warned anybody; each agent discovered it alone.

**It is a general consequence of this direction.** Headlines assert something
true about live data — that is the rule that keeps them honest — so no test
may pin one. Pin a section head, a panel title or a tablist: something whose
words are the product's vocabulary rather than its reading of the data.

The failure is worse than it looks, because of how it presents. A landmark
that no longer resolves **aborts the whole sweep at that navigation**, so a
spec sweeping every route stops at the first broken one and reports a handful
of failures from routes it did reach. A pairs-counted tripwire catches a sweep
that measures the _wrong thing_ and is silent about a sweep that _never
finishes_. One such landmark hid 378 pairs per theme for a day.

### The wordmark sits above the headline

The nav box is identical on every screen at every width — chrome that changes
between screens reads as a different site, which is a worse failure than an
imperfect seam on one page. A page whose body is narrower than the frame (the
plans settings measure, any page at 2560+) keeps a full-width nav, and its body
starts at the same left edge as every other page.
Nothing in the nav may depend on the route _within a workspace_. The bar shows
one workspace's links at a time — Financials (Team, Quotations, Roadmap,
Contracting, Settings) or Planning (Delivery Monitor, Project Planning,
Settings) — chosen with the switcher right after the wordmark
(`src/components/topnav/`). Every page of a workspace shows the same links in
the same places; the box, the wordmark and the switcher sit in the same places
on every page of both. Within a workspace the old rule holds unchanged: the
quarter picker used to sit in the bar on the two quarter views only, and every
link after it jumped 132px under the cursor on the others. It now **opens the
Team and Quotations heroes' eyebrow row** (`ScopeSwitch` inside `QuarterScope`):
`‹ Q3 2026 ▾ ›`, the page's one filled indigo pill, ahead of the sentence that
names the scope and at the same x as the wordmark and the h1. It used to sit in
the hero's top-right corner, which on a 3440 screen is ~2000px from the h1 — the
failure this file already bans for `SegSwitch`, and the reason nobody saw it.
Once the hero scrolls out, a compact twin docks under the nav at the h1's x
(an IntersectionObserver on the hero's switch, never a scroll listener), so a
40-card Quotations list always says which quarter it is. The year grid opens in
the top layer (`popover="manual"`), which is why it can live inside the clipping
hero. The nav itself still never changes with the route. The active
link is heavier, so each link reserves its bold width (a hidden `::after` copy)
or the links after it shift 2px. `e2e/frame.spec.ts` measures all of it.

That produced a better rule than the one it was meant to serve. The original
was "the wordmark sits at the wrap edge", which held only trivially, because
the nav and the body shared an edge. On a screen where they do not, the rule
that survives is **`wordmark.left === h1.left`** — the wordmark sits above the
headline, always, and on a narrow-measure page that means the nav's left
content indents to meet the body while the nav box itself does not move.

With one frame on every route the wordmark and the headline share one x on
every screen, so this rule and the frame rule now say the same thing.

### A sticky rail needs somewhere to travel

`align-items: start` collapses a grid item to its content, so a sticky rail
inside one is inert. This survived four rounds of "render and look" because **a
full-page screenshot paints a sticky element once, at its start position** — an
inert rail and a working one are the same picture. Found by scrolling a real
viewport.

---

## Components

The inventory is Stripe Apps': `Button` `ButtonGroup` `Link` `Menu` `Tabs` ·
`Accordion` `Badge` `Banner` `Chip` `DataTable` `Table` `PropertyList` `List`
`TaskList` `Toast` `Tooltip` `Spinner` `Divider` · `Checkbox` `CurrencyField`
`DateField` `DateRangePicker` `FormFieldGroup` `Radio` `SearchField` `Select`
`Switch` `TextArea` `TextField` · `BarChart` `LineChart` `Sparkline`
`MeterChart`. Every control carries all seven states: default, hover, focus,
active, disabled, loading, error.

**Four of these cannot be specified by a picture** — they are behaviour, and a
mockup of them is a mockup of one frame: `ButtonGroup` (collapses into an
overflow menu under pressure), `FormFieldGroup` (shared validation and label
relationship), `DateField`/`DateRangePicker` (a calendar), `DataTable` (sort,
selection, pagination, empty, footing). Implement these from the documentation,
not from the board.

**Where Stripe has no answer, recorded so nobody mistakes an invention for a
spec:** Banner has exactly three types (`default | caution | critical`) and no
success register — ours is an invention and is marked as one. Badge's `info`
register is the brand blue, which here means _interactive_, so `.tag`'s indigo
is a borrowed colour that works only because funding codes are its sole wearer.
There is no empty state and no loading skeleton in the inventory, and this app
needs both. There is no destructive register in the marketing palette, and
overloading the shortfall red for "this will delete something" is a decision to
take on purpose — this app descopes projects.

### Patterns this build repeats

Class names are cited so the next surface reuses the rule rather than a
lookalike. Each is a view-local sheet today; where a second surface wants one,
it moves to the shared sheets rather than being copied.

**The skill table in a rail** (`.cap-rail`, `.cap-skills`). A rail that carries a
table is two stacked surfaces, not a nested one: the navy `.rail` claim, then a
plain `.card.cap-skills-card` beneath it. A card inside the navy panel would need
an ink for every cell on a ground the table was never specified against. Rows are
tight (`--sp-1` + `--sp-0` above and below a `--fs-md` line) because the rail is
sticky and must fit the viewport or its foot is unreachable. Columns are skill,
people, quarter average, weeks short, and a trend (`.cap-skills__trend`, a
56×18 sparkline sized through `--spark-w` / `--spark-h`). Trends are zero-based —
one ceiling for the skill rows so they compare, their own for the footer — and
the sparkline is `aria-hidden`, so the three figures also ride as
`.cap-skills__sr` text. A skill nobody holds is a true 0, tinted
`--c-tint-deficit-1` (`.cap-skills__nil-row`), its weeks-short and trend an em
dash; on an empty quarter `.cap-skills--none` takes the tint off, because a ramp
that marks every row marks nothing. Below 1400 the block is capped at 640px.

**The Work Order column** (`.pc-sum__wo`, `.pc-wo`). A collapsed project row
says which Work Order it is on straight after its name — `WO06`, `WO04 › WO05`,
or `Pipeline` — and carries no money. `--pc-cols` is declared once, on `.dm-main`
(chevron, name, work order, estimate, funding, quarters, +), so a track never
resizes to its widest chip and cards line up across sections; long codes ellipsis
and the full text is the chip's name and tooltip. The chip is one step louder than
the quarter chips beside it (`--fs-sm` at 700 against 600, a 60% accent border) so
the two indigo families do not tie, and it is an outline, not a filled pill:
indigo means interactive, and thirty-six solid pills down a list read as thirty-six
buttons. Pipeline is a dashed outline on both chips (`.chip--pipeline`); the hatch
is for bars, because a stripe behind a label is a contrast failure waiting for a
theme. `.pc-quarter` chips carry the quarter label alone. What each quarter is
worth, against which Work Order, lives in the expanded stat strip.

**The stat strip** (`.stat-strip`, in the expanded project card). One row —
Estimate, Actual, Variance, **ADR** — and every € carries its man-days in brackets
on the same baseline: `€90,000 (113.7 MD)`. The brackets (`.stat-strip__md`) are
`--fs-sm` at 500 against the figure's `--fs-xl`/`--fs-2xl` at 700, so the strip
reads money first and days second; they inherit the Variance's surplus/deficit
ink, and the two always share a sign. The quarter line carries each quarter's
days the same way. ADR (average daily rate) is Actual € ÷ planned MD and is the
rate the Estimate is read back into days at, quarter by quarter
(`projectEffortSplit`); with no priced effort yet it is the baseline rate and
says so under the figure. Descoped and archived projects show `—` for ADR and no
Estimate days: they bill nothing, so there is no rate. A two-row € / MD ledger
was tried and rejected — it doubled the strip's height for one extra unit.

**The split bar** (`.ct-hb`, in the Contract banner's inverse tile). One pill bar
(`.ct-hb__bar--lg`, 14px) split into Contracted (solid `--c-on-brand`) and
Pipeline (`--c-hatch`), and under it a thinner bar (`.ct-hb__bar--sm`, 5px,
`--c-on-brand-quiet`) for internal cost on the same scale, so the length of the
second against the first is the claim. Both are `aria-hidden`; the legend line
beside them (`.ct-hb__leg`) carries the figures, and they are not restated. The
hatch is re-pointed for the tile (`--c-hatch-gap`, `--c-hatch-ink` on `.ct-hb`,
with `--c-hatch` restated there so it resolves with them), not redrawn. Total
portfolio is the one lead figure of the banner; contracted, pipeline and cost
are bars under it, not three figures of one size.

**The funding band** (`.ct-fund`, `.ct-fund__bar`, `.ct-ft`). A full-width soft
band under the banner: one segmented bar (14px, 2px gaps, `flex-grow` by share,
`--fund`) over four tiles in the same order, two across and four from 1100px. It
is the one place a funding source is a colour — alone and legended — and every
tile also carries the swatch and the two-letter code, so no reading rests on
telling four hues apart. The bar is `aria-hidden`; the tiles are the same facts
in words. It splits the internal cost basis and its head says so.

**The year ledger** (`.ct-yr`, `.ct-yr__split`, `.ct-yr__sub`). A `Band`
between funding and the quarter ledger, at client estimate: years are ROWS
(calendar years, `FY26`), each with its own `ct-bar` split and the share signed
in words beside it, and the full euro figure in every cell, because a year total
is a figure people quote. A year is its quarters plus any lump-sum Work Order
(value, no project behind it) its term places there, split by months covered.
What no term places is a **No year** row that names the codes, computed as a
residual so the rows always foot to the banner. "Fully signed" and "nothing
signed" are said only when exact; everything between them is held to 1–99%. The
quarter ledger gains a **No quarter** column for the same lump sums, so its
Contracted row foots to its Total. Term dates place lump-sum value on this page
only; the cost engine reads no term.

**The archive disclosure** (`.ct-wo__toggle`). Closed items are a row, not a
second table: a real `<button>` (`aria-expanded`, `aria-controls`) in the row's
label cell reading "Archive · N closed", whose money cells are the closed items'
own subtotal, over a `<tbody hidden>`. Open rows plus the archive row come to the
footer whether it is expanded or not — hiding a row never hides its figure.

**The sticky gutter** (`.rm-grid`, `.rm-name`, `.rm-head--*`). A row is one bar:
a name column (`--rm-gutter`, `clamp(184px, 16vw, 288px)`) and one column per
month (`--rm-col-min` 48px). Every gutter cell is `position: sticky; left: 0`,
opaque, with its own keyline edge, so on a horizon that scrolls sideways the
bars pass under the names. The header rows have fixed heights (`--rm-h-fy`,
`--rm-h-q`, `--rm-h-m`) because the sticky offsets have to know them; the month
row sticks at `--rm-stick` plus the quarter row, where `--rm-stick` is
`--nav-dock` on the page and 0 inside the bounded scroller
(`.rm-scroll[data-wide]`). The container clips (`overflow: clip`) rather than
scrolls, or the header would stick to a scroller that never moves. Names wrap and
never truncate. Nothing is auto-placed: every item sets its row and column.

**The view switch** (`SegSwitch`, `.seg-switch`; `.team-head`, `.plans-head`). A
page that answers one question from two or three sides swaps its body rather
than stacking it: Team is Gap by skill | Weekly roster, Delivery Monitor is Burn |
Mapping (plus Timeline | Links while planning is on, `plansFeatures.ts`). The switch sits on the section claim's row, left-aligned at
every width and wrapping under the claim when it must, never pushed to the far
edge where a 3440 reader loses it. The choice lives in `?view=` and moves with
`router.replace(…, { scroll: false })`, so a link opens the view it names and
switching never jumps the page. It is a full tablist (roving tabindex, arrows
select, Home/End) because each option replaces a panel; the Roadmap's pressed
buttons stay buttons, because its options redraw one field and have no panels.

**The hero strip, odd counts** (`.figs--odd`). PageHero lays figures two across;
with an odd count the last figure takes the row, so a three-figure hero is 2 + 1
and the hairline colour behind the gaps never shows as an empty grey tile. A
secondary action is a text link whatever element it renders: `.hero__link`
resets the UA button, which otherwise read as disabled.

**The Gantt** (`.pt-grid`, `.pt-bar--*`). The sticky gutter, on a weekly axis:
a column per Monday (`--pt-col-min` 30px), a gutter of `clamp(200px, 20vw,
320px)`, and month bands over the week ticks. The year prints on the first band
wide enough to hold it and on every January; a one-week band drops to the tick
size. Status is fill **and** shape: done is solid, in progress fills to its
percentage, not started is an outline, on hold is the hatch, and a phase is a
thin span bar. Late is a word in a keyline chip, on leaf tasks only — a phase is
late only through its tasks. The axis is built from every task, so collapsing a
phase or hiding done work never moves a bar.

**The burn-up** (`.pb-chart`, `.pb-line--*`, `.pb-rule--*`). The one dominant
element of the Burn view: hand-drawn SVG at its measured width (ResizeObserver),
in the rail from 1400px and above the ledger below it. Series differ by dash, not
hue: actual is solid, and planned (with planning on) dotted. There is no forecast
line: the user judged backlog and forecast the same question. Backlog and quote are
horizontal rules labelled in text; today and plan end are vertical rules whose
labels sit in the top margin, where no rule label can land on them. The figure
carries a one-sentence text alternative (`chartSummary`) and the stat strip
under it restates the figures. Under the strip, "Stories behind these figures"
lists every story counted, and its SP and MD footers equal the row: the check a
reader would otherwise do in Excel, where European settings read "0.5" as text.

**The mapping** (`.mp-*`, `MappingView`). Project names left, DevOps tags right,
one BAND per name: the name node and the tags that count under it share a band,
so each line is a short fan in the gutter and no two lines can cross, at 60 tags
as at 6. The tags still to place are the first band, dashed. Line kinds differ by
dash and ink, with a legend: a name tag is solid and locked (a rule never beats a
name tag), a prefix dashed and labelled, a rule indigo with a grip and Unlink, a
stale rule dotted amber to a Check node. Connecting changes every later extract,
so a drop opens a docked confirm bar that states the stories and SP it moves;
unlinking returns to a state the reader already knew, so it applies at once with
Undo. Every drag has a keyboard twin (Connect…). Lines are measured from node
rects in a layout effect and a ResizeObserver.

**The link board** (`.pl-cols`, `.pl-trayscroll`, `.pl-tchip`), parked with planning. Three columns,
`repeat(auto-fit, minmax(260px, 1fr))`: plans as drop targets, the selected
plan's links, and the quotation tray. The tray scrolls inside
`min(70vh, 760px)` and is focusable, so thirty quotations do not make a page and
a viewer can still scroll it from the keyboard. Every drag has a button twin —
"Link to <plan>" on each tray row, × on each link — and a quotation already on
the selected plan says "On <plan>" in ink rather than offering a disabled button.
Viewers get no grip and no drag. The drag carries its own MIME type
(`application/x-cockpit-project`), so a drop is accepted on the data, not on
React state that may not have rendered yet.

**The report in a rail** (`.pl-rail`, `.pl-rep`, `.pl-tbl`). The skill-table
rule again: the navy `.rail` claim states the drift in one sentence ("12 stories
match no project, 40 MD unattributed"), and the tables sit in a plain card
beneath it. Unmatched stories are listed by their whole SET of tags, one row per
set with a total, and stories with no tag at all on their own line: rows that add
up to the claim. One row per tag counted a three-tag story three times and made
each co-tag look like the one to fix. Figure columns never wrap from their unit;
the name column takes the slack.

**The editable Gantt (Project Planning, `/timelines`)** (`.tl-*`, contract in
[`docs/timelines/design.md`](docs/timelines/design.md)). One scroller holds both
panes: the table and the Gantt are two columns of the same scrolling box, split by
a draggable `Splitter`, so a row is one row in both and vertical scroll cannot
drift them apart. The Gantt gets at least 55% of the width, because the failure
to avoid is a table that eats the chart — but the table no longer drops columns
to make room. Its gutter, ID and Name stay frozen; the rest slide under them,
driven by one `--tl-tx` offset from a proxy scrollbar pinned to the pane's foot
(Shift+wheel and keyboard focus move it too). Rows are flex, not grid, because a
sticky cell in a grid row is confined to its own grid area and drifts. Column
edges show a grip on header hover; double-click auto-fits. Empty Gantt area pans
the board when dragged. **Status is a shape; the hue is the person's choice.** A
bar's fill says where the work stands (outline only, track plus fill to the
percent, solid, hatched for on hold). Its hue follows the person's Colour by mode
(RQ-0006): by default the status (To start slate, In progress blue, Completed
green, On hold olive, the table's status icon matching), or the group, or none.
Status hues alias group hues, none is red, rose, indigo or amber, and red is
still left to mean late. The shape and the word stay the primary signal, so
colour is never the only one. Every hue is contrast-checked on every row ground
in both themes. **The blast-radius ripple** is
the module's one signature motion: when an edit moves other bars, they travel to
their new dates in dependency order, 40 ms a generation, each leaving a dashed
ghost where it was, and the `cascade` toast says the same in words. It is the
Motion contract's "cells ripple in dependency order" taken literally. Every
surface follows the house rules above: a keyline instead of a shadow, indigo for
the interactive only, no translucency. `docs/timelines/design.md` is that module's
contract, and records in its §13 where it departs from this file.

**The Work Order Gantt (Contracting, `?wo=gantt`)** (`.wg-*`). The Roadmap's
grammar — sticky name gutter, year / quarter / month bands, a Today line that
flips near the edge — with one difference: WO terms are not month-aligned, so
every bar is placed **day-accurately**, `left`/`width` as a percentage of the
horizon on one absolutely positioned track per row. Expanding a WO shows its
projects' quarters: solid on this WO, an outline carrying the other WO's code,
hatched for pipeline, so a hand-off between WOs is visible. Money stays in the
tooltip and the ledger, never on a bar (rule 13).

**The access grid (`/admin`)**. Every column says which workspace it grants:
the two settings columns read "Financials settings" and "Planning settings",
each workspace is a tinted band with its page count, both header rows stick
inside the grid's own scroller, and each select's title is "Financials · Team
access". An unlabelled None/View/Edit is a grant nobody can read.

---

## Motion

`MOTION_INTENSITY: 7`, with one discipline that makes it an asset:

> **Motion is how the app shows you what changed** — the same job the product
> does. Every animation encodes a change or it does not ship.

Quarter switch morphs figures rather than swapping them, because "what changed
when I moved from Q3 to Q4" is the question the tool exists to answer and is
currently unanswered. Saving is a record, not a toast. Cells that recalculate
ripple in dependency order, showing the blast radius of one edit.

Compositor only — `transform` and `opacity`. Never `transition: all` (the repo
has zero instances; that record holds). Interruptible: a mid-animation click
wins. `window.addEventListener('scroll')` is banned. **`prefers-reduced-motion`
is a second design, not a fallback** — every motion has a reduced variant that
still communicates the same change, never a frozen mid-frame.

**Tokens, not hand-typed values** (`src/styles/tokens.css`): `--dur-1` 120ms
(hover, press), `--dur-2` 180ms (pop-overs, chevrons), `--dur-3` 260ms
(disclosure, drawer), `--dur-4` 360ms (morph); `--ease-out` to arrive,
`--ease-in` to leave, `--ease-inout` to travel. Leaving is faster than arriving.

**A disclosure animates its track size — the one exception to "compositor
only".** `Collapse` (`src/components/ui/Collapse.tsx`) runs `grid-template-rows`
0fr → 1fr with an opacity and 4px rise, because the change it encodes _is_ the
space opening; a fade over a jump would tell the eye the wrong thing. It unmounts
when closed, so forty closed Quotations cards keep no DOM, and a bulk change of
more than six cards snaps instead of animating forty at once. **Exits are seen**:
menus, the quarter grid and modals play a short `is-closing` keyframe before they
unmount, instead of vanishing. A quarter change remounts the hero's figures with
a 6px rise; arriving on a page never animates.

---

## Rules that are arguments

Carried forward deliberately.

1. **No translucency anywhere.** The frost is gone, which is what makes headless
   screenshots stop hanging and gives this repo visual regression tests.
2. **Each colour token is written once.** `tokens.css` declares light and dark
   together as `light-dark(light, dark)`, and `:root` declares
   `color-scheme: light dark`, so JS-off and a CSP that forgot to nonce the theme
   script still land on the system's palette. The palette used to be written twice
   and drifted for real: two tokens reached one block and not the other. **Only
   the shadows are still written twice**, in `[data-theme='dark']` and a
   `prefers-color-scheme` block, and `scripts/tokens.test.mjs` enforces identical
   property sets for those. The header comments in `src/styles/tokens.css` are
   the argument.
3. **Lightning CSS keeps the last authored of a prefixed/unprefixed pair.**
   Moot with the frost gone; the general rule stands, because getting that order
   wrong silently deleted the standard property in seven rules.
4. **The canvas exporters hold hardcoded light literals, on purpose.** Resolving
   them from live CSS was tried and shipped a measured bug — a dark-theme user
   exported a slide with dark-palette pastels on a light card. A deck slide is
   light whatever theme its author is in. `scripts/tokens.test.mjs` pins all 25
   literals, so drift fails the suite instead of reaching a deck.
5. **Roadmap names take their ink from tokens, in a gutter nothing is drawn
   across.** `.rm-name--dark` is `--c-text` and `.rm-name--light` is
   `--c-text-muted`, on the opaque gutter ground, both themes. The halo is gone —
   it defended a label against the today rule running behind it, and a name in
   the gutter has no such rule — and the contrast test asserts `--rm-halo` is
   absent. Neither ink is a literal.
6. **Colour is never the only channel.** See the table.
7. **Sentence case**, not Title Case, on every heading and button.
8. **An inverse surface is not the body ink.** `--ink` was doing two jobs —
   "darkest text" and "inverse surface" — which are one value in light and two
   in dark. The identical declaration is the quietest mark on a white page and
   forty shouting near-white pills on navy, **with every contrast pair passing**.
   Any `background: var(--c-text…)` has this latent bug and no contrast test
   will find it.
9. **The gates are necessary and they are not the check.** A contrast gate
   catches one class of error completely and is silent on the class that makes a
   design look dull or unreadable: the roadmap's first render had a
   label-to-rule ambiguity with perfect contrast on every glyph and a field you
   could not read. **Look at the PNG. Then scroll it.**
10. **A class with no rule behind it is invisible to every gate, for two
    different reasons.** jsdom applies no stylesheet, so a render test sees the
    attribute and asks no further; a contrast gate measures painted pixels, so
    an element with nothing painted on it has no pair to fail. A legend swatch
    wearing a class that did not exist rendered as a blank 22×8 box beside the
    word it was explaining, and everything was green. **This bounds what the
    unit suite asserts: it can prove a class is applied and nothing about
    whether it paints.** A legend is where this does the most damage, because
    its whole job is to be a faithful copy of something else — so walk the
    sheet and assert each swatch class appears in a rule.
11. **A CSS syntax error is invisible to three of the four gates.** An
    unterminated comment in `ui.css` made Turbopack refuse the sheet and every
    page 500 — with `npm test`, `npm run typecheck` and `npm run lint` all
    green. Only `npm run build`, or a browser, can see it. A loop of
    "unit tests, typecheck, lint, hand back" has a hole exactly the shape of a
    stylesheet.
12. **Measure, do not model.** Six versions of the contrast checker were wrong
    the same way — a model of a value standing in for a reading of it. A token
    file can be read wrong, a `color-mix` can be mixed over the wrong ground, a
    gradient has no `background-color` at all. A painted pixel cannot lie about
    what it is.
13. **A collapsed row names a state; it does not carry money.** Quarter chips
    used to print a euro each, which made the row a second, worse table. The row
    says which Work Order the project is on and which quarters it spans; the
    figure is in the expanded stat strip beside the same code. The test for any
    new chip: does it name a state, or is it a number in a chip's clothes?
