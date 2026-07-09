// View-level selected-quarter state (NOT persisted). The Capacity grid and the
// Cockpit gap heatmap read this so the user can switch which quarter they view.
// Available quarters are DERIVED (planningQuarters): the current quarter, a
// couple of years of runway, and every quarter the data spans — no hardcoded
// years, so it rolls forward over time. The default selection is the current
// calendar quarter when available, else the first quarter.

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { planningQuarters } from '../domain/period';
import { currentQuarterKey } from '../engine/index';
import { useData } from './hooks';

interface QuarterContext {
  selectedQuarter: string;
  setSelectedQuarter: (q: string) => void;
  availableQuarters: string[];
}

const Ctx = createContext<QuarterContext | null>(null);

/** The current quarter if offered, else the first available quarter. */
function defaultQuarter(available: string[]): string {
  const current = currentQuarterKey();
  return available.includes(current) ? current : (available[0] ?? current);
}

export function SelectedQuarterProvider({ children }: { children: ReactNode }) {
  const estimateMonths = useData().estimateMonths;
  const availableQuarters = useMemo(() => planningQuarters(estimateMonths), [estimateMonths]);
  const [selectedQuarter, setSelectedQuarter] = useState(() => defaultQuarter(availableQuarters));

  // Keep the selection valid if the planning horizon changes underneath us.
  useEffect(() => {
    if (availableQuarters.length > 0 && !availableQuarters.includes(selectedQuarter)) {
      setSelectedQuarter(defaultQuarter(availableQuarters));
    }
  }, [availableQuarters, selectedQuarter]);

  const value = useMemo(
    () => ({ selectedQuarter, setSelectedQuarter, availableQuarters }),
    [selectedQuarter, availableQuarters],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSelectedQuarter(): QuarterContext {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useSelectedQuarter must be used within SelectedQuarterProvider');
  return ctx;
}
