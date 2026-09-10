'use client';

// The provider stack, in the order src/App.tsx had it.
//
// One addition: StateProvider, which puts the server-read snapshot into the store
// before anything renders and then arms autosave. It sits INSIDE ToastProvider
// because PersistenceStatus turns its events into toasts, and OUTSIDE
// SelectedQuarterProvider because that one derives the available quarters from
// the data.
//
// Loaded through next/dynamic with ssr:false (see providers.tsx), so this module
// and everything below it -- the store, the shell, the five views -- is never
// evaluated on the server.

import type { ReactNode } from 'react';
import { AppShell } from '@/components/AppShell';
import { PersistenceStatus } from '@/components/PersistenceStatus';
import { ToastProvider } from '@/components/ui';
import { SelectedQuarterProvider } from '@/state/quarter';
import { StateProvider, type LoadedSnapshot } from '@/state/StateProvider';

export default function AppTree({
  boot,
  isAdmin,
  children,
}: {
  boot: LoadedSnapshot;
  /** Whether to offer the Admin link. See app/providers.tsx: a hint, not a control. */
  isAdmin: boolean;
  children: ReactNode;
}) {
  return (
    <ToastProvider>
      <PersistenceStatus />
      <StateProvider boot={boot}>
        <SelectedQuarterProvider>
          <AppShell isAdmin={isAdmin}>{children}</AppShell>
        </SelectedQuarterProvider>
      </StateProvider>
    </ToastProvider>
  );
}
