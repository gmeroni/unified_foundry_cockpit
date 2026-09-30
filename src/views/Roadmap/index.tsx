'use client';

// Roadmap: every project's horizon on one month axis, coloured by whether that
// quarter is on a Work Order.
//
// WHAT THIS PAGE IS FOR. /demand shows one quarter's cards, /contract shows
// totals per quarter, and ProjectHorizonBar shows one project's months. None of
// them shows where the contract stops. On the live dataset every woByQuarter key
// lands in Q2.26, Q3.26 or Q4.26, so every multi-quarter bar changes colour in
// the same column and the uncontracted tail reads as a shape rather than a sum.
//
// READ-ONLY, AND IT MOVES NO MONEY. It imports no store mutator and does not
// call computeCost at all: the € it prints is `Project.clientEstimate`, the
// figure shared with the client, not the engine's computed cost. Showing the
// computed figure here would invite an estimate-vs-actual variance read that a
// timeline cannot support.
//
// THE QUARTER PICKER DOES NOT DRIVE IT. '/roadmap' is deliberately absent from
// AppShell's QUARTER_DRIVEN set — this is a full-horizon page, like Contract —
// but a click DOES set the quarter, so the card it deep-links to exists.

import { useCallback, useMemo, useState } from 'react';
import { Button, DownloadIcon, EmptyState, Toggle } from '@/components/ui';
import { estimatedQuartersByProject, monthLabel } from '@/engine';
import { currentQuarterKey } from '@/engine/time';
import { woLabeller } from '@/derive/project';
import { useData } from '@/state/hooks';
import { useSelectedQuarter } from '@/state/quarter';
import { RoadmapRow } from './RoadmapRow';
import {
  HEADER_ROWS,
  buildRoadmap,
  captionParts,
  captionText,
  lastContractedQuarter,
  todayMarker,
  uncontractedTail,
  type RoadmapMode,
} from './roadmapModel';

/** The two ways a row can mean something. See RoadmapOptions.mode. */
const MODES: { value: RoadmapMode; label: string; title: string }[] = [
  {
    value: 'initiative',
    label: 'By initiative',
    title:
      'Projects whose names share a stem draw as one bar — Upload HUB’s three parts, not three rows',
  },
  {
    value: 'project',
    label: 'Per project',
    title: 'One bar per project, with a dotted run joining the parts of one initiative',
  },
];

export function Roadmap() {
  const data = useData();
  const { setSelectedQuarter } = useSelectedQuarter();
  const [showArchived, setShowArchived] = useState(false);
  // BY INITIATIVE BY DEFAULT. On the live dataset "Upload Hub", "Upload HUB -
  // Aug + Sept Ops" and "Upload HUB - Q4.26" are one thing, and the first two
  // declare the same Jul-Sep horizon — so they overlap, cannot share a lane,
  // and stacked one above the other they read as a single wrapped label. Per
  // project is the escape hatch for a wrong stem, which is a heuristic on names
  // and therefore will sometimes be wrong. See roadmapModel.nameStem.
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
  const thisQuarter = useMemo(() => currentQuarterKey(now), [now]);

  const lastContracted = useMemo(() => lastContractedQuarter(data.projects), [data.projects]);
  const tail = useMemo(() => uncontractedTail(model, lastContracted), [model, lastContracted]);
  const caption = useMemo(
    () => captionParts(model, lastContracted, tail),
    [model, lastContracted, tail],
  );

  // Lazily imported so ~250 lines of canvas stay out of this route's chunk —
  // the same call shape ProjectsSummaryDialog uses for the other exporter.
  const [exporting, setExporting] = useState(false);
  const exportImage = useCallback(async () => {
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
        caption: captionText(caption),
      });
    } finally {
      setExporting(false);
    }
  }, [model, today, caption]);

  const archivedCount = data.projects.filter((p) => p.archived).length;
  const empty = model.rows.length === 0;
  const hasDottedRun =
    model.continuations.length > 0 ||
    model.rows.some((row) => row.segments.some((s) => s.kind === 'gap'));

  // `1 / -1` would collapse to one row: the grid sets no `grid-template-rows`,
  // so `-1` resolves to line 1. Spell the span out. See roadmap.css.
  const fullHeight = `1 / span ${HEADER_ROWS + model.laneCount}`;

  return (
    <div className="roadmap">
      <header className="roadmap__header">
        <h1>Roadmap</h1>
        <p className="roadmap__caption">
          {caption.map((part, i) =>
            part.strong ? <strong key={i}>{part.text}</strong> : <span key={i}>{part.text}</span>,
          )}
        </p>
      </header>

      <div className="roadmap__bar">
        <div className="roadmap__controls">
          {/* FIRST in the row, because it is the strongest statement about what
              the chart is showing — a row is not always a project.
              `role="tablist"` and not a Toggle: "Merge initiatives" reads as a
              feature flag, whereas naming both states says what the choice is.
              Same object the Cockpit's heatmap switch uses; see .seg-switch. */}
          <div className="seg-switch" role="tablist" aria-label="Row grouping">
            {MODES.map((m) => (
              <button
                key={m.value}
                type="button"
                role="tab"
                aria-selected={mode === m.value}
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
            variant="subtle"
            size="sm"
            onClick={exportImage}
            disabled={empty || exporting}
            title="Download this roadmap as a PNG, sized for a 1280x720 slide"
          >
            <DownloadIcon size={14} /> PNG
          </Button>
        </div>

        <div className="rm-legend">
          <span className="rm-legend__item">
            <span className="rm-legend__swatch rm-legend__swatch--contracted" aria-hidden="true" />
            Contracted
          </span>
          <span className="rm-legend__item">
            <span className="rm-legend__swatch rm-legend__swatch--pipeline" aria-hidden="true" />
            Pipeline
          </span>
          <span className="rm-legend__item">
            <span className="rm-legend__swatch rm-legend__swatch--unpriced" aria-hidden="true" />
            No effort priced
          </span>
          <span className="rm-legend__item">
            <span className="rm-legend__swatch rm-legend__swatch--descoped" aria-hidden="true" />
            Descoped
          </span>
          {/* The dotted vocabulary now appears in two places — between two bars
              on a lane (per project) and inside one merged bar where no member
              covers those months (by initiative) — so the key has to cover
              both, or it goes missing in the mode that is on by default. */}
          {hasDottedRun && (
            <span className="rm-legend__item">
              <span className="rm-legend__swatch rm-legend__swatch--link" aria-hidden="true" />
              Same initiative
            </span>
          )}
          <span className="rm-legend__item">
            <span className="rm-legend__swatch rm-legend__swatch--today" aria-hidden="true" />
            {today.position === 'inside'
              ? 'Today'
              : `Today (${monthLabel(today.monthKey)}) is ${today.position} this horizon`}
          </span>
        </div>
      </div>

      {empty ? (
        <div className="roadmap__empty">
          {data.projects.length > 0 ? (
            <EmptyState
              title="Every project is archived"
              hint="Turn on Show archived to see them here, or un-archive one on Project Estimates."
            />
          ) : (
            <EmptyState
              title="No projects yet"
              hint="Add one on Project Estimates and its horizon appears here."
            />
          )}
        </div>
      ) : (
        <div className="rm-scroll">
          <div
            className="rm-grid"
            style={{ ['--rm-cols' as string]: model.months.length }}
            role="group"
            aria-label={`Project horizons, ${monthLabel(model.months[0])} to ${monthLabel(
              model.months[model.months.length - 1],
            )}`}
          >
            {model.months.map((month, i) => (
              <div
                key={`rule-${month}`}
                aria-hidden="true"
                className={
                  'rm-rule' +
                  (i % 3 === 0 ? ' rm-rule--quarter' : '') +
                  (fyIndex(model, i) % 2 === 1 ? ' rm-rule--fy-alt' : '')
                }
                style={{ gridColumn: i + 1, gridRow: fullHeight }}
              />
            ))}

            {today.index !== null && (
              <div
                className="rm-today"
                aria-hidden="true"
                data-today-month={today.monthKey}
                style={{
                  gridColumn: today.index + 1,
                  gridRow: fullHeight,
                  ['--rm-today-frac' as string]: today.fraction,
                }}
              />
            )}

            {model.fyBands.map((band) => (
              <div
                key={band.key}
                className="rm-head rm-head--fy"
                style={{ gridRow: 1, gridColumn: `${band.startIndex + 1} / span ${band.span}` }}
              >
                {band.label}
              </div>
            ))}

            {model.quarterBands.map((band) => (
              <div
                key={band.key}
                className={
                  'rm-head rm-head--quarter' +
                  (band.key === thisQuarter ? ' rm-head--quarter-current' : '')
                }
                style={{ gridRow: 2, gridColumn: `${band.startIndex + 1} / span ${band.span}` }}
              >
                {band.label}
              </div>
            ))}

            {model.months.map((month, i) => (
              <div
                key={`label-${month}`}
                className="rm-head rm-head--month"
                style={{ gridRow: HEADER_ROWS, gridColumn: i + 1 }}
              >
                {monthLabel(month)}
              </div>
            ))}

            {model.continuations.map((run) => (
              <div
                key={`link-${run.lane}-${run.startIndex}`}
                className="rm-link"
                aria-hidden="true"
                style={{
                  gridRow: run.lane + HEADER_ROWS + 1,
                  gridColumn: `${run.startIndex + 1} / span ${run.span}`,
                }}
              />
            ))}

            {model.rows.map((row) => (
              <RoadmapRow
                key={row.projectId}
                row={row}
                woTitle={row.wos.map((code) => labelWo(code)).join(' · ')}
                onNavigate={setSelectedQuarter}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Which fiscal-year band a column falls in, for the alternating tint. */
function fyIndex(
  model: { fyBands: { startIndex: number; span: number }[] },
  column: number,
): number {
  return model.fyBands.findIndex((b) => column >= b.startIndex && column < b.startIndex + b.span);
}

export default Roadmap;
