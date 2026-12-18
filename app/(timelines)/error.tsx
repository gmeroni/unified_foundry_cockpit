'use client';

// The Timelines boundary. It fires with the shell's top bar still mounted above it
// (the bar did not fail), so the panel is the in-shell frame, not a full page.
//
// `assureDataIsSafe` IS TRUE, and it is true for a reason that holds here: a throw
// below this boundary is a render failure inside a board or list, and the board
// store (outside the failed subtree, above the page) keeps its save queue and
// keeps sending. Nothing the person entered is touched.

import { RouteError } from '../route-error';

export default function TimelinesError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <RouteError error={error} reset={reset} heading="Timelines" assureDataIsSafe />;
}
