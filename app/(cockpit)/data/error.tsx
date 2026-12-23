'use client';

// Catches a throw from '@/features/data' (Financials settings) only. See
// app/route-error.tsx's header for why StateProvider and the Zustand store are
// ancestors of this boundary and cannot be reached by its reset().

import { RouteError } from '../../route-error';

export default function DataError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <RouteError error={error} reset={reset} heading="Financials settings" assureDataIsSafe />;
}
