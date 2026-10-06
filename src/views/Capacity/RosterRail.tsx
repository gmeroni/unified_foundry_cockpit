// The rail: who is not a whole person this quarter, worst first, on the
// inverse surface.
//
// WHAT IT ADDS THAT THE GRIDS DO NOT. The grids are 144 cells ordered by area
// and skill, which is the right axis for "edit this person's August" and the
// wrong one for "where did the FTE go". The rail ranks PEOPLE by how much of a
// full quarter each is missing, and its detail states the identity: those
// FTE-months are the whole of the difference between the headcount and the
// supply. That sentence is the reason the rail is worth 400px.
//
// IT IS THE MOCKUP'S SECOND RAIL BLOCK, NOT ITS FIRST. The mockup's rail is a
// revision log; this app has no revision history to render, so printing one
// would be inventing data. The second block — "how far under a full roster",
// a meter per month against a domain of one whole person — is real here and is
// the note below.
//
// THE METERS TAKE NO HUE, AND THAT IS THE MOCKUP'S OWN DISCIPLINE KEPT. A
// person at 0.5 FTE is usually a contract, not a crisis; colouring the bar
// would assert a decision the figure does not justify. The shared `.meter`
// without a semantic modifier resolves to --c-text-faint, and cockpit.css's
// `.rail .meter` already gives it the right track on this ground.

import Link from 'next/link';
import { formatFte } from '@/lib/format';
import type { CapacityModel } from './capacityModel';

export interface RosterRailProps {
  model: CapacityModel;
}

/** 'Test Engineer · 0.5 in Jul 26, Aug 26 and Sep 26' */
function thinMonths(person: CapacityModel['partTime'][number]): string {
  const under = person.months.filter((m) => m.fte < 0.995);
  if (under.length === 0) return 'full time every month';
  const sameAll =
    under.length === person.months.length &&
    under.every((m) => Math.abs(m.fte - under[0].fte) < 0.005);
  if (sameAll) return `${formatFte(under[0].fte)} in all ${under.length} months`;
  return under.map((m) => `${formatFte(m.fte)} in ${m.label}`).join(', ');
}

export function RosterRail({ model }: RosterRailProps) {
  const worst = model.partTime[0]?.shortBy ?? 0;
  const ranked = model.partTime.slice(0, 5);
  // The month meters run against a domain of one whole person, which is what
  // makes "0.5 under" legible as half a head rather than as 4% of the roster.
  // A month more than a whole person down extends the domain instead of
  // clipping, because a clipped bar is a figure the picture contradicts.
  const monthDomain = Math.max(1, ...model.totals.map((t) => t.underFull));

  return (
    <div className="layout__rail">
      <section className="rail" aria-labelledby="cap-rail-h">
        <h2 className="rail__h" id="cap-rail-h">
          {model.railTitle}
        </h2>
        <p className="rail__p">{model.railDetail}</p>

        {ranked.length > 0 ? (
          <ol className="rank">
            {ranked.map((person, i) => (
              <li className="rank__r" key={person.id}>
                <span className="rank__i num" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span className="rank__n">{person.name}</span>
                <span className="rank__v num">{formatFte(person.shortBy)}</span>
                <span className="meter rank__b" aria-hidden="true">
                  <span
                    className="meter__seg"
                    style={{
                      width: `${Math.max(4, Math.round((worst > 0 ? person.shortBy / worst : 0) * 100))}%`,
                    }}
                  />
                </span>
                <span className="rank__m">
                  {person.skillName} · {person.area} · {thinMonths(person)}
                </span>
              </li>
            ))}
          </ol>
        ) : null}

        {model.partTime.length > ranked.length ? (
          <p className="rail__p cap-rail__more">
            {model.partTime.length - ranked.length} more{' '}
            {model.partTime.length - ranked.length === 1 ? 'person is' : 'people are'} under full
            time; the grids below hold all of them.
          </p>
        ) : null}

        {!model.empty ? (
          <div className="cap-rail__months">
            <p className="cap-rail__months-k">How far under a full roster</p>
            {model.totals.map((t) => (
              <span className="cap-rail__month" key={t.monthKey}>
                <span className="cap-rail__month-k num">{t.label.slice(0, 3)}</span>
                <span className="meter" aria-hidden="true">
                  <span
                    className="meter__seg"
                    style={{
                      width: `${Math.max(0, Math.min(100, Math.round((t.underFull / monthDomain) * 100)))}%`,
                    }}
                  />
                </span>
                <span className="cap-rail__month-v num">{formatFte(t.underFull)} FTE</span>
              </span>
            ))}
          </div>
        ) : null}

        {/* THE NOTE BELONGS TO THE METERS AND MUST NOT OUTLIVE THEM. On an
            unstaffed quarter the meter block above is suppressed and this
            still rendered "Each bar is 0 minus that month, on a scale of one
            whole person. No bar takes a colour" — a caption explaining bars
            that are not on the page. Found by switching the picker to Q4.26
            and looking at it, which is how the Cockpit found its own version
            of the same thing. */}
        {!model.empty ? (
          <p className="rail__note">
            Each bar is {model.headcount} minus that month, on a scale of{' '}
            {monthDomain === 1 ? 'one whole person' : `${formatFte(monthDomain)} people`}. No bar
            takes a colour: a person at less than a full week is usually a contract, not a decision.
          </p>
        ) : null}
        <Link className="ui-btn ui-btn--primary rail__cta" href="/">
          See what the quarter demands
        </Link>
      </section>
    </div>
  );
}

export default RosterRail;
