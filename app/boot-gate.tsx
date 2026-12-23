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
//
// AN EMPTY CONFIGURED DATABASE LANDS IN THAT SAME BRANCH, which is the second
// version of the same argument. A deployment whose Neon branch holds nothing
// used to render the eight-project DEMO dataset -- also plausible-looking, also
// nothing like a failure, and this time on a URL other people can see. It now
// refuses too, and `remedy` is what makes the refusal actionable rather than
// merely honest: a Neon point-in-time restore or branch is how the data comes back. server/state.ts
// decides which failures get one.

import type { PageGrants } from '@/domain/pages';
import type { ReactNode } from 'react';
import { readBootSnapshot } from '../server/state.ts';
import { BootFailed } from '@/components/Boot';
import { AppProviders } from './providers';
import { StatePage } from './state-page';

export async function BootGate({
  isAdmin,
  pages,
  children,
}: {
  isAdmin: boolean;
  pages: PageGrants;
  children: ReactNode;
}) {
  const boot = await readBootSnapshot();
  if (boot.status === 'error')
    return (
      <StatePage className="boot-failed">
        <BootFailed reference={boot.reference} remedy={boot.remedy} />
      </StatePage>
    );
  return (
    <AppProviders boot={boot} isAdmin={isAdmin} pages={pages}>
      {children}
    </AppProviders>
  );
}
