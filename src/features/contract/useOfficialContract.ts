// The Contract view's hook over deriveOfficialContract. Split out of
// derive/contractOfficial.ts so derive/ stays React-free (pure functions only).

import { useMemo } from 'react';
import { deriveOfficialContract, type OfficialContract } from '@/derive/contractOfficial';
import { useCost, useData } from '@/state/hooks';

export function useOfficialContract(): OfficialContract {
  const data = useData();
  const cost = useCost();

  return useMemo<OfficialContract>(() => deriveOfficialContract(data, cost), [data, cost]);
}
