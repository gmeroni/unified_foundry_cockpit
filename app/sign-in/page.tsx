// The front door: what a signed-out visitor sees before Auth0 does.
//
// IT EXISTS BECAUSE THE FIRST SCREEN USED TO BE AUTH0'S, AND AUTH0'S SCREEN
// OFFERS A PASSWORD. server/auth/gate.ts sent every signed-out page request
// straight to `/auth/login`, so a new colleague's first sight of this product was
// Universal Login asking for an email and then for a password. Auth0 cannot
// switch passwords off on a database connection that has passkeys (its docs:
// "connections with passkeys enabled must also still have passwords enabled"),
// so people made a password, Auth0 accepted it, and this app refused the session
// at the gate and sent them to /denied. Nothing they had been shown told them
// the passkey was the only way in. This page tells them before they leave.
//
// TWO DOORS, NOT ONE, because the two readers need different Auth0 screens.
// Someone with a passkey wants the login screen and its "Sign in with your
// passkey" button. Someone without one wants the sign-up screen, and without a
// deep link they had to find "Create your account" at the bottom of a form that
// looked like it wanted a password. `screen_hint=signup` is the deep link, and
// it is the one authorization parameter the gate lets through besides
// `returnTo`, pinned to that exact value (`hasOnlyAllowedAuthParams`).
//
// THE STEPS SAY WHAT HAPPENS AFTER AUTH0, because that is the other half of the
// confusion: a new account is `pending` (PRODUCT.md, server/auth/access.ts) and
// sees nothing until an administrator promotes it. "Awaiting approval" is a
// fact to announce here, not a surprise to meet on /no-access.
//
// IT READS NOTHING BUT ITS OWN QUERY STRING. No session, no store, no header.
// The path is in `PUBLIC_PATHS` and is rendered before the Auth0 configuration
// is read, the same terms as /denied: its audience is strangers. A signed-in
// visitor who opens it gets the same page, and either door just signs them in
// again (`prompt: 'login'` in server/auth/auth0.ts makes every login
// interactive), which is cheaper than a session read on a public route.
//
// `returnTo` IS ATTACKER-CONTROLLED, because anyone can send a link to
// `/sign-in?returnTo=//elsewhere`. `safeReturnTo` reduces it to a same-origin
// path before it is written into either href; the SDK validates it again
// against `appBaseUrl` on the way out.
//
// PLAIN ANCHORS, NOT `next/link` (and so not `PageHero`, whose actions are
// `Link`s). `/auth/login` is an SDK route that answers a redirect to Auth0, not
// a page in this router: a `Link` would prefetch it in production, which starts
// a login transaction and sets its cookie for every visitor who merely looks at
// this page.
//
// NO EYEBROW ABOVE THE HEADLINE. Every other hero in the app carries one because
// it names a scope (a quarter, a workspace). This page has no scope to name, and
// a label reading "Sign in" above a headline about signing in is the same
// sentence twice.
//
// `force-dynamic` for app/layout.tsx's per-request CSP nonce, as on /denied.

import { StatePage } from '../state-page';
import { LOGIN_PATH } from '../../server/auth/auth0.ts';
import { safeReturnTo } from '../../server/auth/return-to.ts';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Sign in' };

export const dynamic = 'force-dynamic';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * The Auth0 login route with the two parameters the gate admits. Not exported:
 * a page module may export only the names Next reads, so the test reads the
 * rendered hrefs instead.
 */
function doorHref(returnTo: string, signup: boolean): string {
  const query = new URLSearchParams();
  if (signup) query.set('screen_hint', 'signup');
  query.set('returnTo', returnTo);
  return `${LOGIN_PATH}?${query.toString()}`;
}

export default async function SignInPage({ searchParams }: { searchParams: SearchParams }) {
  const raw = (await searchParams).returnTo;
  // A repeated `returnTo` arrives as an array. The first one is the one the
  // gate wrote; anything after it was appended by somebody else.
  const returnTo = safeReturnTo(Array.isArray(raw) ? raw[0] : raw);

  return (
    <StatePage className="signin">
      <div className="signin__bar">
        {/* The wordmark, as the top nav draws it, but not a link: signed out,
            every destination it could point at comes straight back here. */}
        <span className="topnav__brand">
          Unified <b>Foundry</b>
        </span>
      </div>

      <section className="hero hero--full signin__hero" aria-labelledby="signin-h">
        <div className="hero__cols">
          <div className="hero__copy">
            {/* TWO LINES AT EVERY WIDTH, ONE SENTENCE EACH. The claim is two
                facts, and on one line at 1440 and up it read as a slogan and
                left the card a thin strip on the ultrawide most people use. */}
            <h1 className="hero__h1" id="signin-h">
              <span className="signin__line">One passkey.</span>{' '}
              <span className="signin__line">No password.</span>
            </h1>
            <p className="hero__lede">
              Unified Foundry signs you in with a passkey kept on your device: Windows Hello, Touch
              ID or your phone. There is no password to set, and a password will not get you in.
            </p>
            <div className="hero__cta">
              <a className="ui-btn ui-btn--primary" href={doorHref(returnTo, false)}>
                Sign in with your passkey
              </a>
            </div>
            <p className="signin__note">
              Lost your passkey? Ask an administrator to reset it, then create a new one.
            </p>
          </div>

          <aside className="signin__steps" aria-labelledby="signin-steps-h">
            <h2 className="signin__steps-h" id="signin-steps-h">
              New here? Three steps
            </h2>
            <ol className="signin__list">
              <li>
                <strong>Enter your work email.</strong> Auth0, the sign-in service, asks for it
                once.
              </li>
              <li>
                <strong>Create a passkey when your device asks.</strong> Skip any offer of a
                password. An account with only a password is refused here.
              </li>
              <li>
                <strong>Wait for an administrator.</strong> Until then you see &ldquo;Awaiting
                approval&rdquo; and an ID. Send the ID to your administrator.
              </li>
            </ol>
            {/* THE NEW-USER DOOR ENDS THE NEW-USER STEPS. It sat in the hero's CTA
                row as "First time here?", beside the returning visitor's pill and
                a column away from the steps it leads into, so the question was
                asked twice and the answer was the weakest element on the page.
                A link, not a second pill: one filled pill per band. */}
            <a className="hero__link signin__join" href={doorHref(returnTo, true)}>
              Create your account
            </a>
          </aside>
        </div>
      </section>
    </StatePage>
  );
}
