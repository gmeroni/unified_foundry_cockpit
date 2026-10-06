# Mockup brief — the STRIPI direction

Read this, then `design/mockups/03-estimates-stripi.html` as the reference and
`design/mockups/stripi.css` as the system. Your job is ONE screen.

This supersedes `design/BRIEF.md` entirely. The drenched-Carbon deck
(`01-overview.html` … `08-system.html`) is the PREVIOUS direction. Do not read it
for style. Do read it for **content** — the eight screens hold the real
information architecture, the real copy and the real figures, and those carry
over unchanged.

## The single most important rule

**`design/mockups/stripi.css` is the system. Link it, use its classes, and put
only genuinely page-local CSS in a `<style>` block.** If you find yourself
writing a button, a table, a field, a tag, a section head or a rail, it is
already in there. If something is missing and belongs to more than one screen,
say so in your report — **do not edit `stripi.css`**, three agents are working at
once and it is shared.

## TWO languages, and knowing which one you are in

Stripe has two design systems and this direction uses **both**, deliberately.

- **The marketing language** — gradient mesh, 300-weight display with negative
  tracking, the single indigo pill, the navy featured card. Derived from a
  pricing page. It owns the **chrome and the hero**.
- **The product language** — the Stripe Apps UI toolkit the Dashboard itself is
  built from, at <https://docs.stripe.com/stripe-apps/components>. Dense, sober,
  8px grid, keylines instead of shadows. It owns **every surface where a number
  has to be read**.

**The rule: marketing language above the fold, product language everywhere a
figure lives.** A pricing page applied to an editable grid is exactly the failure
this split exists to prevent. If you are unsure which language a block is in, ask
whether the reader is being _persuaded_ or _working_.

Its code cannot be used — Stripe Apps extensions render in a sandboxed iframe in
the Dashboard and "don't support arbitrary HTML" — so we implement a published
specification rather than taking a dependency. Read the components index before
you invent anything; the anatomy and the states are documented there.

**The component inventory you are working from** (all documented, all with
states): `Button` `ButtonGroup` `Link` `Menu` `Tabs` · `Accordion` `Badge`
`Banner` `Chip` `DataTable` `Table` `PropertyList` `List` `TaskList` `Toast`
`Tooltip` `Spinner` `Divider` · `Checkbox` `CurrencyField` `DateField`
`DateRangePicker` `FormFieldGroup` `Radio` `SearchField` `Select` `Switch`
`TextArea` `TextField` · `BarChart` `LineChart` `Sparkline` `MeterChart`.
Note `CurrencyField` and `PropertyList` in particular — this app has both and
has been hand-rolling them.

**Spacing is Stripe's real published scale** and `stripi.css` carries it:
`--sp-xxs` 2 · `--sp-xs` 4 · `--sp-s` 8 · `--sp-m` 16 · `--sp-l` 24 ·
`--sp-xl` 32 · `--sp-xxl` 48. Layout is modelled as **stacks** (`.stk--x`,
`.stk--y`) rather than ad-hoc flex. **Depth is a keyline, not a shadow** — the
two shadow tokens belong to the marketing surfaces only.

One thing I could not get and you must not guess: Stripe's colour and `font`
token tables are rendered client-side as swatches and are **not in the page
source**. Colour and type therefore stay the marketing palette in `stripi.css`,
which is complete. Do not invent a "Stripe Dashboard grey".

## What the marketing system was missing

It is missing two things this product cannot run without. Both are already
solved in `stripi.css` and you inherit the solutions:

1. **A semantic palette.** Stripi's own document says it has none. Ten live
   meanings here. `--deficit` / `--surplus` / `--warn` are text inks at 4.5:1;
   `--fill-*` are non-text fills at 3:1. **Using a text ink for a bar is what
   made an earlier round's charts muddy. Using a fill for a label fails AA.**
2. **An ultrawide answer.** Stripi's breakpoint table stops at "Wide ≥ 1440" and
   its container is ~1200px. **3440 is this product's primary viewport and ~60%
   of its use.** A 1200px column on a 3440 monitor is the exact complaint that
   started this redesign.

## The rules

1. **Never invent a hex.** Everything resolves from `stripi.css` custom
   properties. If you need a colour that is not there, that is a finding for your
   report, not a literal in your file.
2. **Colour is never the only channel.** Pipeline is `.hatch` and takes **no hue
   at all** — that is what keeps indigo meaning "interactive" and nothing else.
   Descoped is a strike. Rate tier is rule weight. Funding is the two-letter code
   `CO GR VA DA` in a `.tag`; the four categorical `--fund-*` hues appear only
   where funding is alone and legended.
3. **Sentence case.** Plain declarative English, claims not labels, no hedging.
   **The headline asserts something true about the data** — "September is short
   three skills", not "Supply and demand overview". Every screen gets one.
4. **Display type is weight 300 with negative tracking.** Bumping it to 400
   collapses the whole direction. Money and every numeric cell get `.num`
   (`tabular-nums lining-nums`).
5. **One filled indigo pill per band.** It is the only filled button on the page.
6. **The mesh belongs on the hero and nowhere else.** `.hero` + `.hero::before`.
   A bare-canvas hero is off-brand; a mesh behind a data table is unreadable.

## Ultrawide is the part that has to justify itself

Reclaimed width becomes a **second region**, never a wider single grid — a grid
stops being readable somewhere around 1600–1800px because the eye has to travel
from a sticky row label to a trailing total. `stripi.css` gives you `.layout`
(single → rail at 1400 → wide rail at 2560, content capped at 1800) and
`.hero__cols` (copy left, figures stacked right at 2560+, which also stops the
mesh's warm right end from being 1700px of empty gradient).

**Judge the 3440 shot hardest. It is the one that has to earn the direction.**

### Correction, measured: the roadmap does not carry the ultrawide argument

The plan claimed "~55 month columns fit at 3440 before scrolling begins,
against a horizon that scrolls today." The capacity figure is right — 63
columns at a 40px floor — and the **implication is wrong**. The seed horizon is
Q2.26 → Q2.27, fifteen months, and it fits uncompressed and unscrolled at
**1280** (81.6px per month, room for 30). Ultrawide buys that screen no axis at
all.

What it does buy, measured: the page is **522px shorter at 3440 than at 1280**,
because the section head and a six-control toolbar share one row above 2000px
and the closing band goes from one region to three. **The ultrawide dividend on
a wide screen can be a HEIGHT dividend.** That is a real answer to "too dense"
and it is not the answer the plan predicted.

Do not repeat the 55-column claim. If the app's roadmap scrolls today that is a
layout bug in the app, not a width shortage — and the honest argument for month
resolution is not width either: it is that a gap _inside_ a quarter (Harbour
Onboarding pauses in March 27) is invisible at quarter resolution.

### A working surface opens on its instrument

Also measured: the full hero puts the roadmap's field at ~963px, so on a
1080-tall viewport the instrument is one scroll away. Use `.hero--compact` on
capacity, estimates, roadmap and contract — same mesh, same headline, same
single pill, ~260px shorter, figures beside the copy from 1400. The full hero
belongs to the index and the overview, which are briefing surfaces.

## Data — use this, invent nothing else

Scrubbed demo seed. **Never a real client name, a real person, or anything from
`docs/`.** Lift the figures for your screen from its drenched predecessor so the
two decks agree and everything still foots.

- **People (12):** Ada Whitfield, Bruno Castellan, Clara Nyberg, Dmitri Halloran,
  Elena Okonkwo, Farid Lindqvist, Greta Basile, Hugo Marchetti, Ines Delacroix,
  Janek Oyelaran, Kira Svensson, Luca Fontaine. Areas: Platform, Delivery.
- **Skills (9):** Solution Architect, Senior Engineer, Engineer, Junior Engineer,
  Data Engineer, Platform Engineer, Test Engineer, Squad Coordinator, Demand Analyst.
- **Projects (8):** Atlas Consolidation, Beacon Rollout, Cinder Migration,
  Delta Reporting, Ember Gateway, Fathom Analytics, Girder Refresh,
  Harbour Onboarding.
- **Work Orders:** SOW-A1, SOW-B2. **Funding:** EOS Core, EOS Growth, EOS Value, D&A.
- **Rate card (invented round hundreds):** baseline 400 MD / €800 day, flex simple
  €500, flex premium €1100, new flex €380 / €900. EUR, `€381,700` / `€381.7k`.
- **Quarters:** Q3.26 selected (Jul–Sep 2026); horizon Q2.26 → Q2.27.
- FTE to 1–2 dp, trailing zeros trimmed. **"Not priced yet" is an em dash, never €0.**

## Verify by rendering, not by reading

A static server is already running on `http://127.0.0.1:4321` serving
`design/mockups/` as its root. Do not start another.

```
SHOT_WIDTH=3440 MOCKUP_BASE=http://127.0.0.1:4321 node design/shoot-alt.mjs <your-screen>
SHOT_WIDTH=1920 MOCKUP_BASE=http://127.0.0.1:4321 node design/shoot-alt.mjs <your-screen>
SHOT_WIDTH=1280 MOCKUP_BASE=http://127.0.0.1:4321 node design/shoot-alt.mjs <your-screen>
```

It writes a viewport and a full-page PNG per width into `design/shots/`.
**Then LOOK at the PNGs and fix what you see. Render and look at least twice.**
Every single round of this project has found bugs that were invisible in markup
and obvious in the image — a stray `</div>` that reparented a whole column, a
control at `width:100%` collapsing its flex sibling to one word, a table that did
not foot. No page-level horizontal scroll at any of the three widths.

## Report

Write it to the path you were given. Cover: what you built; **what the 3440
layout actually does with the width, and whether you believe it**; any place the
Stripi system had no answer and what you did instead; anything missing from
`stripi.css` that belongs there; and anything in this brief that turned out to be
wrong. If you think the direction fails on your screen, **say so plainly** — that
is the single most valuable thing you can report, and finding it now is the
entire reason these three screens are being built before any app code changes.
