# Mockup brief — port to real Carbon

Read this first, then `design/mockups/01-overview.html` as the reference. Your job is
to port one or two screens from the previous direction (a bespoke "drawing sheet"
language) to **real IBM Carbon**.

## The single most important rule

**`design/mockups/carbon.css` is compiled from `@carbon/styles`. Use Carbon's real
class names and real component anatomy. Do not re-implement a Carbon component by
hand.** The previous round failed review precisely because it used Carbon's tokens
with hand-written components, and the result read as a flat white page with a black
bar. If you find yourself writing CSS for a table, a button, a tag, a notification,
a modal, a toolbar or a form control — stop, and find the Carbon class instead.

Recompile after any change to the Sass entry (you should not need to):

```
npx sass --load-path=node_modules design/carbon-entry.scss design/mockups/carbon.css --no-source-map
```

## Components available in carbon.css

`cds--header` (+ `__name`, `__nav`, `__menu-bar`, `__menu-item`, `__global`,
`__action`), `cds--side-nav` (+ `__items`, `__item`, `__link`, `__link--current`),
`cds--content`, `cds--css-grid` + `cds--css-grid-column` + `cds--col-span-*` and
`cds--lg:col-span-*` and `cds--subgrid`, `cds--tile`, `cds--data-table`
(+ `--sm`, `--xs`, `--zebra`, `--sort`, `cds--data-table-container`,
`cds--data-table-content`, `cds--table-header-label`), `cds--pagination`,
`cds--btn` (+ `--primary`, `--secondary`, `--tertiary`, `--ghost`, `--danger`,
`--sm`, `__icon`), `cds--tag` (+ `--red`, `--green`, `--blue`, `--purple`, `--teal`,
`--magenta`, `--gray`, `--outline`), `cds--inline-notification` (+ `--error`,
`--warning`, `--success`, `--info`), `cds--content-switcher`, `cds--breadcrumb`,
`cds--search`, `cds--select`, `cds--text-input`, `cds--number-input`, `cds--toggle`,
`cds--checkbox`, `cds--tabs`, `cds--modal`, `cds--overflow-menu`, `cds--link`,
`cds--list`, `cds--progress-bar`, `cds--inline-loading`, `cds--skeleton`,
`cds--popover`, plus the type utilities `cds--type-*` and
`cds--type-fluid-heading-*`.

**Theme zones**: `cds--g100` and `cds--g10` re-theme a subtree. The shell header
carries `cds--g100` — that black header on a White page is the IBM product
signature, and it is a zone, not an override. The side nav carries `cds--g10`.

## Rules

1. **Never invent a hex.** Use `var(--cds-*)` for anything Carbon owns and the
   product tokens in `app.css` (`--deficit`, `--surplus`, `--warn`, `--fund-*`,
   `--tint-*`) for the rest. Run `node design/contrast.mjs` if you add a pair.
2. **Colour is never the only channel.** Pipeline is the `.hatch` class and takes
   **no hue at all** — that is what keeps IBM Blue meaning "interactive" and nothing
   else. Rate tier is rule weight. A funding source is the two-letter code
   `CO GR VA DA` in a `cds--tag`; the four categorical hues appear only where
   funding is alone and legended (the Contract funding breakdown).
3. **Sentence case** in prose and buttons. Plain declarative English, claims not
   labels, no hedging. Headlines should assert something true about the data —
   "September is short three skills", not "Supply and demand overview".
4. **Structure**: copy the `cds--header`, `cds--side-nav` and `app-content` wrapper
   from the reference verbatim, changing only `aria-current`, the breadcrumb and the
   page title.
5. **Carbon controls are `width: 100%` by default.** In a flex row give the control
   `flex: 0 0 auto` and an explicit `min-width`, and give the text `flex: 1 1 auto;
   min-width: 0` — or the text collapses to its longest word and the control spans
   the row. Use the `.sec-head` class, which already does this. Both bugs happened.
6. Keep the `.mockbar` theme toggle at the end of `<body>`.

## Data — use this, invent nothing else

Scrubbed demo seed. **Never a real client name, a real person, or anything from
`docs/`.**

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
- **Quarters:** Q3.26 selected (Jul–Sep 2026); horizon Q2.26 → Q2.27. Author
  plausible client estimates — the seed has none.
- FTE to 1–2 dp, trailing zeros trimmed. **"Not priced yet" is an em dash, never €0.**

## Deliverable

Render at 1280, 1920 and 3440 with no page-level horizontal scroll, in **both**
themes:

```
node design/shoot.mjs <screen-name>
```

Then **look at the PNGs in `design/shots/` and fix what you see. Render and look at
least twice** — every round of this project has found bugs that were invisible in
markup and obvious in the image. Note that `shoot.mjs` captures the viewport, not the
full page; for a long screen, take your own full-page capture to review it.

Report: what you built, any Carbon component that did not behave as documented, and
anything in this brief that turned out to be wrong.

---

# ADDENDUM — the drenched direction (supersedes the flat-Carbon pass)

Read `design/mockups/01-overview.html` as the reference. It has changed substantially.

## The rule

**Drench the chrome, keep the data crisp.** Colour at page scale where the page is
telling you something; a legible neutral ground everywhere a number has to be read.
A drenched data table is unreadable; a grey hero is what made the last pass dull.

## The structure every screen now takes

1. `.railbar` — a black rule of NUMBERED sections (`<b>01</b> Overview` …), current
   item marked, right-aligned quiet status. Copy it verbatim, change `--on`.
   The Carbon side nav and `cds--header` are GONE. Do not reinstate them.
2. `.drench` — a full-bleed IBM Blue field: `.drench__eyebrow` (mono, small),
   `.drench__h` (the headline, `clamp(2.75rem, 5.2vw, 6rem)`, **weight 300**),
   `.drench__lede`, `.drench__figs` of `.dfig` (one `.dfig--lead`), and a
   `.drench__go` white disc for the primary action.
3. Everything below the field is normal Carbon on a light ground.

**Two traps in `.drench`, both found by rendering:**
- Its `margin: -2rem -2rem 2rem` cancels `.app-content`'s padding so the field runs
  straight off the black rule. Without the negative top it sits under a white band
  and reads as a gap, not a masthead.
- On a page with a fixed content measure, the field is 4rem WIDER than its
  containing block, so a `%` inside it resolves against a narrower box and the
  headline lands left of the content below it. The term that works is
  `max(2rem, calc(2rem + (100% - <measure>) / 2))`.

**The headline asserts something true about the data.** "September is short three
skills", not "Supply and demand overview". Every screen gets one.

## Palette — do not add a hue

- `--chrome-rule` (black) and `--chrome-field` (IBM Blue) are the ONLY chrome hues.
- **Red is a semantic. It means short.** Nothing in the chrome may borrow it — that
  was the bug in the last pass.
- **Text and fill are different thresholds.** A label owes 4.5:1 → use `--deficit` /
  `--surplus` / `--warn` (70-step inks). A bar, a chart series or a swatch is a
  non-text graphic owing 3:1 → use `--fill-deficit` / `--fill-surplus` /
  `--fill-warn`. Using the text ink for a bar is what made the charts look muddy.
- Pipeline still takes no hue: `.hatch`.
- The four categorical funding hues appear only where funding is alone and legended.

## Charts — on the four screens that are about quantities

**NOT on Data & settings or States.** Those are forms and a catalogue; a chart there
carries no information and is just more to look at. This heading previously read
"mandatory" with no exception and that was wrong.

`vendor/carbon-charts.js` (global `window.Charts`) and `vendor/carbon-charts.css`,
both linked after `carbon.css`. This is a tool about quantities over time and the
last pass rendered every one of them as a number in a grey row — that is the other
half of why it read flat.

- Data shape `{ group, key, value }`. `new Charts.SimpleBarChart(el, {data, options})`.
- Available: SimpleBarChart, GroupedBarChart, StackedBarChart, LineChart, AreaChart,
  StackedAreaChart, DonutChart, MeterChart, GaugeChart, ComboChart, BubbleChart,
  HeatmapChart, AlluvialChart, BoxplotChart.
- `options.theme` is `white` or `g100` and is baked in at construction, so a theme
  flip must REBUILD the chart. Copy the MutationObserver from 01-overview.
- `options.toolbar.enabled = false` unless the toolbar is wanted.
- **Sort bars by value** — EXCEPT a time series. Reordering a horizon destroys
  whatever the horizon was telling you.
- **A labels axis plots bottom-up.** An ascending array puts the largest bar at the
  TOP, so write the array in the reverse of the reading order you want.
- **`legend.truncation` is separate from `axes.*.truncation` and is ON by default.**
  It shipped a legend reading "Priced, not co…" — cutting the one word carrying the
  meaning. Set `legend: { truncation: { type: 'none' } }` on every chart.
- **A StackedAreaChart cannot separate two low-contrast series.** Carbon paints
  areas at opacity 0.4 AND stacks them cumulatively, so the lower region is painted
  twice and the separation is capped at roughly `0.24 × |colour − ground|` whatever
  you put in the scale. Two neutrals composite to ~54/255 apart and read as one
  band. For a neutral or otherwise low-contrast pair use a StackedBarChart, which
  paints at full opacity — and for discrete buckets like weeks it is the truer form
  anyway. **This is not a ban on stacked areas.** Series that differ in HUE clear
  the 0.4 ceiling comfortably; the constraint bites only when the separation was
  going to come from lightness alone.
- `axes.left.truncation = { type: "none" }` or long labels clip silently.
- Keep the table, demoted into `<details>`. The chart answers "where"; the table
  answers "by exactly how much", and that still has to be reachable.

## Still true from above

Real Carbon components everywhere else. Never invent a hex. Sentence case. Verify
with `node design/shoot.mjs <screen>` (viewport + full page, both themes, three
widths), then LOOK at the PNGs and fix what you see. `node design/measure.mjs` and
`node design/contrast.mjs` must both stay clean.
