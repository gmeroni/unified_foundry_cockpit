// The two refusals that render WHERE THE READER ALREADY IS, rather than
// sending them somewhere.
//
// app/guarded.tsx is the four-way switch; these are two of its arms. The other
// two are redirects to terminal pages -- `/denied` and `/no-access` -- because
// they are answers about the SESSION and hold for as long as it lives. These
// two are answers about THIS PAGE. A viewer who followed a link to the admin
// panel is still a perfectly good viewer everywhere else, and a store that did
// not open this second may well open on the next request. Turning either into a
// URL would make a fact about one navigation into a destination the reader then
// has to find their own way back out of.
//
// NEITHER OF THEM MENTIONS APPROVAL, and that is the one thing this file must
// not get wrong. `/no-access` is the approval page, and its reader has not been
// let in yet. The reader here HAS: an admin looked at their row and gave them a
// role. "Awaiting approval" would be false, and it would send them to ask for
// something they already have -- which is worse than saying nothing, because it
// wastes somebody else's time as well as theirs. ./access-refused.test.tsx
// asserts the words are absent rather than leaving it to this paragraph.
//
// NO STYLESHEET OF THEIR OWN, on exactly the terms src/components/Boot.tsx set
// out: `npm run css:parity` still has to prove the Vite cascade survived the
// Next migration unchanged, and a harness that reports "two rules gained"
// cannot tell a regression from a deliberate addition. So these compose
// `.card` and `.eyebrow`, which already exist, and spell the handful of one-off
// layout values inline. Give them a sheet once that check has served its turn.

import Link from 'next/link';
import type { Requirement } from '../db/roles.ts';

// Both of these render with NO chrome above them. `Guarded` sits outside
// app/(cockpit)/layout.tsx's `<Suspense>`, so a refused request never reaches
// BootGate, never reaches AppProviders, and therefore never mounts AppShell --
// there is no nav bar here to push off-screen, which is why claiming the
// viewport is right and would not be inside the shell.
const CENTRED = {
  minHeight: '100dvh',
  display: 'grid',
  placeItems: 'center',
  padding: 'var(--sp-6)',
} as const;

const PANEL = { maxWidth: '38rem', textAlign: 'center' } as const;

const HEADING = { fontSize: 'var(--fs-xl)', margin: 'var(--sp-3) 0 var(--sp-4)' } as const;

const BODY = { color: 'var(--c-text-muted)', margin: 0 } as const;

/**
 * A signed-in, approved account asking for something its role does not cover.
 *
 * IT NAMES THE ROLE THE PAGE WANTS AND NOTHING ELSE. That much the reader could
 * have worked out from the link they clicked, and without it the page is
 * "no" with no shape to it. What it must not do is say anything about WHO does
 * hold that role: the set of administrators is not a viewer's business, and a
 * refusal page that lists it is a directory anybody with a `viewer` row can
 * read.
 *
 * `required` IS A `Requirement`, so `pending` cannot appear here -- db/roles.ts
 * excludes it from the type precisely so that "you need the pending role", a
 * sentence that means nothing, is a compile error rather than a copy review.
 */
export function AccessRefused({ required }: { required: Requirement }) {
  return (
    <div style={CENTRED}>
      <section className="card" style={PANEL}>
        <p className="eyebrow">Not you</p>
        <h1 style={HEADING}>This one needs a different role</h1>
        <p style={BODY}>
          Your account is signed in and in good standing — it simply does not hold the{' '}
          <strong>{required}</strong> role, which is what this page is for. Everything else you
          normally use is untouched.
        </p>
        <p style={{ marginBottom: 0, marginTop: 'var(--sp-5)' }}>
          <Link href="/">Back to the cockpit</Link>
        </p>
      </section>
    </div>
  );
}

/**
 * The deployment could not decide at all: Auth0 is misconfigured, or the store
 * did not open.
 *
 * ONE SENTENCE, AND NO REFERENCE NUMBER. server/auth/access.ts already minted
 * one and logged it against the real cause, and this component cannot see it:
 * `pageOutcome` hands down `{ kind: 'unavailable' }` and nothing else, on
 * purpose, so there is no value here to print. Minting a second one -- the only
 * way a caller could pass one in -- would hand the reader a number the server
 * log has never heard of, which is worse than no number at all.
 *
 * IT DOES NOT SAY WHICH SYSTEM FAILED. "The tenant has no client secret" and
 * "the database refused the connection" are different sentences to an operator
 * and the same sentence to a stranger, and this page is reachable by both: the
 * `unavailable` outcome is returned BEFORE any role is known, so the reader may
 * be anyone at all.
 *
 * NO LINK OUT, because there is nowhere honest to send them. `/` renders this
 * same component while the condition holds, so a "try again" link would be a
 * reload dressed up as progress; a reload is what it is, and the browser
 * already has a button for that.
 */
export function AccessUnavailable() {
  return (
    <div style={CENTRED}>
      <section className="card" role="alert" style={PANEL}>
        <p className="eyebrow" style={{ color: 'var(--c-deficit)' }}>
          Unavailable
        </p>
        <h1 style={HEADING}>This page could not be checked</h1>
        <p style={BODY}>
          Something this deployment depends on is not answering, so nothing was shown rather than
          something that might have been wrong.
        </p>
      </section>
    </div>
  );
}
