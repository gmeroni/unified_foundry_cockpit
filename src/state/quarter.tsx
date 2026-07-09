// View-level selected-quarter state (NOT persisted). The Capacity grid and the
// Cockpit gap heatmap read this so the user can switch which quarter they view.
// Available quarters span the full planning horizon (PLANNING_YEARS) regardless
// of where estimates are booked — capacity can be staffed ahead of demand, and
// the cockpit can review any quarter of 2026–2028.

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { allPlanningQuarters } from '../domain/period';

interface QuarterContext {
  selectedQuarter: string;
  setSelectedQuarter: (q: string) => void;
  availableQuarters: string[];
}

const Ctx = createContext<QuarterContext | null>(null);

const DEFAULT_QUARTER = 'Q3.26';

export function SelectedQuarterProvider({ children }: { children: ReactNode }) {
  const availableQuarters = useMemo(() => allPlanningQuarters(), []);
  const [selectedQuarter, setSelectedQuarter] = useState(() =>
    availableQuarters.includes(DEFAULT_QUARTER) ? DEFAULT_QUARTER : (availableQuarters[0] ?? DEFAULT_QUARTER),
  );

  // Defensive: keep the selection valid if the planning horizon ever changes.
  useEffect(() => {
    if (availableQuarters.length > 0 && !availableQuarters.includes(selectedQuarter)) {
      setSelectedQuarter(availableQuarters[0]);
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
