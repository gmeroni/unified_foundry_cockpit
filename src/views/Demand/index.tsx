'use client';

// Demand view — T4 project estimates (editable) + attributes, and the T3
// demand-by-skill rollup. Owns: this file, ProjectCard, ProjectAttributeBar,
// ProjectEstimateGrid, DemandRollup, demand.css.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '@/domain/types';
import { estimatedQuartersByProject } from '@/engine';
import { formatMoney, formatSignedMoney } from '@/lib/format';
import { useCost, useData, useKnownWoCodes } from '@/state/hooks';
import { useSelectedQuarter } from '@/state/quarter';
import { useStore } from '@/state/store';
import { Button, DownloadIcon, EmptyState, Select } from '@/components/ui';
import { announce } from '@/components/announce';
import { ProjectCard } from './ProjectCard';
import { DemandSummaryDrawer } from './DemandSummaryDrawer';
import { CombinedTeamModal } from './CombinedTeamModal';
import { ProjectsSummaryDialog } from './ProjectsSummaryDialog';
import type { AmountLens } from '@/derive/estimateSplit';
import {
  isContractedIn,
  projectEstimateSplit,
  reducesNetPipeline,
  woFor,
  woLabel,
} from '@/derive/project';

const FILTER_ALL = 'all';

export function Demand() {
  const data = useData();
  const cost = useCost();
  const { selectedQuarter } = useSelectedQuarter();
  const addProject = useStore((s) => s.addProject);
  // Projects open COLLAPSED by default — the page is a long list, so a compact
  // overview beats a wall of expanded grids. Seed from whatever projects exist
  // at first render…
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(
    () => new Set(data.projects.map((p) => p.id)),
  );
  // …and, because projects can arrive after mount (file-persistence bootstrap),
  // collapse-all ONCE the first time the list becomes non-empty. The ref guard
  // keeps this from re-collapsing after the user expands cards.
  const didInitCollapse = useRef(data.projects.length > 0);
  useEffect(() => {
    if (didInitCollapse.current || data.projects.length === 0) return;
    didInitCollapse.current = true;
    setCollapsedIds(new Set(data.projects.map((p) => p.id)));
  }, [data.projects]);
  // The just-added project to scroll into view + focus (cleared once handled).
  const [pendingScrollId, setPendingScrollId] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>(FILTER_ALL);
  // On-the-fly team merge: projects hand-picked (via each collapsed card's "+")
  // to preview a combined team composition. Nothing is persisted.
  const [mergeIds, setMergeIds] = useState<Set<string>>(new Set());
  const [mergeOpen, setMergeOpen] = useState(false);
  // The projects-summary export dialog (table of the currently-visible projects).
  const [summaryOpen, setSummaryOpen] = useState(false);

  const toggleMerge = useCallback((id: string) => {
    setMergeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const clearMerge = useCallback(() => setMergeIds(new Set()), []);

  const toggleCollapsed = useCallback((id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const collapseAll = () => setCollapsedIds(new Set(data.projects.map((p) => p.id)));
  const expandAll = () => setCollapsedIds(new Set());

  const allCollapsed = data.projects.length > 0 && collapsedIds.size >= data.projects.length;
  const allExpanded = collapsedIds.size === 0;

  // Filter options: status buckets + one entry per Work Order.
  const filterOptions = useMemo(
    () => [
      { value: FILTER_ALL, label: 'All projects' },
      { value: 'pipeline', label: 'Pipeline (uncontracted)' },
      { value: 'contracted', label: 'Contracted (any WO)' },
      { value: 'descoped', label: 'Descoped' },
      ...data.sows.map((s) => ({
        value: `wo:${s.code}`,
        label: woLabel(s.code, s.label),
      })),
    ],
    [data.sows],
  );

  // Default lens for the summary export: match the page filter (pipeline / a WO),
  // otherwise start on pipeline. The user can change it in the modal's dropdown.
  const initialLens = useMemo<AmountLens>(() => {
    if (filter.startsWith('wo:')) return { kind: 'wo', code: filter.slice(3) };
    return { kind: 'pipeline' };
  }, [filter]);

  // projectId -> quarters with a priced (fte>0) cell. Drives both the "pipeline"
  // dropdown test AND the selected-quarter scoping below.
  const estimatedByProject = useMemo(
    () => estimatedQuartersByProject(data.estimates, data.estimateRows),
    [data.estimates, data.estimateRows],
  );

  // The page is scoped to the selected quarter: hide projects whose effort is
  // entirely in OTHER quarters. Projects with no effort yet (new/empty) always
  // show so they can be built up.
  const inSelectedQuarter = useCallback(
    (id: string) => {
      const qs = estimatedByProject.get(id);
      return !qs || qs.size === 0 || qs.has(selectedQuarter);
    },
    [estimatedByProject, selectedQuarter],
  );

  // Known WO codes — used to tell a "credited to a WO" descoped project (its
  // estimate lands on that WO's contracted value) from an uncredited one (still
  // a net-pipeline reduction, so it belongs under the Pipeline filter).
  const knownWo = useKnownWoCodes();

  const visibleProjects = useMemo(() => {
    // Newest first: sort by creation date desc, breaking ties on order desc.
    const byNewest = (a: Project, b: Project) =>
      Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.order - a.order;
    return data.projects
      .filter((p) => {
        if (!inSelectedQuarter(p.id)) return false; // quarter scope (all filters)
        if (filter === FILTER_ALL) return true;
        if (filter === 'descoped') return p.descoped;
        if (p.descoped) {
          // A descoped project not yet credited to a WO still reduces net
          // pipeline (removed opportunity), so it shows under Pipeline; credited
          // ones (their € lands on a WO) and the Contracted / WO views exclude it.
          return filter === 'pipeline' && reducesNetPipeline(p, knownWo);
        }
        // The page is scoped to the selected quarter, so the status filters
        // describe THAT quarter's state — not the project's other quarters. A
        // project contracted for the selected quarter but with an uncontracted
        // tail in a later quarter is "contracted" here, not "pipeline".
        if (filter === 'contracted') return isContractedIn(p, selectedQuarter);
        if (filter === 'pipeline') {
          const qs = estimatedByProject.get(p.id);
          return !!qs && qs.has(selectedQuarter) && !isContractedIn(p, selectedQuarter);
        }
        if (filter.startsWith('wo:')) {
          return woFor(p, selectedQuarter) === filter.slice(3);
        }
        return true;
      })
      .sort(byNewest);
  }, [data.projects, estimatedByProject, inSelectedQuarter, filter, knownWo, selectedQuarter]);

  // The merge selection is scoped to what is on screen: a project the active
  // filter or quarter now hides drops out of it. DERIVED rather than pruned in
  // an effect — the effect version left one render where a hidden project still
  // counted toward "can combine", and `mergeIds` itself can keep the raw picks
  // so re-widening the filter brings them back.
  const visibleMergeIds = useMemo(() => {
    if (mergeIds.size === 0) return mergeIds;
    const visible = new Set(visibleProjects.map((p) => p.id));
    const next = new Set<string>();
    for (const id of mergeIds) if (visible.has(id)) next.add(id);
    return next.size === mergeIds.size ? mergeIds : next;
  }, [mergeIds, visibleProjects]);

  // Stable array for the modal / demand hook (identity changes only on toggle).
  const mergeIdList = useMemo(() => [...visibleMergeIds], [visibleMergeIds]);
  const canCombine = mergeIdList.length >= 2;

  // If the picked set drops below 2 while the popup is open (cleared, filtered
  // away), close it — there's nothing left to merge.
  if (mergeOpen && !canCombine) setMergeOpen(false);

  // How many projects the quarter scope hides (for the header note).
  const hiddenByQuarter = useMemo(
    () => data.projects.filter((p) => !inSelectedQuarter(p.id)).length,
    [data.projects, inSelectedQuarter],
  );

  // Reset a stale filter (e.g. its Work Order was deleted) so the Select never
  // shows a value that's no longer an option. During render: an effect would
  // let the list paint once filtered by a WO that no longer exists.
  if (filter !== FILTER_ALL && !filterOptions.some((o) => o.value === filter)) {
    setFilter(FILTER_ALL);
  }

  // ANNOUNCE THE FILTER, because changing it silently rewrites the list of cards
  // that exists — the whole page, as far as a screen reader is concerned — and
  // the only thing that moves is a <select> the user is already standing on.
  //
  // AN EFFECT AND NOT THE onChange HANDLER, which is the opposite of the choice
  // made for the quarter in AppShell, and the difference is the count. The
  // useful sentence is "N of M", and N does not exist until `visibleProjects`
  // has been recomputed for the new filter — the handler runs a render too
  // early and would have to duplicate the whole predicate above to know it.
  //
  // Announcing the filter's PROGRAMMATIC changes as well is a feature here, not
  // the accident it would have been for the quarter: `setFilter(FILTER_ALL)`
  // above and in `handleAddProject` both change the visible list without the
  // user touching the control, which is exactly the case that needs saying out
  // loud. What must NOT announce is the count moving on its own — adding a
  // project, editing an estimate into or out of the quarter — so the ref gates
  // on the filter and the length is only ever read once that has changed.
  const announcedFilter = useRef(filter);
  useEffect(() => {
    if (announcedFilter.current === filter) return;
    announcedFilter.current = filter;
    const label = filterOptions.find((o) => o.value === filter)?.label ?? 'All projects';
    const n = visibleProjects.length;
    announce(`${label}. Showing ${n} of ${data.projects.length} project${n === 1 ? '' : 's'}.`);
  }, [filter, filterOptions, visibleProjects.length, data.projects.length]);

  // Add a project, then jump to it (newest-first, so it renders at the top) and
  // focus its name so it can be renamed straight away.
  const handleAddProject = () => {
    const project = addProject('New project');
    setFilter(FILTER_ALL); // make sure the new card is visible under any active filter
    setCollapsedIds((prev) => {
      // Ensure the new card is expanded even if "Collapse all" was active.
      if (!prev.has(project.id)) return prev;
      const next = new Set(prev);
      next.delete(project.id);
      return next;
    });
    setPendingScrollId(project.id);
  };

  useEffect(() => {
    if (!pendingScrollId) return;
    const el = document.getElementById(`project-card-${pendingScrollId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const name = el.querySelector<HTMLInputElement>('.attr-bar__name');
      name?.focus({ preventScroll: true });
      name?.select();
    }
    // Clearing the trigger here is the point of the effect: it fires once per
    // add, does a DOM scroll+focus, then disarms itself.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot trigger, see above
    setPendingScrollId(null);
  }, [pendingScrollId]);

  const filtered = filter !== FILTER_ALL;
  // Scope the demand rollup to the visible projects when a filter is active
  // (undefined = all projects). Memoized so the rollup's demand memo stays stable.
  const rollupProjectIds = useMemo(
    () => (filtered ? visibleProjects.map((p) => p.id) : undefined),
    [filtered, visibleProjects],
  );

  // Selected-quarter roll-up across the VISIBLE projects: each project's Estimate
  // share for this quarter (the same prorated figure its per-quarter chip shows)
  // and its Actual, so the header reads "how much of the estimate lands in Q…".
  const quarterTotals = useMemo(() => {
    let estimate = 0;
    let actual = 0;
    let withEstimate = 0;
    for (const p of visibleProjects) {
      const byQuarter = cost.projectCostByQuarter.get(p.id);
      actual += byQuarter?.get(selectedQuarter) ?? 0;
      if (p.clientEstimate != null) {
        withEstimate += 1;
        estimate += projectEstimateSplit(p, cost).estimateByQuarter.get(selectedQuarter) ?? 0;
      }
    }
    return { estimate, actual, variance: estimate - actual, withEstimate };
  }, [visibleProjects, cost, selectedQuarter]);

  return (
    <div className="demand">
      <header className="demand__header">
        <div className="demand__header-row">
          <h1>Project Estimates</h1>
          <div className="demand__header-tools">
            <div className="demand__filter">
              <span className="demand__filter-label">Show</span>
              <Select
                size="sm"
                value={filter}
                onChange={setFilter}
                options={filterOptions}
                ariaLabel="Filter projects"
              />
              <span className="demand__filter-count num">
                {visibleProjects.length} of {data.projects.length}
              </span>
              <span
                className="demand__scope"
                title={`Scoped to ${selectedQuarter} (set from the top bar). Projects with no ${selectedQuarter} effort are hidden.`}
              >
                <span className="demand__scope-q num">{selectedQuarter}</span>
                {hiddenByQuarter > 0 && (
                  <span className="demand__scope-hidden num">{hiddenByQuarter} hidden</span>
                )}
              </span>
            </div>
            <div className="demand__header-actions">
              <Button
                variant="subtle"
                size="sm"
                onClick={collapseAll}
                disabled={data.projects.length === 0 || allCollapsed}
              >
                Collapse all
              </Button>
              <Button variant="subtle" size="sm" onClick={expandAll} disabled={allExpanded}>
                Expand all
              </Button>
              <Button
                variant="subtle"
                size="sm"
                onClick={() => setSummaryOpen(true)}
                disabled={data.projects.length === 0}
                title="Export a summary of pipeline or Work-Order amounts"
              >
                <DownloadIcon /> Export
              </Button>
              <Button onClick={handleAddProject}>Add project</Button>
            </div>
          </div>
        </div>
      </header>

      <p className="demand__hint">
        Each project sets its own month horizon — extend or trim its columns from the project’s own
        controls, and price each spanned quarter to a Work Order below. The list is scoped to{' '}
        <strong>{selectedQuarter}</strong> (set from the top bar); projects with no effort that
        quarter are hidden.
      </p>

      {visibleProjects.length > 0 && (
        <section
          className="quarter-estimate"
          aria-label={`${selectedQuarter} estimate summary across the projects in view`}
        >
          <div className="quarter-estimate__lead">
            <span className="quarter-estimate__q num">{selectedQuarter}</span>
            <span className="quarter-estimate__caption">
              across {visibleProjects.length} project{visibleProjects.length === 1 ? '' : 's'} in
              view
            </span>
          </div>
          <div className="quarter-estimate__figs">
            <div className="qe-fig qe-fig--primary">
              <span className="qe-fig__label">Estimate</span>
              <span
                className="qe-fig__value num"
                title="Sum of each project's estimate share for this quarter (matches the per-quarter chips)."
              >
                {formatMoney(quarterTotals.estimate)}
              </span>
            </div>
            <div className="qe-fig">
              <span className="qe-fig__label">Actual</span>
              <span className="qe-fig__value num">{formatMoney(quarterTotals.actual)}</span>
            </div>
            <div className="qe-fig">
              <span className="qe-fig__label">Variance</span>
              <span
                className={
                  'qe-fig__value num' +
                  (quarterTotals.variance >= 0
                    ? ' qe-fig__value--surplus'
                    : ' qe-fig__value--deficit')
                }
              >
                {formatSignedMoney(quarterTotals.variance)}
              </span>
            </div>
          </div>
        </section>
      )}

      {data.projects.length === 0 ? (
        <EmptyState
          title="No projects yet"
          hint="Add a project to start building T4 role estimates."
          action={<Button onClick={handleAddProject}>Add project</Button>}
        />
      ) : visibleProjects.length === 0 ? (
        <EmptyState
          title={
            filter === FILTER_ALL
              ? `No projects with effort in ${selectedQuarter}`
              : 'No projects match this filter'
          }
          hint={
            filter === FILTER_ALL
              ? 'Switch quarters from the top bar to see projects staffed in another quarter.'
              : 'Try a different filter, or switch quarters from the top bar.'
          }
          action={
            filter === FILTER_ALL ? undefined : (
              <Button variant="subtle" onClick={() => setFilter(FILTER_ALL)}>
                Clear filter
              </Button>
            )
          }
        />
      ) : (
        <div className="demand__projects">
          {visibleProjects.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              collapsed={collapsedIds.has(project.id)}
              onToggleCollapsed={() => toggleCollapsed(project.id)}
              mergeSelected={mergeIds.has(project.id)}
              onToggleMerge={() => toggleMerge(project.id)}
            />
          ))}
        </div>
      )}

      <DemandSummaryDrawer projectIds={rollupProjectIds} />

      {mergeIds.size > 0 && (
        <div className="merge-bar" role="region" aria-label="Combined team selection">
          <span className="merge-bar__count num">{mergeIds.size} selected</span>
          <span className="merge-bar__hint">
            {canCombine ? 'Preview the merged team' : 'Pick at least one more project'}
          </span>
          <div className="merge-bar__actions">
            <Button variant="subtle" size="sm" onClick={clearMerge}>
              Clear
            </Button>
            <Button size="sm" disabled={!canCombine} onClick={() => setMergeOpen(true)}>
              Combine team
            </Button>
          </div>
        </div>
      )}

      {mergeOpen && (
        <CombinedTeamModal open onClose={() => setMergeOpen(false)} projectIds={mergeIdList} />
      )}

      {/* Mounted only while open — the lens then starts from the page filter
          by construction, rather than being reseeded by an effect. */}
      {summaryOpen && (
        <ProjectsSummaryDialog
          open
          onClose={() => setSummaryOpen(false)}
          projects={data.projects}
          sows={data.sows}
          initialLens={initialLens}
        />
      )}
    </div>
  );
}

export default Demand;
