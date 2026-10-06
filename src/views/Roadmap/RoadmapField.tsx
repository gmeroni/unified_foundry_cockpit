'use client';

// THE FIELD: one CSS grid, one column per month, and everything on it.
//
// WHY IT IS ONE GRID AND NOT THREE. The axis, the bars and the cover strip
// below them are three instruments that have to agree to the pixel about where
// a month is. Drawn as three elements they agree only as long as nobody changes
// a padding; drawn as three row-bands of ONE grid they cannot disagree, because
// a month is a grid column and there is only one of those. That is the mockup's
// second structural bet — the step down in cover and the red contract rule are
// the same vertical line in the same picture — and it is the reason the
// predecessor's separate stacked bar chart is gone.
//
// NOTHING IS AUTO-PLACED. Every item sets grid-row AND grid-column. Packing
// makes this stricter, not looser: the whole point is that several bars occupy
// one row at different columns, which is precisely the arrangement sparse
// auto-flow would produce BY ACCIDENT for unrelated bars. The lane comes from
// roadmapModel.packLanes and nothing else, and the ROW MAP is in this file —
// `laneRow` and the three cover rows below — so a row index is spelled once.
//
// NO QUARTER BANDING, AND DELETING IT WAS THE SINGLE BIGGEST IMPROVEMENT of the
// mockup's last round. A per-quarter tint happened to land on the quarter
// immediately right of the red rule and read as "the highlighted region"
// rather than as the next step in an alternation — a misread on the one
// boundary this whole screen is about. The keyline already says where a quarter
// starts. With the tint gone the red rule is the only tonal event in the field.
//
// THE FY TINT WENT WITH IT, for the same reason one step up. What survives is
// the FY ROW: FY == calendar year in this app (engine/time.ts says so), the
// live horizon crosses one, and a reader who works in fiscal years should not
// have to derive the turn from two quarter labels.

import { monthLabel } from '@/engine';
import { HEADER_ROWS, type RoadmapModel, type TodayMarker } from './roadmapModel';
import { rowMap, type RoadmapRead } from './roadmapRead';
import { RoadmapRow } from './RoadmapRow';

export interface RoadmapFieldProps {
  model: RoadmapModel;
  read: RoadmapRead;
  today: TodayMarker;
  /** Full Work Order labels for a bar's title, by row. */
  woTitleFor: (row: RoadmapModel['rows'][number]) => string;
  onNavigate: (quarterKey: string) => void;
}

export function RoadmapField({ model, read, today, woTitleFor, onNavigate }: RoadmapFieldProps) {
  const rows = rowMap(model.laneCount);
  // `1 / -1` would collapse to one row: the grid sets no `grid-template-rows`,
  // so `-1` resolves to line 1. Spell the span out. See roadmap.css.
  const fullHeight = `1 / span ${rows.total}`;
  // TODAY STARTS AT THE MARKER ROW, NOT AT THE MONTH LABELS. The month row has
  // no background of its own any more — the quarter keylines are meant to show
  // through it — so a dashed rule begun one row higher runs behind 'Oct 26'
  // and reads as a strikethrough on a date.
  const fieldHeight = `${rows.marker} / span ${model.laneCount + 1}`;
  const peak = Math.max(1, read.coverPeak);
  /** A tag this close to the right edge would be clipped by the card. */
  const nearEnd = (index: number) => index > model.months.length - 5;
  /**
   * TODAY AND THE CUT CAN LAND ON THE SAME COLUMN, and on the live shape they
   * very often will: the contract runs to the end of a quarter and "now" is
   * usually inside the quarter after it. Both tags are in the marker row at
   * the same x, and the cut is later in the DOM, so it simply painted over
   * "Today · Oct 26" — two labels occupying one space, with the one a reader
   * would check first invisible. The today tag hangs to the LEFT of its own
   * rule when that happens; the rule does not move.
   */
  const todayCollides =
    today.index !== null &&
    read.cutIndex !== null &&
    Math.abs(today.index - read.cutIndex) <= 1;

  return (
    <div className="rm-scroll">
      <div
        className="rm-grid"
        style={{ ['--rm-cols' as string]: model.months.length }}
        role="group"
        aria-label={`Project horizons, ${monthLabel(model.months[0])} to ${monthLabel(
          model.months[model.months.length - 1],
        )}`}
        data-rm="grid"
        data-months={model.months.length}
        data-lanes={model.laneCount}
      >
        {/* QUARTER KEYLINES ONLY, AND NOT ONE PER MONTH. Fifteen vertical rules
            behind five 8px bars is a hatch, not an axis, and the month row
            already says where each month is. Column 0 is skipped: a rule on the
            first column line sits on the card's own border and draws it twice.
            First in DOM order, so every bar and header paints over them. */}
        {model.quarterBands
          .filter((band) => band.startIndex > 0)
          .map((band) => (
            <div
              key={`rule-${band.key}`}
              aria-hidden="true"
              className="rm-rule rm-rule--q"
              style={{ gridColumn: band.startIndex + 1, gridRow: fullHeight }}
            />
          ))}

        {model.fyBands.map((band) => (
          <div
            key={band.key}
            className="rm-head rm-head--fy"
            data-rm="head-fy"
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
              // PAST THE CUT IS A MUTED LABEL, not a tint. The quarter is
              // still on the axis and still has work in it; what it does not
              // have is a contract, and the red rule two pixels to its left
              // already says where that starts.
              (read.tail.includes(band.key) ? ' rm-head--out' : '')
            }
            data-rm="head-quarter"
            data-quarter={band.key}
            style={{ gridRow: 2, gridColumn: `${band.startIndex + 1} / span ${band.span}` }}
          >
            {band.label}
          </div>
        ))}

        {/* THE YEAR IS PRINTED WHERE IT CHANGES AND NOWHERE ELSE. 'Apr 26 May
            26 Jun 26 …' repeats a digit pair fifteen times and spends the
            narrowest column in the field on it; 'Apr 26 May Jun … Jan 27' says
            strictly more, because the repetition was carrying nothing and the
            turn of the year now has a mark. `monthLabel` is the engine's and
            is not rewritten for a view — the first word of it is the month. */}
        {model.months.map((month, i) => (
          <div
            key={`label-${month}`}
            className="rm-head rm-head--month"
            data-rm="head-month"
            title={monthLabel(month)}
            style={{ gridRow: HEADER_ROWS, gridColumn: i + 1 }}
          >
            {i === 0 || month.endsWith('-01') ? monthLabel(month) : monthLabel(month).split(' ')[0]}
          </div>
        ))}

        {/* ---- the two markers, each on its own row ------------------------
            A ROW OF THEIR OWN, which is this view's one departure from the
            mockup's geometry. There the tags sit on the first bar's row and
            are centred against it; here the first bar's row carries a LABEL as
            well as a rule, so a centred tag lands on top of a project name.
            One 22px row costs less than a collision. */}
        {today.index !== null && (
          <div
            className={`rm-mark rm-mark--today${
              nearEnd(today.index) || todayCollides ? ' rm-mark--flip' : ''
            }`}
            data-rm="mark-today"
            style={{
              gridRow: rows.marker,
              gridColumn: today.index + 1,
              ['--rm-today-frac' as string]: today.fraction,
            }}
          >
            <span className="rm-tag rm-tag--today num">Today · {monthLabel(today.monthKey)}</span>
          </div>
        )}

        {read.cutIndex !== null && (
          <div
            className={`rm-mark rm-mark--cut${nearEnd(read.cutIndex) ? ' rm-mark--flip' : ''}`}
            data-rm="mark-cut"
            style={{ gridRow: rows.marker, gridColumn: read.cutIndex + 1 }}
          >
            <span className="rm-tag rm-tag--cut num">{read.cutTag}</span>
          </div>
        )}

        {model.continuations.map((run) => (
          <div
            key={`link-${run.lane}-${run.startIndex}`}
            className="rm-link"
            aria-hidden="true"
            data-rm="link"
            style={{
              gridRow: rows.laneRow(run.lane),
              gridColumn: `${run.startIndex + 1} / span ${run.span}`,
            }}
          />
        ))}

        {/* A hairline on top of every lane after the first. Without it "this
            label owns the rule under it" is ambiguous, which is the failure the
            5px/18px asymmetry exists to prevent and the hairline completes. */}
        {Array.from({ length: Math.max(0, model.laneCount - 1) }, (_, i) => (
          <div
            key={`sep-${i}`}
            className="rm-lsep"
            aria-hidden="true"
            style={{ gridRow: rows.laneRow(i + 1), gridColumn: '1 / -1' }}
          />
        ))}

        {model.rows.map((row) => (
          <RoadmapRow
            key={row.projectId}
            row={row}
            gridRow={rows.laneRow(row.lane)}
            woTitle={woTitleFor(row)}
            onNavigate={onNavigate}
          />
        ))}

        {/* ---- the cover strip -------------------------------------------- */}
        <div
          className="rm-cvc"
          style={{
            gridRow: rows.coverCaption,
            gridColumn: `1 / ${read.cutIndex === null ? -1 : read.cutIndex + 1}`,
          }}
        >
          {read.coverCaption}
        </div>
        {read.cutIndex !== null && read.coverCut && (
          <div
            className="rm-cvc rm-cvc--out"
            style={{ gridRow: rows.coverCaption, gridColumn: `${read.cutIndex + 1} / -1` }}
          >
            {read.coverCut}
          </div>
        )}

        {read.cover.map((month, i) => (
          <div
            key={`cov-${month.monthKey}`}
            className="rm-cov"
            aria-hidden="true"
            data-rm="cover"
            data-month={month.monthKey}
            data-signed={month.signed}
            style={{ gridRow: rows.coverBar, gridColumn: i + 1 }}
          >
            {/* Priced-not-signed sits ON TOP of signed, so the solid base is
                the quantity the eye tracks across the axis and the hatch above
                it is the part that is not a promise yet. */}
            {month.priced > 0 && (
              <i className="rm-cov__p" style={{ height: pct(month.priced, peak) }} />
            )}
            {month.signed > 0 && (
              <i className="rm-cov__s" style={{ height: pct(month.signed, peak) }} />
            )}
          </div>
        ))}

        {/* `role="img"` SO THE NUMBER CARRIES ITS MONTH. Without it a screen
            reader gets "6 6 6 0 0 0" after the caption and has to infer the
            axis from a bar chart it cannot see — the one place on this page
            where the visual and the spoken readings genuinely differ. A plain
            <div> with an aria-label is not reliably exposed; a role makes the
            name replace the content, which is what is wanted here. The bars
            themselves stay `aria-hidden`: they are the same numbers drawn. */}
        {read.cover.map((month, i) => (
          <div
            key={`covn-${month.monthKey}`}
            className={'rm-cvn num' + (month.signed === 0 ? ' rm-cvn--z' : '')}
            role="img"
            aria-label={`${monthLabel(month.monthKey)}: ${month.signed} of ${month.total} ${
              month.total === 1 ? 'project' : 'projects'
            } with signed cover`}
            style={{ gridRow: rows.coverCount, gridColumn: i + 1 }}
          >
            {month.signed}
          </div>
        ))}

        {/* ---- the two rules, painted over everything ----------------------
            THE CUT RUNS THE WHOLE HEIGHT, INCLUDING THE COVER STRIP, and that
            is the argument for putting the strip on this axis at all: the step
            to zero and the contract date are the same line. TODAY stops at the
            bars — it is a fact about the plan, not about the contract, and
            running it through the strip would put two full-height rules in one
            picture with nothing saying they are different kinds of claim. */}
        {today.index !== null && (
          <div
            className="rm-today"
            aria-hidden="true"
            data-today-month={today.monthKey}
            data-rm="today"
            style={{
              gridColumn: today.index + 1,
              gridRow: fieldHeight,
              ['--rm-today-frac' as string]: today.fraction,
            }}
          />
        )}

        {read.cutIndex !== null && (
          <div
            className="rm-cut"
            aria-hidden="true"
            data-rm="cut"
            data-cut-month={model.months[read.cutIndex]}
            style={{ gridColumn: read.cutIndex + 1, gridRow: fullHeight }}
          />
        )}
      </div>
    </div>
  );
}

/** A height as a percentage of the strip's tallest column. */
function pct(n: number, peak: number): string {
  return `${Math.round((n / peak) * 100)}%`;
}

export default RoadmapField;
