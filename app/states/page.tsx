// /states — the catalogue of conditions, IN DEVELOPMENT ONLY.
//
// WHY A ROUTE AND NOT A MOCKUP. design/mockups/07-states-stripi.html already
// draws seventeen states; it draws them in hand-written HTML against
// design/mockups/stripi.css, which is a different stylesheet from the app's
// and goes stale the moment a component changes. This renders THE REAL
// COMPONENTS -- `RouteError`, `BootFailed`, `BootPending`, `Banner`,
// `EmptyState`, `AccessRefused`, `NotFound` -- so a regression in any of them
// is visible here, and so a screenshot of this page is a screenshot of the
// product rather than of a drawing of it.
//
// TWO JOBS, AND THE SECOND IS THE ONE THAT MADE IT WORTH BUILDING:
//
//   1. SEVERAL OF THESE STATES CANNOT OTHERWISE BE REACHED without breaking
//      something real. A boot failure needs the database down. A global error
//      needs the root layout to throw. A refusal needs a viewer session
//      against a deployment with roles in it. "A state you cannot reach is a
//      state you have not seen" -- so there is a URL that reaches them.
//   2. IT IS WHERE THE INVENTIONS ARE LABELLED. Four things in this direction
//      are not in the Stripe Apps inventory -- the success Banner register,
//      the empty state, the loading skeleton, and the destructive register --
//      and the mockup marks all four ON THE SCREEN THAT DRAWS THEM rather
//      than only in a comment, because a catalogue that hides which parts are
//      invented teaches the next reader to trust the wrong things. This is
//      that screen for the app. `.statecat__invention` is the mark.
//
// -------------------------------------------------------------------------
// IT ANSWERS 404 IN A PRODUCTION BUILD
// -------------------------------------------------------------------------
//
// `notFound()` on `NODE_ENV === 'production'`, which is the check and not a
// comment about one. The page reads no store, holds no client data and takes
// no parameter, so it leaks nothing even if it did ship -- but a developer
// surface that a client can reach is a developer surface somebody will
// eventually screenshot into a deck, and this one is full of sentences about
// things being broken.
//
// `force-dynamic` because app/layout.tsx puts a per-request CSP nonce in the
// document: a prerendered copy of any page in this app carries one request's
// nonce to every other browser. Same reason app/denied/page.tsx declares it
// with nothing dynamic to read.
//
// IT IS NOT PUBLIC. There is no entry for it in server/auth/gate.ts's
// `PUBLIC_PATHS`, so the proxy requires the same passkey session everything
// else does. It needs no role beyond that: it renders fabricated specimens and
// asks the database nothing.

// IT LOADS THROUGH ./client.tsx AND NOT ./catalogue.tsx DIRECTLY. That shim
// is `next/dynamic` with `ssr: false`, and its header has the measurement: a
// server render of `RouteError` mints a different reference from the client's,
// hydration fails, React regenerates `<html>`, and the page loses the
// `data-theme` the theme script set before paint. The one page about looking
// at states was the one page that could not be looked at in dark.

import { notFound } from 'next/navigation';
import StatesClient from './client';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'States catalogue' };

export const dynamic = 'force-dynamic';

export default function StatesPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <StatesClient />;
}
