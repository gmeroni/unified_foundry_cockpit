'use client';

// Catches a throw from '@/views/PlansSettings' and the conversion panel it frames.
// The one thing the page writes is the story-point factor, which is AppState and
// autosaved like every edit, already persisted or refused by the time anything
// here could throw. So `assureDataIsSafe` holds, as on /data where the panel
// used to live.
//
// See app/route-error.tsx's header for why StateProvider and the Zustand store
// are ancestors of this boundary and cannot be reached by its reset().

import { RouteError } from '../../../route-error';

export default function PlansSettingsError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <RouteError error={error} reset={reset} heading="Planning settings" assureDataIsSafe />;
}
