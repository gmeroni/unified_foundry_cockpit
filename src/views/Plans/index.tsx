'use client';

// Delivery plans -- the imported plan timelines and DevOps effort, read against
// the cockpit's quotations. Read-only except for the links and the imports.
//
// THREE VIEWS UNDER ONE HERO, the Team page's arrangement (src/views/Team):
//   burn      the delivery groups' ledger and the selected group's burn-up chart
//   timeline  one plan's tasks as a Gantt
//   links     drag quotations onto plans; the DevOps matching report in the rail
// The view is in the URL (`?view=`), written with `router.replace` and
// `scroll: false`, with a local copy so the switch moves before the navigation
// answers. src/views/Team/index.tsx carries the full argument; it holds here
// unchanged.
//
// ONE MODEL, BUILT HERE (plansModel.ts). The hero's claim, the ledger and the
// matching report read the same groups, so they cannot disagree.
//
// THE SOURCES ARE NOT STATE. Plans and DevOps extracts live in `source_import`,
// outside the snapshot, and arrive through usePlanSources(); the links are
// state (AppState.planLinks) and autosave like everything else. So a fetch
// failure leaves the links intact and a Reset leaves the imports intact.
//
// SELECTION IS HELD HERE, not in the views, so switching from Burn to Timeline
// keeps the group and plan you were reading. A selection that a re-import made
// stale falls back to the first row rather than to nothing.
//
// THE PAGE IS A FRAGMENT: hero, head, then the view's own blocks, all direct
// children of <main>, for the reason src/views/Team/index.tsx gives (the
// `.shell:has(.layout)` widening rule is a direct-child selector).
//
// `canEdit` IS A HINT, computed by the server page from the session's role. It
// hides the Import control and the drag affordance from viewers. The authority
// is the endpoint: POST /api/plans refuses a viewer, and so does PUT /api/state.

import { useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Banner, Button, SectionHead, SegSwitch } from '@/components/ui';
import { todayIso } from '@/derive/workOrderTerm';
import { useCost, useData } from '@/state/hooks';
import { usePlanSources } from '@/state/planSources';
import { useStore } from '@/state/store';
import { MatchReport } from './MatchReport';
import { PlanBurn } from './PlanBurn';
import { burnHead } from './burnModel';
import { PlanLinks } from './PlanLinks';
import { linksHead } from './linksModel';
import { PlanTimeline } from './PlanTimeline';
import { timelineHead } from './timelineModel';
import { matchNames } from '@/engine/devopsMatch';
import { PlansEmpty } from './PlansEmpty';
import { PlansHero } from './PlansHero';
import type { DeliveryGroup } from '@/domain/plan';
import { buildPlansModel } from './plansModel';
import { PLANS_VIEWS, parsePlansView, plansHref, type PlansView } from './plansView';

export interface PlansProps {
  /** The session may import and link. A hint for the UI; the endpoints decide. */
  canEdit: boolean;
}

/** A member that names a group across renames: its first name key, else its first plan. */
function anchorOf(group: DeliveryGroup): string {
  const key = group.nameKeys[0];
  return key !== undefined ? `n:${key}` : `p:${group.planIds[0] ?? ''}`;
}

function holdsAnchor(group: DeliveryGroup, anchor: string): boolean {
  const value = anchor.slice(2);
  return anchor.startsWith('n:') ? group.nameKeys.includes(value) : group.planIds.includes(value);
}

export function Plans({ canEdit }: PlansProps) {
  const router = useRouter();
  const params = useSearchParams();
  const urlView = parsePlansView(params.get('view'));

  const [view, setViewState] = useState<PlansView>(urlView);
  const [seenUrlView, setSeenUrlView] = useState<PlansView>(urlView);
  if (urlView !== seenUrlView) {
    setSeenUrlView(urlView);
    setViewState(urlView);
  }
  const setView = (next: PlansView) => {
    setViewState(next);
    router.replace(plansHref(next), { scroll: false });
  };

  const { status, sources, error, refresh, importSource } = usePlanSources();
  const data = useData();
  const cost = useCost();
  const linkPlan = useStore((s) => s.linkPlan);
  const unlinkPlan = useStore((s) => s.unlinkPlan);
  const setTagRule = useStore((s) => s.setTagRule);
  const removeTagRule = useStore((s) => s.removeTagRule);

  const model = useMemo(
    () =>
      buildPlansModel({
        sources,
        state: {
          projects: data.projects,
          projectNames: data.projectNames,
          planLinks: data.planLinks,
          tagRules: data.tagRules,
        },
        projectMD: cost.projectMD,
        today: todayIso(),
      }),
    [sources, data.projects, data.projectNames, data.planLinks, data.tagRules, cost.projectMD],
  );

  // THE GROUP IS REMEMBERED BY A MEMBER, NOT BY ITS ID. A group's id is built
  // from its members, so linking a plan on the Links view renames it; held by
  // id, the Burn view would drop back to the first group after every link.
  const [groupAnchor, setGroupAnchor] = useState<string | null>(null);
  const [planChoice, setPlanChoice] = useState<string | null>(null);
  const selectedGroupId =
    (groupAnchor !== null
      ? model.groups.find((g) => holdsAnchor(g.group, groupAnchor))?.group.id
      : undefined) ??
    model.groups[0]?.group.id ??
    null;
  const selectGroup = (id: string) => {
    const row = model.groups.find((g) => g.group.id === id);
    if (row) setGroupAnchor(anchorOf(row.group));
  };
  const selectedPlanId =
    model.plans.find((p) => p.id === planChoice)?.id ?? model.plans[0]?.id ?? null;

  // First paint, before any answer: nothing to assert yet. A refresh keeps the
  // sources it holds, so this shows only when there are none.
  if (status === 'loading' && sources === null) {
    return (
      <p className="plans-status page-inset" role="status">
        Reading the imported plans…
      </p>
    );
  }

  if (status === 'error' && sources === null) {
    return (
      <div className="plans-status page-inset">
        <Banner
          type="critical"
          title="The imported plans could not be read."
          detail={error?.message}
          action={
            <Button variant="secondary" onClick={refresh}>
              Try again
            </Button>
          }
        />
      </div>
    );
  }

  if (model.planImport === null && model.devopsImport === null) {
    return (
      <PlansEmpty
        canEdit={canEdit}
        importSource={importSource}
        names={matchNames(data.projectNames, data.projects)}
        rules={data.tagRules}
      />
    );
  }

  const head =
    view === 'timeline'
      ? timelineHead(model, selectedPlanId)
      : view === 'links'
        ? linksHead(model, canEdit)
        : burnHead(model);

  return (
    <>
      <PlansHero
        model={model}
        canEdit={canEdit}
        importSource={importSource}
        onViewChange={setView}
      />

      <div className="plans-head page-inset">
        <SectionHead title={head.title} note={head.note} />
        <SegSwitch
          label="Plans view"
          options={PLANS_VIEWS}
          value={view}
          onChange={(v) => setView(parsePlansView(v))}
        />
      </div>

      {view === 'timeline' ? (
        <PlanTimeline model={model} selectedPlanId={selectedPlanId} onSelectPlan={setPlanChoice} />
      ) : view === 'links' ? (
        <PlanLinks
          model={model}
          projects={data.projects}
          planLinks={data.planLinks}
          canEdit={canEdit}
          selectedPlanId={selectedPlanId}
          onSelectPlan={setPlanChoice}
          onLink={linkPlan}
          onUnlink={unlinkPlan}
          report={
            <MatchReport
              model={model}
              canEdit={canEdit}
              onSetRule={setTagRule}
              onRemoveRule={removeTagRule}
            />
          }
        />
      ) : (
        <PlanBurn model={model} selectedGroupId={selectedGroupId} onSelectGroup={selectGroup} />
      )}
    </>
  );
}

export default Plans;
