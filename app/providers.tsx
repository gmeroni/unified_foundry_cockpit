'use client';

// The client boundary, and the one place this app opts OUT of server rendering.
//
// WHY ssr: false. src/state/store.ts creates its Zustand store at module scope,
// and every view reads it directly (`useStore(selector)`, ~20 call sites). A
// module-scope store on a server is shared by every request the process is
// handling: two concurrent renders would write each other's snapshot into it
// mid-tree, which is tearing, not staleness -- one page rendered from two
// revisions. Making it request-scoped means threading a store instance through
// every consumer, which is a rewrite of the view layer, not a migration of it.
//
// Server rendering buys this app very little in exchange. It is an authenticated
// internal tool: no SEO, no crawler, no cold visitor. The thing that actually
// made it slow was the boot fetch, and that is gone -- boot-gate.tsx read the
// snapshot on the server and it arrives inside the same HTTP response, so the
// browser makes no /api/state request at all before first render. What is left
// is a skeleton for the milliseconds the app chunk takes to load, which is
// strictly more than the blank page it replaces.
//
// It also removes a whole class of hydration bug this codebase would otherwise
// have had to grow defences against: localStorage read during render (the theme),
// `useLayoutEffect` in DataGrid, and quarter selection derived from `new Date()`
// in a server timezone that is not the reader's.
//
// Revisit if the view layer ever takes its store from context.

import type { PageGrants } from '@/domain/pages';
import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';
import { BootPending } from '@/components/Boot';
import type { LoadedSnapshot } from '@/state/StateProvider';

const AppTree = dynamic(() => import('./app-tree'), {
  ssr: false,
  loading: () => <BootPending />,
});

export function AppProviders({
  boot,
  isAdmin,
  pages,
  children,
}: {
  boot: LoadedSnapshot;
  // Decided on the SERVER and carried down as a boolean, because the client
  // tree has no way to ask. It is a hint for one nav link and nothing else:
  // `/admin` re-derives the answer for itself, so a browser that flips this
  // to `true` in devtools gets a link to a page that refuses it.
  isAdmin: boolean;
  pages: PageGrants;
  children: ReactNode;
}) {
  return (
    <AppTree boot={boot} isAdmin={isAdmin} pages={pages}>
      {children}
    </AppTree>
  );
}
