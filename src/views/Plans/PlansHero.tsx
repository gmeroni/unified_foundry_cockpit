'use client';

// STUB -- owned by the links agent (E2). The shell (./index.tsx) renders it with
// these props; keep the signature, replace the body and this header.

import type { PlanSourcesState } from '@/state/planSources';
import type { PlansModel } from './plansModel';
import type { PlansView } from './plansView';

export interface PlansHeroProps {
  model: PlansModel;
  canEdit: boolean;
  importSource: PlanSourcesState['importSource'];
  onViewChange: (view: PlansView) => void;
}

export function PlansHero(_props: PlansHeroProps) {
  return null;
}
