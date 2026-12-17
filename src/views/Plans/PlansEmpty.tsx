'use client';

// STUB -- owned by the links agent (E2). Rendered by the shell when neither a
// plan export nor a DevOps extract has been imported.

import type { PlanSourcesState } from '@/state/planSources';

export interface PlansEmptyProps {
  canEdit: boolean;
  importSource: PlanSourcesState['importSource'];
}

export function PlansEmpty(_props: PlansEmptyProps) {
  return null;
}
