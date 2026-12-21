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
import Link from 'next/link';
import { cockpitPageAccess, openStore } from '../../server/auth/guard.ts';
import { moduleLevelOf } from '../../server/auth/module-access.ts';
import { moduleAtLeast } from '../../db/modules.ts';

import { StatePage } from '../state-page';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'No access' };

export const dynamic = 'force-dynamic';

// THE LAYOUT VALUES ARE app/states.css's NOW -- `.state-page`,
// `.state-panel`, `.state-ident`. They used to be five inline objects here,
// duplicated from app/access-refused.tsx and src/components/Boot.tsx, under a
// note saying `npm run css:parity` had to prove the stylesheet came through
// the Next migration unchanged before anything new went into it. That check
// has served its turn; app/globals.css states the order explicitly.
//
// ONE OF THOSE FIVE CHANGED VALUE ON THE WAY ACROSS, and it is worth naming
// because it is a real fix and not a port. The identifier block drew its
// boundary in `--c-border` -- 1.23:1 -- and WCAG 1.4.11 asks 3:1 of exactly
// that kind of boundary. On this page the boundary is load-bearing in the
// plainest possible sense: it is what tells the reader where the string they
// are about to transcribe starts and stops. `.state-ident` uses
// `--keyline-strong`, which is where the shared field, select and data input
// already moved for the same reason.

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
    <div className="state-panel__cta">
      <a className="ui-btn ui-btn--sm ui-btn--ghost" href="/auth/logout">
        Sign out
      </a>
    </div>
  );
}

// NO SEMANTIC RULE. Waiting for an administrator is the `default` register:
// something is true and you should know it. This reader has done nothing
// wrong, nothing failed, and the one thing on screen is a task for somebody
// else. A red rule here would be the app blaming them for a queue.
/**
 * A pending account an admin has granted Project Planning (the Timelines module)
 * but not the cockpit.
 *
 * NOT "AWAITING APPROVAL": they have been approved for something, and the
 * approval copy would send them to ask for what they already hold. The
 * cockpit stays closed to them; the way in is the link.
 */
function TimelinesOnly() {
  return (
    <StatePage>
      <section className="card state-panel">
        <p className="eyebrow state-panel__kind">Project Planning</p>
        <h1 className="state-panel__h">You have access to Project Planning</h1>
        <p className="state-panel__p">
          An admin has given you access to Project Planning. The rest of this deployment is not open
          to your account.
        </p>
        <div className="state-panel__cta">
          <Link className="ui-btn ui-btn--sm ui-btn--primary" href="/timelines">
            Open Project Planning
          </Link>
        </div>
        <SignOut />
      </section>
    </StatePage>
  );
}

function AwaitingApproval({ sub }: { sub: string }) {
  return (
    <StatePage>
      <section className="card state-panel">
        <p className="eyebrow state-panel__kind">Awaiting approval</p>
        <h1 className="state-panel__h">You are signed in, and not yet let in</h1>
        <p className="state-panel__p">
          Signing in proved who you are. Someone who administers this deployment still has to say
          what you may see, and until they do there is nothing here for you.
        </p>
        <div className="state-panel__block">
          <p className="eyebrow state-panel__kind">Give an administrator this identifier</p>
          <code className="state-ident">{sub}</code>
          <p className="state-ident__hint">
            It is yours, it is not secret, and it is the only thing that tells your row apart from
            everybody else&rsquo;s.
          </p>
        </div>
        <SignOut />
      </section>
    </StatePage>
  );
}

// CAUTION, NOT CRITICAL, by the same reading that gives /denied its caution:
// the account works, the sign-in worked, and a person made a decision about
// it. Nothing is broken. What is different from /denied is that there is no
// decision left for THIS reader to make, which is why the panel ends in a way
// out rather than in an instruction.
function Revoked() {
  return (
    <StatePage>
      <section className="card state-panel state-panel--caution">
        <p className="eyebrow state-panel__kind">Access revoked</p>
        <h1 className="state-panel__h">Your access to this deployment was revoked</h1>
        <p className="state-panel__p">
          Signing out and back in will not change it. If you think it was a mistake, speak to
          whoever administers this deployment.
        </p>
        <SignOut />
      </section>
    </StatePage>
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
    // A grant read per request, so a revoked Timelines grant stops showing the link at once.
    const timelines = await moduleLevelOf(access, 'timelines', openStore);
    if (moduleAtLeast(timelines, 'read')) return <TimelinesOnly />;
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
