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
// THE SHEET THIS FILE'S HEADER PROMISED IS app/states.css. It used to say
// "no stylesheet of their own, on exactly the terms src/components/Boot.tsx
// set out" -- `npm run css:parity` had to prove the Vite cascade survived the
// Next migration before anything new went in. That check has served its turn:
// app/globals.css now states the whole order explicitly, which is the property
// parity existed to protect. So the four inline objects are gone and the panel
// is one object in one place.
//
// THE TWO OF THEM TAKE DIFFERENT REGISTERS, which the shared inline PANEL
// could not express and is the reason they both looked like failures.
// `AccessRefused` is a FACT -- you are signed in, in good standing, and this
// page is for a role you do not hold -- so it takes the default register and
// no rule. `AccessUnavailable` is a failure: something this deployment depends
// on did not answer, and the thing the reader asked for did not happen. That
// one is critical.

import Link from 'next/link';
import type { ModuleId } from '../db/modules.ts';
import type { Requirement } from '../db/roles.ts';
import { StatePage } from './state-page';

// Both of these render with NO chrome above them. `Guarded` sits outside
// app/(cockpit)/layout.tsx's `<Suspense>`, so a refused request never reaches
// BootGate, never reaches AppProviders, and therefore never mounts AppShell --
// there is no nav bar here to push off-screen, which is why `.state-page`
// claiming the viewport is right and `.state-page--in-shell` would not be.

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
export function AccessRefused({
  required,
  landmark = true,
}: {
  required: Requirement;
  landmark?: boolean;
}) {
  return (
    <StatePage landmark={landmark}>
      <section className="card state-panel">
        <p className="eyebrow state-panel__kind">Not you</p>
        <h1 className="state-panel__h">This one needs a different role</h1>
        <p className="state-panel__p">
          Your account is signed in and in good standing — it simply does not hold the{' '}
          <strong>{required}</strong> role, which is what this page is for. Everything else you
          normally use is untouched.
        </p>
        <div className="state-panel__cta">
          <Link className="ui-btn ui-btn--sm ui-btn--primary" href="/">
            Back to the cockpit
          </Link>
        </div>
      </section>
    </StatePage>
  );
}

/** What a module is called to the person refused it. One entry per ModuleId. */
const MODULE_NAME: Record<ModuleId, string> = { timelines: 'Project Planning' };

/**
 * A signed-in account asking for a module it has no grant on.
 *
 * SAME REGISTER AS `AccessRefused`: a fact, not a failure, and no word about
 * approval or about who the administrators are. The way out depends on what the
 * reader may see: the cockpit link appears ONLY when their role reads it, so a
 * Timelines-only account is not sent to a page that would refuse them again.
 */
export function AccessRefusedModule({
  module,
  canReadCockpit,
  landmark = true,
}: {
  module: ModuleId;
  canReadCockpit: boolean;
  landmark?: boolean;
}) {
  return (
    <StatePage landmark={landmark}>
      <section className="card state-panel">
        <p className="eyebrow state-panel__kind">Not you</p>
        <h1 className="state-panel__h">{MODULE_NAME[module]} needs an access grant</h1>
        <p className="state-panel__p">
          You don&rsquo;t have access to {MODULE_NAME[module]}. Ask an admin to grant it.
        </p>
        {canReadCockpit ? (
          <div className="state-panel__cta">
            <Link className="ui-btn ui-btn--sm ui-btn--primary" href="/">
              Back to the cockpit
            </Link>
          </div>
        ) : null}
      </section>
    </StatePage>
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
export function AccessUnavailable({ landmark = true }: { landmark?: boolean } = {}) {
  return (
    <StatePage landmark={landmark}>
      <section className="card state-panel state-panel--critical" role="alert">
        <p className="eyebrow state-panel__kind">Unavailable</p>
        <h1 className="state-panel__h">This page could not be checked</h1>
        <p className="state-panel__p">
          Something this deployment depends on is not answering, so nothing was shown rather than
          something that might have been wrong.
        </p>
      </section>
    </StatePage>
  );
}
