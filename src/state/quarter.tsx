// View-level selected-quarter state (NOT persisted). The Capacity grid and the
// Cockpit gap heatmap read this so the user can switch which quarter they view.
// Available quarters follow the estimate horizon (orderedQuarters(estimateMonths)).

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { orderedQuarters } from '../engine/index';
import { useData } from './hooks';

interface QuarterContext {
  selectedQuarter: string;
  setSelectedQuarter: (q: string) => void;
  availableQuarters: string[];
}

const Ctx = createContext<QuarterContext | null>(null);

export function SelectedQuarterProvider({ children }: { children: ReactNode }) {
  const estimateMonths = useData().estimateMonths;
  const availableQuarters = useMemo(() => orderedQuarters(estimateMonths), [estimateMonths]);
  const [selectedQuarter, setSelectedQuarter] = useState(() => availableQuarters[0] ?? 'Q3.26');

  // Keep the selection valid if the horizon shrinks (e.g. a Q4 month removed).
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
