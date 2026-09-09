'use client';

// Catches a throw from '@/views/Cockpit' -- the `/` route -- and nothing above
// it. See app/route-error.tsx's header for the exact shape of the tree that
// makes StateProvider and the Zustand store unreachable from this boundary's
// reset().
//
// THE NEAREST BOUNDARY FOR `/` SPECIFICALLY, and for nothing else. A sibling
// error.tsx exists per cockpit route (capacity/, demand/, contract/, data/),
// each of which shadows this one for its own segment. Everything that reaches
// app/(cockpit)/layout.tsx WITHOUT a more specific boundary below it -- the
// layout's own body, a throw from AppShell or StateProvider -- is caught by
// app/error.tsx, one level up, not by this file.

import { RouteError } from '../route-error';

export default function CockpitError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <RouteError error={error} reset={reset} heading="The Cockpit overview" assureDataIsSafe />;
}
