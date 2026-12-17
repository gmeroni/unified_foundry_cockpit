'use client';

// STUB -- owned by the timeline agent (E1). The shell (./index.tsx) renders it
// with these props; keep the signature, replace the body and this header.

import type { PlansModel } from './plansModel';

export interface PlanTimelineProps {
  model: PlansModel;
  /** The plan shown; null only when no plan export is imported. */
  selectedPlanId: string | null;
  onSelectPlan: (planId: string) => void;
}

export function PlanTimeline(_props: PlanTimelineProps) {
  return null;
}
