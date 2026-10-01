'use client';

// THE CATALOGUE CANNOT BE SERVER-RENDERED, and the reason is a property of one
// of the components it is cataloguing rather than a preference.
//
// MEASURED, NOT PREDICTED. Rendering ./page.tsx without this shim produced,
// in a real browser on a real dev server:
//
//   pageerror: Hydration failed because the server rendered text didn't match
//   the client. As a result this tree will be regenerated on the client.
//
// ...and, downstream of that regeneration, `<html>` came back with NO
// `data-theme` attribute at all. app/theme-script.tsx sets it in a blocking
// inline script before paint; React recreating the document element on a
// failed hydration dropped it, so the one page in this app whose entire
// subject is "what the states look like" was the one page that could not be
// looked at in dark.
//
// THE MISMATCH IS `RouteError`'s REFERENCE, AND IT IS CORRECT BEHAVIOUR.
// app/route-error.tsx mints its fallback reference with
// `Date.now().toString(36)` inside `useState`, deliberately frozen for the
// life of the panel so the number does not renumber under a reader mid-
// sentence. Two renders in two different milliseconds produce two different
// strings -- which is exactly what a server render followed by a client
// hydration is. Nothing is wrong with that component: in production it is only
// ever reached as an error boundary fallback, which React renders on the
// client and never on a server. The catalogue is the only place in this repo
// that asks it to do both.
//
// SO THE CATALOGUE BENDS, NOT THE COMPONENT. Making the reference stable
// across a server/client boundary would mean threading a seed through
// `RouteError` purely so that a development-only page could prerender it --
// a production component carrying a prop that exists for a catalogue, which
// is the tail wagging the dog and the thing ./catalogue.tsx's header says it
// will not do.
//
// `ssr: false` NEEDS A CLIENT COMPONENT TO LIVE IN -- Next refuses it inside a
// Server Component -- which is the whole reason this one-function file exists
// and is not folded into ./page.tsx. app/providers.tsx is the same shim for
// the same rule, one route group over, and its header carries the longer
// version of why that rule exists.
//
// NO `loading` FALLBACK. This is a development-only page served from a dev
// server on the same machine; a skeleton for a chunk that arrives in
// single-digit milliseconds would be a specimen of block 07 that appeared by
// accident, which is worse than nothing on the one page where a reader is
// trying to tell real states from drawn ones.

import dynamic from 'next/dynamic';

const Catalogue = dynamic(() => import('./catalogue'), { ssr: false });

export default function StatesClient() {
  return <Catalogue />;
}
