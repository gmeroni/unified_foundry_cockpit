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
} from './roadmapModel';

export function Roadmap() {
  const data = useData();
  const { setSelectedQuarter } = useSelectedQuarter();
  const [showArchived, setShowArchived] = useState(false);
  const [grouped, setGrouped] = useState(true);

  // `new Date()` once per mount, not per render. AppTree is dynamic({ ssr:
  // false }) so this view never server-renders and there is no hydration seam.
  const now = useMemo(() => new Date(), []);

  const estimatedQuarters = useMemo(
    () => estimatedQuartersByProject(data.estimates, data.estimateRows),
    [data.estimates, data.estimateRows],
  );

  const model = useMemo(
    () =>
      buildRoadmap(data.projects, estimatedQuarters, data.period.months, {
        showArchived,
        groupContinuations: grouped,
      }),
    [data.projects, estimatedQuarters, data.period.months, showArchived, grouped],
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
          <Toggle checked={grouped} onChange={setGrouped} label="Group continuations" />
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
          {model.continuations.length > 0 && (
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
