'use client';

// Catches a throw from '@/features/plans/settings' and the conversion panel it frames.
// The one thing the page writes is the story-point factor, sent through the
// feed's queue in app/(monitor)/monitor-root.tsx, which is ABOVE this boundary
// and keeps saving when the page below it throws. So `assureDataIsSafe` holds.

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
