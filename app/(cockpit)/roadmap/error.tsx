'use client';

// Catches a throw from '@/features/roadmap' only. The view is read-only — it holds
// no mutator and writes nothing — so `assureDataIsSafe` is not merely true here,
// it is true by construction.
//
// See app/route-error.tsx's header for why StateProvider and the Zustand store
// are ancestors of this boundary and cannot be reached by its reset().

import { RouteError } from '../../route-error';

export default function RoadmapError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <RouteError error={error} reset={reset} heading="Roadmap" assureDataIsSafe />;
}
