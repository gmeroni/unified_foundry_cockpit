// The rail: a table of contents that tracks where you are, and the one
// statement on this screen that is about consequence rather than configuration.
//
// THE RAIL IS THIS SCREEN'S ENTIRE ULTRAWIDE ARGUMENT, and it is a weak one on
// purpose. Measured in the mockup, Data gets no width dividend and no height
// dividend worth the name: the form column is pinned at the prose measure at
// every width, and the two fieldsets and the business-day quarters go side by
// side at 900, so by 1920 there is nothing left to unstack. What a wide screen
// buys is a rail that stays with you down a form several screens tall. A
// settings page is the one screen in the product that should not have to
// justify an ultrawide, and this one does not try.
//
// A FULL-PAGE SCREENSHOT PAINTS A STICKY ELEMENT ONCE, AT ITS START POSITION,
// so an inert rail and a working one are the same picture — DESIGN.md's
// finding, and the reason `align-self: stretch` on the <aside> is in the sheet
// with a comment rather than being tidied away as a no-op.
//
// SCROLL-SPY IS AN IntersectionObserver AND NOT A SCROLL LISTENER.
// `window.addEventListener('scroll')` is banned in this repo; an observer
// costs nothing per frame and is what the platform provides for exactly this.
// It is also the only motion on this screen: the current entry changes colour,
// which encodes a change in position, which is the discipline DESIGN.md asks
// of every animation. There is no transition on it — a 150ms fade on a marker
// that moves while you scroll reads as lag.

import { useEffect, useState } from 'react';
import { PANELS, type PanelId } from './dataModel';
import type { DataModel } from './dataModel';

/** The panel whose heading is highest in the viewport, or the last one passed. */
function useActivePanel(): PanelId | null {
  const [active, setActive] = useState<PanelId | null>(null);

  useEffect(() => {
    const nodes = PANELS.map((p) => document.getElementById(p.id)).filter(
      (n): n is HTMLElement => n !== null,
    );
    if (nodes.length === 0) return;

    const seen = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target.id, e.intersectionRatio);
        // The topmost panel with any of itself on screen. Ratio alone picks
        // the biggest, which on this page is whichever panel is tallest
        // rather than whichever one you are reading.
        let current: PanelId | null = null;
        for (const p of PANELS) {
          if ((seen.get(p.id) ?? 0) > 0) {
            current = p.id;
            break;
          }
        }
        setActive(current);
      },
      // A top margin the height of the floating nav, so a panel that has
      // scrolled under the bar is not still "the one you are reading".
      { rootMargin: '-96px 0px -55% 0px', threshold: [0, 0.01, 0.25] },
    );
    for (const n of nodes) observer.observe(n);
    return () => observer.disconnect();
  }, []);

  return active;
}

export function DataRail({ model }: { model: DataModel }) {
  const active = useActivePanel();

  return (
    <div className="drail">
      <nav className="dtoc" aria-label="On this page">
        <p className="dtoc__t">On this page</p>
        {PANELS.map((p) => (
          <a
            key={p.id}
            href={`#${p.id}`}
            className="dtoc__a"
            aria-current={active === p.id ? 'true' : undefined}
          >
            <b className="num">{p.n}</b>
            {p.title}
          </a>
        ))}
      </nav>

      <div className="dcost">
        <h2 className="dcost__h">What a save here costs</h2>
        <p className="dcost__p">{model.railNote}</p>
        <dl className="dpl">
          <Row k="Projects priced from this card" v={model.projectCount} />
          <Row k="People on the roster" v={model.peopleTotal} />
          <Row k="Months with an override" v={`${model.overriddenCount} of ${model.monthCount}`} />
          <Row k="Profiles that cannot be removed" v={model.lockedSkillCount} />
          <Row k="Rates the card can charge" v={model.rateCount} />
          {model.nameConformance ? (
            <Row
              k="Live projects on a standard name"
              v={`${model.nameConformance.standard} of ${model.nameConformance.live}`}
            />
          ) : null}
          {model.issues.length > 0 ? (
            <Row k="Rates priced the wrong way round" v={model.issues.length} neg />
          ) : null}
        </dl>
      </div>
    </div>
  );
}

function Row({ k, v, neg }: { k: string; v: string | number; neg?: boolean }) {
  return (
    <div className="dpl__r">
      <dt className="dpl__k">{k}</dt>
      {/* NOT COLOURED BY DEFAULT, and the restraint is the mockup's own
          finding one panel over: a column of semantic ink down a settings
          rail makes the one figure that is actually a decision indistinct
          from four that are merely counts. */}
      <dd className={`dpl__v num${neg ? ' dpl__v--neg' : ''}`}>{v}</dd>
    </div>
  );
}

export default DataRail;
