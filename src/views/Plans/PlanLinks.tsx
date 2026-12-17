'use client';

// STUB -- owned by the links agent (E2). The shell (./index.tsx) renders it with
// these props; keep the signature, replace the body and this header.

import type { ReactNode } from 'react';
import type { PlanLink } from '@/domain/plan';
import type { ID, Project } from '@/domain/types';
import type { PlansModel } from './plansModel';

export interface PlanLinksProps {
  model: PlansModel;
  /** Every project in the store, archived included; the tray filters. */
  projects: Project[];
  planLinks: PlanLink[];
  /** A hint: false hides dragging and the link controls. */
  canEdit: boolean;
  selectedPlanId: string | null;
  onSelectPlan: (planId: string) => void;
  onLink: (projectId: ID, planId: string) => void;
  onUnlink: (projectId: ID, planId: string) => void;
  /** The matching report, rendered in the view's rail. */
  report: ReactNode;
}

export function PlanLinks(_props: PlanLinksProps) {
  return null;
}
