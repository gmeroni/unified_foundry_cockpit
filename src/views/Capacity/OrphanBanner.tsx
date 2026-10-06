// The orphan-allocation warning. THE THING THIS VIEW HAS OWED SINCE THE DAY
// `orphanAllocations()` WAS WRITTEN.
//
// src/engine/capacity.ts has that function, tested, and until now nothing in
// the product called it. Its own docblock records the cost: supply is
// roster-scoped, so an allocation whose (resource, quarter) holds no
// membership row is counted nowhere and shown nowhere. The page is
// self-consistent and quietly wrong. The visible half of the same failure —
// "Headcount 0" over 11.75 FTE — was read as data loss twice, across two
// sessions, by somebody who had lost nothing.
//
// IT SITS DIRECTLY UNDER THE HERO, ABOVE EVERYTHING THE READER CAME FOR. A
// corruption notice below the instrument is a corruption notice nobody reads.
//
// AND IT NAMES THE QUARTER ON SCREEN. The mockup's banner can say "Q3.26 below
// is unaffected and correct" because its orphans all fall in Q4.26 — a
// warning a reader can reconcile against the grid underneath is one they act
// on rather than distrust. That sentence is COMPUTED (capacityModel.ts's
// `orphanReport`), not templated: when an orphan does fall in the quarter on
// screen the reassurance would be a lie, and the one thing this banner cannot
// afford is to be the reason somebody stops believing the page.
//
// THERE IS NO "ALL CLEAR" BANNER. ui/Banner.tsx: a banner is a condition that
// is still true, so "there is no corruption" cannot be one. The clean result
// is reported in the standing note under the grids instead
// (capacityModel.ts's `pageNote`), because a check nobody can see running is
// indistinguishable from a check nobody wired up — which is what this one has
// been for its whole life.

import { Banner, Button } from '@/components/ui';
import { formatFte } from '@/lib/format';
import type { OrphanReport } from './capacityModel';

export interface OrphanBannerProps {
  report: OrphanReport;
  /** Switch the quarter picker, so the offer to go and look is a real one. */
  onGoToQuarter: (quarterKey: string) => void;
}

export function OrphanBanner({ report, onGoToQuarter }: OrphanBannerProps) {
  const { jumpTo } = report;

  return (
    <Banner
      className="cap-orphan"
      type="critical"
      title={report.title}
      detail={
        <>
          {report.detail} {report.reassurance}
          {/* THE CELLS THEMSELVES, NOT ONLY A COUNT. Four sentences of prose
              are what a reader believes; a list of (person, week, FTE) is what
              they can go and check, and this warning exists because the last
              two readers could not check anything. */}
          <span className="cap-orphan__cells">
            {report.cells.slice(0, 12).map((c) => (
              <span className="cap-orphan__cell" key={`${c.resourceId}|${c.monthKey}|${c.where}`}>
                <span className="cap-orphan__who">{c.name}</span>
                <span className="cap-orphan__where num">
                  {c.quarterKey} · {c.where}
                </span>
                <span className="cap-orphan__fte num">{formatFte(c.fte)} FTE</span>
              </span>
            ))}
            {report.cells.length > 12 ? (
              <span className="cap-orphan__cell cap-orphan__cell--more">
                and {report.cells.length - 12} more
              </span>
            ) : null}
          </span>
        </>
      }
      action={
        jumpTo ? (
          <Button variant="secondary" size="sm" onClick={() => onGoToQuarter(jumpTo)}>
            Open the {jumpTo} roster
          </Button>
        ) : null
      }
    />
  );
}

export default OrphanBanner;
