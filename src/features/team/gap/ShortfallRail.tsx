// The rail: the five worst single-month cells, worst first, on the inverse
// surface.
//
// WHY A RAIL AND NOT A THIRD BLOCK DOWN THE PAGE. `.layout` has been defined
// in styles/app.css since the container landed, with a note saying no view
// declared one yet and that "an un-exercised branch is the kind of thing that
// is broken when it is first needed". This is the first consumer. Reclaimed
// width becomes a second region; it never becomes a wider grid.
//
// WHAT IT ADDS THAT THE TABLE DOES NOT. The table is sorted by QUARTER gap,
// which is the right axis for "where is this quarter weak" and the wrong one
// for "what do I do on Monday" — a role that is fine in two months and −2.3 in
// the third averages to something unremarkable. The rail ranks SINGLE MONTHS,
// and it marks the repeats: the same skill short in two consecutive months is
// one shortage seen twice, which is the difference between five hires and two.
// That sentence is the reason the rail is worth 400px.
//
// THE RANKING BAR IS THE SHARED `.meter`, not a bespoke one, and on this
// ground it resolves to --c-deficit-on-brand. `.rail .meter` exists in
// cockpit.css for exactly that: the light theme's deficit INK measures 1.96:1
// on the navy, because an ink tuned to read on white is necessarily dark.

import Link from 'next/link';
import { Banner } from '@/components/ui';
import { formatFte, formatSignedFte } from '@/lib/format';
import type { CockpitModel } from './cockpitModel';
import { TOLERANCE } from './cockpitModel';
import { countWord } from '@/lib/words';

export interface ShortfallRailProps {
  model: CockpitModel;
}

/** The rail's own claim, which has to stay true when the ranking is short. */
function railClaim(model: CockpitModel): { title: string; detail: string } {
  const { ranking, shortCells, cellCount, slackCells } = model;
  if (ranking.length === 0) {
    return {
      title: 'No cell in this quarter needs a decision',
      detail: `Every skill is inside the ±${TOLERANCE} FTE band in every month. ${
        slackCells > 0
          ? `${countWord(slackCells).replace(/^\w/, (c) => c.toUpperCase())} ${slackCells === 1 ? 'cell has' : 'cells have'} spare capacity, which is the only thing moving.`
          : 'Supply and demand track each other all quarter.'
      }`,
    };
  }
  const repeats = ranking.filter((r) => r.repeat).length;
  const distinct = new Set(ranking.map((r) => r.skillId)).size;
  if (repeats > 0) {
    return {
      title: `${countWord(distinct).replace(/^\w/, (c) => c.toUpperCase())} ${distinct === 1 ? 'role carries' : 'roles carry'} the worst ${countWord(ranking.length)} cells`,
      detail: `Ranked by single-month gap, worst first. ${countWord(repeats).replace(/^\w/, (c) => c.toUpperCase())} of them ${repeats === 1 ? 'is' : 'are'} the same role short again the month after — so it is ${countWord(distinct)} ${distinct === 1 ? 'role' : 'roles'} to staff, not ${countWord(ranking.length)} separate gaps.`,
    };
  }
  return {
    title: `${countWord(shortCells).replace(/^\w/, (c) => c.toUpperCase())} of ${cellCount} cells break the band`,
    detail: `Ranked by single-month gap, worst first. No role is short twice in a row, so each of these is its own decision.`,
  };
}

export function ShortfallRail({ model }: ShortfallRailProps) {
  const { title, detail } = railClaim(model);
  // Demand with nobody at all behind it — a different failure from "short",
  // and one the ramp cannot show, because a skill with 0 supply and 0.3 demand
  // sits inside the tolerance band and draws nothing.
  const unstaffedSkills = model.rows.filter((r) => r.need > 0 && r.have <= 0);

  return (
    <div className="layout__rail">
      <section className="rail" aria-labelledby="rail-h">
        <h2 className="rail__h" id="rail-h">
          {title}
        </h2>
        <p className="rail__p">{detail}</p>

        {model.ranking.length > 0 ? (
          <ol className="rank">
            {model.ranking.map((cell, i) => (
              <li className="rank__r" key={`${cell.skillId}|${cell.monthKey}`}>
                <span className="rank__i num" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span className="rank__n">{cell.skillName}</span>
                <span className="rank__v num">{formatSignedFte(cell.gap)}</span>
                <span className="meter meter--deficit rank__b" aria-hidden="true">
                  <span
                    className="meter__seg"
                    style={{ width: `${Math.max(4, Math.round(cell.share * 100))}%` }}
                  />
                </span>
                <span className="rank__m">
                  {cell.label} · {formatFte(cell.supply)} of {formatFte(cell.demand)} needed are
                  staffed
                  {cell.repeat ? ' · short the month before too' : ''}
                </span>
              </li>
            ))}
          </ol>
        ) : null}

        {/* `.num` IS NOT ON THIS SENTENCE, unlike the mockup's. A whole clause
            in Plex Mono reads as a code listing; the figures in it are small
            enough that the proportional cut loses nothing, and IBM Plex ships
            uniform-width lining figures anyway (DESIGN.md's measured
            correction), so the alignment argument for mono does not apply to a
            number sitting inside prose. */}
        <p className="rail__note">
          {model.outsideBand} of {model.cellCount} cells break the ±{TOLERANCE} tolerance.
          {model.slackCells > 0
            ? ` ${model.slackCells} of them ${model.slackCells === 1 ? 'is' : 'are'} slack, not shortfall.`
            : ''}
        </p>
        <Link className="ui-btn ui-btn--primary rail__cta" href="/?view=roster">
          Open the roster
        </Link>
      </section>

      {unstaffedSkills.length > 0 ? (
        <Banner
          className="rail__banner"
          type="caution"
          title={`${countWord(unstaffedSkills.length).replace(/^\w/, (c) => c.toUpperCase())} ${unstaffedSkills.length === 1 ? 'skill has' : 'skills have'} demand and nobody staffed`}
          detail={
            <>
              {unstaffedSkills.map((r) => r.skillName).join(', ')} —{' '}
              {unstaffedSkills.length === 1 ? 'it asks' : 'they ask'} for work this quarter and no
              one on the roster carries the profile. Some of it sits inside the ±{TOLERANCE} band,
              so the heatmap draws nothing.
            </>
          }
          action={
            <Link className="ui-btn ui-btn--secondary ui-btn--sm" href="/?view=roster">
              Add people
            </Link>
          }
        />
      ) : null}
    </div>
  );
}

export default ShortfallRail;
