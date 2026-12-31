'use client';

// Team — who is on the roster and what the roster covers, on one page with a
// switch instead of two long scrolls.
//
// WHY ONE PAGE. The Cockpit (what is the quarter short of?) and Team Capacity
// (who is staffed, week by week?) were two screens answering one question from
// opposite ends, and each was a scroll: the gap view was a hero, a band, then the
// heatmap; the roster was a hero, a toolbar and one grid per area. Reading the
// gap and then changing the roster meant a navigation in each direction and a
// second hero that restated the first. They are one subject, so they are one
// page, and the choice between them is a switch under a single hero.
//
// THE VIEW IS IN THE URL (`?view=roster`), not in component state alone. A
// roster you were editing is a thing you send somebody a link to, and the
// browser's back button has to leave it. `/capacity` redirects here, and the
// Cockpit's own links ("Open the roster", "Add people") are `/?view=roster`.
// ANY OTHER VALUE IS THE GAP VIEW (teamView.ts), because the value comes from an
// address bar.
//
// THE URL IS WRITTEN WITH `router.replace` AND `scroll: false`, and the
// component keeps a local copy of the view it renders. Replace, not push: a
// switch is a view of one page, and a history entry per click would make "back"
// walk through toggles instead of leaving the page. No scroll, because the
// switch sits under the hero and a jump to the top would throw away the place
// the reader was working. The local copy exists because the replace is a
// navigation, which for a guarded dynamic segment can wait on the server — a
// tab that does not move until the network answers does not feel like a switch.
// The copy follows the URL whenever the URL changes (back, a link, a redirect),
// so it can lead the address bar but never disagree with it for long.
//
// THE PAGE IS A FRAGMENT: hero, head, then the view's own blocks, all direct
// children of <main>. AppShell.css widens the container past 1800 for a page
// that declares a second region with a DIRECT-CHILD selector
// (`.shell__content > :not(.layout)`), so one wrapper
// around the pieces would cap the rail grid at 1800 on a 3440 screen and quietly
// cancel the ultrawide behaviour. Both views declare `.layout`, so the cap
// holds from either.
//
// BOTH MODELS ARE BUILT HERE, EVERY RENDER OF EITHER VIEW. The hero reads the
// two of them (team FTE from the roster, net gap and worst cell from the gap),
// so the unused view's model is not wasted work, and building them in one place
// is what stops the hero and the body disagreeing. Each is memoised on its own
// inputs; switching views recomputes nothing.
//
// THE QUARTER SWITCH WRAPS THE HERO (QuarterScope.tsx): it hands the hero its
// scope line (the first thing in the eyebrow row, same x as the h1) and renders the
// dock, a zero-height sticky twin, as a direct child of <main> ahead of it. With
// no skills there is no hero, so the switch is a plain left-aligned row.
//
// A WORKING SURFACE OPENS ON ITS INSTRUMENT (DESIGN.md): the head carrying the
// switch is one row, directly under the compact hero, and the instrument
// follows it. The month table that used to sit between them is a card in the
// gap view's rail.
//
// THE ORPHAN WARNING BELONGS TO THE PAGE, NOT TO ONE VIEW. It lived in the
// roster body, so the landing view -- the gap heatmap -- said nothing while the
// cells it filters out of supply sat in the file. On the 2026-09-11 incident
// shape (cells in Q3.26, membership only in Q4.26) that was worse than silence:
// the gap view opened on "Nobody is staffed in Q3.26" beside 320 cells that
// staffed it. It sits under the head in both views, where the roster always
// had it, so switching views does not move it. Its action opens the roster
// view as well as the quarter, because the repair is a roster row.

import { useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { QuarterScope } from '@/components/QuarterScope';
import { SectionHead, SegSwitch } from '@/components/ui';
import { CapacityRosterBody } from '@/features/team/roster';
import { useCapacityModel } from '@/features/team/roster/useCapacityModel';
import { OrphanBanner } from '@/features/team/roster/OrphanBanner';
import { useSelectedQuarter } from '@/state/quarter';
import { CockpitGapBody } from '@/features/team/gap';
import { useCockpitModel } from '@/features/team/gap/useCockpitModel';
import { TOLERANCE } from '@/features/team/gap/cockpitModel';
import { PrintButton } from '@/components/PrintButton';
import { ViewActions } from '@/components/ViewActions';
import { TeamHero } from './TeamHero';
import { TEAM_VIEWS, parseTeamView, type TeamView } from './teamView';

// THE PAGE'S OWN PATH, READ RATHER THAN WRITTEN DOWN. `replace` writes the
// query onto it and nothing else. It was the literal '/', which was true until
// the scenario editor mounted this page at /scenarios/<id>/edit/team: a
// hard-coded '/' would switch the view by leaving the scenario.

export function Team() {
  const router = useRouter();
  const teamPath = usePathname();
  const params = useSearchParams();
  const urlView = parseTeamView(params.get('view'));

  // Adjusted during render rather than in an effect: an effect would paint one
  // frame of the old view after every back-button press.
  const [view, setViewState] = useState<TeamView>(urlView);
  const [seenUrlView, setSeenUrlView] = useState<TeamView>(urlView);
  if (urlView !== seenUrlView) {
    setSeenUrlView(urlView);
    setViewState(urlView);
  }

  const setView = (next: TeamView) => {
    setViewState(next);
    router.replace(next === 'gap' ? teamPath : `${teamPath}?view=${next}`, { scroll: false });
  };

  const { model: cockpit, lastStaffedQuarter } = useCockpitModel();
  const capacity = useCapacityModel();
  const { setSelectedQuarter } = useSelectedQuarter();

  // A quarter with no skill profiles has nothing to switch between: the gap
  // view says so, and a hero over it would assert a quarter claim about nothing.
  // The roster view is still usable (the Add form), so only the gap is bare.
  if (view === 'gap' && cockpit.skillCount === 0) {
    return (
      <>
        <QuarterScope section="Team" />
        <CockpitGapBody model={cockpit} lastStaffedQuarter={lastStaffedQuarter} />
      </>
    );
  }

  return (
    <>
      <QuarterScope section="Team">
        {(scope, scopeKey) => (
          <TeamHero
            cockpit={cockpit}
            capacity={capacity}
            view={view}
            onViewChange={setView}
            scope={scope}
            scopeKey={scopeKey}
          />
        )}
      </QuarterScope>

      <div className="team-head page-inset">
        {view === 'gap' ? (
          <SectionHead
            title="Every skill, every month"
            note={
              cockpit.unstaffed ? (
                <>{cockpit.quarterKey} has no roster, so there is no gap to read yet.</>
              ) : (
                <>
                  {cockpit.outsideBand} of {cockpit.cellCount} cells fall outside the ±{TOLERANCE}{' '}
                  FTE tolerance. Rows are ordered worst quarter gap first.
                </>
              )
            }
          />
        ) : (
          <SectionHead
            title={`Who is staffed in ${capacity.quarterKey}`}
            note={
              capacity.empty
                ? undefined
                : 'Every week is a cell you can type in. Month and quarter averages are computed from them.'
            }
          />
        )}
        <SegSwitch
          label="Team view"
          options={TEAM_VIEWS}
          value={view}
          onChange={(v) => setView(parseTeamView(v))}
        />
        {view === 'gap' && (
          <ViewActions printScale={60}>
            <PrintButton view="Capacity gap" quarter={cockpit.quarterKey} />
          </ViewActions>
        )}
      </div>

      {capacity.orphans ? (
        <div className="cap-orphan-slot page-inset">
          <OrphanBanner
            report={capacity.orphans}
            onGoToQuarter={(q) => {
              // "Open the Q3.26 roster" means the roster: the repair is adding
              // membership rows, and only that view can.
              setSelectedQuarter(q);
              setView('roster');
            }}
          />
        </div>
      ) : null}

      {view === 'gap' ? (
        <CockpitGapBody model={cockpit} lastStaffedQuarter={lastStaffedQuarter} />
      ) : (
        <CapacityRosterBody model={capacity} />
      )}
    </>
  );
}

export default Team;
