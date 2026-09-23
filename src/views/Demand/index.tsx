'use client';

// Demand view — T4 project estimates (editable) + attributes, and the T3
// demand-by-skill rollup. Owns: this file, ProjectCard, ProjectAttributeBar,
// ProjectEstimateGrid, DemandRollup, demand.css.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '@/domain/types';
import { estimatedQuartersByProject, quarterMonths } from '@/engine';
import { formatMoney, formatSignedMoney } from '@/lib/format';
import { useDebouncedValue } from '@/lib/useDebouncedValue';
import { useCost, useData, useKnownWoCodes } from '@/state/hooks';
import { useSelectedQuarter } from '@/state/quarter';
import { useStore } from '@/state/store';
import { Button, DownloadIcon, EmptyState, Select } from '@/components/ui';
import { announce } from '@/components/announce';
import { ProjectCard } from './ProjectCard';
import { partitionBySection } from './projectSections';
import {
  comparatorFor,
  matchesQuery,
  normalizeQuery,
  SORT_OPTIONS,
  type SortKey,
} from './projectFinder';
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

// How long the search box waits before it moves the page. See useDebouncedValue
// for why this exists at all: the query scopes the money band and the demand
// rollup, not just the card list.
const SEARCH_DEBOUNCE_MS = 200;

export function Demand() {
  const data = useData();
  const cost = useCost();
  const { selectedQuarter, setSelectedQuarter } = useSelectedQuarter();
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
  // Free-text search. NOT quarter-scoped — it reaches the projects the quarter
  // scope hides, which is the only reason it earns its place.
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('newest');
  // On-the-fly team merge: projects hand-picked (via each collapsed card's "+")
  // to preview a combined team composition. Nothing is persisted.
  const [mergeIds, setMergeIds] = useState<Set<string>>(new Set());
  const [mergeOpen, setMergeOpen] = useState(false);
  // The projects-summary export dialog (table of the currently-visible projects).
  const [summaryOpen, setSummaryOpen] = useState(false);
  // The archived shelf starts CLOSED, and its cards are not mounted until it
  // opens. That is the whole reason archiving is worth having: the point is to
  // stop looking at these, so the default cannot be a screenful of them.
  const [archiveOpen, setArchiveOpen] = useState(false);
  // The shelf keeps its OWN expansion set, and it is the mirror image of
  // `collapsedIds`: that one lists what is explicitly collapsed (so the default
  // is expanded, seeded shut at mount), this one lists what is explicitly
  // expanded (so the default is collapsed, for ever).
  //
  // Sharing `collapsedIds` looked simpler and was wrong. You reach the Archive
  // button by expanding the card, so a just-archived project is by definition
  // NOT in `collapsedIds` -- it would land on the shelf fully open, grid and
  // all, which is the opposite of putting something away.
  const [shelfExpandedIds, setShelfExpandedIds] = useState<Set<string>>(new Set());
  const toggleShelfExpanded = useCallback((id: string) => {
    setShelfExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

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

  // The query the page actually runs on: settled, not per-keystroke. See
  // useDebouncedValue — this value scopes the money band and the demand rollup,
  // so letting it change on every character makes the quarter's € a typing
  // artifact and fires one screen-reader announcement per letter.
  const debouncedQuery = useDebouncedValue(query, SEARCH_DEBOUNCE_MS);
  const normalizedQuery = useMemo(() => normalizeQuery(debouncedQuery), [debouncedQuery]);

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
        // ARCHIVED FIRST, and unconditionally: this array feeds the demand
        // rollup, the Estimate/Actual/Variance band and the merge selection,
        // all of which mean "the plan". A shelved project is in none of them,
        // under any filter. It is listed in its own section at the foot of the
        // page instead, so it is out of the way rather than out of reach.
        if (p.archived) return false;
        if (!matchesQuery(p, normalizedQuery)) return false; // search (all quarters)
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
    // THE SORT STAYS `byNewest` even when the user has picked another order, and
    // that is not an oversight. `quarterTotals` folds `estimate +=` / `actual +=`
    // in this array's iteration order, and float addition is not associative — so
    // re-sorting here could move the quarter's Estimate in its last bits, and the
    // surplus/deficit colour class is chosen from that raw float. The user's sort
    // is applied downstream, to arrays nothing sums.
  }, [
    data.projects,
    estimatedByProject,
    inSelectedQuarter,
    filter,
    knownWo,
    normalizedQuery,
    selectedQuarter,
  ]);

  // The user's chosen order, applied to DISPLAY arrays only. `comparatorFor`
  // says why this must never be written back to `project.order`: that field
  // drives the cost engine's baseline cutoff, and reordering it reprices
  // projects the user never touched.
  const comparator = useMemo(() => comparatorFor(sortKey), [sortKey]);

  // Sections for the selected quarter — ONLY under "All projects".
  //
  // Under a narrower filter the page renders one flat list, because sectioning
  // there would contradict the control above it: the Pipeline filter admits an
  // uncredited descoped project on purpose (it still reduces net pipeline), and
  // filing that project under a "Descoped" heading while the dropdown reads
  // "Pipeline (uncontracted)" states two opposite facts about it on one screen.
  // A `wo:` filter is a single bucket by definition and would render three
  // empty headings.
  const showSections = filter === FILTER_ALL;
  const sections = useMemo(
    () =>
      showSections
        ? partitionBySection(
            [...visibleProjects].sort(comparator),
            selectedQuarter,
            estimatedByProject,
          )
        : [],
    [showSections, visibleProjects, comparator, selectedQuarter, estimatedByProject],
  );
  const flatProjects = useMemo(
    () => (showSections ? [] : [...visibleProjects].sort(comparator)),
    [showSections, visibleProjects, comparator],
  );

  // THE POINT OF THE WHOLE PAGE CHANGE: the projects the quarter scope hides.
  //
  // This used to be a number in the header and nothing else — the page told you
  // an estimate existed and gave you no way to reach it. Search applies here
  // too, so typing a name finds a project staffed in a quarter you are not
  // looking at. It is deliberately NOT part of `visibleProjects`: nothing in
  // this array may enter the demand rollup, the Estimate/Actual/Variance band,
  // or the combined-team selection, all of which mean "this quarter".
  const otherQuarterProjects = useMemo(
    () =>
      data.projects
        .filter((p) => !p.archived && !inSelectedQuarter(p.id) && matchesQuery(p, normalizedQuery))
        .sort(comparator),
    [data.projects, inSelectedQuarter, normalizedQuery, comparator],
  );

  // The shelf. DELIBERATELY NOT QUARTER-SCOPED, unlike every other list on
  // this page: quarter scope is a planning question, and an archived project
  // has left the plan. Scoping it would hide a shelved project behind whichever
  // quarter it used to run in — and since archiving also removes its months
  // from the global horizon, that quarter may no longer be offered in the
  // picker at all, which would make it unreachable rather than tucked away.
  //
  // Search still applies, so a name finds it. The page filter does NOT: those
  // buckets (pipeline / contracted / a WO) all describe a project's place in
  // the plan, and an archived project has none.
  const archivedProjects = useMemo(
    () =>
      data.projects.filter((p) => p.archived && matchesQuery(p, normalizedQuery)).sort(comparator),
    [data.projects, normalizedQuery, comparator],
  );

  // Everything still in the plan. The denominator of "N of M" — saying "3 of
  // 12" on a page that can only ever show 9 of them reads as a bug — and the
  // source for the summary export, which is a client-facing artefact and must
  // not carry a project nobody expects to happen.
  const liveProjects = useMemo(() => data.projects.filter((p) => !p.archived), [data.projects]);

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

  // The name at the top of the list, for the sort announcement.
  const firstDisplayed = showSections
    ? (sections[0]?.projects[0]?.name ?? otherQuarterProjects[0]?.name)
    : (flatProjects[0]?.name ?? otherQuarterProjects[0]?.name);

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
  //
  // SEARCH AND SORT JOIN THE SAME GATE rather than getting their own announcers.
  // The ref holds the CONTROLS — filter, the settled query, the sort key — so the
  // rule above survives intact: none of them moves when a project is added or an
  // estimate crosses the quarter boundary. Gating on the DEBOUNCED query and not
  // the raw one matters for the same reason the debounce exists; per-keystroke
  // announcements are the interruption this whole comment is about.
  //
  // Sort announces the new ORDER and the new first item, not a count: membership
  // did not change, so "Showing N of M" would be a sentence about nothing, and
  // the count-bearing shape stays unambiguous by being reserved for the two
  // controls that really do change what is on the page.
  const announcedControls = useRef({ filter, query: normalizedQuery, sortKey });
  useEffect(() => {
    const prev = announcedControls.current;
    if (prev.filter === filter && prev.query === normalizedQuery && prev.sortKey === sortKey) {
      return;
    }
    const sortOnly = prev.filter === filter && prev.query === normalizedQuery;
    announcedControls.current = { filter, query: normalizedQuery, sortKey };
    if (sortOnly) {
      const order = SORT_OPTIONS.find((o) => o.value === sortKey)?.label ?? 'Newest';
      announce(
        firstDisplayed ? `Sorted by ${order}. ${firstDisplayed} first.` : `Sorted by ${order}.`,
      );
      return;
    }
    const label = filterOptions.find((o) => o.value === filter)?.label ?? 'All projects';
    const n = visibleProjects.length;
    const elsewhere = otherQuarterProjects.length;
    announce(
      `${label}. Showing ${n} of ${data.projects.length} project${n === 1 ? '' : 's'}.` +
        (elsewhere > 0 ? ` ${elsewhere} more in other quarters.` : ''),
    );
  }, [
    filter,
    normalizedQuery,
    sortKey,
    filterOptions,
    firstDisplayed,
    visibleProjects.length,
    otherQuarterProjects.length,
    data.projects.length,
  ]);

  // Add a project, then jump to it (newest-first, so it renders at the top) and
  // focus its name so it can be renamed straight away.
  const handleAddProject = () => {
    // The quarter you are LOOKING AT, not the default capacity quarter: a card
    // whose columns are three months you are not planning is three trims and
    // three extends before you can type a number into it.
    const project = addProject('New project', selectedQuarter);
    setFilter(FILTER_ALL); // make sure the new card is visible under any active filter
    // Same hazard as the filter, one control along: a new project is named
    // "New project", so adding one while a search is typed would create a card
    // that does not match and cannot be seen — and the scroll-and-focus below
    // would silently no-op against an element that was never rendered.
    setQuery('');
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

  // Scope the demand rollup to the visible projects when the page is narrowed
  // (undefined = all projects). Memoized so the rollup's demand memo stays stable.
  //
  // SEARCH COUNTS AS NARROWING, and missing that is the subtle way to break this
  // page: were this still `filter !== FILTER_ALL`, typing in the search box would
  // shrink the card list while the demand drawer underneath kept summing every
  // project in the quarter. One definition of "in view", used by both.
  const searching = normalizedQuery !== '';
  const scoped = filter !== FILTER_ALL || searching;
  const rollupProjectIds = useMemo(
    () => (scoped ? visibleProjects.map((p) => p.id) : undefined),
    [scoped, visibleProjects],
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
              <input
                type="search"
                className="demand__search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search projects…"
                aria-label="Search projects"
                title="Search names, descriptions and Work Order codes — across every quarter, not just this one."
              />
              <span className="demand__filter-label">Show</span>
              <Select
                size="sm"
                value={filter}
                onChange={setFilter}
                options={filterOptions}
                ariaLabel="Filter projects"
              />
              <span className="demand__filter-label">Sort</span>
              <Select
                size="sm"
                value={sortKey}
                onChange={(v) => setSortKey(v as SortKey)}
                options={
                  SORT_OPTIONS as unknown as { value: string; label: string; title?: string }[]
                }
                ariaLabel="Sort projects"
              />
              <span className="demand__filter-count num">
                {visibleProjects.length} of {liveProjects.length}
              </span>
              <span
                className="demand__scope"
                title={`Scoped to ${selectedQuarter} (set from the top bar). Projects staffed in other quarters are listed at the foot of the page.`}
              >
                <span className="demand__scope-q num">{selectedQuarter}</span>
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
        controls, and price each spanned quarter to a Work Order below. The cards are scoped to{' '}
        <strong>{selectedQuarter}</strong> (set from the top bar); anything staffed in another
        quarter is listed at the foot of the page, and search reaches all of them.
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
      ) : (
        <>
          {visibleProjects.length === 0 ? (
            <EmptyState
              title={
                searching
                  ? `Nothing matching that search in ${selectedQuarter}`
                  : filter === FILTER_ALL
                    ? `No projects with effort in ${selectedQuarter}`
                    : 'No projects match this filter'
              }
              hint={
                otherQuarterProjects.length > 0
                  ? 'There are matches in other quarters \u2014 they are listed below.'
                  : searching
                    ? 'No project in any quarter matches that search.'
                    : filter === FILTER_ALL
                      ? 'Switch quarters from the top bar to see projects staffed in another quarter.'
                      : 'Try a different filter, or switch quarters from the top bar.'
              }
              action={
                searching ? (
                  <Button variant="subtle" onClick={() => setQuery('')}>
                    Clear search
                  </Button>
                ) : filter === FILTER_ALL ? undefined : (
                  <Button variant="subtle" onClick={() => setFilter(FILTER_ALL)}>
                    Clear filter
                  </Button>
                )
              }
            />
          ) : showSections ? (
            sections.map(({ section, label, hint, projects }) => (
              <section
                key={section}
                className="demand__section"
                aria-labelledby={`demand-section-${section}`}
              >
                <div className="demand__section-head">
                  <h2 id={`demand-section-${section}`} className="demand__section-title">
                    {label}
                    <span className="demand__section-count num">{projects.length}</span>
                  </h2>
                  <p className="demand__section-hint">{hint}</p>
                </div>
                <div className="demand__projects">
                  {projects.map((project) => (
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
              </section>
            ))
          ) : (
            <div className="demand__projects">
              {flatProjects.map((project) => (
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

          {/* OUTSIDE the empty-state branch above, on purpose: a search that
              matches only projects staffed in other quarters must not land on
              "nothing found" with the answer hidden underneath it. That is the
              exact failure this section was added to end. */}
          {otherQuarterProjects.length > 0 && (
            <section
              className="demand__section demand__section--elsewhere"
              aria-labelledby="demand-section-elsewhere"
            >
              <div className="demand__section-head">
                <h2 id="demand-section-elsewhere" className="demand__section-title">
                  Estimated in other quarters
                  <span className="demand__section-count num">{otherQuarterProjects.length}</span>
                </h2>
                <p className="demand__section-hint">
                  No effort in {selectedQuarter}. Jump to the quarter a project runs in to edit it.
                </p>
              </div>
              <ul className="elsewhere">
                {otherQuarterProjects.map((project) => {
                  // CHRONOLOGICALLY, not lexically. A bare .sort() on quarter
                  // KEYS puts 'Q1.27' before 'Q4.26', so a project running
                  // Nov 26 - Jan 27 read "Q1.27 - Q4.26" and its Go-to button
                  // jumped to the far END of the range. Invisible while the
                  // seed spanned one quarter; the shift action makes a
                  // year-crossing horizon ordinary. Same trap the roster
                  // migration calls out in db/migrations/0003_resource_quarter.sql.
                  const quarters = [...(estimatedByProject.get(project.id) ?? [])].sort((a, b) =>
                    quarterMonths(a)[0].localeCompare(quarterMonths(b)[0]),
                  );
                  const first = quarters[0];
                  const horizon =
                    quarters.length > 1
                      ? `${first} \u2013 ${quarters[quarters.length - 1]}`
                      : first;
                  return (
                    <li key={project.id} className="elsewhere__row">
                      <span className="elsewhere__name">{project.name}</span>
                      <span className="elsewhere__horizon num">{horizon}</span>
                      {/* An em dash, not a euro zero: ProjectCard renders an
                          unpriced project the same way, and "not priced yet" is
                          a different statement from "worth nothing". */}
                      <span className="elsewhere__est num">
                        {project.clientEstimate != null
                          ? formatMoney(project.clientEstimate)
                          : '\u2014'}
                      </span>
                      <Button
                        variant="subtle"
                        size="sm"
                        onClick={() => setSelectedQuarter(first)}
                        title={`Switch the page to ${first}, where this project is staffed`}
                      >
                        Go to {first}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}

      {/* OUTSIDE the "are there any projects" branch above, on purpose: the
          shelf has to be reachable on a page whose live list is empty, which
          is exactly the page you get after archiving the last of them. */}
      {archivedProjects.length > 0 && (
        <section
          className="demand__section demand__section--archived"
          aria-labelledby="demand-section-archived"
        >
          <div className="demand__section-head">
            <h2 id="demand-section-archived" className="demand__section-title">
              <button
                type="button"
                className="demand__disclosure"
                aria-expanded={archiveOpen}
                aria-controls="demand-archived-list"
                onClick={() => setArchiveOpen((v) => !v)}
              >
                <span
                  className={`demand__disclosure-chevron${archiveOpen ? ' is-open' : ''}`}
                  aria-hidden="true"
                />
                Archived
                <span className="demand__section-count num">{archivedProjects.length}</span>
              </button>
            </h2>
            <p className="demand__section-hint">
              Kept, but out of every figure &mdash; no demand, no cost, no pipeline. Unarchive to
              put one back into the plan.
            </p>
          </div>
          {archiveOpen && (
            <div className="demand__projects" id="demand-archived-list">
              {archivedProjects.map((project) => (
                <ProjectCard
                  key={project.id}
                  project={project}
                  collapsed={!shelfExpandedIds.has(project.id)}
                  onToggleCollapsed={() => toggleShelfExpanded(project.id)}
                />
              ))}
            </div>
          )}
        </section>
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
          projects={liveProjects}
          sows={data.sows}
          initialLens={initialLens}
        />
      )}
    </div>
  );
}

export default Demand;
