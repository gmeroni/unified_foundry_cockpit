'use client';

// The one boundary above app/layout.tsx itself. Reachable if the ROOT layout
// throws (its `headers()` read, or `<ThemeScript>`) -- and also if
// app/error.tsx's own fallback throws, which is not hypothetical now that
// RouteError does slightly more than print strings. Either way a narrower and
// much rarer case than app/error.tsx's -- and NOT ADDED to the
// five-routes-plus-a-root-one ask this phase started from. Included anyway
// because "a render-time throw in any view takes down the whole app" is, read
// literally, also true of the one layout no other boundary wraps; flagged
// here rather than assumed wanted, so the decision to keep or cut it is
// visible in one place.
//
// MUST define its own <html> and <body>: Next unmounts the root layout
// entirely while this is on screen, so nothing else is providing them. It
// therefore also imports globals.css directly -- app/layout.tsx's import
// does not apply once that layout is the thing that failed. Turbopack
// resolves a module once (see globals.css's own header), so this import does
// not duplicate the stylesheet the common case already loads.
//
// NO ThemeScript, deliberately. There is no per-request nonce to give it here
// (that is a prop app/layout.tsx threads from `headers()`, and this file
// replaces that layout rather than extending it), and theme-script.tsx's own
// header already works out what happens without one: `<html>` gets no
// `data-theme`, and tokens.css's `prefers-color-scheme` block styles the page
// from the OS setting instead. Degraded, not broken -- the same fallback the
// CSP already exercises when the nonce is merely missing, not absent by
// design.
//
// NO CLAIM ABOUT THE STORE, unlike app/error.tsx. Root layout renders once per
// full document load and is not re-entered by a client-side navigation
// between the six routes, so a failure here has no proven relationship to
// whatever StateProvider was doing -- app/error.tsx's argument doesn't
// transfer, and asserting it anyway would be exactly the kind of claim this
// phase exists to stop making. `assureDataIsSafe={false}` renders the generic
// copy instead.
//
// `noRouterContext` IS THE ONE FLAG THIS FILE SETS, and RouteErrorProps lists
// the four things it decides: a plain `<a>` rather than next/link, that anchor
// as the primary action, its "Reload the app" label, and the copy pointing at
// the reload rather than at the retry. All four follow from one fact about this
// boundary and not from four judgements: it REPLACES app/layout.tsx instead of
// rendering inside it, so it may not depend on anything that layout supplied,
// and a fallback that cannot paint without a router is the wrong shape for the
// screen that appears when the document's own layout failed. Whether Next
// happens to leave a router above it is not something this repo pins, and this
// file is deliberately written so that the answer does not matter.

import { RouteError } from './route-error';
import { fontVariables } from './fonts';
import './globals.css';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // THE FONT CLASS FOR THE SAME REASON AS THE STYLESHEET IMPORT. This file
  // supplies its own <html>, so app/layout.tsx's copy of it is not in the
  // document; without this class `--font-plex-sans` is undefined on `:root`
  // and tokens.css falls through to the system stack. The page would still
  // paint -- that fallback is written for exactly this -- but the one screen
  // that appears when the app has already failed would be the one screen in
  // the wrong typeface.
  return (
    <html lang="en" className={fontVariables}>
      {/* This document replaces the root layout, so app/layout.tsx's metadata is
          not in it: without a <title> the tab reads as the bare URL. React 19
          hoists a <title> rendered anywhere into <head>. */}
      <title>Something went wrong · Unified Foundry</title>
      <body>
        <RouteError
          error={error}
          reset={reset}
          heading="The app"
          fullPage
          assureDataIsSafe={false}
          noRouterContext
        />
      </body>
    </html>
  );
}
