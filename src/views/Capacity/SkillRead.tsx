// The soft band between the hero and the roster: the quarter's supply by
// skill, and the argument for why the grids below look the way they do.
//
// PRODUCT LANGUAGE, THE MOMENT A FIGURE APPEARS. The claim and the prose on
// the left are still marketing voice — they are persuading, and the shared
// `Band` owns them. The card on the right is a table, and every rule about
// tables applies to it: tabular figures, a keyline, no tint that is not
// semantic.
//
// IT REPLACES THE SUMMARY DRAWER. The same roll-up used to live in a sticky
// bottom drawer behind a teaser — `SupplyRollup` inside `SummaryDrawer`, now
// deleted — which is the right shape for the Demand screen, where it
// summarises a list you scroll, and the wrong one here: this is the ARGUMENT
// for the grids, so it has to be read before them rather than pulled up after.
//
// THE UNSTAFFED ROW IS A TRUE ZERO AND THE ONLY TINT IN THE TABLE. Nobody
// holds the skill, so it is a 0 and not an em dash; its "weeks short" IS the
// em dash, because there is no week for it to be short of. The figure inside
// the tinted cell stays the body ink at every step, which is tokens.css's own
// rule for the ramp and is why the dash in there is not muted either — a dash
// is a glyph, and it carries "there is nothing here" without also having to
// be quiet.

import type { ReactNode } from 'react';
import { Band } from '@/components/ui';
import { formatFte } from '@/lib/format';
import type { CapacityModel } from './capacityModel';

export interface SkillReadProps {
  model: CapacityModel;
  /**
   * The orphan-allocation warning, when there is one.
   *
   * IT GOES IN THE BAND'S `lead` SLOT, WHICH IS WHAT THAT SLOT IS FOR: a fact
   * about the whole file does not belong in a column that is half of an
   * argument. It is also the first thing under the hero, which is where the
   * mockup puts it and where a corruption notice has to be — one below the
   * instrument is one nobody reads. And the slot carries its own measure and
   * its own rhythm, which is two things this view would otherwise have had to
   * declare: the mockup records an unbounded banner rendering its four
   * sentences as a single 2,400px line at 3440, with perfect contrast and
   * unreadable prose.
   */
  lead?: ReactNode;
}

export function SkillRead({ model, lead }: SkillReadProps) {
  const { skills, totals } = model;

  // The footer's "weeks short" counts (skill, week) pairs, not distinct weeks
  // — the column header and the caption both say so.
  const weeksShortTotal = skills.reduce((s, row) => s + (row.weeksShort ?? 0), 0);

  return (
    <Band
      headingId="cap-band-h"
      lead={lead}
      claim={model.bandClaim}
      note={model.bandNote}
      figures={
        <div className="card cap-skills-card">
          {/* `--none` TAKES THE RAMP OFF when NOTHING is staffed. The tint on
              an unstaffed row means "this one profile has nobody while the
              others do"; on an empty quarter every row is unstaffed, all nine
              painted, and the table went entirely pink — the ramp shouting
              about a quarter nobody has staffed yet rather than about a hole
              in one somebody has. Same rule the Cockpit's unstaffed panel
              states: a shortfall you have not measured is not a shortfall. */}
          <table
            className={`num cap-skills${model.empty ? ' cap-skills--none' : ''}`}
            aria-label={`${model.quarterKey} supply by skill and month`}
          >
            <caption className="cap-skills__cap">
              {model.quarterKey} staffed supply, by skill profile
            </caption>
            <thead>
              <tr>
                <th scope="col">Skill</th>
                <th scope="col">People</th>
                {totals.map((t) => (
                  <th key={t.monthKey} scope="col">
                    {t.label}
                  </th>
                ))}
                <th scope="col">Q avg</th>
                <th scope="col">Weeks short</th>
              </tr>
            </thead>
            <tbody>
              {skills.map((row) => (
                <tr key={row.skillId} className={row.unstaffed ? 'cap-skills__nil-row' : undefined}>
                  <th scope="row">{row.skillName}</th>
                  <td>{row.people}</td>
                  {row.months.map((m) => (
                    <td key={m.monthKey}>{formatFte(m.fte)}</td>
                  ))}
                  <td>{formatFte(row.qAvg)}</td>
                  <td>
                    {row.weeksShort == null ? (
                      <span className="cap-skills__nil" aria-label="not applicable">
                        —
                      </span>
                    ) : (
                      row.weeksShort
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total supply</th>
                <td>{model.headcount}</td>
                {totals.map((t) => (
                  <td key={t.monthKey}>{formatFte(t.fte)}</td>
                ))}
                <td>{formatFte(model.qAvg)}</td>
                <td>{weeksShortTotal}</td>
              </tr>
            </tfoot>
          </table>
          <p className="cap-skills__foot">
            Every month column foots to total supply, and the {model.months.length} months average
            to the quarter. A skill is short in a week when the people who hold it do not add up to
            their own headcount, so the last column counts weeks and not people.
          </p>
        </div>
      }
    />
  );
}

export default SkillRead;
