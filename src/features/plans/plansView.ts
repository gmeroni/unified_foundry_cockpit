// The Delivery plans page's views and how the URL names them.
//
// The page offers Burn and Mapping. `?view=mapping` names the mapping. Anything
// else -- absent, empty, a typo, a view from an older build (`timeline`,
// `links`) -- is the burn view, so an old bookmark still loads. The default has
// to be total because the value comes from an address bar (the Team page's
// teamView.ts makes the same argument).

import type { ReactNode } from 'react';

export type PlansView = 'burn' | 'mapping';

export const PLANS_VIEWS: { value: PlansView; label: string }[] = [
  { value: 'burn', label: 'Burn' },
  { value: 'mapping', label: 'Mapping' },
];

export function parsePlansView(raw: string | null | undefined): PlansView {
  const hit = PLANS_VIEWS.find((v) => v.value === raw);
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
