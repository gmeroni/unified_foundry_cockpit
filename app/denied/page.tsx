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

import { StatePage } from '../state-page';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Sign-in not accepted' };

export const dynamic = 'force-dynamic';

// THE PANEL IS app/states.css's, not four inline objects. The note that used
// to sit here -- "spelled out again rather than shared, on the terms
// src/components/Boot.tsx set: nothing new goes into the stylesheet until
// `npm run css:parity` has finished proving the Vite cascade survived the Next
// migration" -- is discharged. app/globals.css states the cascade order
// explicitly now, which is the property parity was protecting.
//
// CAUTION, NOT CRITICAL, and this is the one register call on these pages that
// could reasonably go the other way. The reader is signed in, their account is
// fine, and nothing failed: they used the wrong factor. Nothing is broken and
// something needs a decision, which is design/mockups/07-states-stripi.html's
// definition of caution almost word for word. Critical is reserved for "the
// thing you asked for did not happen", and what they asked for -- to sign in
// -- did happen; it is the method this deployment will not take.

export default function DeniedPage() {
  return (
    <StatePage>
      <section className="card state-panel state-panel--caution">
        <p className="eyebrow state-panel__kind">Sign-in not accepted</p>
        <h1 className="state-panel__h">This deployment requires a passkey</h1>
        <p className="state-panel__p">
          You are signed in, but not with a passkey, and that is the only way in here. Sign out,
          then choose <strong>Sign in with your passkey</strong>.
        </p>
        {/* THE RECOVERY FOR AN ACCOUNT THAT HAS NO PASSKEY YET, without naming
            what it has instead (see the header: the page must not confirm the
            factor). It works because the tenant's database connection has
            progressive enrollment on (infra/auth0/connection-options.md): after
            any other sign-in, Auth0 offers to create a passkey on the spot. That
            session is still refused here, so the last step is a fresh sign-in
            with the new passkey. */}
        <p className="state-panel__p">
          No passkey on this account yet? Sign in once more the way you did before, accept when
          Auth0 offers to create a passkey, then sign out and sign in again with it.
        </p>
        <div className="state-panel__cta">
          {/* A plain anchor: `/auth/logout` is an SDK route that answers a 302,
              not a page in this router, so `next/link` would ask it for an RSC
              payload it does not have. It is also the ONLY control on this page
              -- every other destination would send the browser straight back
              into the loop this page exists to break. */}
          <a className="ui-btn ui-btn--sm ui-btn--primary" href="/auth/logout">
            Sign out
          </a>
        </div>
      </section>
    </StatePage>
  );
}
