'use client';

// The Project Planning boundary (the /timelines pages). It fires with the shell's
// top bar still mounted above it (the bar did not fail), so the panel is the
// in-shell frame, not a full page.
//
// `assureDataIsSafe` IS FALSE, and that is a correction. The board store and its
// save queue live in BoardProvider, which the board PAGE mounts -- below this
// boundary, so a throw here unmounts the queue with the page. Ops already sent
// still land, but nothing proves the queue was empty, and RouteError's "autosave
// keeps running" names the cockpit's autosave, which no Timelines page has.
//
// THE RETRY REFRESHES AND RESETS, the root boundary's pattern: reset() alone only
// re-renders the client tree, and "Try again re-asks the server" has to be true.
// A fresh BoardProvider then loads the board from the server again.

import { startTransition } from 'react';
import { useRouter } from 'next/navigation';
import { RouteError } from '../route-error';

export default function TimelinesError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  const retry = () => {
    startTransition(() => {
      router.refresh();
      reset();
    });
  };
  return (
    <RouteError error={error} reset={retry} heading="Project Planning" assureDataIsSafe={false} />
  );
}
