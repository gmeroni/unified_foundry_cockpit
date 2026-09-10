// Where a passkey-authenticated visitor lands when the tenant let them in and
// this app has not.
//
// TWO READERS, ONE PATH, AND THEY MUST NOT BE TOLD THE SAME THING. A `pending`
// self-registration is at the START of something -- somebody has to look at
// their row -- and a revoked account is at the END of one. server/auth/access.ts
// already separates them into two statuses precisely so this page does not have
// to guess, and `pageOutcome` sends both here because the alternative was a
// second URL whose name ("/revoked") is itself the answer, readable off the
// address bar by anyone standing behind them.
//
// IT RENDERS THE PENDING VISITOR'S OWN `sub`, WHICH IS THE POINT OF THE PAGE.
// server/auth/auth0.ts's NO_ACCESS_PATH says why in full: it is how the first
// administrator discovers the value `COCKPIT_BOOTSTRAP_SUB` and `npm run role`
// need, and it is how everybody after them tells an admin which row is theirs.
// An opaque identifier shown to the person it identifies leaks nothing; the
// alternative is an operator reading it out of a server log, which is how a
// deployment ends up with no admin at all.
//
// THE REVOKED BRANCH SHOWS NO `sub` AND NO REASON. Neither would help them --
// there is nothing for them to do with either -- and a reason is a sentence an
// admin wrote about a person, which is not this page's to publish. The absence
// is asserted in app/access-refused.test.tsx.
//
// IT DOES NOT READ THE STORE SNAPSHOT. No `BootGate`, no `readBootSnapshot`,
// no AppProviders: this is the one page whose entire audience is people who may
// not see the client dataset, so the dataset must not be in the document they
// receive. The access check below reads `app_user` and nothing else.
//
// `force-dynamic` because the answer is per-session by definition. It is also
// what app/layout.tsx needs for its CSP nonce, and a page cached across two
// visitors here would show one of them the other's identifier -- the single
// worst thing this file could do.

import { redirect } from 'next/navigation';
import { cockpitPageAccess } from '../../server/auth/guard.ts';

export const dynamic = 'force-dynamic';

// Same layout values as app/access-refused.tsx and src/components/Boot.tsx,
// spelled out again rather than shared, for the reason Boot.tsx's header gives:
// `npm run css:parity` has to prove the stylesheet came through the Next
// migration unchanged, so nothing new goes into it until that check retires.
const CENTRED = {
  minHeight: '100dvh',
  display: 'grid',
  placeItems: 'center',
  padding: 'var(--sp-6)',
} as const;

const PANEL = { maxWidth: '38rem', textAlign: 'center' } as const;

const HEADING = { fontSize: 'var(--fs-xl)', margin: 'var(--sp-3) 0 var(--sp-4)' } as const;

const BODY = { color: 'var(--c-text-muted)', margin: 0 } as const;

// `wordBreak` because a `sub` is one unbroken token -- `auth0|` and then a
// 24-character hex string -- and without it the panel grows a horizontal
// scrollbar on a phone, on the one page whose whole job is to be read off a
// screen and typed into somewhere else.
const IDENTIFIER = {
  display: 'block',
  marginTop: 'var(--sp-2)',
  padding: 'var(--sp-3)',
  background: 'var(--c-surface-2)',
  border: '1px solid var(--c-border)',
  borderRadius: 'var(--r-input)',
  fontFamily: 'var(--font-mono)',
  fontSize: 'var(--fs-sm)',
  wordBreak: 'break-all',
  textAlign: 'left',
} as const;

const SIGN_OUT = { marginBottom: 0, marginTop: 'var(--sp-5)' } as const;

/**
 * A plain anchor, and it has to be.
 *
 * `/auth/logout` is not a page in this router -- it is one of the three SDK
 * routes server/auth/auth0.ts exposes -- so `next/link` would ask for an RSC
 * payload from a handler that answers a 302 to Auth0, and the navigation would
 * either be swallowed or land somewhere nobody chose. A full document request
 * is what the logout round trip needs.
 */
function SignOut() {
  return (
    <p style={SIGN_OUT}>
      <a href="/auth/logout">Sign out</a>
    </p>
  );
}

function AwaitingApproval({ sub }: { sub: string }) {
  return (
    <div style={CENTRED}>
      <section className="card" style={PANEL}>
        <p className="eyebrow">Awaiting approval</p>
        <h1 style={HEADING}>You are signed in, and not yet let in</h1>
        <p style={BODY}>
          Signing in proved who you are. Someone who administers this deployment still has to say
          what you may see, and until they do there is nothing here for you.
        </p>
        <div style={{ marginTop: 'var(--sp-5)', textAlign: 'left' }}>
          <p className="eyebrow" style={{ margin: 0 }}>
            Give an administrator this identifier
          </p>
          <code style={IDENTIFIER}>{sub}</code>
          <p
            style={{
              color: 'var(--c-text-faint)',
              fontSize: 'var(--fs-xs)',
              margin: 'var(--sp-2) 0 0',
            }}
          >
            It is yours, it is not secret, and it is the only thing that tells your row apart from
            everybody else&rsquo;s.
          </p>
        </div>
        <SignOut />
      </section>
    </div>
  );
}

function Revoked() {
  return (
    <div style={CENTRED}>
      <section className="card" style={PANEL}>
        <p className="eyebrow" style={{ color: 'var(--c-deficit)' }}>
          Access revoked
        </p>
        <h1 style={HEADING}>Your access to this deployment was revoked</h1>
        <p style={BODY}>
          Signing out and back in will not change it. If you think it was a mistake, speak to
          whoever administers this deployment.
        </p>
        <SignOut />
      </section>
    </div>
  );
}

/**
 * The two branches, and a redirect for everybody else.
 *
 * `cockpitPageAccess` RATHER THAN A READ OF ITS OWN, so this page and the
 * layout that sent the reader here agree by construction and cost one query
 * between them -- server/auth/guard.ts wraps it in React's request-scoped
 * `cache()`. It is the COCKPIT's decision deliberately: this page is where
 * `/`'s refusal lands, so asking a differently-labelled one would put a second
 * surface's name in the log for a redirect the cockpit caused.
 *
 * EVERY OTHER STATUS REDIRECTS TO `/`, INCLUDING A PERFECTLY GOOD `viewer`.
 * Anonymous, wrong-method and unavailable each have their own terminal answer
 * and it is not this one -- rendering "awaiting approval" to a browser with no
 * session would tell the internet that this deployment has an approval queue,
 * which is exactly what server/auth/auth0.ts keeps this path out of the public
 * allowlist to avoid. An approved user who bookmarked this URL is bounced for
 * the opposite reason: they are not waiting for anything, and the gate and the
 * layout can decide where they belong better than a page whose two sentences
 * are both wrong for them.
 */
export default async function NoAccessPage() {
  const access = await cockpitPageAccess();

  if (access.status === 'revoked') return <Revoked />;
  if (access.status === 'signed-in' && access.user.role === 'pending') {
    return <AwaitingApproval sub={access.user.sub} />;
  }

  redirect('/');
  // `redirect()` throws, which is how Next implements it, so nothing below runs
  // and this exists because TypeScript cannot see that through the declared
  // return type -- the same line, for the same reason, as app/guarded.tsx. If a
  // future SDK ever made it return, rendering nothing is the fail-closed
  // answer.
  return null;
}
