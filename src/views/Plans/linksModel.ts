// STUB -- owned by the links (E2) agent. Pure helpers for the view, and the head
// claim the shell renders beside the switch. Not in the .tsx: react-refresh
// wants component files to export components only.

import type { PlansModel } from './plansModel';
import type { ViewHead } from './plansView';

export function linksHead(model: PlansModel, _canEdit: boolean): ViewHead {
  return { title: `${model.plans.length} plans` };
}

