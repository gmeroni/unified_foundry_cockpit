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
import { GuardedSurface } from '../guarded-page';
import { NO_GRANTS, readsSnapshot } from '../../db/pageAccess.ts';
import { cockpitPageAccess } from '../../server/auth/guard.ts';
import { isAdmin as isAdminAccess } from '../../server/auth/page-access.ts';
import { cockpitPageGrants } from '../../server/auth/page-guard.ts';
import { BootPending } from '@/components/Boot';

export const dynamic = 'force-dynamic';

export default async function CockpitLayout({ children }: { children: React.ReactNode }) {
  // WHETHER TO OFFER THE ADMIN LINK, AND WHICH PAGE LINKS, decided here because
  // the client tree has no way to ask and Next gives a layout no way to pass
  // props past `children`. They cost NO extra query: the access and the grants
  // are `cache()`d, so these and the `<GuardedSurface>` below are the same reads.
  //
  // THEY ARE HINTS. Every page and every API route re-derives the answer for
  // itself, so a browser that flips one gets a link to a page that refuses it.
  // src/components/AppShell.tsx's prop docblock says the same at the other end.
  const access = await cockpitPageAccess();
  const isAdmin = isAdminAccess(access);
  // A failed grant read is `<GuardedSurface>`'s to answer (unavailable); here
  // it only must not throw first. A stranger's grants are read from no store.
  const pages = await cockpitPageGrants().catch(() => NO_GRANTS);

  // THE SECOND CHECK, and these pages need it for the same reason /api/state
  // does: `BootGate` below renders the whole snapshot -- client projects with
  // euro contract values and named people, ~124 KB -- into this document's
  // React Server Component payload. Exactly the bytes the endpoint returns, so
  // exactly the endpoint's rule: view on a Financials page (src/domain/pages.ts
  // `readsSnapshot`, where the admin page's disclosure is argued). Delivery
  // Monitor is not one of these pages since A3: it lives in app/(monitor)/ and
  // reads its own feed.
  //
  // server/auth/access.ts carries the argument, and Next's own proxy
  // documentation is the short version of it: "A matcher change or a refactor
  // that moves a Server Function to a different route can silently remove Proxy
  // coverage. Always verify authentication and authorization inside each Server
  // Function rather than relying on Proxy alone."
  //
  // AND IT IS NOT THE LAST CHECK EITHER. Each page carries its own
  // `<GuardedPage>` for its own page (app/guarded-page.tsx), because whether
  // Next re-executes this layout on a client navigation is a framework
  // scheduling detail; app/guarded-page.tsx has that argument in full.
  //
  // OUTSIDE `<Suspense>` AND ABOVE `BootGate`, so a request that will be
  // refused does not cause a snapshot read on its way to being refused -- which
  // is the other half of what this route group exists for. A person who can
  // open only Project Planning or Delivery Monitor is sent there; one who can
  // open nothing lands on /no-access. e2e/page-access.spec.ts drives both.
  return (
    <GuardedSurface surface="cockpit" allows={readsSnapshot}>
      <Suspense fallback={<BootPending />}>
        <BootGate isAdmin={isAdmin} pages={pages}>
          {children}
        </BootGate>
      </Suspense>
    </GuardedSurface>
  );
}
