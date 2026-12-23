'use client';

// The shared fallback behind every error.tsx and global-error.tsx this app
// defines.
//
// WHAT THIS REPLACES. Until this phase, a render-time throw anywhere in one of
// the six views -- Cockpit, Capacity, Demand, Roadmap, Contract, Data -- had no
// boundary above it at all, so React unmounted the whole tree and the browser
// showed its own blank page. Nothing was logged anywhere a person would look,
// and nothing told the reader their edits were untouched, because nothing
// rendered to say so.
//
// REDACTION HOLDS THE SAME LINE app/boot-gate.tsx and server/state.ts already
// draw: a thrown message can name what broke -- a value from a project row, a
// prop dump -- in terms specific enough to be worth screenshotting, and this
// deployment holds real client contract values. So `error.message` is never
// rendered here, in any branch, the same as BootFailed never renders a
// driver's message (src/components/Boot.tsx is the visual and tonal model this
// component matches).
//
// TWO SOURCES FOR THE REFERENCE, because a client-rendered throw and a
// server-rendered one are redacted by two different mechanisms and this
// component sits downstream of both:
//   * A Server Component throw (BootGate, a layout) already went through
//     Next's OWN redaction: production strips the message before it reaches
//     the browser and replaces it with `error.digest`, and the real error is
//     on the server's log keyed by that digest. Nothing to add -- showing
//     `error.digest` here is the whole job.
//   * A Client Component throw never reaches a server, so Next assigns no
//     digest at all. For the six views that is not a guess about where React
//     happened to render: app/providers.tsx loads the entire app tree with
//     `dynamic(..., { ssr: false })`, so @/features/team/roster and its siblings are
//     never rendered on a server under any circumstances -- which is why
//     `error.digest` is ALWAYS undefined at the six per-route boundaries, and
//     why the `digest` branch below is exercised only by app/error.tsx and
//     app/global-error.tsx, whose subjects (a layout, app/no-access/page.tsx,
//     app/not-found.tsx) are all server-rendered. There is no server log line
//     to point at, and rendering nothing where BootFailed
//     always has a reference would be a worse failure than the one this phase
//     exists to fix. `mintReference` mints the same shape db/reference.ts's
//     `failureReference` does -- `Date.now().toString(36).toUpperCase()`,
//     deliberately not unique, short enough to read down a phone line --
//     duplicated rather than imported: db/ is another agent's directory this
//     phase, and the function is one line. Logged to THIS BROWSER's console,
//     which is the only log that exists for a throw that never left it.
//
// RESET() AND THE STORE. Every per-route error.tsx (app/(cockpit)/*/error.tsx)
// wraps ONLY its own view. Next inserts the boundary exactly where the routed
// segment is rendered, which AppShell does deep inside
// `<main>{children}</main>` (src/components/AppShell.tsx) -- itself inside
// StateProvider (src/state/StateProvider.tsx), inside AppTree, inside BootGate.
// StateProvider is an ANCESTOR of every one of these six boundaries, never a
// descendant, so `reset()` here can only remount the failed view: it
// structurally cannot reach StateProvider, the Zustand store, or a single
// unsaved edit. app/error.tsx's header works out the one boundary where that
// is NOT true -- the root one, which sits ABOVE StateProvider rather than below
// it -- and the two separate reasons the store survives it anyway.
//
// FULLPAGE VS IN-SHELL. The six per-route boundaries fire with the top nav
// still mounted above them (it is their ancestor, per the paragraph above), so
// they must not claim the viewport the way BootFailed does -- a 100dvh panel
// here would shove a working nav bar off-screen for a failure that never
// touched it. `fullPage` is true only for app/error.tsx and
// app/global-error.tsx, the two boundaries with no surviving chrome above
// them.

import { useEffect, useRef, useState } from 'react';
import { StatePage } from './state-page';

/**
 * Mirrors db/reference.ts's `failureReference()`. See the header above for
 * why this is a copy and not an import.
 */
function mintReference(): string {
  return Date.now().toString(36).toUpperCase();
}

/**
 * What a reference is allowed to look like before this component will print it.
 * Wide enough for anything Next mints as a digest (a hex hash) and for
 * `mintReference`'s own output; narrow enough that a descriptive string is
 * rejected rather than rendered. See the note at its use site.
 */
const DIGEST_SHAPE = /^[A-Za-z0-9_-]{1,40}$/;

// THE FOUR STYLE OBJECTS THAT USED TO LIVE HERE ARE IN app/states.css.
//
// They were `FULL_PAGE`, `IN_SHELL`, `PANEL` and `ACTIONS`, and three of the
// four were also spelled out, separately and identically, in
// src/components/Boot.tsx, app/access-refused.tsx, app/denied/page.tsx and
// app/no-access/page.tsx. Five copies of one panel is five chances to edit one
// of them.
//
// THE PANEL IS NO LONGER CENTRED TEXT, and that is the visible change. See
// app/states.css for the argument; the short version is that centred prose in
// a 38rem card is a consumer idiom and
// src/features/team/gap/UnstaffedQuarter.tsx -- the one explanatory state already
// shipping in this direction -- is left-aligned. The panel is still centred in
// the viewport; only its text is not.
//
// WHY THE TWO TESTS THAT PINNED `minHeight: '100dvh'` NOW PIN A CLASS. jsdom
// parses no stylesheet, so `toHaveStyle` can only ever see an inline value;
// moving the declaration into a sheet makes the old assertion unsatisfiable
// rather than wrong. The property under test has not changed -- "does this
// boundary claim the viewport" -- only where the answer is written, and
// `.state-page--in-shell` is now the single place that decides it. The
// rendered behaviour is checked in a browser instead, which is the only place
// it was ever true.

export interface RouteErrorProps {
  /** Exactly what Next hands an error.tsx / global-error.tsx: never read `.message`. */
  error: Error & { digest?: string };
  reset: () => void;
  /** What broke, in the app's own words -- "Team Capacity", "The cockpit". */
  heading: string;
  /** True only for app/error.tsx and app/global-error.tsx -- see the header above. */
  fullPage?: boolean;
  /**
   * True exactly when the failure is provably inside ONE view, below
   * StateProvider -- which is the six per-route boundaries and nothing else.
   * That is the only case in which the copy may say autosave is still running,
   * because it is the only case in which the store is known to exist and to
   * hold the reader's edits.
   *
   * FALSE ON BOTH app/error.tsx AND app/global-error.tsx, and app/error.tsx was
   * the correction: it also catches app/no-access/page.tsx and a throw from the
   * cockpit layout's own body, where nothing has booted -- no StateProvider, no
   * autosave, `adopted` still false. It was telling those readers their edits
   * were being saved underneath a page that had never opened a store.
   *
   * DEFAULTS TO FALSE, i.e. to saying less. It defaulted to `true` until a
   * review pointed out that this makes the reassuring, claim-making value the
   * one a new boundary gets by forgetting the prop -- which is this phase's own
   * defect class wired in as a default. The six that can back the claim now
   * pass it explicitly, and app/boundaries.test.tsx checks they still do.
   */
  assureDataIsSafe?: boolean;
  /**
   * True only for app/global-error.tsx: the one boundary that must not depend
   * on router context existing.
   *
   * ONE CAUSE, THREE CONSEQUENCES, and they are listed together because a
   * previous version of this doc described only one of them and had gone stale
   * on the others. That boundary replaces app/layout.tsx rather than rendering
   * inside it, so a fallback there may not need anything the layout supplied.
   * Whether Next happens to leave a router provider above it is not something
   * this repo pins, and a panel that cannot paint without one is the wrong
   * shape for the screen that appears when the document's own layout failed.
   * From that:
   *   1. the anchor is the `--primary` action, and "Try again" the ghost one;
   *   2. it is labelled "Reload the app" rather than "Back to the cockpit";
   *   3. the `assureDataIsSafe={false}` copy points at the reload instead of
   *      at the retry, because a retry with no router behind it cannot be
   *      promised to re-ask anything.
   *
   * There is no fourth consequence about `<a>` vs `next/link`, because the
   * escape hatch is a plain `<a>` at ALL SIX call sites -- see the note beside
   * it for the 68.4 KB that decided that.
   *
   * Deliberately ONE flag rather than three, and rather than the two a review
   * suggested splitting it into: the questions are not independent. They are
   * all the same question -- "is this the boundary outside the router?" -- and
   * two booleans that must always agree is a weaker invariant than one that
   * cannot disagree with itself.
   */
  noRouterContext?: boolean;
  /**
   * Render the full-page frame as a <main> landmark. On by default; only the
   * /states catalogue turns it off, because it draws this inside its own <main>.
   * The in-shell frame is never a landmark -- AppShell's <main> is its ancestor.
   */
  landmark?: boolean;
}

export function RouteError({
  error,
  reset,
  heading,
  fullPage = false,
  assureDataIsSafe = false,
  noRouterContext = false,
  landmark = true,
}: RouteErrorProps) {
  // THE MINTED HALF IS FROZEN, NOT THE WHOLE REFERENCE, and the difference is a
  // bug this phase's mutation run found rather than a preference. This used to
  // be `useState(() => error.digest ?? mintReference())`, which reads correctly
  // until you notice `loggedByServer` below is recomputed on every render while
  // that was not. Next re-renders this same fallback INSTANCE when reset() is
  // followed by another throw -- same element type, same position, so
  // useState's initialiser does not run again -- and if the second error is a
  // server one where the first was a client one, the panel showed a
  // locally-minted number above a sentence telling the reader the server log
  // explains it. It does not; that number was never sent anywhere.
  //
  // Freezing only the minted value fixes it and keeps what the lazy initialiser
  // was for: `mintReference` reads Date.now(), so recomputing it per render
  // would renumber the panel under the reader mid-sentence and make "quote this
  // number" useless. Both lines now read the SAME `error`, so they cannot
  // disagree.
  const [minted] = useState(mintReference);
  // THE DIGEST IS THE ONE THING THIS COMPONENT PRINTS THAT IT DID NOT WRITE, so
  // it is shape-checked before it is trusted. Nothing in this repo throws an
  // error carrying a `digest` -- the only control-flow throw is `redirect()` in
  // app/(cockpit)/layout.tsx, which the router handles and never hands to a
  // boundary -- so this is not a live leak. It is the guard that keeps the
  // component's contract true of code nobody has written yet: `digest` is only
  // guaranteed to be an opaque token when NEXT minted it, and a library that
  // sets `.digest` to something descriptive would get that string printed on a
  // panel whose whole job is to print nothing descriptive. A structured or
  // over-long value also flips the sentence below to "the server log says why"
  // while naming something no server log contains.
  //
  // Matched on shape, not on a type: `instanceof` is unusable here because Next
  // compiles server code into two module graphs and a class has two identities
  // (it cost this repo a 409-as-400 once already).
  const digest = DIGEST_SHAPE.test(error.digest ?? '') ? error.digest : undefined;
  const reference = digest ?? minted;
  const loggedByServer = digest !== undefined;

  useEffect(() => {
    // Next already put a server-thrown error on the server's log, keyed by
    // this same digest -- logging it again here would only duplicate that
    // line. A client-thrown error has no server log at all, so this IS the
    // one place the real cause is written down anywhere.
    //
    // Keyed off the VALIDATED digest, so an error carrying a malformed one is
    // treated as what it is -- something no server log explains -- and gets
    // logged here rather than silently nowhere.
    if (digest === undefined) {
      console.error(`[view] render failed (ref ${reference})`, error);
    }
  }, [digest, error, reference]);

  // THREE COPIES, NOT TWO, because the middle case had been borrowing a
  // sentence it could not back. `assureDataIsSafe` is now true exactly when the
  // failure is provably inside one view, below StateProvider -- which is the
  // only situation in which "autosave keeps running underneath it" is a fact
  // rather than a hope. app/error.tsx also catches app/no-access/page.tsx, where
  // there is no store, no StateProvider and no autosave at all: `adopted` is
  // still false and initAutosave has never been called. Telling that reader
  // their edits are being saved is the exact kind of unbacked reassurance this
  // phase exists to remove.
  //
  // The two remaining cases split on whether the boundary has a retry that
  // certainly re-asks the server. app/error.tsx's does (it wraps reset() in
  // router.refresh()); app/global-error.tsx's has no router behind it, so it
  // points at the reload rather than promising anything about the retry.
  const body = assureDataIsSafe
    ? 'This view broke while rendering. Nothing you have entered was touched, and autosave keeps running underneath it.'
    : noRouterContext
      ? 'This is outside any single view, and the document itself did not finish. Reloading is the safest next step.'
      : 'This is outside any single view, so there is nothing specific to say about your edits. Try again re-asks the server for this page.';

  // FOCUS MOVES TO THE PANEL, because when an in-shell boundary trips the view
  // it replaces is usually where the caret was -- DataGrid and
  // ProjectEstimateGrid cells are the two places this app expects a keyboard to
  // live. React unmounts that subtree, focus falls to <body>, and the next Tab
  // restarts at the skip link: the reader has to walk the whole top nav to
  // reach the "Try again" button six inches in front of them. `role="alert"`
  // announces the text and moves nothing.
  //
  // Same pattern src/components/AppShell.tsx already uses on `<main>`
  // (tabIndex={-1} plus a focus effect), which does not fire here because the
  // pathname has not changed. BootFailed needs none of this: it renders into a
  // fresh document where focus is at the top already.
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.focus();
  }, []);

  return (
    <StatePage
      className={`state-page${fullPage ? '' : ' state-page--in-shell'}`}
      landmark={fullPage && landmark}
    >
      {/* THE LEADING RULE, AND IT IS THE SAME 3px `.ui-banner` DRAWS. A Banner
          is a keyline card with a semantic rule on its leading edge and no
          fill; this is that object at page size. Critical, because every
          branch of this component is reporting that the thing the reader asked
          for did not happen -- which is exactly what `critical` means in
          design/mockups/07-states-stripi.html's register table, and is the one
          register the whole catalogue reserves for it. */}
      <div
        className="card state-panel state-panel--critical"
        role="alert"
        ref={panel}
        tabIndex={-1}
      >
        <p className="eyebrow state-panel__kind">
          {assureDataIsSafe ? 'View error' : 'Page error'}
        </p>
        <h1 className="state-panel__h">{heading} hit a bug</h1>
        <p className="state-panel__p">{body}</p>
        <p className="num state-panel__ref">
          Reference {reference} — quote it and{' '}
          {loggedByServer ? 'the server log' : "this browser's console"} says why.
        </p>
        <div className="state-panel__cta">
          <button
            type="button"
            className={`ui-btn ui-btn--sm ${noRouterContext ? 'ui-btn--ghost' : 'ui-btn--primary'}`}
            onClick={reset}
          >
            Try again
          </button>
          {/* A PLAIN ANCHOR, AND THE MEASUREMENT THAT KEPT IT ONE. A review
              argued for next/link at the six in-shell boundaries: they fire
              with StateProvider alive and the store holding unsaved edits,
              under a sentence saying those edits are safe, and a full document
              navigation tears the client runtime down and re-seeds from the
              server snapshot. Sound argument, wrong premise, and it cost
              68.4 KB to find out -- `next/link` here took the app's client JS
              from 829.5 KB to 897.9 KB across 28 chunks, on every route, for a
              screen that only exists after a crash.

              The premise fails on autosave. src/state/persistence.ts debounces
              at 500 ms and that callback writes localStorage AND the PUT, and
              at the six in-shell boundaries StateProvider is an ANCESTOR, so
              it is never unmounted and autosave is never disarmed. Any edit
              made before the throw is on the server within half a second --
              long before a person reads this panel and clicks anything. So a
              hard navigation reloads the edits rather than losing them, and the
              soft one was buying a 68 KB guarantee against a loss window no
              human can be inside.

              (The root boundary DOES unmount StateProvider and DOES drop a
              pending debounced write -- app/error.tsx's header works that
              through -- which is exactly why that boundary passes
              `assureDataIsSafe={false}` and promises nothing.)

              DOM order is fixed even when this is the primary action, so that
              swapping emphasis never silently reorders the tab stops.
              The `text-decoration: none` it needs -- .ui-btn
              (src/components/ui/ui.css) never resets it, and these are the
              only anchors in the repo wearing a button pill -- is now
              `.state-panel__cta .ui-btn` in app/states.css rather than an
              inline style repeated at every call site. */}
          <a
            className={`ui-btn ui-btn--sm ${noRouterContext ? 'ui-btn--primary' : 'ui-btn--ghost'}`}
            href="/"
          >
            {noRouterContext ? 'Reload the app' : 'Back to the cockpit'}
          </a>
        </div>
      </div>
    </StatePage>
  );
}
