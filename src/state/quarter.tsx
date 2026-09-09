// View-level selected-quarter state (NOT persisted). The Capacity grid and the
// Cockpit gap heatmap read this so the user can switch which quarter they view.
// Available quarters are DERIVED (planningQuarters): the current quarter, a
// couple of years of runway, and every quarter the data spans — no hardcoded
// years. It is re-derived from the horizon and today's date on load and whenever
// the horizon changes (a long-open session picks up a clock roll-over on its
// next data change or reload). The default selection prefers the current
// calendar quarter, but only when it actually carries data (defaultQuarter),
// so the hero view never opens on an empty runway quarter.

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { planningQuarters } from '@/domain/period';
import { defaultQuarter, orderedQuarters } from '@/engine';
import { useData } from './hooks';

interface QuarterContext {
  selectedQuarter: string;
  setSelectedQuarter: (q: string) => void;
  availableQuarters: string[];
}

const Ctx = createContext<QuarterContext | null>(null);

export function SelectedQuarterProvider({ children }: { children: ReactNode }) {
  const estimateMonths = useData().estimateMonths;
  const availableQuarters = useMemo(() => planningQuarters(estimateMonths), [estimateMonths]);
  // Quarters that actually hold data — the default lands here, never on a bare
  // runway quarter (capacity is pinned to Q3; future runway carries no supply).
  const dataQuarters = useMemo(() => orderedQuarters(estimateMonths), [estimateMonths]);
  const [selectedQuarter, setSelectedQuarter] = useState(() =>
    defaultQuarter(availableQuarters, dataQuarters),
  );

  // Keep the selection valid if the planning horizon changes underneath us.
  // Adjusted during render: an effect would let one frame paint with a quarter
  // that is no longer offered, and every view derives its months from it.
  if (availableQuarters.length > 0 && !availableQuarters.includes(selectedQuarter)) {
    setSelectedQuarter(defaultQuarter(availableQuarters, dataQuarters));
  }

  const value = useMemo(
    () => ({ selectedQuarter, setSelectedQuarter, availableQuarters }),
    [selectedQuarter, availableQuarters],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/* eslint-disable-next-line react-refresh/only-export-components --
   a context hook belongs beside its provider; see the note in ui/Toast.tsx. */
export function useSelectedQuarter(): QuarterContext {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useSelectedQuarter must be used within SelectedQuarterProvider');
  return ctx;
}
