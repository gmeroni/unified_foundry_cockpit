'use client';

// Catches a throw from '@/views/Demand' only -- the largest of the five by a
// wide margin, around twice the next one and several times the smallest three,
// which is why it is the first place to look if the per-route chunks are ever
// worth splitting further. (This pointed at "this phase's bundle report" for
// the figures; no such file was ever written. A first correction inlined the
// exact KB, and a review was right that a size measurement in a file whose job
// is to pass a heading string will rot unchecked -- so the claim stays and the
// numbers live in the phase's commit history, where they are dated.)
//
// See app/route-error.tsx's header for why StateProvider and the Zustand store
// are ancestors of this boundary and cannot be reached by its reset().

import { RouteError } from '../../route-error';

export default function DemandError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <RouteError error={error} reset={reset} heading="Project Estimates" assureDataIsSafe />;
}
