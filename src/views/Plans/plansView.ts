// The Delivery plans page's views and how the URL names them.
//
// PLANNING OFF (plansFeatures.ts): the page offers Burn and Mapping only.
// `?view=mapping` names the mapping; `?view=timeline` and `?view=links` name
// their views only while planning is on. Anything else -- absent, empty, a
// typo, a view from another build, a planning view with planning off -- is the
// burn view. The default has to be total because the value comes from an
// address bar (the Team page's teamView.ts makes the same argument).

import type { ReactNode } from 'react';
import { PLANNING_ENABLED } from './plansFeatures';

export type PlansView = 'burn' | 'mapping' | 'timeline' | 'links';

const ALL_VIEWS: { value: PlansView; label: string; planning: boolean }[] = [
  { value: 'burn', label: 'Burn', planning: false },
  { value: 'mapping', label: 'Mapping', planning: false },
  { value: 'timeline', label: 'Timeline', planning: true },
  { value: 'links', label: 'Links', planning: true },
];

/** The views this build offers, in switch order. */
export function plansViews(planning: boolean = PLANNING_ENABLED): {
  value: PlansView;
  label: string;
}[] {
  return ALL_VIEWS.filter((v) => planning || !v.planning).map(({ value, label }) => ({
    value,
    label,
  }));
}

export const PLANS_VIEWS = plansViews();

export function parsePlansView(
  raw: string | null | undefined,
  planning: boolean = PLANNING_ENABLED,
): PlansView {
  const hit = plansViews(planning).find((v) => v.value === raw);
  return hit ? hit.value : 'burn';
}

/** The page's own path. `replace` writes the query onto it and nothing else. */
export const PLANS_PATH = '/plans';

export function plansHref(view: PlansView): string {
  return view === 'burn' ? PLANS_PATH : `${PLANS_PATH}?view=${view}`;
}

/**
 * What a view puts in the head row beside the switch: its claim and one note.
 * Each view file exports the function that computes its own (burnHead,
 * mappingHead, ...), so the claim lives with the view it describes.
 */
export interface ViewHead {
  title: string;
  note?: ReactNode;
}
