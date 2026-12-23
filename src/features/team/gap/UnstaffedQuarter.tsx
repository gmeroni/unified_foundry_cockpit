// What replaces the heatmap when the selected quarter has no roster.
//
// THE BUG THIS EXISTS FOR. The roster is per quarter (`resourceQuarters`, one
// row per person per quarter), so a quarter can carry real demand and nobody
// at all. Navigating to one painted a wall of red: every skill at the deepest
// step of the ramp, every figure the negative of its own demand, no heading,
// no cause, no action. The figures were correct and the screen was wrong —
// eighteen cells at full shortfall is not eighteen emergencies, it is ONE
// MISSING INPUT, and the heatmap had no way to say so.
//
// THE FIX IS SUBTRACTION. No hue, no ramp, no banner. The shortfall colouring
// comes off entirely, because a shortfall you have not measured yet is not a
// shortfall. design/mockups/07-states-stripi.html block 01 draws the wall
// beside this panel and argues it at length.
//
// THE GAP COLUMN IS AN EM DASH AT EVERY ROW, NEVER A NUMBER, and that is the
// whole claim. `0 − 14` is arithmetic the data does not support: nobody has
// said the supply is zero, only that nobody has entered it. Printing −14
// asserts something nobody checked. Supply is an em dash for the same reason.
//
// IT DOES NOT CARRY THE HEATMAP'S ACCESSIBLE NAME. e2e/fixtures.ts proves a
// route rendered by finding a table called "Supply minus demand gap, by skill
// and month"; this table is called something else on purpose, because what it
// says is precisely that there is no such gap to show.

import Link from 'next/link';
import { formatFte } from '@/lib/format';
import type { CockpitModel } from './cockpitModel';

export interface UnstaffedQuarterProps {
  model: CockpitModel;
  /** The most recent quarter that does have a roster, if there is one. */
  lastStaffedQuarter: string | null;
}

export function UnstaffedQuarter({ model, lastStaffedQuarter }: UnstaffedQuarterProps) {
  const withDemand = model.rows.filter((r) => r.need > 0);
  const rows = withDemand.length > 0 ? withDemand : model.rows;

  return (
    <section className="card unstaffed" aria-labelledby="unstaffed-h">
      <h2 className="unstaffed__h" id="unstaffed-h">
        {model.noDemand
          ? `${model.quarterKey} has no roster and no demand`
          : `Nobody is staffed in ${model.quarterKey}`}
      </h2>
      <p className="unstaffed__p">
        {/* THE PANEL HAS TO SAY WHICH EMPTINESS IT IS. On the committed seed
            Q4.26 has neither a roster nor demand, and the mockup's copy —
            written for "the demand is entered and the supply is not" — read as
            a claim that there was demand to staff against. Both branches get
            the same panel, because an all-zero heatmap says no more than an
            all-red one does. */}
        {model.noDemand
          ? 'Nothing has been planned for this quarter and nobody has been put on it. The demand comes from the estimates; the supply comes from the roster.'
          : 'The demand is entered and the supply is not, so every skill would read as a full shortfall.'}
        {lastStaffedQuarter
          ? ` Copy the ${lastStaffedQuarter} roster forward and adjust it, or start the quarter empty and add people as they are confirmed.`
          : ' Add people to the roster and the gap becomes a number.'}
      </p>
      <div className="unstaffed__cta">
        <Link className="ui-btn ui-btn--primary" href="/?view=roster">
          {lastStaffedQuarter ? `Copy the ${lastStaffedQuarter} roster forward` : 'Open the roster'}
        </Link>
        <Link className="hero__link" href="/demand">
          See the demand behind it →
        </Link>
      </div>

      <table
        className="num unstaffed__t"
        aria-label={`Demand by skill with no roster, ${model.quarterKey}`}
      >
        <thead>
          <tr>
            <th scope="col">Skill</th>
            <th scope="col">Supply</th>
            <th scope="col">Demand</th>
            <th scope="col">Gap</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.skillId}>
              <th scope="row">{row.skillName}</th>
              <td>—</td>
              <td>{formatFte(row.need)}</td>
              <td>—</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{model.quarterKey}</th>
            <td>—</td>
            <td>{formatFte(model.avgDemand)}</td>
            <td>—</td>
          </tr>
        </tfoot>
      </table>
      <p className="unstaffed__cap">
        The gap column is an em dash at every row, never a number. There is no supply to subtract,
        and <code>0 − {formatFte(model.avgDemand)}</code> is a claim the data does not support —
        nobody has said the supply is zero, only that nobody has entered it.
      </p>
    </section>
  );
}

export default UnstaffedQuarter;
