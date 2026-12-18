// The Delivery plans page's three views and how the URL names them.
//
// `?view=timeline` and `?view=links` name their views; anything else -- absent,
// empty, a typo, a view from a future build -- is the burn view. The default
// has to be total because the value comes from an address bar (the Team page's
// teamView.ts makes the same argument).

import type { ReactNode } from 'react';

export type PlansView = 'burn' | 'timeline' | 'links';

export const PLANS_VIEWS: { value: PlansView; label: string }[] = [
  { value: 'burn', label: 'Burn' },
  { value: 'timeline', label: 'Timeline' },
  { value: 'links', label: 'Links' },
];

export function parsePlansView(raw: string | null | undefined): PlansView {
  return raw === 'timeline' || raw === 'links' ? raw : 'burn';
}

/** The page's own path. `replace` writes the query onto it and nothing else. */
export const PLANS_PATH = '/plans';

export function plansHref(view: PlansView): string {
  return view === 'burn' ? PLANS_PATH : `${PLANS_PATH}?view=${view}`;
}

/**
 * What a view puts in the head row beside the switch: its claim and one note.
 * Each view file exports the function that computes its own (burnHead,
 * timelineHead, linksHead), so the claim lives with the view it describes.
 */
export interface ViewHead {
  title: string;
  note?: ReactNode;
}
