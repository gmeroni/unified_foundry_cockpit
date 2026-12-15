// The two things that can be on screen before the app is.
//
// THE SHEET THIS FILE'S HEADER PROMISED EXISTS NOW: app/states.css. It said
// "no stylesheet of their own, on purpose — the Next.js migration has to prove
// the stylesheet came through unchanged (`npm run css:parity`), and a harness
// that reports 'two rules gained' cannot tell a regression from a deliberate
// addition … give them a sheet of their own once the parity check has served
// its purpose." It has: app/globals.css now writes the cascade order out in
// full, which is the property parity was there to protect, and four other
// files were carrying byte-identical copies of the two objects below.
//
// The panel is also no longer centred text. app/states.css carries that
// argument.

/**
 * Shown while the server reads the store, and again while the app chunk loads.
 *
 * The boot it replaces rendered NOTHING for as long as /api/state took, up to a
 * four-second timeout — a white page with no explanation of what it was doing.
 * `aria-busy` (on the skeleton only) and the live region mean a screen reader is told too.
 *
 * THE SKELETON IS AN INVENTION, and it is labelled as one on app/states/page.tsx
 * rather than only here. There is no loading skeleton in the Stripe Apps
 * inventory — it ships a Spinner and stops — so block 07 of
 * design/mockups/07-states-stripi.html is a proposal and so is this.
 *
 * IT DRAWS NO CHROME. The mockup's skeleton paints the nav and the card edges
 * in full colour because on that screen they are not waiting on anything. Here
 * they are: this renders BEFORE AppShell exists (app/providers.tsx loads the
 * whole tree with `ssr: false`), so a fake nav would be a nav that is replaced
 * by a real one a moment later — a jump, which is the single thing a skeleton
 * is for avoiding. What it draws is the shape of the figure strip that lands,
 * at the final column count, and nothing else.
 *
 * NOTHING PULSES. A skeleton that animates is a spinner with extra steps, and
 * `prefers-reduced-motion` would have to turn it off anyway — so the reduced
 * design and the design are the same drawing, which is the cheapest possible
 * way to satisfy "reduced motion is a second design, not a fallback".
 *
 * IT IS `aria-hidden`. The live region below says "Loading the project store…"
 * in words; the shape of a figure strip is nothing to a screen reader but four
 * more empty boxes to walk past.
 */
export function BootPending() {
  return (
    <div className="state-page">
      <div className="state-skel">
        {/* OUTSIDE the aria-busy subtree: assistive tech holds back changes
            inside a busy region, so a status in there may never be spoken. */}
        <p className="eyebrow" role="status">
          Loading the project store…
        </p>
        <div aria-busy="true" aria-hidden="true">
          <div className="state-skel__bar state-skel__bar--h" style={{ width: '62%' }} />
          <div className="state-skel__bar" style={{ width: '44%' }} />
          <div className="state-skel__figs">
            {/* THE FINAL COLUMN COUNT, which is the only thing that makes this
                different from decoration: four figures land, four boxes are
                drawn, and nothing reflows under a pointer already moving. */}
            {[66, 56, 80, 62].map((width) => (
              <div className="state-skel__fig" key={width}>
                <div className="state-skel__bar" style={{ width: `${width}%` }} />
                <div className="state-skel__bar state-skel__bar--v" style={{ width: '46%' }} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Shown INSTEAD of the app when the store cannot be read.
 *
 * Deliberately terminal. There is no "continue offline" here and there must not
 * be one: the previous behaviour — fall back to this browser's localStorage and
 * say nothing — let two people edit divergent copies of real client data with
 * neither of them told. Reloading is the only action, because reconnecting is
 * the only fix.
 *
 * A REFERENCE, not the driver's message. The message names what could not be
 * reached — a Neon endpoint, a role, a path — and this markup is what gets
 * screenshotted and pasted. server/state.ts logs the real cause against the same
 * reference, so the person who can fix it has more than the person reporting it.
 *
 * `remedy` IS THE ONE THING THAT MAY BE SAID OUT LOUD, and it is not an
 * exception to the paragraph above so much as a different category. It is set
 * only for a failure this repo authored a sentence for — today just one, the
 * refusal to auto-seed a configured database — and that sentence is a constant
 * that interpolates nothing, so it cannot carry a host, a role or a path. What
 * it can carry is the command that fixes the problem, which a reference number
 * cannot. `server/state.ts`'s catch is where the two are told apart; the prop is
 * optional because most boot failures have no such sentence and must not invent
 * one.
 */
export function BootFailed({ reference, remedy }: { reference: string; remedy?: string }) {
  return (
    <div className="state-page">
      <div className="card state-panel state-panel--critical" role="alert">
        <p className="eyebrow state-panel__kind">Project store unreachable</p>
        <h1 className="state-panel__h">The cockpit did not open</h1>
        <p className="state-panel__p">
          Your data is safe where it is — this browser simply could not reach it, so the app has not
          started rather than start on a copy of its own.
        </p>
        {remedy === undefined ? null : <p className="state-panel__remedy">{remedy}</p>}
        <p className="num state-panel__ref">
          Reference {reference} — quote it and the server log says why.
        </p>
        <div className="state-panel__cta">
          {/* A plain anchor and a full document request, which is the whole
              point: reconnecting is the only fix, so the control has to be the
              thing that re-asks the server rather than something that
              re-renders a tree that never started. */}
          <a className="ui-btn ui-btn--sm ui-btn--primary" href="/">
            Try again
          </a>
        </div>
      </div>
    </div>
  );
}
