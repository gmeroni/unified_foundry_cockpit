// The quarter picker, placed in the page it scopes.
//
// IT LEFT THE TOP NAV BECAUSE IT WAS PRESENT ON TWO ROUTES OF SIX. A control
// that exists on Team and Project Estimates only gave the bar two different
// widths, and every link after it moved 132px when the user went anywhere else
// (measured at every width: docs/audits/2026-12-layout-alignment-audit.md). The
// nav is now identical on every route, and the quarter is a property of the two
// PAGES that read it.
//
// THE SLOT IS THE HERO'S TOP-RIGHT CORNER, on both pages, and it is the same
// corner on both. It sits level with the eyebrow ("Q3 2026 · Jul to Sep · ..."),
// which is the sentence that names the scope, so the control that changes the
// scope is read with it. It costs no height: `.qscope` is a zero-height anchor
// the picker is positioned out of, so the h1 sits where it sits on every page
// that has no picker. It is a SIBLING rendered before the hero, not a child of
// it, because `.hero` clips (overflow: hidden) and the popover would be cut off
// at the hero's edge. Below 700px the anchor stops overlaying and becomes a
// right-aligned row above the hero, where the eyebrow could otherwise collide.
//
// THE ANNOUNCEMENT MOVED WITH IT, and is still made from the change handler and
// not from an effect: the provider also resets the selection during render when
// the planning horizon shifts (state/quarter.tsx), and an effect would read out a
// quarter the user did not choose. `section` is the page's name, because "which
// view was just rewritten" is the whole content of the sentence. Selection is
// shared through the same context, so the other page opens on the same quarter.

import { useCallback } from 'react';
import { QuarterPicker } from './QuarterPicker';
import { announce } from './announce';
import { useSelectedQuarter } from '@/state/quarter';

/**
 * 'Q3.26' -> 'Q3 2026', for saying out loud. The key is a storage format that
 * happens to be legible; a screen reader voices it as "Q three point two six",
 * and a live region is read once, in passing, with no chance to re-inspect it.
 */
function spokenQuarter(key: string): string {
  const m = /^Q([1-4])\.(\d{2})$/.exec(key);
  return m ? `Q${m[1]} 20${m[2]}` : key;
}

/**
 * `bare`: the page has no hero to sit in (the Team page's no-skills state), so
 * the picker is an ordinary right-aligned row instead of an overlay. Without it
 * the user could not leave a quarter that has nothing in it.
 */
export function QuarterScope({ section, bare = false }: { section: string; bare?: boolean }) {
  const { selectedQuarter, setSelectedQuarter, availableQuarters } = useSelectedQuarter();

  // `useCallback` keeps the prop as stable as the bare setter it replaced.
  const handleChange = useCallback(
    (q: string) => {
      setSelectedQuarter(q);
      announce(`${spokenQuarter(q)} selected. ${section} updated.`);
    },
    [section, setSelectedQuarter],
  );

  return (
    <div className={bare ? 'qscope qscope--row' : 'qscope'}>
      <div className="qscope__slot">
        <QuarterPicker
          value={selectedQuarter}
          options={availableQuarters}
          onChange={handleChange}
        />
      </div>
    </div>
  );
}

export default QuarterScope;
