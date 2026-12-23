'use client';

// Delivery Monitor (/plans; it was Delivery plans) -- DevOps effort read against
// the cockpit's quotations. Its one setting, the story-point conversion, is on
// /plans/settings.
// Read-only except for the imports, the tag rules and the burn archive.
//
// IT READS THE MONITOR FEED, NOT THE COCKPIT STORE (A3). The projects arrive as
// their quoted fields and quoted man-days only (src/domain/monitor.ts), from
// GET /api/monitor through useMonitorFeed(); the page has no access to a rate,
// a euro or a person, because none was sent. A tag ruling, an archive and a
// restore are feed ops: shown at once, saved by POST /api/monitor one by one.
//
// VIEWS UNDER ONE HERO, the Team page's arrangement (src/features/team):
//   burn      one row per project name, the selected one's burn-up chart
//   mapping   which DevOps tag counts under which project name
// The view is in the URL (`?view=`), written with `router.replace` and
// `scroll: false`, with a local copy so the switch moves before the navigation
// answers. src/features/team/index.tsx carries the full argument; it holds here
// unchanged.
//
// ONE MODEL, BUILT HERE (plansModel.ts). The hero's claim and the ledger read
// the same groups, so they cannot disagree.
//
// THE SOURCES ARE NOT THE FEED. DevOps extracts live in `source_import` and
// arrive through usePlanSources(); the settings and the quotations arrive
// through the feed. Two reads, so either can fail alone, and the page waits for
// both before it asserts anything.
//
// SELECTION IS HELD HERE, not in the views, so switching between Burn and
// Mapping keeps the group you were reading. A selection that a re-import made
// stale falls back to the first row rather than to nothing.
//
// THE PAGE IS A FRAGMENT: hero, head, then the view's own blocks, all direct
// children of <main>, for the reason src/features/team/index.tsx gives (the
// `.shell:has(.layout)` widening rule is a direct-child selector).
//
// `canEdit` IS A HINT, computed by the server page from the session's grants. It
// hides the Import control, the rulings and the archive from viewers. The
// authority is the endpoints: POST /api/plans and POST /api/monitor refuse a
// viewer.

import { useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Banner, Button, PageHero, SectionHead, SegSwitch } from '@/components/ui';
import { todayIso } from '@/derive/workOrderTerm';
import { useMonitorFeed } from '@/state/monitorFeedClient';
import { usePlanSources } from '@/features/plans/state/planSources';
import { PlanBurn } from './PlanBurn';
import { burnHead } from './burnModel';
import { matchNames } from '@/engine/devopsMatch';
import { PlansEmpty } from './PlansEmpty';
import { PlansHero } from './PlansHero';
import type { MonitorProject } from '@/domain/monitor';
import type { DeliveryGroup } from '@/domain/plan';
import type { ID } from '@/domain/types';
import { buildPlansModel } from './plansModel';
import { PLANS_VIEWS, parsePlansView, plansHref, type PlansView } from './plansView';
import { MappingView } from './MappingView';
import { mappingHead } from './mappingModel';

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

const EMPTY_MD: Map<ID, number> = new Map();

/**
 * The feed's quoted man-days as the id -> man-days map the models read. A
 * project with no quote is left out, never 0: the engine reads absent as
 * "not quoted" (src/engine/burn.ts `groupTotals`).
 */
function quotedMDOf(projects: readonly MonitorProject[] | undefined): Map<ID, number> {
  if (projects === undefined) return EMPTY_MD;
  const out = new Map<ID, number>();
  for (const p of projects) if (p.quotedMD !== null) out.set(p.id, p.quotedMD);
  return out;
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
  const monitor = useMonitorFeed();
  const { feed, apply } = monitor;
  const setTagRule = (tag: string, projectName: string | null) =>
    apply({ op: 'tagRule.set', tag, projectName });
  const removeTagRule = (tag: string) => apply({ op: 'tagRule.remove', tag });
  const archiveNames = (names: string[]) =>
    names.forEach((projectName) => apply({ op: 'archive.add', projectName }));
  const restoreNames = (names: string[]) =>
    names.forEach((projectName) => apply({ op: 'archive.remove', projectName }));

  // The projects list changes only when the server sends a new feed, so the map
  // is rebuilt per feed, not per settings change.
  const projects = feed?.projects;
  const projectMD = useMemo(() => quotedMDOf(projects), [projects]);

  const model = useMemo(
    () =>
      feed === null
        ? null
        : buildPlansModel({
            sources,
            state: feed,
            projectMD,
            today: todayIso(),
          }),
    [sources, feed, projectMD],
  );

  // THE GROUP IS REMEMBERED BY A MEMBER, NOT BY ITS ID. A group's id is built
  // from its members, so a rename moves it; held by id, the Burn view would drop
  // back to the first group after every rename.
  const [groupAnchor, setGroupAnchor] = useState<string | null>(null);
  const groups = model?.groups ?? [];
  const selectedGroupId =
    (groupAnchor !== null
      ? groups.find((g) => holdsAnchor(g.group, groupAnchor))?.group.id
      : undefined) ??
    groups[0]?.group.id ??
    null;
  const selectGroup = (id: string) => {
    const row = groups.find((g) => g.group.id === id);
    if (row) setGroupAnchor(anchorOf(row.group));
  };

  // First paint, before any answer: nothing to assert yet. A refresh keeps the
  // sources it holds, so this shows only when there are none. It renders the
  // page's own hero shape (eyebrow, h1, no figures) so the h1 and the frame sit
  // where they will once loaded; a one-line status collapsed the page and gave
  // the heading back ~50ms later on every visit.
  if (
    (status === 'loading' && sources === null) ||
    (monitor.status === 'loading' && feed === null)
  ) {
    return (
      <>
        <PageHero
          register="compact"
          eyebrow="Delivery Monitor"
          headline="Reading the imported DevOps extract…"
        />
        <p className="sr-live" role="status">
          {sources === null ? 'Reading the imported plans…' : 'Reading the quotations…'}
        </p>
      </>
    );
  }

  if (status === 'error' && sources === null) {
    return (
      <>
        <PageHero
          register="compact"
          eyebrow="Delivery Monitor"
          headline="The imported DevOps extract could not be read"
        />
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
      </>
    );
  }

  if (model === null || feed === null) {
    return (
      <>
        <PageHero
          register="compact"
          eyebrow="Delivery Monitor"
          headline="The quotations could not be read"
        />
        <div className="plans-status page-inset">
          <Banner
            type="critical"
            title="Delivery Monitor's quotations and settings could not be read."
            detail={monitor.error?.message}
            action={
              <Button variant="secondary" onClick={monitor.refresh}>
                Try again
              </Button>
            }
          />
        </div>
      </>
    );
  }

  if (model.devopsImport === null) {
    return (
      <PlansEmpty
        canEdit={canEdit}
        importSource={importSource}
        names={matchNames(feed.projectNames, feed.projects)}
        rules={feed.tagRules}
      />
    );
  }

  const head = view === 'mapping' ? mappingHead(model) : burnHead(model);

  return (
    <>
      <PlansHero model={model} canEdit={canEdit} importSource={importSource} />

      <div className="plans-head page-inset">
        <SectionHead title={head.title} note={head.note} />
        <SegSwitch
          label="Delivery Monitor view"
          options={PLANS_VIEWS}
          value={view}
          onChange={(v) => setView(parsePlansView(v))}
        />
      </div>

      {view === 'mapping' ? (
        <MappingView
          model={model}
          projects={feed.projects}
          projectMD={projectMD}
          canEdit={canEdit}
          onSetRule={setTagRule}
          onRemoveRule={removeTagRule}
        />
      ) : (
        <PlanBurn
          model={model}
          selectedGroupId={selectedGroupId}
          onSelectGroup={selectGroup}
          canEdit={canEdit}
          onArchive={archiveNames}
          onRestore={restoreNames}
        />
      )}
    </>
  );
}

export default Plans;
