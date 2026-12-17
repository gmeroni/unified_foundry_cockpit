'use client';

// STUB -- owned by the burn agent (E3). The shell (./index.tsx) renders it with
// these props; keep the signature, replace the body and this header.

import type { PlansModel } from './plansModel';

export interface PlanBurnProps {
  model: PlansModel;
  /** The group the chart shows; null only when there are no groups. */
  selectedGroupId: string | null;
  onSelectGroup: (groupId: string) => void;
}

export function PlanBurn(_props: PlanBurnProps) {
  return null;
}
