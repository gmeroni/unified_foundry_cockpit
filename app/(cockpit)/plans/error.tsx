'use client';

// Catches a throw from '@/views/Plans' (Delivery Monitor) only; /plans/settings
// has its own boundary. The view writes two things: plan
// links (AppState, autosaved like every edit, and already persisted or refused
// by the time anything here could throw) and imports (POST /api/plans, outside
// the snapshot). A render throw loses neither, so `assureDataIsSafe` holds.
//
// See app/route-error.tsx's header for why StateProvider and the Zustand store
// are ancestors of this boundary and cannot be reached by its reset().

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
