// The five views: everything that needs a store to render, and everything that
// renders the client dataset into a document.
//
// A ROUTE GROUP RATHER THAN THE ROOT LAYOUT, and the reason is the login page.
// `(cockpit)` is parentheses, so it contributes nothing to the URL -- `/`,
// `/capacity`, `/demand`, `/contract` and `/data` are exactly where they were.
// What it contributes is a boundary: the boot read below wraps THESE five and
// nothing else.
//
// WHY THAT BOUNDARY HAD TO EXIST. Until Phase 3 this `<Suspense><BootGate>` pair
// lived in app/layout.tsx, which wraps every route in the app. Adding a login
// page there would have meant that reaching the sign-in form opened the
// database, which is wrong twice over: an unauthenticated visitor should not be
// able to cause a database read, and -- the one that actually bites -- an
// unreachable or EMPTY store would take the login page down with it. That is
// exactly the deployment where someone needs to sign in and read
// "run npm run push:live" (app/boot-gate.tsx has that chain). The gate must not
// depend on the thing it is gating.
//
// `force-dynamic` because the store is the source of truth for a shared editor:
// no request's answer may be reused for another's. It was on the root layout and
// it belongs here, where the request-dependent read actually is.
//
// The `<Suspense>` still means the document shell flushes immediately and the
// app arrives when the store answers, so a slow database is a visible "loading"
// rather than a white screen.
//
// THE SHELL, AND NOT THE CHROME -- this said "the document and the chrome" until
// a sibling branch checked it against the file. There is no chrome out here to
// flush: the return below is the `<Suspense>` and nothing else. The top nav and
// the `<main>` wrapper are in src/components/AppShell.tsx, which is INSIDE the
// boundary and then inside app/providers.tsx's `ssr: false` dynamic import, so
// they arrive two steps after the document, not with it. What actually paints
// first is app/layout.tsx's `<html>`, the one stylesheet, the theme script, and
// `BootPending` -- one centred line of text. Worth the correction because "the
// chrome flushes" is a promise about perceived speed that nothing here keeps.
//
// The other half of the streaming argument -- what happens when the store
// cannot be read AT ALL, and why this renders an error INSTEAD of the app
// rather than falling back to a per-browser copy -- is in app/boot-gate.tsx's
// header, with the four boot outcomes tabulated in README.md's "Boot" section.
// This comment used to send the reader to app/layout.tsx for it; that file gave
// the argument up in Phase 3 when the boot read moved down here, and now points
// back at this layout, so the two of them pointed at each other and at nothing.

import { Suspense } from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { BootGate } from '../boot-gate';
import { hasValidSession } from '../../server/auth/require-session.ts';
import { BootPending } from '@/components/Boot';

export const dynamic = 'force-dynamic';

export default async function CockpitLayout({ children }: { children: React.ReactNode }) {
  // THE SECOND CHECK, and these five pages need it for the same reason
  // /api/state does: `BootGate` below renders the whole snapshot -- 23 client
  // projects with euro contract values and 15 named people, ~124 KB -- into this
  // document's React Server Component payload. Exactly the bytes the endpoint
  // returns, and for one draft they had half its defence: `proxy.ts` refused
  // both, and only the endpoint re-checked.
  //
  // server/auth/require-session.ts carries the argument, and Next's own proxy
  // documentation is the short version of it: "A matcher change or a refactor
  // that moves a Server Function to a different route can silently remove Proxy
  // coverage. Always verify authentication and authorization inside each Server
  // Function rather than relying on Proxy alone."
  //
  // BEFORE `BootGate`, so an unauthenticated request does not cause a database
  // read on its way to being refused -- which is the other half of what this
  // route group exists for.
  //
  // `redirect()` rather than a 401: this is a document, and a browser that lands
  // here wants the login form. It throws a control-flow error React handles, so
  // nothing below runs. `hasValidSession` fails closed on a misconfigured
  // deployment, so "no AUTH_SECRET" lands here too.
  if (!hasValidSession((await headers()).get('cookie'), 'cockpit layout')) redirect('/login');

  return (
    <Suspense fallback={<BootPending />}>
      <BootGate>{children}</BootGate>
    </Suspense>
  );
}
