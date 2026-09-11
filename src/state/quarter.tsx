// View-level selected-quarter state (NOT persisted). The Capacity grid and the
// Cockpit gap heatmap read this so the user can switch which quarter they view.
// Available quarters are DERIVED (planningQuarters): the current quarter, a
// couple of years of runway, and every quarter the data spans — no hardcoded
// years. It is re-derived from the horizon and today's date on load and whenever
// the horizon changes (a long-open session picks up a clock roll-over on its
// next data change or reload). The default selection prefers the current
// calendar quarter, but only when it actually carries data AND holds a roster
// (defaultQuarter), so the hero view never opens on an empty runway quarter —
// nor on an all-red gap heatmap for a quarter nobody has staffed yet.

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
  const { estimateMonths, resourceQuarters } = useData();
  const availableQuarters = useMemo(() => planningQuarters(estimateMonths), [estimateMonths]);
  // Quarters that actually hold DEMAND data — the default lands here, never on
  // a bare runway quarter that has neither demand nor a chance of supply.
  const dataQuarters = useMemo(() => orderedQuarters(estimateMonths), [estimateMonths]);
  // And the quarters that hold a ROSTER, which is a different set. Capacity is
  // per-quarter (AppState.resourceQuarters, one row per person per quarter)
  // rather than pinned to a single quarter — the live dataset staffs both Q3.26
  // and Q4.26 — so a quarter can carry real demand and nobody at all, and the
  // Cockpit would open on its gap heatmap with every cell reading 0 supply
  // against real demand. defaultQuarter prefers the intersection of the two;
  // its docblock says what happens when that intersection is empty.
  const staffedQuarters = useMemo(
    () => [...new Set(resourceQuarters.map((m) => m.quarterKey))],
    [resourceQuarters],
  );
  const [selectedQuarter, setSelectedQuarter] = useState(() =>
    defaultQuarter(availableQuarters, dataQuarters, staffedQuarters),
  );

  // Keep the selection valid if the planning horizon changes underneath us.
  // Adjusted during render: an effect would let one frame paint with a quarter
  // that is no longer offered, and every view derives its months from it.
  //
  // NOT ONLY A LOCAL EDIT. `estimateMonths` is a cache of every project's own
  // horizon (src/domain/types.ts), so this fires just as well when another tab
  // shrinks it — `removeProjectEstimateMonth` dropping the last month that kept
  // a quarter in the union — and `adoptServerState` (src/state/persistence.ts)
  // replaces this tab's data out from under a Capacity or Cockpit view that is
  // already mounted and showing the quarter that just disappeared.
  if (availableQuarters.length > 0 && !availableQuarters.includes(selectedQuarter)) {
    setSelectedQuarter(defaultQuarter(availableQuarters, dataQuarters, staffedQuarters));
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
