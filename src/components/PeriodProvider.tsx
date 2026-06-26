import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export interface PeriodContextValue {
  selectedQuarterKey: string | null;
  setSelectedQuarterKey: (k: string) => void;
}

const PeriodContext = createContext<PeriodContextValue | null>(null);

export interface PeriodProviderProps {
  children: ReactNode;
  /** Optional initial selection; defaults to null. */
  initialQuarterKey?: string | null;
}

/**
 * Holds the globally selected quarter. State-only for now; a later task wires
 * real quarter options from the store.
 */
export function PeriodProvider({
  children,
  initialQuarterKey = null,
}: PeriodProviderProps) {
  const [selectedQuarterKey, setSelectedQuarterKey] = useState<string | null>(
    initialQuarterKey,
  );

  const value = useMemo<PeriodContextValue>(
    () => ({ selectedQuarterKey, setSelectedQuarterKey }),
    [selectedQuarterKey],
  );

  return (
    <PeriodContext.Provider value={value}>{children}</PeriodContext.Provider>
  );
}

export function usePeriod(): PeriodContextValue {
  const ctx = useContext(PeriodContext);
  if (!ctx) {
    throw new Error('usePeriod must be used within a PeriodProvider');
  }
  return ctx;
}

export default PeriodProvider;
