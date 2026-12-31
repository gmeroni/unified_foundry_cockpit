'use client';

// Quotations — where the client estimate gets written, and where the
// cost of writing it shows up.
//
// THE SHAPE IS THE STRIPI ESTIMATES SCREEN: a compact mesh hero asserting
// something true about the quarter, a soft band carrying the two bases and
// their arithmetic, then the card list in a two-region layout with the demand
// rail beside it, and the skill × month heatmap as the closing instrument.
// design/mockups/03-estimates-stripi.html is the reference; DESIGN.md is the
// law where they disagree, and the three places they disagreed against real
// data are written down in demandModel.ts, demandHero.ts and DemandRail.tsx.
//
// NOTHING IS DERIVED IN THIS FILE. Every figure and every sentence comes out
// of demandModel.ts in one pass. This file owns STATE — which cards are open,
// what is typed in the search box, which projects are picked for a merge, and
// which dialog is mounted — and nothing else. What was here before was 808
// lines with eight derivations in it, two of which had already drifted: the
// header counted the in-quarter list while the drawer underneath it summed a
// different set, and only the second one was scoped by search.
//
// A FRAGMENT, NOT A WRAPPER, AND THE SHELL IS WHY. AppShell.css caps every non-grid child at 1800 in a 2680
// container, with
// `.shell__content > :not(.layout):not(.meas)` — a
// DIRECT-CHILD selector at (0,3,0), so a wrapping <div> would absorb it and
// cancel the ultrawide behaviour. The rhythm between the blocks is margin, in
// page.css. `--pc-cols` therefore lives on the layout's content column rather
// than on a page wrapper; projectSections.css explains why every card list has
// to be a stretch item of one box of one width.
//
// WHAT THIS FILE NO LONGER CONTAINS, each moved rather than deleted:
//   the toolbar          -> EstimatesToolbar.tsx
//   the sections + shelf -> EstimatesSections.tsx  (and its disclosure state)
//   the card column      -> ProjectList.tsx
//   the drawer           -> DemandRail.tsx, which is not a drawer any more
//   every figure         -> demandModel.ts
//   the hero strip       -> demandHero.ts
//   the band             -> QuarterLedger.tsx

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '@/domain/types';
import { estimatedQuartersByProject, quarterMonths } from '@/engine';
import { useDebouncedValue } from '@/features/demand/useDebouncedValue';
import {
  useCost,
  useData,
  useDemandBySkillMonth,
  useKnownWoCodes,
  useOrderedSkills,
} from '@/state/hooks';
import { useSelectedQuarter } from '@/state/quarter';
import { useStore } from '@/state/store';
import {
  Button,
  EmptyState,
  PageHero,
  SectionCaption,
  SectionHead,
  type SelectOption,
} from '@/components/ui';
import { announce } from '@/lib/announce';
import { QuarterScope } from '@/components/QuarterScope';
import { partitionBySection } from './projectSections';
import { moveInOrder, type DropEdge } from './manualOrder';
import {
  comparatorFor,
  defaultSortKey,
  matchesQuery,
  normalizeQuery,
  SORT_OPTIONS,
  type SortKey,
} from './projectFinder';
import { buildDemandModel } from './demandModel';
import { heroFigures } from './demandHero';
import { QuarterLedger } from './QuarterLedger';
import { EstimatesToolbar } from './EstimatesToolbar';
import { EstimatesSections } from './EstimatesSections';
import { DemandRail } from './DemandRail';
import { PROJECT_NAME_LIST_ID } from './offListNote';
import { DemandRollup } from './DemandRollup';
import { MergeBar } from './MergeBar';
import { CombinedTeamModal } from './CombinedTeamModal';
import { ProjectsSummaryDialog } from './ProjectsSummaryDialog';
import { estimateGridCsvRows } from './estimateGridCsv';
import { csvFilename, downloadCsv } from '@/lib/exportCsv';
import type { AmountLens } from '@/derive/estimateSplit';
import { isContractedIn, reducesNetPipeline, woFor, woLabel } from '@/derive/project';

const FILTER_ALL = 'all';

// How long the search box waits before it moves the page. See useDebouncedValue
// for why this exists at all: the query scopes the band, the rail and the
// heatmap, not just the card list.
const SEARCH_DEBOUNCE_MS = 200;

export function Demand() {
  const data = useData();
  const cost = useCost();
  const skills = useOrderedSkills();
  const { selectedQuarter, setSelectedQuarter } = useSelectedQuarter();
  const addProject = useStore((s) => s.addProject);
  const setManualOrder = useStore((s) => s.setManualOrder);

  const months = useMemo(() => quarterMonths(selectedQuarter), [selectedQuarter]);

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
  // Manual once anybody has reordered — a fact about the store, so it is the
  // same for everyone who opens the page. Read once at mount: a colleague's
  // reorder arriving mid-session must not change the sort under this user.
  const [sortKey, setSortKey] = useState<SortKey>(() => defaultSortKey(data.projects));
  // Set by a move that switches the page to Manual, consumed by the sort
  // announcement below: the move has already said what happened, and "Sorted
  // by Manual" on top of it would be the same event read twice.
  const skipSortAnnouncement = useRef(false);
  // On-the-fly team merge: projects hand-picked (via each collapsed card's "+")
  // to preview a combined team composition. Nothing is persisted.
  const [mergeIds, setMergeIds] = useState<Set<string>>(new Set());
  const [mergeOpen, setMergeOpen] = useState(false);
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
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const isCollapsed = useCallback((id: string) => collapsedIds.has(id), [collapsedIds]);

  const collapseAll = () => setCollapsedIds(new Set(data.projects.map((p) => p.id)));
  const expandAll = () => setCollapsedIds(new Set());
  const allCollapsed = data.projects.length > 0 && collapsedIds.size >= data.projects.length;
  const allExpanded = collapsedIds.size === 0;

  // Filter options: status buckets + one entry per Work Order.
  const filterOptions = useMemo<SelectOption[]>(
    () => [
      { value: FILTER_ALL, label: 'All projects' },
      { value: 'pipeline', label: 'Pipeline (uncontracted)' },
      { value: 'contracted', label: 'Contracted (any WO)' },
      { value: 'descoped', label: 'Descoped' },
      ...data.sows.map((s) => ({ value: `wo:${s.code}`, label: woLabel(s.code, s.label) })),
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
  // useDebouncedValue — this value scopes the band, the rail and the heatmap,
  // so letting it change on every character makes the quarter's € a typing
  // artifact and fires one screen-reader announcement per letter.
  const debouncedQuery = useDebouncedValue(query, SEARCH_DEBOUNCE_MS);
  const normalizedQuery = useMemo(() => normalizeQuery(debouncedQuery), [debouncedQuery]);

  // projectId -> quarters with a priced (fte>0) cell. Drives both the "pipeline"
  // filter AND the selected-quarter scoping below.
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
        // ARCHIVED FIRST, and unconditionally: this array feeds the model, the
        // rail, the heatmap and the merge selection, all of which mean "the
        // plan". A shelved project is in none of them, under any filter. It is
        // listed in its own section at the foot of the page instead, so it is
        // out of the way rather than out of reach.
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
        // describe THAT quarter's state — not the project's other quarters.
        if (filter === 'contracted') return isContractedIn(p, selectedQuarter);
        if (filter === 'pipeline') {
          const qs = estimatedByProject.get(p.id);
          return !!qs && qs.has(selectedQuarter) && !isContractedIn(p, selectedQuarter);
        }
        if (filter.startsWith('wo:')) return woFor(p, selectedQuarter) === filter.slice(3);
        return true;
      })
      .sort(byNewest);
    // THE SORT STAYS `byNewest` even when the user has picked another order, and
    // that is not an oversight. demandModel.ts folds `estimate +=` / `cost +=`
    // in this array's iteration order, float addition is not associative, and
    // the sign of the variance picks a colour class — so re-sorting here could
    // move a rendered euro in its last bits. The user's sort is applied
    // downstream, to arrays nothing sums.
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

  // A MOVE IS STATED AGAINST WHAT IS ON SCREEN AND APPLIED TO EVERY PROJECT.
  // The base is the whole store (archived, out-of-quarter, unmatched) sorted by
  // the comparator in force, so moving a card while sorted by Newest means
  // "this order, with that card moved" and the list does not jump when the
  // page switches to Manual. manualOrder.ts has the per-section argument;
  // `setManualOrder` writes `manualRank` and never `order`.
  const handleMove = useCallback(
    (movingId: string, targetId: string, edge: DropEdge) => {
      const globalIds = [...data.projects].sort(comparator).map((p) => p.id);
      const next = moveInOrder(globalIds, movingId, targetId, edge);
      if (!next) return false;
      setManualOrder(next);
      if (sortKey !== 'manual') {
        skipSortAnnouncement.current = true;
        setSortKey('manual');
      }
      return true;
    },
    [data.projects, comparator, setManualOrder, sortKey],
  );

  // Sections for the selected quarter — ONLY under "All projects". Under a
  // narrower filter the page renders one flat list; EstimatesSections.tsx has
  // the argument.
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

  // THE WAY OUT OF THE QUARTER SCOPE, AND IT IS NOT A LIST.
  //
  // The page hides projects whose priced effort lies entirely in other
  // quarters, while the search box advertises "across every quarter". For a
  // while those two facts were reconciled by a standing "Estimated in other
  // quarters" section at the foot of the page. That section is gone — it was a
  // second, read-only rendering of a project that also has a card somewhere,
  // and it asked "which of these two do I edit?" on every page view.
  //
  // What must NOT come back with it is the failure it was added to end: a
  // search that matches only out-of-quarter projects landing on "nothing found"
  // with the answer unreachable. So the matches are still computed — but only
  // to aim the EMPTY STATE at the quarter they live in. Nothing renders them,
  // and the model is handed the conclusion rather than the list so that no
  // component downstream is even able to.
  const elsewhereMatches = useMemo(
    () =>
      data.projects
        .filter((p) => !p.archived && !inSelectedQuarter(p.id) && matchesQuery(p, normalizedQuery))
        .sort(comparator),
    [data.projects, inSelectedQuarter, normalizedQuery, comparator],
  );

  // The quarter to send the user to, and the project that justifies it.
  //
  // CHRONOLOGICALLY, not lexically. A bare .sort() on quarter KEYS puts 'Q1.27'
  // before 'Q4.26', so a project running Nov 26 - Jan 27 would send you to the
  // far END of its range. Invisible while the seed spanned one quarter; the
  // shift action makes a year-crossing horizon ordinary.
  const elsewhereJump = useMemo(() => {
    const first = elsewhereMatches[0];
    if (!first) return null;
    const quarters = [...(estimatedByProject.get(first.id) ?? [])].sort((a, b) =>
      quarterMonths(a)[0].localeCompare(quarterMonths(b)[0]),
    );
    const quarter = quarters[0];
    return quarter ? { name: first.name, quarter, others: elsewhereMatches.length - 1 } : null;
  }, [elsewhereMatches, estimatedByProject]);

  // The shelf. DELIBERATELY NOT QUARTER-SCOPED, unlike every other list on
  // this page: quarter scope is a planning question, and an archived project
  // has left the plan. Scoping it would hide a shelved project behind whichever
  // quarter it used to run in — and since archiving also removes its months
  // from the global horizon, that quarter may no longer be offered in the
  // picker at all, which would make it unreachable rather than tucked away.
  const archivedProjects = useMemo(
    () =>
      data.projects.filter((p) => p.archived && matchesQuery(p, normalizedQuery)).sort(comparator),
    [data.projects, normalizedQuery, comparator],
  );

  // Everything still in the plan. The denominator of "N of M" — saying "3 of
  // 12" on a page that can only ever show 9 of them reads as a bug — and the
  // source for the summary export, which is a client-facing artefact and must
  // not carry a project nobody expects to happen.
  const exportGridCsv = () => {
    const inView = showSections ? sections.flatMap((x) => x.projects) : flatProjects;
    const skillById = new Map(data.skillProfiles.map((k) => [k.id, k.name]));
    downloadCsv(
      csvFilename('Quotations', selectedQuarter),
      estimateGridCsvRows({
        projects: inView,
        estimateRows: data.estimateRows,
        estimates: data.estimates,
        skillName: (id) => skillById.get(id) ?? '',
      }),
    );
  };

  const liveProjects = useMemo(() => data.projects.filter((p) => !p.archived), [data.projects]);

  // The merge selection is scoped to what is on screen: a project the active
  // filter or quarter now hides drops out of it. DERIVED rather than pruned in
  // an effect — the effect version left one render where a hidden project still
  // counted toward "can combine", and `mergeIds` itself keeps the raw picks so
  // re-widening the filter brings them back.
  const visibleMergeIds = useMemo(() => {
    if (mergeIds.size === 0) return mergeIds;
    const visible = new Set(visibleProjects.map((p) => p.id));
    const next = new Set<string>();
    for (const id of mergeIds) if (visible.has(id)) next.add(id);
    return next.size === mergeIds.size ? mergeIds : next;
  }, [mergeIds, visibleProjects]);
  const mergeIdList = useMemo(() => [...visibleMergeIds], [visibleMergeIds]);
  const canCombine = mergeIdList.length >= 2;

  // If the picked set drops below 2 while the popup is open (cleared, filtered
  // away), close it — there's nothing left to merge.
  if (mergeOpen && !canCombine) setMergeOpen(false);

  // Reset a stale filter (e.g. its Work Order was deleted) so the Select never
  // shows a value that's no longer an option. During render: an effect would
  // let the list paint once filtered by a WO that no longer exists.
  if (filter !== FILTER_ALL && !filterOptions.some((o) => o.value === filter)) {
    setFilter(FILTER_ALL);
  }

  // SEARCH COUNTS AS NARROWING, and missing that is the subtle way to break
  // this page: were this `filter !== FILTER_ALL`, typing in the search box
  // would shrink the card list while the rail and the heatmap underneath kept
  // summing every project in the quarter. One definition of "in view", used by
  // the model, the rail and the roll-up alike.
  const searching = normalizedQuery !== '';
  const filtered = filter !== FILTER_ALL;
  const scoped = filtered || searching;
  const rollupProjectIds = useMemo(
    () => (scoped ? visibleProjects.map((p) => p.id) : undefined),
    [scoped, visibleProjects],
  );

  // ONE DEMAND PASS, SHARED. The rail ranks it, the heatmap draws it and the
  // hero's lede quotes its average; three calls to the hook would be three
  // chances for the three to disagree about what "in view" meant.
  const demandCells = useDemandBySkillMonth(months, rollupProjectIds);

  const model = useMemo(
    () =>
      buildDemandModel({
        quarterKey: selectedQuarter,
        months,
        liveProjects,
        visibleProjects,
        cost,
        demandCells,
        skills,
        searching,
        filtered,
        elsewhereJump,
      }),
    [
      selectedQuarter,
      months,
      liveProjects,
      visibleProjects,
      cost,
      demandCells,
      skills,
      searching,
      filtered,
      elsewhereJump,
    ],
  );

  // The name at the top of the list, for the sort announcement. Only what is
  // actually rendered: the out-of-quarter matches no longer appear on the page,
  // so naming one of them as "first" would describe a list nobody can see.
  const firstDisplayed = showSections ? sections[0]?.projects[0]?.name : flatProjects[0]?.name;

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
      const reduce =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
      const name = el.querySelector<HTMLInputElement>('.attr-bar__name');
      name?.focus({ preventScroll: true });
      name?.select();
    }
    // Clearing the trigger here is the point of the effect: it fires once per
    // add, does a DOM scroll+focus, then disarms itself.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot trigger, see above
    setPendingScrollId(null);
  }, [pendingScrollId]);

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
  // user touching the control. What must NOT announce is the count moving on
  // its own — adding a project, editing an estimate into or out of the quarter
  // — so the ref gates on the CONTROLS and the length is only ever read once
  // one of those has changed.
  //
  // Sort announces the new ORDER and the new first item, not a count:
  // membership did not change, so "Showing N of M" would be a sentence about
  // nothing, and the count-bearing shape stays unambiguous by being reserved
  // for the two controls that really do change what is on the page.
  const announcedControls = useRef({ filter, query: normalizedQuery, sortKey });
  useEffect(() => {
    const prev = announcedControls.current;
    if (prev.filter === filter && prev.query === normalizedQuery && prev.sortKey === sortKey) {
      return;
    }
    const sortOnly = prev.filter === filter && prev.query === normalizedQuery;
    announcedControls.current = { filter, query: normalizedQuery, sortKey };
    if (sortOnly) {
      if (skipSortAnnouncement.current) {
        skipSortAnnouncement.current = false;
        return;
      }
      const order = SORT_OPTIONS.find((o) => o.value === sortKey)?.label ?? 'Newest';
      announce(
        firstDisplayed ? `Sorted by ${order}. ${firstDisplayed} first.` : `Sorted by ${order}.`,
      );
      return;
    }
    const label = filterOptions.find((o) => o.value === filter)?.label ?? 'All projects';
    const n = visibleProjects.length;
    const elsewhere = elsewhereMatches.length;
    // NAMES THE QUARTER rather than just counting. The out-of-quarter matches
    // have no section to be listed in any more, so a bare "3 more in other
    // quarters" would be a count with nothing behind it — the very dead end the
    // section was built to close. Saying WHERE they are is the affordance.
    announce(
      `${label}. Showing ${n} of ${data.projects.length} project${n === 1 ? '' : 's'}.` +
        (elsewhere > 0 && elsewhereJump
          ? ` ${elsewhere} more outside ${selectedQuarter}, starting in ${elsewhereJump.quarter}.`
          : ''),
    );
  }, [
    filter,
    normalizedQuery,
    sortKey,
    filterOptions,
    firstDisplayed,
    visibleProjects.length,
    elsewhereMatches.length,
    elsewhereJump,
    selectedQuarter,
    data.projects.length,
  ]);

  // THE ONE BRANCH THAT IS NOT THE PAGE. An empty store has no quarter, no
  // cost and no demand, so a hero asserting something about it would be a
  // sentence computed from nothing. Contract takes the same exit for the same
  // reason.
  if (data.projects.length === 0) {
    return (
      <div className="card">
        <EmptyState
          title="No projects yet"
          hint="Add a project and this page gets a quarter: an estimate to write, a cost to check it against, and a demand profile for the team."
          action={<Button onClick={handleAddProject}>Add project</Button>}
        />
      </div>
    );
  }

  return (
    <>
      {/* `register` IS LEFT AT ITS DEFAULT, WHICH IS COMPACT. DESIGN.md lists
          estimates among the four screens that take it, and the reason applies
          here harder than anywhere: this is the surface somebody opens forty
          times a day to change a number, and a full hero would put the first
          card below the fold on a 1080-tall screen. */}
      <QuarterScope section="Quotations">
        {(scope, scopeKey) => (
          <PageHero
            scope={scope}
            scopeKey={scopeKey}
            eyebrow={model.eyebrow}
            headline={model.headline}
            lede={model.lede}
            primary={{ label: model.ctaLabel, href: '/contract' }}
            secondary={{ label: 'See when it lands →', href: '/roadmap' }}
            figures={heroFigures(model)}
          />
        )}
      </QuarterScope>

      <QuarterLedger model={model} />

      <div className="layout dm-layout page-inset">
        {/* `--pc-cols` LIVES HERE AND NOT ON A PAGE WRAPPER, because a wrapper
            is what the ultrawide selector cannot survive. Every card list
            below is a stretch item of this one box, which is the whole of why
            collapsed rows line up across sections — projectSections.css. */}
        <div className="dm-main">
          <SectionHead title="Quotations" note={model.listNote} />

          <EstimatesToolbar
            query={query}
            onQuery={setQuery}
            filter={filter}
            onFilter={setFilter}
            filterOptions={filterOptions}
            sortKey={sortKey}
            onSort={setSortKey}
            inView={model.inView}
            liveCount={model.liveCount}
            onCollapseAll={collapseAll}
            onExpandAll={expandAll}
            // NO `projects.length === 0` GUARD ON THESE TWO, unlike the
            // version this replaces: the empty store takes the early return
            // above, so this toolbar never renders without a project and the
            // guard would be dead logic that reads as a live condition.
            collapseDisabled={allCollapsed}
            expandDisabled={allExpanded}
            onExport={() => setSummaryOpen(true)}
            exportDisabled={false}
            onExportCsv={exportGridCsv}
            onAdd={handleAddProject}
          />

          <EstimatesSections
            model={model}
            sections={sections}
            flatProjects={flatProjects}
            archivedProjects={archivedProjects}
            isCollapsed={isCollapsed}
            onToggleCollapsed={toggleCollapsed}
            isMergeSelected={(id) => mergeIds.has(id)}
            onToggleMerge={toggleMerge}
            onMove={handleMove}
            onJump={setSelectedQuarter}
            onClearSearch={() => setQuery('')}
            onClearFilter={() => setFilter(FILTER_ALL)}
          />

          {/* ONE LIST FOR EVERY CARD. Each expanded card's name input points
              its `list` here, so twenty cards share one set of options rather
              than rendering twenty copies under one id. The standard names, in
              list order; an empty list offers nothing, which is right while
              nobody has standardised anything (src/domain/projectNames.ts). */}
          <datalist id={PROJECT_NAME_LIST_ID}>
            {data.projectNames.map((n) => (
              <option key={n.id} value={n.name} />
            ))}
          </datalist>
        </div>

        <aside>
          <DemandRail model={model} />
        </aside>
      </div>

      {/* THE CLOSING INSTRUMENT, AND IT USED TO BE A CLOSED DRAWER. The Cockpit
          dropped its gap/demand toggle on the stated grounds that the
          sequential demand heatmap "still lives in Demand where it answers
          that screen's question". It lived behind an `inert` body under a
          handle. It does not any more. */}
      <section className="dm-heat page-inset" aria-labelledby="dm-heat-h">
        <SectionHead
          id="dm-heat-h"
          title={`What ${model.quarterKey} asks of each skill`}
          note={model.heatNote}
        />
        <DemandRollup demand={demandCells} tableName={model.heatTableName} />
        <SectionCaption>{model.heatCap}</SectionCaption>
      </section>

      {mergeIds.size > 0 && (
        <MergeBar
          count={mergeIds.size}
          canCombine={canCombine}
          onClear={clearMerge}
          onCombine={() => setMergeOpen(true)}
        />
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
    </>
  );
}

export default Demand;
