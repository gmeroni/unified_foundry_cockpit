'use client';

// Catches a throw from '@/features/plans' (Delivery Monitor) only; /plans/settings
// has its own boundary. The view writes two things: its settings (tag rulings,
// the burn archive) through the feed's queue, and imports (POST /api/plans). The
// queue lives in MonitorFeedProvider in app/(monitor)/monitor-root.tsx, ABOVE
// this boundary, so a render throw here does not unmount it: a change already
// made keeps saving. An import is persisted or refused before anything here
// could throw. So `assureDataIsSafe` holds.

import { RouteError } from '../../route-error';

export default function PlansError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <RouteError error={error} reset={reset} heading="Delivery Monitor" assureDataIsSafe />;
}
