// The six views: everything that needs a store to render, and everything that
// renders the client dataset into a document.
//
// A ROUTE GROUP RATHER THAN THE ROOT LAYOUT, and the reason is the login page.
// `(cockpit)` is parentheses, so it contributes nothing to the URL -- `/`,
// `/capacity`, `/demand`, `/roadmap`, `/contract` and `/data` are all top-level.
// What it contributes is a boundary: the boot read below wraps THESE six and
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
import { BootGate } from '../boot-gate';
import { Guarded } from '../guarded';
import { permits } from '../../server/auth/access.ts';
import { cockpitPageAccess, openStore } from '../../server/auth/guard.ts';
import { moduleLevelOf } from '../../server/auth/module-access.ts';
import { moduleAtLeast } from '../../db/modules.ts';
import { BootPending } from '@/components/Boot';

export const dynamic = 'force-dynamic';

export default async function CockpitLayout({ children }: { children: React.ReactNode }) {
  // WHETHER TO OFFER THE ADMIN LINK, decided here because the client tree has
  // no way to ask and Next gives a layout no way to pass props past
  // `children`. It costs NO extra query: `cockpitPageAccess` is `cache()`d, so
  // this and the `<Guarded>` below are the same `SELECT`.
  //
  // IT IS A HINT. `/admin` re-derives the answer for itself, above its own
  // store read, so a browser that flips this boolean gets a link to a page
  // that refuses it. src/components/AppShell.tsx's prop docblock says the same
  // thing at the other end.
  const access = await cockpitPageAccess();
  const isAdmin = permits(access, 'admin');

  // WHETHER TO OFFER THE TIMELINES LINK: the same kind of hint. The level is
  // read from the grant table (nothing for an admin, who holds write; nothing
  // for a non-signed-in request, which `Guarded` is about to refuse), and
  // /timelines re-checks for itself.
  const canSeeTimelines = moduleAtLeast(
    await moduleLevelOf(access, 'timelines', openStore),
    'read',
  );

  // THE SECOND CHECK, and these six pages need it for the same reason
  // /api/state does: `BootGate` below renders the whole snapshot -- 23 client
  // projects with euro contract values and 15 named people, ~124 KB -- into this
  // document's React Server Component payload. Exactly the bytes the endpoint
  // returns, and for one draft they had half its defence: `proxy.ts` refused
  // both, and only the endpoint re-checked.
  //
  // server/auth/access.ts carries the argument, and Next's own proxy
  // documentation is the short version of it: "A matcher change or a refactor
  // that moves a Server Function to a different route can silently remove Proxy
  // coverage. Always verify authentication and authorization inside each Server
  // Function rather than relying on Proxy alone."
  //
  // AND IT IS NOT THE LAST CHECK EITHER. Whether Next re-executes this layout
  // for a client-side navigation from `/capacity` to `/demand` is a framework
  // scheduling detail, so each of the six pages carries its own `<Guarded>`
  // too; app/guarded.tsx has the whole argument and says plainly what could not
  // be verified about that detail. Both share one request-scoped decision, so
  // the pair costs one query rather than six.
  //
  // OUTSIDE `<Suspense>` AND ABOVE `BootGate`, so a request that will be
  // refused does not cause a database read on its way to being refused -- which
  // is the other half of what this route group exists for.
  //
  // `viewer`, WHICH IS THE WEAKEST THING ANYTHING HERE REQUIRES. A `pending`
  // self-registration does not meet it and is sent to `/no-access`; that is the
  // sentence the whole phase turns on, and e2e/authz.spec.ts drives it through
  // a real browser rather than trusting this comment.
  return (
    <Guarded required="viewer">
      <Suspense fallback={<BootPending />}>
        <BootGate isAdmin={isAdmin} canSeeTimelines={canSeeTimelines}>
          {children}
        </BootGate>
      </Suspense>
    </Guarded>
  );
}
