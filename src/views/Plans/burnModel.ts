// STUB -- owned by the burn (E3) agent. Pure helpers for the view, and the head
// claim the shell renders beside the switch. Not in the .tsx: react-refresh
// wants component files to export components only.

import type { PlansModel } from './plansModel';
import type { ViewHead } from './plansView';

export function burnHead(model: PlansModel): ViewHead {
  return { title: `${model.portfolio.atRisk} of ${model.portfolio.groups} groups are at risk` };
}

