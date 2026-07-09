// Demand view — T4 project estimates (editable) + attributes, and the T3
// demand-by-skill rollup. Owns: this file, ProjectCard, ProjectAttributeBar,
// ProjectEstimateGrid, DemandRollup, demand.css.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { estimatedQuartersByProject } from '../../engine/index';
import { useData } from '../../state/hooks';
import { useStore } from '../../state/store';
import { Button, EmptyState, Select } from '../../components/ui';
import { ProjectCard } from './ProjectCard';
import { DemandSummaryDrawer } from './DemandSummaryDrawer';
import './demand.css';

const FILTER_ALL = 'all';

export function Demand() {
  const data = useData();
  const addProject = useStore((s) => s.addProject);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  // The just-added project to scroll into view + focus (cleared once handled).
  const [pendingScrollId, setPendingScrollId] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>(FILTER_ALL);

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
        label: s.label ? `${s.code} - ${s.label}` : s.code,
      })),
    ],
    [data.sows],
  );

  const visibleProjects = useMemo(() => {
    // Newest first: sort by creation date desc, breaking ties on order desc.
    const byNewest = (a: (typeof data.projects)[number], b: typeof a) =>
      Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.order - a.order;
    if (filter === FILTER_ALL) return [...data.projects].sort(byNewest);
    // The priced-quarter index (an fte>0 estimate with no WO) is only needed by
    // the "pipeline" test — build it lazily so the other filters skip the scan.
    const priced =
      filter === 'pipeline' ? estimatedQuartersByProject(data.estimates, data.estimateRows) : null;
    return data.projects
      .filter((p) => {
        if (filter === 'descoped') return p.descoped;
        if (p.descoped) return false; // contracted / pipeline / WO views exclude descoped
        if (filter === 'contracted') return Object.keys(p.woByQuarter).length > 0;
        if (filter === 'pipeline') {
          const qs = priced?.get(p.id);
          return !!qs && [...qs].some((q) => !p.woByQuarter[q]);
        }
        if (filter.startsWith('wo:')) {
          return Object.values(p.woByQuarter).includes(filter.slice(3));
        }
        return true;
      })
      .sort(byNewest);
  }, [data.projects, data.estimates, data.estimateRows, filter]);

  // Reset a stale filter (e.g. its Work Order was deleted) so the Select never
  // shows a value that's no longer an option.
  useEffect(() => {
    if (filter !== FILTER_ALL && !filterOptions.some((o) => o.value === filter)) {
      setFilter(FILTER_ALL);
    }
  }, [filter, filterOptions]);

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
    setPendingScrollId(null);
  }, [pendingScrollId]);

  const filtered = filter !== FILTER_ALL;
  // Scope the demand rollup to the visible projects when a filter is active
  // (undefined = all projects). Memoized so the rollup's demand memo stays stable.
  const rollupProjectIds = useMemo(
    () => (filtered ? visibleProjects.map((p) => p.id) : undefined),
    [filtered, visibleProjects],
  );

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
              <Button onClick={handleAddProject}>Add project</Button>
            </div>
          </div>
        </div>
      </header>

      <p className="demand__hint">
        Each project sets its own month horizon — extend or trim its columns from the project’s own
        controls, and price each spanned quarter to a Work Order below.
      </p>

      {data.projects.length === 0 ? (
        <EmptyState
          title="No projects yet"
          hint="Add a project to start building T4 role estimates."
          action={<Button onClick={handleAddProject}>Add project</Button>}
        />
      ) : visibleProjects.length === 0 ? (
        <EmptyState
          title="No projects match this filter"
          hint="Try a different filter to see more projects."
          action={
            <Button variant="subtle" onClick={() => setFilter(FILTER_ALL)}>
              Clear filter
            </Button>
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
            />
          ))}
        </div>
      )}

      <DemandSummaryDrawer projectIds={rollupProjectIds} />
    </div>
  );
}

export default Demand;
