'use client';

// The signed-in person's Timelines access as the server decided it for this page
// load, available to every Timelines page. The board store keeps its own,
// refreshable copy (it can change while a board is open); the Home list and the
// refusal paths read this one.

import { createContext, useContext } from 'react';
import type { TlAccess } from '@/domain/timelines';

export const TimelinesAccessContext = createContext<TlAccess | null>(null);

export function useTimelinesAccess(): TlAccess {
  const access = useContext(TimelinesAccessContext);
  if (!access) throw new Error('useTimelinesAccess must be used inside TimelinesRoot.');
  return access;
}
