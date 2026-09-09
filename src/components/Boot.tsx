// The two things that can be on screen before the app is.
//
// NO STYLESHEET OF THEIR OWN, on purpose. The Next.js migration has to prove the
// stylesheet came through unchanged (`npm run css:parity`), and a harness that
// reports "two rules gained" cannot tell a regression from a deliberate
// addition. So these compose classes that already exist — `.card` and
// `.eyebrow` — and spell the handful of one-off layout values inline. Give them
// a sheet of their own once the parity check has served its purpose.

const CENTRED = {
  minHeight: '100dvh',
  display: 'grid',
  placeItems: 'center',
  padding: 'var(--sp-6)',
} as const;

const PANEL = { maxWidth: '38rem', textAlign: 'center' } as const;

/**
 * Shown while the server reads the store, and again while the app chunk loads.
 *
 * The boot it replaces rendered NOTHING for as long as /api/state took, up to a
 * four-second timeout — a white page with no explanation of what it was doing.
 * `aria-busy` and the live region mean a screen reader is told too.
 */
export function BootPending() {
  return (
    <div style={CENTRED} aria-busy="true">
      <p className="eyebrow" role="status" style={{ letterSpacing: '0.08em' }}>
        Loading the project store…
      </p>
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
    <div style={CENTRED}>
      <div className="card" role="alert" style={PANEL}>
        <p className="eyebrow" style={{ color: 'var(--c-deficit)' }}>
          Project store unreachable
        </p>
        <h1 style={{ fontSize: 'var(--fs-xl)', margin: 'var(--sp-3) 0 var(--sp-4)' }}>
          The cockpit did not open
        </h1>
        <p style={{ color: 'var(--c-text-muted)', margin: 0 }}>
          Your data is safe where it is — this browser simply could not reach it, so the app has not
          started rather than start on a copy of its own.
        </p>
        {remedy === undefined ? null : (
          <p style={{ marginTop: 'var(--sp-4)', marginBottom: 0 }}>{remedy}</p>
        )}
        <p
          className="num"
          style={{
            marginTop: 'var(--sp-4)',
            color: 'var(--c-text-faint)',
            fontSize: 'var(--fs-xs)',
          }}
        >
          Reference {reference} — quote it and the server log says why.
        </p>
        <p style={{ marginBottom: 0, marginTop: 'var(--sp-5)' }}>
          <a href="/">Try again</a>
        </p>
      </div>
    </div>
  );
}
