# Mockup brief — read this first

You are building one or two static HTML mockups in `design/mockups/`. Read
`DESIGN.md` at the repo root for the full system, and `design/mockups/01-overview.html`
as the reference implementation. Match it.

## Hard rules

1. **Do not edit `design/mockups/tokens.css` or `design/mockups/sheet.css`.** They are
   shared, and other agents are working in parallel. If you need a new shared
   component, put it in a `<style>` block in your own file and say so in your report —
   I will promote it.
2. **Never invent a hex value.** Every colour comes from a `var(--c-*)` token. The
   palette was computed for WCAG AA and a literal will break it silently.
3. **Zero radius. No shadows except `--sh-overlay` on overlays. No `backdrop-filter`,
   no gradients, no translucency.** Depth is line weight: `--w-line-thin` divides,
   `--w-line-thick` bounds and totals.
4. **Every figure is `class="num"`** (IBM Plex Mono, tabular). Every column head,
   label and annotation is `class="annot"` (Plex Condensed, uppercase, tracked).
5. **Sentence case** in prose and buttons. Not Title Case. The house voice is plain
   declarative English; claims, not labels; no hedging.
6. Structure every page exactly like `01-overview.html`: `.board` > `.nav` +
   `.sheet` > zones + `.sheet__body` (> `.datum` + `.sheet__work` > `.revs` +
   content) + `.titleblock`. Copy the nav and title block verbatim, changing only
   `aria-current`, the drawing name and the sheet number.
7. Include the `.mockbar` theme toggle from the reference at the end of `<body>`.

## What the direction means, in practice

- **A drawing dimensions only what is out of tolerance.** Anything normal is drawn
  and left silent — no colour, no annotation. The exception is the point.
- **Colour is never the only channel.** Pipeline is the `.hatch` class *and* a hue.
  Rate tier is rule weight. A funding source beside state colour is the two-letter
  code `CO` `GR` `VA` `DA` in a `.code` chip, not a colour band — funding hue is only
  used where it appears alone and legended (the Contract funding breakdown).
- **The title block's `REV` letter is the save indicator**, and a save lands as a new
  row at the top of the revision table. The toast and the audit log are one object.
- **Read-only is a real state**: a viewer sees values, not inputs.

## Data — use this, invent nothing else

From the committed demo seed, which is scrubbed and safe. **Never use a real client
name, a real person, or anything from `docs/`.**

- **People (12):** Ada Whitfield, Bruno Castellan, Clara Nyberg, Dmitri Halloran,
  Elena Okonkwo, Farid Lindqvist, Greta Basile, Hugo Marchetti, Ines Delacroix,
  Janek Oyelaran, Kira Svensson, Luca Fontaine. Areas: Platform, Delivery.
- **Skills (9):** Solution Architect, Senior Engineer, Engineer, Junior Engineer,
  Data Engineer, Platform Engineer, Test Engineer, Squad Coordinator, Demand Analyst.
  Engineer, Junior Engineer and Demand Analyst are premium-flex.
- **Projects (8):** Atlas Consolidation, Beacon Rollout, Cinder Migration,
  Delta Reporting, Ember Gateway, Fathom Analytics, Girder Refresh,
  Harbour Onboarding.
- **Work Orders:** SOW-A1, SOW-B2.
- **Funding sources:** EOS Core, EOS Growth, EOS Value, D&A.
- **Rate card (invented round hundreds, safe to show):** baseline threshold 400 MD,
  baseline €800/day, flex simple €500, flex premium €1100, new flex simple €380,
  new flex premium €900. Currency EUR, formatted `€381,700` / `€381.7k`.
- **Quarters:** Q3.26 is the selected quarter (Jul/Aug/Sep 2026). The horizon runs
  Q2.26 → Q2.27. **Author plausible client estimates** — the seed has none, so the
  contract screens would otherwise read €0. Label nothing as real.
- FTE is shown to one or two decimals, trailing zeros trimmed. **"Not priced yet" is
  an em dash, never €0.**

## Deliverable

Your HTML file(s), rendering at 1280, 1920 and 3440 without horizontal scroll on the
page (a wide data grid may scroll inside its own container). Verify with:

```
node design/shoot.mjs <your-screen-name>
```

then look at the PNGs it writes to `design/shots/` and fix what you see. **Render and
look at least twice** — the reference screen had four structural bugs that were
invisible in the markup and obvious in the image.

Report back: what you built, anything you put in a local `<style>` that should be
promoted to `sheet.css`, and anything in this brief that turned out to be wrong.
