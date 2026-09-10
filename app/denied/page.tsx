// The exit for a session this app refuses outright.
//
// WITHOUT THIS PAGE THE GATE LOOPS, and the loop is the whole reason the file
// exists rather than a nicety on top of one. server/auth/auth0.ts's
// DENIED_PATH has it in full: refuse a signed-in-but-not-by-passkey browser
// back to `/auth/login`, and the SDK redirects to Auth0, which still holds its
// own session, which returns a fresh code, which mints the same refused
// session, forever. A terminal page is the only exit that does not depend on
// the visitor working out for themselves that they should stop.
//
// IT READS NOTHING. NOT THE SESSION, NOT THE STORE, NOT A HEADER.
//
// That is a requirement and not an economy. This path is in `PUBLIC_PATHS`
// (server/auth/gate.ts), because the browser arriving here holds a session the
// gate refuses -- a page that needed one could not be shown to the only people
// who ever see it. So "public" is the operating condition, and every line below
// is written for a reader who may be a stranger with no session at all: no
// props, no `headers()`, no `cookies()`, no access check whose refusal could
// leak the difference between "you signed in wrongly" and "you did not sign in".
//
// WHAT IT DOES NOT SAY, and each omission is deliberate:
//
//   * WHICH method was used. `describePasskeyRefusal` writes that sentence for
//     the server log, against a reference, where an operator can read it. On
//     the page it would confirm to whoever is holding the browser which factor
//     the account actually has.
//   * The `sub`. `/no-access` shows a visitor their own identifier because an
//     admin needs it to approve them; nobody is going to approve this session,
//     so the identifier has no job here and would only be one more thing on a
//     screen a stranger might be looking at.
//   * Whether a password connection exists on the tenant at all. "Passwords are
//     not accepted here" and "there is no password login" are the same sentence
//     to the reader and two different facts about the tenant.
//
// `force-dynamic` even though there is nothing dynamic to read: app/layout.tsx
// puts a per-request CSP nonce in the document, so a prerendered copy of this
// page would carry one request's nonce to every other browser and every script
// on it would be blocked. The root layout's own header carries that argument;
// this is the segment declaring it means the page too.

export const dynamic = 'force-dynamic';

// Spelled out again rather than shared, on the terms src/components/Boot.tsx
// set: nothing new goes into the stylesheet until `npm run css:parity` has
// finished proving the Vite cascade survived the Next migration.
const CENTRED = {
  minHeight: '100dvh',
  display: 'grid',
  placeItems: 'center',
  padding: 'var(--sp-6)',
} as const;

const PANEL = { maxWidth: '38rem', textAlign: 'center' } as const;

export default function DeniedPage() {
  return (
    <div style={CENTRED}>
      <section className="card" style={PANEL}>
        <p className="eyebrow" style={{ color: 'var(--c-deficit)' }}>
          Sign-in not accepted
        </p>
        <h1 style={{ fontSize: 'var(--fs-xl)', margin: 'var(--sp-3) 0 var(--sp-4)' }}>
          This deployment requires a passkey
        </h1>
        <p style={{ color: 'var(--c-text-muted)', margin: 0 }}>
          You are signed in, but not with a passkey, and that is the only way in here — so sign out
          and start again with one.
        </p>
        <p style={{ marginBottom: 0, marginTop: 'var(--sp-5)' }}>
          {/* A plain anchor: `/auth/logout` is an SDK route that answers a 302,
              not a page in this router, so `next/link` would ask it for an RSC
              payload it does not have. It is also the ONLY control on this page
              -- every other destination would send the browser straight back
              into the loop this page exists to break. */}
          <a href="/auth/logout">Sign out</a>
        </p>
      </section>
    </div>
  );
}
