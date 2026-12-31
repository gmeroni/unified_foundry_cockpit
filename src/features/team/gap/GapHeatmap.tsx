// The heatmap: every skill, every month of the quarter.
//
// IT IS A REAL <table> NOW, AND THAT WAS FREE. It was a `<div role="table">`
// holding rows of divs that mixed `gridcell` and `cell` roles, with no column
// count and no header association — so a screen reader got a grid of loose
// figures and no way to ask "which month is this". The one test that looked
// like it blocked the change does not: e2e/fixtures.ts reaches for
// `getByRole('table', { name: 'Supply minus demand gap, by skill and month' })`,
// and a <table> carrying the same aria-label satisfies it unchanged. The
// accessible name is load-bearing and is not to be edited.
//
// Everything a real table brings came with it: <th scope> on both axes, so
// every figure is announced with its skill and its month; <thead>/<tbody>/
// <tfoot>, so the net-gap row is a footer rather than a row that looks like
// one; and no need for aria-rowcount/aria-colcount at all, because nothing
// here is virtualised and the DOM is the whole grid.
//
// IT IS KEYBOARD-NAVIGABLE NOW, AND IT WAS NOT AT ALL. One tab stop into the
// grid, arrows between cells, Home/End along a row, Ctrl+Home/End to the
// corners. See `useRovingGrid` below for why the roving tabindex sits on the
// cells rather than on a wrapper.
//
// COLOUR IS NEVER THE ONLY CHANNEL, and this table is where that rule is paid
// for rather than quoted. Red against teal is the worst possible pair for
// deuteranopia, which is the most common colour deficiency there is, so four
// other channels carry the same fact:
//
//   the figure       every cell prints its own signed number
//   the ink          inside the band it is faint at 400; outside it is the
//                    body ink at 500 — a weight step, visible in greyscale
//   rank order       rows are sorted worst quarter gap first
//   the sparkline    the grey strip IS the +/-0.5 band, so "this row left the
//                    band" is a SHAPE before it is a hue
//   the Cover meter  a length, and it only takes a hue when the row's quarter
//                    gap is outside tolerance
//
// Desaturate the whole screen and every claim it makes survives.

import { useCallback, useId, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { formatFte, formatPercent, formatSignedFte } from '@/lib/format';
import type { CockpitModel, GapBand, HeatRow } from './cockpitModel';
import { TOLERANCE } from './cockpitModel';
import { Sparkline } from '@/components/ui';

export interface GapHeatmapProps {
  model: CockpitModel;
}

/** The accessible name e2e/fixtures.ts pins. Do not edit it. */
const TABLE_LABEL = 'Supply minus demand gap, by skill and month';

/** `d3` / `s1` / '' — the tint class for a band. */
function bandClass(band: GapBand): string {
  if (band === 0) return '';
  return band < 0 ? `hm__d${-band}` : `hm__s${band}`;
}

/** The cell's figure classes: recessive inside the band, emphatic outside it. */
function figureClass(band: GapBand): string {
  return band === 0 ? 'hm__k' : 'hm__kk';
}

/**
 * Roving tabindex over a rectangular grid of table cells.
 *
 * THE TABINDEX IS ON THE CELLS AND NOT ON A WRAPPER, because what the reader
 * needs to move between is the figures themselves — a wrapper that captures
 * arrows and then scrolls something is a scroll container, not a grid. One
 * cell in the table is tabbable at a time, so the whole instrument costs one
 * tab stop whether it has 27 figures or 270.
 *
 * NOT `role="grid"`. A grid is a widget that owns its arrow keys outright and
 * takes the table out of a screen reader's own table-navigation commands,
 * which are better than anything this could offer. Keeping the native table
 * role means a reader gets BOTH: their own Ctrl+Alt+arrow table reading, and
 * these keys when they are tabbing through the page instead. It also keeps the
 * accessible role the e2e suite pins.
 *
 * THE HANDLERS GO ON EACH CELL AND NOT ON THE <table>, and the lint rule that
 * forced that was right. `jsx-a11y/no-noninteractive-element-interactions`
 * refuses a key handler on a non-interactive element, and a <table> is one:
 * the interactive things here are the FOCUSABLE CELLS, so that is where the
 * listener belongs. It costs nothing — the callback identity is stable, and
 * React attaches one delegated listener at the root either way.
 *
 * NO REF, AND NO DOM QUERY SCOPED TO ONE. Focus moves by `getElementById` on
 * an id built from `useId`, which runs inside an event rather than during
 * render. A ref held in the returned object made every `cell(r, c)` call read
 * as "passing a ref to a function during render" to `react-hooks/refs` —
 * fourteen errors for a ref that only ever existed to scope a query that did
 * not need scoping.
 */
function useRovingGrid(rowCount: number, colCount: number) {
  const uid = useId();
  const [active, setActive] = useState<{ r: number; c: number }>({ r: 0, c: 0 });
  const cellId = useCallback((r: number, c: number) => `${uid}-${r}-${c}`, [uid]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      // A control INSIDE a cell keeps its own keys. Nothing in the heatmap has
      // one today; the guard is here so adding one is not a silent breakage.
      if (event.target !== event.currentTarget) return;
      const r = Number(event.currentTarget.dataset.r);
      const c = Number(event.currentTarget.dataset.c);
      const clamp = (n: number, max: number) => Math.min(max, Math.max(0, n));
      let next: [number, number] | null = null;

      switch (event.key) {
        case 'ArrowRight':
          next = [r, clamp(c + 1, colCount - 1)];
          break;
        case 'ArrowLeft':
          next = [r, clamp(c - 1, colCount - 1)];
          break;
        case 'ArrowDown':
          next = [clamp(r + 1, rowCount - 1), c];
          break;
        case 'ArrowUp':
          next = [clamp(r - 1, rowCount - 1), c];
          break;
        case 'Home':
          next = event.ctrlKey ? [0, 0] : [r, 0];
          break;
        case 'End':
          next = event.ctrlKey ? [rowCount - 1, colCount - 1] : [r, colCount - 1];
          break;
        default:
          return;
      }

      event.preventDefault();
      setActive({ r: next[0], c: next[1] });
      document.getElementById(cellId(next[0], next[1]))?.focus();
    },
    [cellId, colCount, rowCount],
  );

  /** Clicking or shift-tabbing into a cell makes it the one tab stop. */
  const onFocus = useCallback((event: FocusEvent<HTMLElement>) => {
    setActive({
      r: Number(event.currentTarget.dataset.r),
      c: Number(event.currentTarget.dataset.c),
    });
  }, []);

  /**
   * The props every navigable cell spreads. `tabIndex` is 0 on exactly one
   * cell — which is what makes this one tab stop rather than `colCount *
   * rowCount` of them.
   */
  return useCallback(
    (r: number, c: number) => ({
      id: cellId(r, c),
      'data-r': r,
      'data-c': c,
      tabIndex: active.r === r && active.c === c ? 0 : -1,
      onKeyDown,
      onFocus,
    }),
    [active, cellId, onFocus, onKeyDown],
  );
}

export function GapHeatmap({ model }: GapHeatmapProps) {
  const { rows, totals, months } = model;
  const legendId = useId();
  const hintId = useId();

  // skill | need | have | cover | months... | Q gap | trend
  const colCount = 6 + months.length;
  const cell = useRovingGrid(rows.length + 1, colCount);

  const monthCol = (i: number) => 4 + i;
  const qCol = 4 + months.length;
  const trendCol = qCol + 1;

  return (
    <div className="hm-wrap card">
      <div
        className="hm-scroll"
        role="region"
        aria-label="Gap heatmap, scrolls sideways"
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scroll region must be focusable so a keyboard user can scroll it
        tabIndex={0}
      >
        <table className="hm num" aria-describedby={`${hintId} ${legendId}`}>
          <caption className="hm__sr">{TABLE_LABEL}</caption>
          <colgroup>
            <col className="hm__c-skill" />
            <col className="hm__c-n" />
            <col className="hm__c-n" />
            <col className="hm__c-cov" />
            {months.map((m) => (
              <col key={m} className="hm__c-mon" />
            ))}
            <col className="hm__c-q" />
            <col className="hm__c-tr" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Skill</th>
              <th scope="col">Need</th>
              <th scope="col">Have</th>
              <th scope="col" className="hm__left">
                Cover
              </th>
              {months.map((m, i) => (
                <th key={m} scope="col" className={i === 0 ? 'hm__sep' : undefined}>
                  {model.totals[i]?.label ?? m}
                </th>
              ))}
              <th scope="col" className="hm__sep">
                Q gap
              </th>
              <th scope="col" className="hm__sep hm__left">
                Trend across the quarter
              </th>
            </tr>
          </thead>

          <tbody>
            {rows.map((row, r) => (
              <HeatRowCells
                key={row.skillId}
                row={row}
                r={r}
                cell={cell}
                monthCol={monthCol}
                qCol={qCol}
                trendCol={trendCol}
                sparkTop={model.sparkTop}
                sparkBottom={model.sparkBottom}
              />
            ))}
          </tbody>

          <tfoot>
            <tr>
              <th scope="row" {...cell(rows.length, 0)}>
                Net gap
              </th>
              <td {...cell(rows.length, 1)}>{formatFte(model.avgDemand)}</td>
              <td {...cell(rows.length, 2)}>{formatFte(model.avgSupply)}</td>
              <td className="hm__left" {...cell(rows.length, 3)}>
                <CoverMeter
                  cover={model.coverage}
                  tone={
                    model.netGap < -TOLERANCE
                      ? 'deficit'
                      : model.netGap > TOLERANCE
                        ? 'surplus'
                        : 'neutral'
                  }
                />
              </td>
              {totals.map((t, i) => (
                <td
                  key={t.monthKey}
                  className={`${i === 0 ? 'hm__sep ' : ''}${toneClass(t.gap)}`}
                  {...cell(rows.length, monthCol(i))}
                >
                  {formatSignedFte(t.gap)}
                </td>
              ))}
              <td className={`hm__sep ${toneClass(model.netGap)}`} {...cell(rows.length, qCol)}>
                {formatSignedFte(model.netGap)}
              </td>
              <td className="hm__sep hm__left hm__foot-note" {...cell(rows.length, trendCol)}>
                {trendWord(totals.map((t) => t.gap))}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <p className="hm__hint" id={hintId}>
        One tab stop reaches the grid; arrow keys move between figures, Home and End jump to the
        ends of a row.
      </p>

      <Legend id={legendId} />
    </div>
  );
}

/** The quarter's shape in one phrase — the footer's own Trend cell. */
function trendWord(gaps: number[]): string {
  if (gaps.length < 2) return '—';
  const first = gaps[0];
  const last = gaps[gaps.length - 1];
  let monotoneDown = true;
  let monotoneUp = true;
  for (let i = 1; i < gaps.length; i++) {
    if (gaps[i] > gaps[i - 1]) monotoneDown = false;
    if (gaps[i] < gaps[i - 1]) monotoneUp = false;
  }
  if (Math.abs(last - first) <= 0.05) return 'Flat across the quarter';
  // A DIRECTION, NOT A VERDICT. This read "Better by the end" over a net gap
  // going from -4.65 to -4.15 FTE: still four people short, and the label
  // congratulated it. "Closing" and "Widening" had the same flaw the other way
  // round: they assume a shortfall, so a surplus growing every month read as
  // "Closing every month". Up or down, by how much, is what the row supports.
  const size = formatFte(Math.abs(last - first));
  if (monotoneDown) return `Down ${size}, every month`;
  if (monotoneUp) return `Up ${size}, every month`;
  return `${last < first ? 'Down' : 'Up'} ${size} by the end`;
}

const toneClass = (gap: number): string => {
  if (gap < -TOLERANCE) return 'hm__neg';
  if (gap > TOLERANCE) return 'hm__pos';
  return '';
};

type CellProps = ReturnType<typeof useRovingGrid>;

function HeatRowCells({
  row,
  r,
  cell,
  monthCol,
  qCol,
  trendCol,
  sparkTop,
  sparkBottom,
}: {
  row: HeatRow;
  r: number;
  cell: CellProps;
  monthCol: (i: number) => number;
  qCol: number;
  trendCol: number;
  sparkTop: number;
  sparkBottom: number;
}) {
  return (
    <tr>
      <th scope="row" className="hm__skill" {...cell(r, 0)}>
        {row.skillName}
      </th>
      <td {...cell(r, 1)}>{formatFte(row.need)}</td>
      <td {...cell(r, 2)}>{formatFte(row.have)}</td>
      <td className="hm__left" {...cell(r, 3)}>
        <CoverMeter
          cover={row.cover}
          tone={row.qBand < 0 ? 'deficit' : row.qBand > 0 ? 'surplus' : 'neutral'}
        />
      </td>
      {row.months.map((m, i) => (
        <td
          key={m.monthKey}
          className={[i === 0 ? 'hm__sep' : '', bandClass(m.band), figureClass(m.band)]
            .filter(Boolean)
            .join(' ')}
          {...cell(r, monthCol(i))}
        >
          {formatSignedFte(m.gap)}
          {/* The month cell's own supply and demand, for a reader who cannot
              see the Need/Have columns and this cell at the same time. The
              skill and the month come from the two <th scope> axes, so they
              are not repeated here. */}
          <span className="hm__sr">
            {' '}
            — supply {formatFte(m.supply)}, demand {formatFte(m.demand)}
          </span>
        </td>
      ))}
      <td
        className={['hm__sep', bandClass(row.qBand), figureClass(row.qBand)]
          .filter(Boolean)
          .join(' ')}
        {...cell(r, qCol)}
      >
        {formatSignedFte(row.qGap)}
      </td>
      <td className="hm__sep hm__left" {...cell(r, trendCol)}>
        <Sparkline
          points={row.months.map((m) => m.gap)}
          top={sparkTop}
          bottom={sparkBottom}
          tone={row.qBand < 0 ? 'deficit' : row.qBand > 0 ? 'surplus' : 'neutral'}
        />
        {/* THE SHAPE, IN WORDS, AND NOT BECAUSE THE SPARKLINE OWES ONE. The
            line is aria-hidden on purpose — every point on it is also printed
            as a figure three columns to the left, and reading the same three
            numbers twice is noise. What forced this was the KEYBOARD: the
            roving grid makes every cell focusable, and traversing into an
            aria-hidden-only cell announced nothing at all. A focus stop that
            says nothing is worse than no focus stop. */}
        <span className="hm__sr">{trendWord(row.months.map((m) => m.gap))}</span>
      </td>
    </tr>
  );
}

/**
 * Cover: have / need, as a length.
 *
 * THE METER TAKES A HUE ONLY WHEN THE ROW'S QUARTER GAP IS OUTSIDE TOLERANCE,
 * and that rule came out of drawing it the obvious way first. Cover on its own
 * lies: a skill needing 0.3 FTE with nobody on it is 0% covered and still
 * inside tolerance, because 0.3 FTE is not a decision. Colouring by percentage
 * put six red meters beside three red Q-gap cells and the two columns
 * contradicted each other on the same row. The neutral meter IS the "no
 * decision needed" state.
 */
function CoverMeter({
  cover,
  tone,
}: {
  cover: number | null;
  tone: 'deficit' | 'surplus' | 'neutral';
}) {
  if (cover == null) {
    return (
      <span className="hm__cover">
        <span className="hm__cover-none">nothing needed</span>
      </span>
    );
  }
  const width = Math.min(100, Math.round(cover * 100));
  return (
    <span className="hm__cover">
      <span className={`meter${tone === 'neutral' ? '' : ` meter--${tone}`}`}>
        <span className="meter__seg" style={{ width: `${width}%` }} />
      </span>
      {/* Rounded to a whole percent before it is formatted, rather than
          formatted to one decimal: 333.3% of 0.3 FTE is three digits of
          precision on a number that is already an approximation. */}
      <span className="hm__cover-v">{formatPercent(Math.round(cover * 100) / 100)}</span>
    </span>
  );
}

/**
 * The scale, in words.
 *
 * IT IS NOT aria-hidden ANY MORE, and it should never have been. The previous
 * legend was a gradient strip with three labels under `aria-hidden="true"`, so
 * the only explanation of the colour ramp in the app was unavailable to
 * exactly the readers most likely to need an explanation that is not a colour.
 * As a list of band / meaning pairs it reads perfectly well without the
 * swatches: "short by more than 2 FTE", "within +/-0.5 FTE, no decision
 * needed". The swatches are the decoration here, so they are what gets
 * aria-hidden.
 */
function Legend({ id }: { id: string }) {
  return (
    // eslint-disable-next-line jsx-a11y/no-redundant-roles -- list-style:none drops list semantics in Safari
    <ul className="hm-key" id={id} role="list" aria-label="How the heatmap is shaded">
      <li>
        <i className="hm-key__sw hm__d3" aria-hidden="true" />
        short by more than 2 FTE
      </li>
      <li>
        <i className="hm-key__sw hm__d2" aria-hidden="true" />
        short by 1 to 2
      </li>
      <li>
        <i className="hm-key__sw hm__d1" aria-hidden="true" />
        short by {TOLERANCE} to 1
      </li>
      <li>
        <i className="hm-key__sw" aria-hidden="true" />
        within ±{TOLERANCE} FTE — no decision needed
      </li>
      <li>
        <i className="hm-key__sw hm__s1" aria-hidden="true" />
        spare by {TOLERANCE} to 1
      </li>
      <li>
        <i className="hm-key__sw hm__s2" aria-hidden="true" />
        spare by more than 1
      </li>
      <li className="hm-key__note">
        The grey strip in each Trend line is the same ±{TOLERANCE} band, and rows are ordered worst
        quarter gap first — so the shading is never the only thing saying it.
      </li>
    </ul>
  );
}

export default GapHeatmap;
