'use client';

// THE TIMELINE VIEW of Delivery plans: one plan's tasks as a Gantt, read-only.
//
// Three blocks, all direct children of <main> (the page is a fragment; see
// src/views/Team/index.tsx for why a wrapper is wrong): the toolbar, the key,
// and the grid. The grid is TimelineGrid.tsx; its arithmetic is timelineModel.ts.
//
// WHICH PLAN IS SHOWN IS THE SHELL'S, not this view's: it holds the selection so
// that Timeline and Links keep the plan you were reading. "Hide done" is this
// view's own and does not survive leaving it, which is right for a reading aid.
//
// NO PLAN EXPORT: one quiet note and nothing else. The hero's Import control is
// where a plan comes from, so the note points there and draws no second one.
//
// THE OWNER IS NOT SHOWN. The importer blanks it, and a timeline that named
// people would be a different page from the one the comp approved.

import { useState } from 'react';
import { Select, Toggle } from '@/components/ui';
import { todayIso } from '@/derive/workOrderTerm';
import type { PlansModel } from './plansModel';
import { TimelineGrid } from './TimelineGrid';
import { formatDay, plural, summarisePlan } from './timelineModel';

export interface PlanTimelineProps {
  model: PlansModel;
  /** The plan shown; null only when no plan export is imported. */
  selectedPlanId: string | null;
  onSelectPlan: (planId: string) => void;
}

export function PlanTimeline({ model, selectedPlanId, onSelectPlan }: PlanTimelineProps) {
  const [hideDone, setHideDone] = useState(false);

  if (model.plans.length === 0) {
    return (
      <p className="pt-empty page-inset" role="status">
        The timeline needs a plan export. The Import control in the page header takes one.
      </p>
    );
  }

  const today = todayIso();
  const plan = model.plans.find((p) => p.id === selectedPlanId) ?? model.plans[0];
  const sum = summarisePlan(plan, today);
  const facts = [
    plural(sum.tasks, 'task'),
    plural(sum.phases, 'phase'),
    sum.start && sum.end ? `${formatDay(sum.start, today)} to ${formatDay(sum.end, today)}` : null,
    `today ${formatDay(today, today)}`,
  ].filter((f): f is string => f !== null);

  return (
    <>
      <div className="pt-tools page-inset">
        <Select
          ariaLabel="Plan"
          value={plan.id}
          onChange={onSelectPlan}
          options={model.plans.map((p) => ({ value: p.id, label: p.name }))}
        />
        <Toggle checked={hideDone} onChange={setHideDone} label="Hide done" />
        <span className="pt-facts num">{facts.join(' · ')}</span>
      </div>

      <div className="pt-key page-inset" role="group" aria-label="Status key">
        <span className="pt-key__i">
          <i className="pt-bar pt-bar--done" aria-hidden="true" />
          done
        </span>
        <span className="pt-key__i">
          <i
            className="pt-bar pt-bar--prog"
            style={{ ['--pt-p' as string]: '55%' }}
            aria-hidden="true"
          />
          in progress, filled to its progress
        </span>
        <span className="pt-key__i">
          <i className="pt-bar pt-bar--todo" aria-hidden="true" />
          not started
        </span>
        <span className="pt-key__i">
          <i className="pt-bar pt-bar--hold" aria-hidden="true" />
          on hold
        </span>
        <span className="pt-key__i">
          <i className="pt-bar pt-bar--span" aria-hidden="true" />
          phase span
        </span>
        <span className="pt-key__i">
          <i className="pt-key__today" aria-hidden="true" />
          today
        </span>
        <span className="pt-key__i">
          <span className="pt-late">Late</span>
          past its end date, not done
        </span>
      </div>

      <div className="pt-field page-inset">
        <TimelineGrid key={plan.id} plan={plan} hideDone={hideDone} today={today} />
      </div>
    </>
  );
}

export default PlanTimeline;
