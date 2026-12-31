'use client';

// The rail: what sits past the rule, on the inverse surface.
//
// RECLAIMED WIDTH BECOMES A SECOND REGION, AND NOT BESIDE THE FIELD. DESIGN.md
// and the mockup agree on this and the mockup argues it hardest: a rail beside
// the gantt puts a second reading surface at the same vertical position as the
// axis, and the eye has to leave the axis to use it. So the field takes the
// whole measure and the rail sits in the band BELOW it, inside `.layout`,
// where its content is a conclusion rather than a competing instrument.
//
// NO EURO HERE EITHER. See roadmapRead.ts's header: the unit this screen can
// measure is the project-quarter. The rail's last line is a link to the ledger
// that holds the money, which is the honest hand-off.
//
// THE METER IS FULL BECAUSE NOTHING IS COVERED, NOT BECAUSE EVERYTHING IS, and
// that sentence is computed rather than written — `askCap` branches on whether
// anything past the rule is signed, because the bar reads exactly backwards if
// it ever is.

import Link from 'next/link';
import type { RoadmapRead } from './roadmapRead';

export interface CoverRailProps {
  read: RoadmapRead;
}

export function CoverRail({ read }: CoverRailProps) {
  const uncovered = Math.max(0, Math.min(100, 100 - Math.round(read.askCoveredPct)));

  return (
    <div className="layout__rail">
      <section className="rail" aria-labelledby="rm-rail-h">
        <h2 className="rail__h" id="rm-rail-h">
          {read.railClaim}
        </h2>
        <p className="rail__p">{read.railNote}</p>

        <table className="rm-ask num" aria-labelledby="rm-rail-h">
          <thead>
            <tr>
              <th scope="col">{read.askScope}</th>
              <th scope="col">Project-quarters</th>
            </tr>
          </thead>
          <tbody>
            {read.askLines.map((line) => (
              <tr key={line.label}>
                <th scope="row">{line.label}</th>
                <td>{line.value}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">{read.askFoot.label}</th>
              <td>{read.askFoot.value}</td>
            </tr>
          </tfoot>
        </table>

        {read.askUnsigned > 0 && (
          <span className="meter meter--deficit rm-ask__m" aria-hidden="true">
            <span className="meter__seg" style={{ width: `${uncovered}%` }} />
          </span>
        )}
        <p className="rail__note">{read.askCap}</p>
        <Link className="ui-btn ui-btn--primary rail__cta" href="/contract">
          Open the contract ledger
        </Link>
      </section>
    </div>
  );
}

export default CoverRail;
