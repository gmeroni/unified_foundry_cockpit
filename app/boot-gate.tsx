// Read the store, then decide whether there is an app to show.
//
// A Server Component, and async: the `await` is what `<Suspense>` in layout.tsx
// suspends on, so the document streams before the database answers.
//
// The THIRD branch is the reason this file exists. Until now a store that could
// not be read produced no error and no message -- persistence.ts set
// `serverBacked = false` and the tab carried on against per-browser
// localStorage. Every edit after that point lived in one browser, looked saved,
// and was invisible to everyone else. On a shared deployment holding real client
// data that is the worst possible failure mode, because nothing about it looks
// like a failure. So: no store, no app.

import type { ReactNode } from 'react';
import { readBootSnapshot } from '../server/state.ts';
import { BootFailed } from '@/components/Boot';
import { AppProviders } from './providers';

export async function BootGate({ children }: { children: ReactNode }) {
  const boot = await readBootSnapshot();
  if (boot.status === 'error') return <BootFailed reference={boot.reference} />;
  return <AppProviders boot={boot}>{children}</AppProviders>;
}
