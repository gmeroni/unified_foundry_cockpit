'use client';

// The provider stack, in the order src/App.tsx had it.
//
// One addition: StateProvider, which puts the server-read snapshot into the store
// before anything renders and then arms autosave. It sits INSIDE ToastProvider
// because PersistenceStatus turns its events into toasts, and OUTSIDE
// SelectedQuarterProvider because that one derives the available quarters from
// the data.
//
// A second addition: SaveRefusal, which turns the one persistence failure that
// is about the READER rather than about the network into something that stays
// on screen. ./save-refusal.tsx carries the whole argument, including what it
// deliberately does not do.
//
// WHY IT SITS HERE AND ABOVE AppShell. The condition is a fact about the
// SESSION -- it holds on every screen, for as long as the account holds the
// role it holds -- so it must not be inside a route's markup, where a
// navigation would unmount and re-announce it. Above the shell rather than
// inside it for the same reason the shell is where it is: src/components/
// is not this phase's directory, and a banner that needs a slot in AppShell
// needs AppShell changed. It renders nothing at all until a 403 has actually
// come back, so on every other session this is one subscription and a `null`.
//
// Loaded through next/dynamic with ssr:false (see providers.tsx), so this module
// and everything below it -- the store, the shell, the six views -- is never
// evaluated on the server.

import type { PageGrants } from '@/domain/pages';
import { useEffect, type ReactNode } from 'react';
import { AppShell } from '@/components/AppShell';
import { PersistenceStatus } from '@/components/PersistenceStatus';
import { ToastProvider } from '@/components/ui';
import { SelectedQuarterProvider } from '@/state/quarter';
import { StateProvider, type LoadedSnapshot } from '@/state/StateProvider';
import { setWriteScope } from '@/state/writeScope';
import { SaveRefusal } from './save-refusal';

export default function AppTree({
  boot,
  isAdmin,
  pages,
  children,
}: {
  boot: LoadedSnapshot;
  /** Whether to offer the Admin link. See app/providers.tsx: a hint, not a control. */
  isAdmin: boolean;
  /** The person's level on every page, for the workspace links. A hint, like `isAdmin`: every page guards itself. */
  pages: PageGrants;
  children: ReactNode;
}) {
  // THE STORE'S WRITE SCOPE, armed with the same grants the bar reads. A hint
  // in the same sense: PUT /api/state measures every write against the stored
  // snapshot whatever this says. What it buys is a store that stays saveable --
  // src/state/writeScope.ts. An effect, not render: nothing edits before the
  // first commit, and unmounting disarms it.
  useEffect(() => {
    setWriteScope(pages);
    return () => setWriteScope(null);
  }, [pages]);

  return (
    <ToastProvider>
      <PersistenceStatus />
      <SaveRefusal />
      <StateProvider boot={boot}>
        <SelectedQuarterProvider>
          <AppShell isAdmin={isAdmin} pages={pages}>
            {children}
          </AppShell>
        </SelectedQuarterProvider>
      </StateProvider>
    </ToastProvider>
  );
}
