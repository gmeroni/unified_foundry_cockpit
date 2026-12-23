'use client';

// The quarter scope of a page: the switch in the hero, its twin in a dock, and
// the one handler behind both. Used by the two pages a quarter scopes (Team,
// Quotations).
//
// WHERE THE CONTROL LIVES, AND WHY. It was a 32px pill in the hero's far
// top-right corner. At 3440 that corner is ~2000px from the headline, which is
// the failure DESIGN.md already bans for the view switch ("never pushed to the
// far edge where a 3440 reader loses it"), and once the hero scrolled away
// nothing on a long list of cards said which quarter it was. So the control sits
// at the START of the hero's eyebrow row (PageHero's `scope` slot): the control
// that changes the scope is read with the sentence that names it ("Jul to Sep ·
// 8 projects · 3 work orders"), at the same x as the wordmark and the h1. When
// the hero scrolls out of view, a compact twin is pinned under the nav (the
// dock), so the scope is never more than a glance away.
//
// USE IT AS A WRAPPER:
//
//   <QuarterScope section="Quotations">
//     {(scope, scopeKey) => <PageHero scope={scope} scopeKey={scopeKey} … />}
//   </QuarterScope>
//
// With no children it is the BARE variant, a single left-aligned row, for a page
// state that has no hero (Team's no-skills state): without it the user could not
// leave a quarter that has nothing in it. No dock there; there is nothing to scroll.
//
// THE DOCK IS A PAGE-LEVEL ELEMENT, NOT PART OF THE NAV (DESIGN.md: nothing in the
// nav may depend on the route). It is a ZERO-HEIGHT `position: sticky` wrapper, so
// it reserves no space and the page does not shift when it appears. A sticky
// element needs somewhere to travel (DESIGN.md "A sticky rail needs somewhere to
// travel": an `align-items: start` grid ancestor collapses it to its own height).
// This one is a direct child of <main> (`.shell__content`), a plain block that is
// as tall as the page and carries no overflow or grid, so its containing block is
// the whole page and it rides along for the full scroll. It is NOT inside
// `.layout`/`.dm-layout`, which are start-aligned grids. Whether it is showing is
// decided by an IntersectionObserver on the HERO'S switch (no scroll listeners,
// which DESIGN.md bans): when that control has gone up under the nav band, the
// twin takes over. While hidden it is `inert` and `aria-hidden` (out of the tab
// order and the accessibility tree) but stays mounted so its exit can play.
//
// THE FIGURES MORPH, BUT NEVER ON FIRST LOAD. DESIGN.md Motion: the quarter
// switch changes figures rather than swapping them. `scopeKey` is undefined until
// the user picks a quarter, and PageHero only keys and animates (`.ui-enter`,
// which plays on mount) once it has a value; the first change then remounts the
// figures and headline, and each later change remounts them again because the key
// differs. State lives in this component, so arriving on a page (a fresh mount)
// is never animated, and neither is the provider's own reset of an invalid
// selection, which does not go through the handler.
//
// THE ANNOUNCEMENT IS MADE FROM THE CHANGE HANDLER and not from an effect: the
// provider also resets the selection during render when the planning horizon
// shifts (state/quarter.tsx), and an effect would read out a quarter the user did
// not choose. It covers every way of changing quarter (‹, ›, the grid, the dock),
// because they all report through the same `onChange`. `section` is the page's
// name, because "which view was just rewritten" is the whole content of the
// sentence. Selection is shared through the same context, so the other page opens
// on the same quarter.

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ScopeSwitch } from './ScopeSwitch';
import { quarterLabel } from './quarterLabel';
import { announce } from '../lib/announce';
import { useSelectedQuarter } from '@/state/quarter';

export interface QuarterScopeProps {
  section: string;
  /** Hero mode: receives the hero's switch and the morph key. Omit for the bare row. */
  children?: (scope: ReactNode, scopeKey: string | undefined) => ReactNode;
}

export function QuarterScope({ section, children }: QuarterScopeProps) {
  const { selectedQuarter, setSelectedQuarter, availableQuarters } = useSelectedQuarter();
  const [morphKey, setMorphKey] = useState<string | undefined>(undefined);
  const [heroSwitch, setHeroSwitch] = useState<HTMLDivElement | null>(null);
  const [docked, setDocked] = useState(false);
  const dockRef = useRef<HTMLDivElement>(null);

  // `useCallback` keeps the prop as stable as the bare setter it replaced.
  const handleChange = useCallback(
    (q: string) => {
      setSelectedQuarter(q);
      setMorphKey(q);
      announce(`${quarterLabel(q)} selected. ${section} updated.`);
    },
    [section, setSelectedQuarter],
  );

  // Dock on when the hero's switch has gone ABOVE the dock's own resting line
  // (read from the dock's computed `top`, so the two never disagree), off when it
  // is back. `boundingClientRect.top < line` is what separates "scrolled past"
  // from "not yet reached", which both report not-intersecting.
  useEffect(() => {
    if (!heroSwitch || typeof IntersectionObserver === 'undefined') return;
    const line = parseFloat(getComputedStyle(dockRef.current ?? heroSwitch).top) || 0;
    const io = new IntersectionObserver(
      ([entry]) => setDocked(!entry.isIntersecting && entry.boundingClientRect.top < line),
      { rootMargin: `-${line}px 0px 0px 0px` },
    );
    io.observe(heroSwitch);
    return () => io.disconnect();
  }, [heroSwitch]);

  if (!children) {
    return (
      <div className="scope-row">
        <ScopeSwitch value={selectedQuarter} options={availableQuarters} onChange={handleChange} />
      </div>
    );
  }

  return (
    <>
      <div
        ref={dockRef}
        className={'scope-dock' + (docked ? ' is-docked' : '')}
        aria-hidden={docked ? undefined : true}
        inert={docked ? undefined : true}
      >
        <div className="scope-dock__pill">
          {/* Keyed on docked: undocking remounts it, so a grid left open in the
              dock closes instead of turning inert under the person's focus. */}
          <ScopeSwitch
            key={docked ? 'docked' : 'away'}
            size="sm"
            value={selectedQuarter}
            options={availableQuarters}
            onChange={handleChange}
          />
        </div>
      </div>
      {children(
        <ScopeSwitch
          ref={setHeroSwitch}
          value={selectedQuarter}
          options={availableQuarters}
          onChange={handleChange}
        />,
        morphKey,
      )}
    </>
  );
}

export default QuarterScope;
