'use client';

// The closing section: the same horizon, counted instead of drawn.
//
// THE FIELD SAYS WHICH PROJECT STOPS WHEN; THIS SAYS BY EXACTLY HOW MANY. A
// gantt is a shape and a shape cannot be audited — "about half the horizon is
// uncovered" is not a sentence anybody takes to a renegotiation. Every figure
// here is a project-quarter the field drew, counted a second way.
//
// EVERY COLUMN FOOTS AND THE CAPTION SAYS SO, which is the discipline
// features/contract landed and the reason that screen is checkable: a reader who
// can verify one arithmetic claim stops auditing the rest. The four state rows
// sum to the quarter's project count, the Total column sums to the horizon's,
// and `statesCap` names both.
//
// THE FIRST ROW IS THE COVER STRIP. That is the join between the two halves of
// the page: the strip under the field counts signed cover by MONTH, this row
// counts it by QUARTER, and they are one fact at two resolutions. Said in the
// caption, because a reader who does not know it reads two instruments.
//
// NOT THE SHARED `Band`, AND THAT IS A LAYOUT CONSTRAINT RATHER THAN A STYLE
// ONE. `Band` renders `.band__cols` — copy left, figures right, capped at 1800
// — which is the right shape for a band that OWNS the page width. This one
// sits in the content column of a `.layout` beside the rail, so the split has
// already happened one level up and a second one would put a four-column table
// in a quarter of the screen. It borrows `.band__h` / `.band__d`, which are
// the type recipes rather than the grid.

import type { RoadmapRead } from './roadmapRead';

export interface StatesBandProps {
  read: RoadmapRead;
}

export function StatesBand({ read }: StatesBandProps) {
  const { quarterKeys, stateRows, stateFoot, stateFootTotal, tail } = read;
  // ONE QUARTER NEEDS NO TOTAL COLUMN: the quarter IS the total, and a table
  // that prints the same figure twice in adjacent columns teaches its reader
  // that its columns are decoration. Contract's ledger makes the same call.
  const showTotal = quarterKeys.length > 1;
  const outside = new Set(tail);

  return (
    <section aria-labelledby="rm-states-h" data-rm="states">
      <h2 className="band__h" id="rm-states-h">
        {read.statesClaim}
      </h2>
      <p className="band__d">{read.statesNote}</p>

      <div className="card rm-card">
        <table className="rm-tbl num">
          <caption className="rm-tbl__cap">
            Project-quarters by state
            {/* THE UNIT IN WORDS, NOT AS A SYMBOL. e2e/money.spec.ts scans the
                rendered page for anything shaped like an amount, and this
                screen's pin is empty on purpose — see roadmapRead.ts. */}
            <span className="rm-tbl__unit">Counts, not euro</span>
          </caption>
          <thead>
            <tr>
              <th scope="col">State</th>
              {quarterKeys.map((q) => (
                <th
                  scope="col"
                  key={q}
                  className={outside.has(q) ? 'rm-tbl__out' : undefined}
                  data-quarter={q}
                >
                  {q}
                </th>
              ))}
              {showTotal && <th scope="col">Total</th>}
            </tr>
          </thead>
          <tbody>
            {stateRows.map((row) => (
              <tr key={row.state} data-state={row.state}>
                <th scope="row">{row.label}</th>
                {row.cells.map((n, i) => (
                  <td
                    key={quarterKeys[i]}
                    className={cellTone(row.state, row.negative, n, outside.has(quarterKeys[i]))}
                  >
                    {n}
                  </td>
                ))}
                {showTotal && (
                  <td className={row.negative && row.total > 0 ? 'rm-neg' : undefined}>
                    {row.total}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">All project-quarters</th>
              {stateFoot.map((n, i) => (
                <td key={quarterKeys[i]}>{n}</td>
              ))}
              {showTotal && <td>{stateFootTotal}</td>}
            </tr>
          </tfoot>
        </table>
        <p className="rm-cap">{read.statesCap}</p>
      </div>
    </section>
  );
}

/**
 * Which cells carry the deficit ink.
 *
 * TWO RULES, AND THE SECOND IS THE PAGE'S WHOLE POINT. A count reddens when it
 * is a shortfall and large — "priced, not signed" and "no effort priced". The
 * contracted row is the inverse: there, a ZERO in a quarter past the cut is
 * the shortfall, and it is the shape the mockup's "cover goes to zero in
 * January, and stays there" is about. Everything else stays body ink, because
 * a table where most cells are coloured has no emphasis left to spend.
 */
function cellTone(
  state: string,
  negative: boolean,
  n: number,
  outsideCover: boolean,
): string | undefined {
  if (negative && n > 0) return 'rm-neg';
  if (state === 'contracted' && n === 0 && outsideCover) return 'rm-neg';
  return undefined;
}

export default StatesBand;
