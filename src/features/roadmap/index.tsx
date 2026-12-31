'use client';

// Roadmap: every project's horizon on one month axis, and the one date the
// contract stops on drawn through all of them.
//
// WHAT THIS PAGE IS FOR. /demand shows one quarter's cards, /contract shows
// totals per quarter, and ProjectHorizonBar shows one project's months. None of
// them shows where the contract stops. On the live dataset every woByQuarter key
// lands in Q2.26, Q3.26 or Q4.26, so every multi-quarter bar changes colour in
// the same column and the uncontracted tail reads as a shape rather than a sum.
//
// READ-ONLY, AND IT MOVES NO MONEY — and in this direction it prints none
// either. It imports no store mutator, does not call computeCost, and no longer
// renders `Project.clientEstimate` anywhere a reader can see it: that figure is
// null for every project on the committed seed, so a money hero would read "€0
// priced past the cut-off" over a field showing nine uncovered quarters.
// roadmapRead.ts's header has the whole argument. The money lives on /contract,
// which the hero links to.
//
// ONE ROW PER BAR, AND THE PNG IS THE EXCEPTION. Every bar on the page has a row
// and a name of its own in the field's sticky gutter; nothing shares a row. The
// PNG export still packs bars into shared lanes, because a 1280x720 slide cannot
// hold a row each — which is why `model.rows` carries `lane` and the export is
// handed `laneCount` and `continuations`, and why the page itself reads neither.
//
// THE QUARTER PICKER DOES NOT DRIVE IT. '/roadmap' is deliberately absent from
// the pages that render a QuarterScope — this is a full-horizon page, like Contract —
// but a click DOES set the quarter, so the card it deep-links to exists.
//
// A FRAGMENT, NOT A WRAPPER, AND THE SHELL IS WHY. AppShell.css caps every non-grid child at 1800 in a 2680
// container, with
// `.shell__content > :not(.layout)` — a DIRECT-CHILD
// selector, so a wrapping <div> would absorb it and cancel the ultrawide
// behaviour. The rhythm between the blocks is margin, in roadmap.css.
//
// NOTHING IS DERIVED IN THIS FILE. `buildRoadmap` is the geometry and
// `buildRoadmapRead` is every figure and sentence over it; this component
// chooses components and passes props. Four of the page's claims are the same
// number at four altitudes and that only stays true while there is one pass.

import { useCallback, useMemo, useState } from 'react';
import { Button, DownloadIcon, EmptyState, PageHero, Toggle, useToast } from '@/components/ui';
import { estimatedQuartersByProject, monthLabel } from '@/engine';
import { woLabeller } from '@/derive/project';
import { useData } from '@/state/hooks';
import { useSelectedQuarter } from '@/state/quarter';
import { CoverRail } from './CoverRail';
import { RoadmapField } from './RoadmapField';
import { StatesBand } from './StatesBand';
import { heroFigures } from './roadmapHero';
import { buildRoadmapRead, FUND_CODE } from './roadmapRead';
import { FUND_MOD } from '@/domain/funding';
import type { FundingSource } from '@/domain/generated';
import {
  buildRoadmap,
  captionText,
  captionParts,
  lastContractedQuarter,
  todayMarker,
  uncontractedTail,
  type RoadmapMode,
  type RoadmapRow,
} from './roadmapModel';

/** The two ways a row can mean something. See RoadmapOptions.mode. */
const MODES: { value: RoadmapMode; label: string; title: string }[] = [
  {
    value: 'initiative',
    label: 'By initiative',
    title:
      'Projects whose names share a stem draw as one row — the three parts of one initiative, not three rows',
  },
  {
    value: 'project',
    label: 'Per project',
    title: 'One row per project, with the parts of one initiative kept together',
  },
];

export function Roadmap() {
  const data = useData();
  const { setSelectedQuarter } = useSelectedQuarter();
  const toast = useToast();
  const [showArchived, setShowArchived] = useState(false);
  // BY INITIATIVE BY DEFAULT. On the live dataset "Upload Hub", "Upload HUB -
  // Aug + Sept Ops" and "Upload HUB - Q4.26" are one thing, and the first two
  // declare the same Jul-Sep horizon — so they overlap, and as three rows
  // with three near-identical names they read as a stutter rather than as one
  // thing. Per project is the escape hatch for a wrong stem, which is a
  // heuristic on names and therefore will sometimes be wrong, and it keeps the
  // parts of one initiative adjacent. See roadmapModel.nameStem and pageOrder.
  const [mode, setMode] = useState<RoadmapMode>('initiative');

  // `new Date()` once per mount, not per render. AppTree is dynamic({ ssr:
  // false }) so this view never server-renders and there is no hydration seam.
  const now = useMemo(() => new Date(), []);

  const estimatedQuarters = useMemo(
    () => estimatedQuartersByProject(data.estimates, data.estimateRows),
    [data.estimates, data.estimateRows],
  );

  const model = useMemo(
    () =>
      buildRoadmap(data.projects, estimatedQuarters, data.period.months, { showArchived, mode }),
    [data.projects, estimatedQuarters, data.period.months, showArchived, mode],
  );

  const labelWo = useMemo(() => woLabeller(data.sows), [data.sows]);
  const today = useMemo(() => todayMarker(model.months, now), [model.months, now]);

  const lastContracted = useMemo(() => lastContractedQuarter(data.projects), [data.projects]);
  const tail = useMemo(() => uncontractedTail(model, lastContracted), [model, lastContracted]);
  const read = useMemo(
    () => buildRoadmapRead(model, lastContracted, tail),
    [model, lastContracted, tail],
  );

  // Lazily imported so ~250 lines of canvas stay out of this route's chunk —
  // the same call shape ProjectsSummaryDialog uses for the other exporter.
  const [exporting, setExporting] = useState(false);
  const exportImage = useCallback(async () => {
    // Guarded here, not by `disabled`: a disabled button drops focus to <body>.
    if (exporting) return;
    setExporting(true);
    try {
      const { exportRoadmapImage } = await import('./roadmapImage');
      await exportRoadmapImage({
        months: model.months,
        fyBands: model.fyBands,
        quarterBands: model.quarterBands,
        rows: model.rows,
        laneCount: model.laneCount,
        continuations: model.continuations,
        today,
        caption: captionText(captionParts(model, lastContracted, tail)),
        cover: read.cover,
        coverPeak: read.coverPeak,
        coverCaption: read.coverCaption,
        coverCut: read.coverCut,
        cutIndex: read.cutIndex,
        cutTag: read.cutTag,
      });
    } catch {
      toast.show('The PNG did not download. Try again.', 'error');
    } finally {
      setExporting(false);
    }
  }, [model, today, lastContracted, tail, read, exporting, toast]);

  const archivedCount = data.projects.filter((p) => p.archived).length;
  const empty = model.rows.length === 0;
  // The pause between the parts of ONE merged bar. There is no dotted run
  // BETWEEN bars any more: nothing shares a row, so nothing needs joining.
  const hasPause = model.rows.some((row) => row.segments.some((s) => s.kind === 'gap'));
  // THE GUTTER'S TWO-LETTER CODES GET A KEY. Each row's name carries its
  // funding source as CO / GR / VA / DA in the funding colour, and the only
  // place that said what the letters meant was a hover title. Only the sources
  // some row actually wears, in the order the rows meet them.
  const fundingKey: FundingSource[] = [];
  for (const row of model.rows)
    if (!row.mixedFunding && !fundingKey.includes(row.fundingSource))
      fundingKey.push(row.fundingSource);

  const woTitleFor = useCallback(
    (row: RoadmapRow) => row.wos.map((code) => labelWo(code)).join(' · '),
    [labelWo],
  );

  if (empty) {
    return (
      <div className="card rm-empty">
        {data.projects.length > 0 ? (
          <EmptyState
            title="Every project is archived"
            hint="Turn on Show archived to see them here, or un-archive one on Quotations."
          />
        ) : (
          <EmptyState
            title="No projects yet"
            hint="Add one on Quotations and its horizon appears here."
          />
        )}
      </div>
    );
  }

  return (
    <>
      {/* COMPACT, WHICH IS THE DEFAULT, AND THE MEASUREMENT IS THIS SCREEN'S.
          DESIGN.md: a full hero put the roadmap's field at 963px, one scroll
          below this product's primary 1080-tall viewport. Compact plus the
          matching seam below it brings the field, the contract rule and the
          cover strip to 1077px — the whole conclusion on one screen. */}
      <PageHero
        eyebrow={read.eyebrow}
        headline={read.headline}
        lede={read.lede}
        // `href` AND `onClick`, which is the shape the shared component grew
        // for this screen. Quotations scopes its cards to the selected
        // quarter, so the link has to move the picker on its way out or the
        // label is a lie — the same pairing the bar hit zones have always
        // used. Synchronous and side-effect-only: it must not preventDefault
        // or the pill stops being a link.
        primary={{
          label: read.ctaLabel,
          href: '/demand',
          ...(read.ctaQuarter !== null
            ? { onClick: () => setSelectedQuarter(read.ctaQuarter!) }
            : {}),
        }}
        secondary={{ label: 'Open the contract ledger →', href: '/contract' }}
        figures={heroFigures(read)}
      />

      {/* THE FIELD TAKES THE WHOLE MEASURE AND IS NOT IN `.band__cols`.
          DESIGN.md: the 1800 cap encodes "a row label should not be a metre
          from its own total", which is a fact about ROWS. Here every row's
          name is in the field's own sticky gutter, one column from its own
          bar, so the cap buys nothing and costs axis. Fifteen months fit
          uncompressed at 1280 beside a 205px gutter, so ultrawide buys this
          screen little axis — what it buys is height, which is why the head
          and the toolbar share a row above 1400px. */}
      <section className="band page-inset rm-field" aria-labelledby="rm-field-h">
        <div className="rm-fhead">
          <div>
            <h2 className="band__h" id="rm-field-h">
              {read.fieldClaim}
            </h2>
            <p className="band__d">{read.fieldNote}</p>
          </div>

          <div className="rm-tools">
            {/* FIRST in the row, because it is the strongest statement about
                what the chart is showing — a row is not always a project.
                a group of pressed buttons and not a Toggle: "Merge initiatives"
                reads as a feature flag, whereas naming both states says what the
                choice is. Same object the Cockpit's heatmap switch uses. Not
                tabs: there are no panels, so tab roles promise a keyboard pattern
                this does not have. */}
            <div className="seg-switch" role="group" aria-label="Row grouping">
              {MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  aria-pressed={mode === m.value}
                  className={`seg-switch__opt${mode === m.value ? ' is-active' : ''}`}
                  title={m.title}
                  onClick={() => setMode(m.value)}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <Toggle
              checked={showArchived}
              onChange={setShowArchived}
              label={`Show archived${archivedCount > 0 ? ` (${archivedCount})` : ''}`}
              disabled={archivedCount === 0}
            />
            <Button
              variant="secondary"
              onClick={exportImage}
              aria-disabled={exporting || undefined}
              title="Download this roadmap as a PNG, sized for a 1280x720 slide"
            >
              <DownloadIcon size={14} /> PNG
            </Button>
            <span className="rm-count num">
              {model.projectCount} {model.projectCount === 1 ? 'project' : 'projects'} ·{' '}
              {read.monthCount} {read.monthCount === 1 ? 'month' : 'months'}
            </span>
          </div>
        </div>

        {/* THE LEGEND IS ABOVE THE FIELD, because it is the key to what you are
            about to read and a key under 23 rows is one scroll too far from the
            first mark it explains. It draws this screen's own marks, reusing the
            segment classes rather than a second set of swatches: a legend whose
            swatch is a different object from the thing it explains is one
            meaning drawn twice, which is the seam the deck hit and resolved on
            the page. EVERY MARK HERE ALSO HAS A WORD: the swatch is the
            pattern, the key is the name, and the gutter says it again per row —
            a state is never carried by a pattern alone. */}
        <div className="rm-legend">
          <span className="rm-legend__i">
            <i className="rm-seg rm-seg--contracted rm-legend__s" aria-hidden="true" />
            <b className="rm-legend__k">Contracted</b>
            <span className="rm-legend__x">on a Work Order</span>
          </span>
          <span className="rm-legend__i">
            <i className="rm-seg rm-seg--pipeline rm-legend__s" aria-hidden="true" />
            <b className="rm-legend__k">Pipeline</b>
            <span className="rm-legend__x">priced, not signed</span>
          </span>
          <span className="rm-legend__i">
            <i className="rm-seg rm-seg--unpriced rm-legend__s" aria-hidden="true" />
            <b className="rm-legend__k">No effort priced</b>
            <span className="rm-legend__x">the run breaks</span>
          </span>
          <span className="rm-legend__i">
            <i className="rm-seg rm-seg--descoped rm-legend__s" aria-hidden="true" />
            <b className="rm-legend__k">Descoped</b>
            <span className="rm-legend__x">struck through</span>
          </span>
          {/* The pause BETWEEN the parts of one merged bar, where no member
              covers those months. It is drawn as the same broken run as "no
              effort priced" and keyed separately, because it says something
              else: nothing is wrong with the months, there is simply no part
              of the initiative in them. Absent when no row has one. */}
          {hasPause && (
            <span className="rm-legend__i">
              <i className="rm-seg rm-seg--gap rm-legend__s" aria-hidden="true" />
              <b className="rm-legend__k">Same initiative</b>
              <span className="rm-legend__x">paused between its parts</span>
            </span>
          )}
          <span className="rm-legend__i">
            <i className="rm-legend__s rm-legend__s--today" aria-hidden="true" />
            <b className="rm-legend__k">Today</b>
            <span className="rm-legend__x">
              {today.position === 'inside'
                ? monthLabel(today.monthKey)
                : `${monthLabel(today.monthKey)} is ${today.position} this horizon`}
            </span>
          </span>
          {read.cutIndex !== null && (
            <span className="rm-legend__i">
              <i className="rm-legend__s rm-legend__s--cut" aria-hidden="true" />
              <b className="rm-legend__k">Cover ends</b>
              <span className="rm-legend__x">{read.coverEndsMonth}</span>
            </span>
          )}
          {fundingKey.length > 0 && (
            <span className="rm-legend__i rm-legend__i--fund">
              <b className="rm-legend__k">Funding</b>
              {fundingKey.map((source) => (
                <span
                  key={source}
                  className="rm-legend__x"
                  style={{ ['--fund' as string]: `var(--c-fund-${FUND_MOD[source]})` }}
                >
                  <span className="rm-fund">{FUND_CODE[FUND_MOD[source]]}</span> {source}
                </span>
              ))}
            </span>
          )}
        </div>

        <RoadmapField
          model={model}
          read={read}
          mode={mode}
          today={today}
          woTitleFor={woTitleFor}
          onNavigate={setSelectedQuarter}
        />
      </section>

      {/* A DIRECT CHILD OF THE PAGE CONTAINER, AND IT HAS TO BE. AppShell.css
          once capped every direct child that is not `.layout` at `--page-col` on an
          ultrawide (retired 2026-12-26), and wrapping this grid in the soft band that heads it would
          hand the cap straight back and the rail would never leave the column.
          The seam the band would have drawn is `.rm-close`'s own keyline. */}
      <div className="layout page-inset rm-close">
        <StatesBand read={read} />
        <aside>
          <CoverRail read={read} />
        </aside>
      </div>
    </>
  );
}

export default Roadmap;
