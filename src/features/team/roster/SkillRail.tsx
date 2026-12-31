// The rail: the quarter's supply by skill, compact, beside the roster it is
// worked out from.
//
// WHAT IT REPLACED. The rail used to rank the part-time people and print a
// meter per month. The ranking was a second reading of cells that are already
// on screen one column to the left — a person at 0.5 is a row of 0.5s — and the
// question it could not answer from there is the one this table does: which
// SKILL is thin, and in which weeks. That is the same table that used to sit in
// a soft band between the hero and the roster, where it pushed the first cell
// you can type in a full screen below the fold; it lives here, in the second
// region, so the grids start under the hero and the table is read alongside
// them.
//
// TWO SURFACES, STACKED, NOT NESTED. The claim sits on the inverse surface as
// every rail in this app does; the table is a plain card under it. A card inside
// the navy panel would have needed an ink for every cell on a ground the table
// was never specified against, and `.rail`'s own meter overrides show what that
// costs. Stacking keeps both surfaces on pairs the contrast tests already hold.
//
// THE MONTH COLUMNS BECAME ONE TREND, AND THE TREND IS NOT SELF-SUFFICIENT. The
// three monthly figures are what the band printed; the rail has room for a
// column, not three. `Sparkline` is aria-hidden on the condition that every
// point on the line is also printed in the same row (see its header). Here they
// are not, so each trend cell carries the figures as text for a screen reader.
// A sighted reader gets the shape and the quarter average beside it, and the
// roster's own month-average columns, to the left, print the three numbers for
// everyone.
//
// ZERO-BASED, BOTH SCALES. A trend that starts above zero draws a 0.5 dip in an
// 11.5 supply as most of the box. That is the arithmetic of the headline's
// claim and it is a lie about its size. Skill rows share one ceiling so they
// compare; the footer takes its own, because twelve people would flatten every
// row above it.
//
// THE UNSTAFFED ROW IS A TRUE ZERO AND THE ONLY TINT IN THE TABLE. Nobody holds
// the skill, so it is a 0 and not an em dash; its "weeks short" and its trend
// ARE the em dash, because there is no week for it to be short of and no line
// worth drawing along the floor. The figure inside the tinted cell stays the
// body ink at every step, which is tokens.css's own rule for the ramp.

import { Sparkline } from '@/components/ui';
import { formatFte } from '@/lib/format';
import type { CapacityModel } from './capacityModel';

export interface SkillRailProps {
  model: CapacityModel;
}

/** 'Jul 3, Aug 3.5, Sep 3' — the three points the line is drawn through, as words. */
function trendWords(months: ReadonlyArray<{ label: string; fte: number }>): string {
  return months.map((m) => `${m.label.slice(0, 3)} ${formatFte(m.fte)}`).join(', ');
}

export function SkillRail({ model }: SkillRailProps) {
  const { skills, totals, sparkTop } = model;

  // The footer's "weeks short" counts (skill, week) pairs, not distinct weeks —
  // the footnote says so.
  const weeksShortTotal = skills.reduce((s, row) => s + (row.weeksShort ?? 0), 0);
  const span =
    totals.length > 1
      ? `${totals[0].label.slice(0, 3)}–${totals[totals.length - 1].label.slice(0, 3)}`
      : 'Trend';

  return (
    <div className="layout__rail cap-rail">
      <section className="rail" aria-labelledby="cap-rail-h">
        <h2 className="rail__h" id="cap-rail-h">
          {model.railClaim}
        </h2>
        <p className="rail__p">{model.railNote}</p>
      </section>

      <div
        className="card cap-skills-card"
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scroll region must be focusable so a keyboard user can scroll it
        tabIndex={0}
        role="region"
        aria-label="Skill cover"
      >
        {/* `--none` TAKES THE RAMP OFF when NOTHING is staffed. The tint on an
            unstaffed row means "this one profile has nobody while the others
            do"; on an empty quarter every row is unstaffed, all nine painted,
            and the table went entirely pink — the ramp shouting about a quarter
            nobody has staffed yet rather than about a hole in one somebody has.
            Same rule the Cockpit's unstaffed panel states: a shortfall you have
            not measured is not a shortfall. */}
        <table
          className={`num cap-skills${model.empty ? ' cap-skills--none' : ''}`}
          aria-label={`${model.quarterKey} supply by skill`}
        >
          <caption className="cap-skills__cap">
            {model.quarterKey} staffed supply, by skill profile
          </caption>
          <thead>
            <tr>
              <th scope="col">Skill</th>
              <th scope="col">People</th>
              <th scope="col">Q avg</th>
              <th scope="col">Weeks short</th>
              <th scope="col" className="cap-skills__trend">
                {span}
              </th>
            </tr>
          </thead>
          <tbody>
            {skills.map((row) => (
              <tr key={row.skillId} className={row.unstaffed ? 'cap-skills__nil-row' : undefined}>
                <th scope="row">{row.skillName}</th>
                <td>{row.people}</td>
                <td>{formatFte(row.qAvg)}</td>
                <td>
                  {row.weeksShort == null ? (
                    <>
                      <span className="cap-skills__nil" aria-hidden="true">
                        —
                      </span>
                      <span className="cap-skills__sr">not applicable</span>
                    </>
                  ) : (
                    row.weeksShort
                  )}
                </td>
                <td className="cap-skills__trend">
                  {row.unstaffed ? (
                    <>
                      <span className="cap-skills__nil" aria-hidden="true">
                        —
                      </span>
                      <span className="cap-skills__sr">nobody holds this skill</span>
                    </>
                  ) : (
                    <>
                      <Sparkline
                        points={row.months.map((m) => m.fte)}
                        top={sparkTop.skills}
                        bottom={0}
                        tone="neutral"
                        tolerance={null}
                      />
                      <span className="cap-skills__sr">{trendWords(row.months)}</span>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total supply</th>
              <td>{model.headcount}</td>
              <td>{formatFte(model.qAvg)}</td>
              <td>{weeksShortTotal}</td>
              <td className="cap-skills__trend">
                {model.empty ? (
                  <>
                    <span className="cap-skills__nil" aria-hidden="true">
                      —
                    </span>
                    <span className="cap-skills__sr">nobody is staffed</span>
                  </>
                ) : (
                  <>
                    <Sparkline
                      points={totals.map((t) => t.fte)}
                      top={sparkTop.total}
                      bottom={0}
                      tone="neutral"
                      tolerance={null}
                    />
                    <span className="cap-skills__sr">{trendWords(totals)}</span>
                  </>
                )}
              </td>
            </tr>
          </tfoot>
        </table>
        <p className="cap-skills__foot">
          A skill is short in a week when the people who hold it do not add up to their own
          headcount, so Weeks short counts weeks and not people. Each trend is drawn from zero.
        </p>
      </div>
    </div>
  );
}

export default SkillRail;
