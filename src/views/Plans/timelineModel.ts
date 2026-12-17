// STUB -- owned by the timeline (E1) agent. Pure helpers for the view, and the head
// claim the shell renders beside the switch. Not in the .tsx: react-refresh
// wants component files to export components only.

import type { PlansModel } from './plansModel';
import type { ViewHead } from './plansView';

export function timelineHead(model: PlansModel, selectedPlanId: string | null): ViewHead {
  const plan = model.plans.find((p) => p.id === selectedPlanId);
  return { title: plan ? plan.name : 'No plan export imported' };
}

