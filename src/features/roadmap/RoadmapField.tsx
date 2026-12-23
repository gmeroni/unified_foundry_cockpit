'use client';

// THE FIELD: one CSS grid — a name gutter, then one column per month — and
// everything on it.
//
// WHY IT IS ONE GRID AND NOT THREE. The axis, the bars and the cover strip
// below them are three instruments that have to agree to the pixel about where
// a month is. Drawn as three elements they agree only as long as nobody changes
// a padding; drawn as three row-bands of ONE grid they cannot disagree, because
// a month is a grid column and there is only one of those. That is the mockup's
// second structural bet — the step down in cover and the red contract rule are
// the same vertical line in the same picture. The gutter does not disturb it:
// it is column 1, every month moved one column right together, and `rowMap.col`
// is the one place that says so.
//
// ONE ROW PER BAR, AND NOTHING IS PACKED. The previous field shared lanes
// between bars whose months did not overlap, which is what turned 23 rows into
// roughly eight and also what left no room for a name beside its bar. The cost
// was a screen you had to decode; the page is now taller on purpose, and a name
// has a column to itself. The PNG exporter still packs — see roadmapImage.ts.
//
// NOTHING IS AUTO-PLACED. Every item sets grid-row AND grid-column, which is
// stricter than it sounds: auto-flow would put the gutter cell and the bar of
// one row side by side BY ACCIDENT, and the day a row gained a third item it
// would shift every row below it. The ROW MAP is `rowMap` in roadmapRead.ts, so
// a row index is spelled once.
//
// THE HEADER IS STICKY, AND THE LAST ATTEMPT AT IT FAILED FOR A REASON THAT IS
// STILL TRUE. `position: sticky` resolves against the nearest SCROLL CONTAINER,
// and an `overflow-x: auto` ancestor is one in both axes, so the page was never
// the thing the header stuck to. Two things changed. `.rm-grid` clips with
// `overflow: clip`, which paints the radius without becoming a scrollport; and
// `.rm-scroll` is `overflow-x: clip` too, so on any horizon that fits (which is
// every one the app has shipped: fifteen months at 1280 with a 230px gutter)
// there is no scroller between the header and the page. A horizon too long to
// fit is the exception, and it measures itself: `data-wide` turns the wrapper
// into a bounded scroller where the header and the gutter both stick to IT. A
// full-page screenshot paints a sticky element once, at its start position, so
// none of this is visible in one — it was found by scrolling a real viewport.
//
// NO QUARTER BANDING, AND DELETING IT WAS THE SINGLE BIGGEST IMPROVEMENT of the
// mockup's last round. A per-quarter tint happened to land on the quarter
// immediately right of the red rule and read as "the highlighted region"
// rather than as the next step in an alternation — a misread on the one
// boundary this whole screen is about. With the tint gone the red rule is the
// only tonal event in the field. MONTH HAIRLINES came back in its place, and
// they are lines, not bands: fainter than the quarter keylines, so the
// hierarchy is still "a quarter starts here" over "a month starts here", and
// with 23 rows the eye needs something to carry a bar's end down to the labels.
//
// THE FY TINT WENT WITH IT, for the same reason one step up. What survives is
// the FY ROW: FY == calendar year in this app (engine/time.ts says so), the
// live horizon crosses one, and a reader who works in fiscal years should not
// have to derive the turn from two quarter labels.

import { useEffect, useMemo, useRef, useState } from 'react';
import { monthLabel } from '@/engine';
import {
  HEADER_ROWS,
  pageOrder,
  type RoadmapMode,
  type RoadmapModel,
  type TodayMarker,
} from './roadmapModel';
import { rowMap, type RoadmapRead } from './roadmapRead';
import { RoadmapRow } from './RoadmapRow';

export interface RoadmapFieldProps {
  model: RoadmapModel;
  read: RoadmapRead;
  mode: RoadmapMode;
  today: TodayMarker;
  /** Full Work Order labels for a bar's title, by row. */
  woTitleFor: (row: RoadmapModel['rows'][number]) => string;
  onNavigate: (quarterKey: string) => void;
}

/**
 * True when the grid is wider than the room its band gives it — a horizon with
 * more months than the width has room for at the narrowest a month column gets.
 *
 * MEASURED, NOT ASSUMED, because it is the only thing that decides which kind
 * of sticky the header gets: against the page, or against a scroller.
 *
 * AGAINST THE BAND'S CONTENT BOX AND NOT THE SCROLLER'S OWN, which looks like the
 * obvious comparison and oscillates. `.rm-scroll` has 4px of padding for a focus
 * ring in the normal state and none in the bounded one, so its own content box is
 * a different width in each — and a grid that is 3px too wide for one and 5px too
 * narrow for the other would flip the attribute on every measurement. The band
 * does not change with the mode.
 *
 * jsdom has no ResizeObserver, so under test it is never wide, which is also the
 * right default for a first paint.
 */
function useOverflowsX() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);

  useEffect(() => {
    const scroll = scrollRef.current;
    const grid = gridRef.current;
    const band = scroll?.parentElement;
    if (!scroll || !grid || !band || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const pad = getComputedStyle(band);
      const room =
        band.clientWidth - parseFloat(pad.paddingLeft || '0') - parseFloat(pad.paddingRight || '0');
      setWide(grid.offsetWidth > room + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(band);
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);

  return { scrollRef, gridRef, wide };
}

export function RoadmapField({
  model,
  read,
  mode,
  today,
  woTitleFor,
  onNavigate,
}: RoadmapFieldProps) {
  const ordered = useMemo(() => pageOrder(model.rows), [model.rows]);
  const rows = rowMap(ordered.length);
  const { scrollRef, gridRef, wide } = useOverflowsX();
  // `1 / -1` would collapse to one row: the grid sets no explicit
  // `grid-template-rows` past the header, so `-1` resolves to line 1. Spell the
  // span out. See roadmap.css.
  const fullHeight = `1 / span ${rows.total}`;
  // The hairlines and the today rule begin BELOW the header: the header is an
  // opaque, sticky surface and draws its own boundaries, so a rule behind it
  // would be painted over and, once stuck, would not match the one under it.
  const bodyHeight = `${rows.marker} / span ${rows.total - HEADER_ROWS}`;
  // TODAY STARTS AT THE MARKER ROW, NOT AT THE MONTH LABELS. A dashed rule begun
  // one row higher runs behind 'Oct 26' and reads as a strikethrough on a date.
  const fieldHeight = `${rows.marker} / span ${ordered.length + 1}`;
  const peak = Math.max(1, read.coverPeak);
  /** A tag this close to the right edge would be clipped by the card. */
  const nearEnd = (index: number) => index > model.months.length - 5;
  /**
   * TODAY AND THE CUT LAND CLOSE TOGETHER, and on the live shape they very often
   * will: the contract runs to the end of a quarter and "now" is usually inside
   * the quarter before or after it. Both tags are in the marker row, each is
   * ~100-140px wide at --fs-sm, and a month column is 48-73px — so two columns
   * apart is already a collision, and a tag painted over a tag hides the one a
   * reader would check first.
   *
   * ONE TAG HANGS TO THE LEFT OF ITS OWN RULE, AND WHICH ONE DEPENDS ON ORDER.
   * Today before the cut: today hangs left, the cut's tag runs right. The cut at
   * or before today: the cut's tag hangs left and today's runs right. Either
   * way the two tags end up on opposite sides of the gap between their rules.
   * Flipping the same one regardless — which is what this did while the tags
   * were 11px — puts today's tag ON the cut's whenever today is the later one.
   * Three columns is the reach of the longer tag at the narrowest column. The
   * rules never move.
   */
  const reach = 3;
  const gap = today.index !== null && read.cutIndex !== null ? read.cutIndex - today.index : null;
  const todayHangsLeft =
    today.index !== null && (nearEnd(today.index) || (gap !== null && gap > 0 && gap <= reach));
  const cutHangsLeft =
    read.cutIndex !== null &&
    (nearEnd(read.cutIndex) || (gap !== null && gap <= 0 && gap >= -reach));
  const quarterStarts = new Set(model.quarterBands.map((band) => band.startIndex));

  return (
    <div
      className="rm-scroll"
      ref={scrollRef}
      data-wide={wide ? '' : undefined}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scroll region must be focusable so a keyboard user can scroll it
      tabIndex={0}
      role="region"
      aria-label="Project horizons, scrollable"
    >
      <div
        className="rm-grid"
        ref={gridRef}
        style={{ ['--rm-cols' as string]: model.months.length }}
        role="group"
        aria-label={`Project horizons, ${monthLabel(model.months[0])} to ${monthLabel(
          model.months[model.months.length - 1],
        )}`}
        data-rm="grid"
        data-months={model.months.length}
        data-rows={ordered.length}
      >
        {/* THE KEYLINES, TWO STRENGTHS. A quarter is the keyline the field has
            always had; a month is the same rule at half the strength, so
            fifteen of them are a ruler and not a hatch. Column 0 is skipped: a
            rule on the first column line sits on the gutter's own edge and draws
            it twice. First in DOM order, so every bar and cell paints over
            them. */}
        {model.months.map((month, i) =>
          i === 0 ? null : (
            <div
              key={`rule-${month}`}
              aria-hidden="true"
              className={`rm-rule ${quarterStarts.has(i) ? 'rm-rule--q' : 'rm-rule--m'}`}
              style={{ gridColumn: rows.col(i), gridRow: bodyHeight }}
            />
          ),
        )}

        {/* THE GUTTER'S HEADER: a blank cell on the FY row, which does not
            stick, and a corner spanning the two rows that do. The corner says
            what a row IS, because that is the one thing the "By initiative"
            switch changes about the whole column. */}
        <div className="rm-gcell" aria-hidden="true" style={{ gridRow: 1, gridColumn: 1 }} />
        <div
          className="rm-head rm-head--corner"
          data-rm="head-corner"
          style={{ gridRow: `2 / span ${HEADER_ROWS - 1}`, gridColumn: 1 }}
        >
          {mode === 'initiative' ? 'Initiative or project' : 'Project'}
        </div>

        {model.fyBands.map((band) => (
          <div
            key={band.key}
            className={`rm-head rm-head--fy${band.startIndex > 0 ? ' rm-head--rq' : ''}`}
            data-rm="head-fy"
            style={{
              gridRow: 1,
              gridColumn: `${rows.col(band.startIndex)} / span ${band.span}`,
            }}
          >
            {band.label}
          </div>
        ))}

        {model.quarterBands.map((band) => (
          <div
            key={band.key}
            className={
              'rm-head rm-head--quarter' +
              (band.startIndex === read.cutIndex
                ? ' rm-head--cut'
                : band.startIndex > 0
                  ? ' rm-head--rq'
                  : '') +
              // PAST THE CUT IS A MUTED LABEL, not a tint. The quarter is
              // still on the axis and still has work in it; what it does not
              // have is a contract, and the red rule two pixels to its left
              // already says where that starts.
              (read.tail.includes(band.key) ? ' rm-head--out' : '')
            }
            data-rm="head-quarter"
            data-quarter={band.key}
            style={{
              gridRow: 2,
              gridColumn: `${rows.col(band.startIndex)} / span ${band.span}`,
            }}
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
            className={
              'rm-head rm-head--month' +
              (i === 0
                ? ''
                : i === read.cutIndex
                  ? ' rm-head--cut'
                  : quarterStarts.has(i)
                    ? ' rm-head--rq'
                    : ' rm-head--rm')
            }
            data-rm="head-month"
            title={monthLabel(month)}
            style={{ gridRow: HEADER_ROWS, gridColumn: rows.col(i) }}
          >
            {i === 0 || month.endsWith('-01') ? monthLabel(month) : monthLabel(month).split(' ')[0]}
          </div>
        ))}

        {/* ---- the two markers, each on its own row ------------------------
            A ROW OF THEIR OWN, which is this view's one departure from the
            mockup's geometry. There the tags sit on the first bar's row and
            are centred against it; here the first bar's row carries a NAME as
            well as a rule, so a centred tag lands on top of a project. One
            row costs less than a collision. The gutter cell beside it is empty
            on purpose: it keeps the gutter a continuous, opaque column. */}
        <div
          className="rm-gcell"
          aria-hidden="true"
          style={{ gridRow: rows.marker, gridColumn: 1 }}
        />

        {today.index !== null && (
          <div
            className={`rm-mark rm-mark--today${todayHangsLeft ? ' rm-mark--flip' : ''}`}
            data-rm="mark-today"
            style={{
              gridRow: rows.marker,
              gridColumn: rows.col(today.index),
              ['--rm-today-frac' as string]: today.fraction,
            }}
          >
            <span className="rm-tag rm-tag--today num">Today · {monthLabel(today.monthKey)}</span>
          </div>
        )}

        {read.cutIndex !== null && (
          <div
            className={`rm-mark rm-mark--cut${cutHangsLeft ? ' rm-mark--flip' : ''}`}
            data-rm="mark-cut"
            style={{ gridRow: rows.marker, gridColumn: rows.col(read.cutIndex) }}
          >
            <span className="rm-tag rm-tag--cut num">{read.cutTag}</span>
          </div>
        )}

        {/* A hairline on top of every row after the first, across the gutter as
            well, so a name and its bar are one band and the next row is
            visibly another. */}
        {ordered.slice(1).map((row, i) => (
          <div
            key={`sep-${row.projectId}`}
            className="rm-lsep"
            aria-hidden="true"
            style={{ gridRow: rows.barRow(i + 1), gridColumn: '1 / -1' }}
          />
        ))}

        {ordered.map((row, order) => (
          <RoadmapRow
            key={row.projectId}
            row={row}
            order={order}
            gridRow={rows.barRow(order)}
            startColumn={rows.col(row.startIndex)}
            woTitle={woTitleFor(row)}
            onNavigate={onNavigate}
          />
        ))}

        {/* ---- the cover strip -------------------------------------------- */}
        <div
          className="rm-gcell rm-gcell--cover"
          style={{ gridRow: `${rows.coverCaption} / span 3`, gridColumn: 1 }}
        >
          {read.coverCaption}
        </div>
        <div
          className="rm-cvc"
          aria-hidden="true"
          style={{
            gridRow: rows.coverCaption,
            gridColumn: `2 / ${read.cutIndex === null ? -1 : rows.col(read.cutIndex)}`,
          }}
        />
        {read.cutIndex !== null && read.coverCut && (
          <div
            className="rm-cvc rm-cvc--out"
            style={{ gridRow: rows.coverCaption, gridColumn: `${rows.col(read.cutIndex)} / -1` }}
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
            style={{ gridRow: rows.coverBar, gridColumn: rows.col(i) }}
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
            style={{ gridRow: rows.coverCount, gridColumn: rows.col(i) }}
          >
            {month.signed}
          </div>
        ))}

        {/* ---- the two rules, painted over everything ----------------------
            THE CUT RUNS THE WHOLE HEIGHT, INCLUDING THE HEADER AND THE COVER
            STRIP, and that is the argument for putting the strip on this axis
            at all: the step to zero and the contract date are the same line.
            It is raised above the sticky header so it stays one straight line
            when the header is stuck. TODAY stops at the bars — it is a fact
            about the plan, not about the contract, and running it through the
            strip would put two full-height rules in one picture with nothing
            saying they are different kinds of claim. */}
        {today.index !== null && (
          <div
            className="rm-today"
            aria-hidden="true"
            data-today-month={today.monthKey}
            data-rm="today"
            style={{
              gridColumn: rows.col(today.index),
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
            style={{ gridColumn: rows.col(read.cutIndex), gridRow: fullHeight }}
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
