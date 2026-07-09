// Demand view — T4 project estimates (editable) + attributes, and the T3
// demand-by-skill rollup. Owns: this file, ProjectCard, ProjectAttributeBar,
// ProjectEstimateGrid, DemandRollup, demand.css.

import { useCallback, useEffect, useState } from 'react';
import { useData } from '../../state/hooks';
import { useStore } from '../../state/store';
import { Button, EmptyState } from '../../components/ui';
import { ProjectCard } from './ProjectCard';
import { DemandRollup } from './DemandRollup';
import './demand.css';

export function Demand() {
  const data = useData();
  const addProject = useStore((s) => s.addProject);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  // The just-added project to scroll into view + focus (cleared once handled).
  const [pendingScrollId, setPendingScrollId] = useState<string | null>(null);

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

  // Add a project, then jump to it at the bottom (new projects render last) and
  // focus its name so it can be renamed straight away.
  const handleAddProject = () => {
    const project = addProject('New project');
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

  return (
    <div className="demand">
      <header className="demand__header">
        <div className="demand__header-row">
          <h1>Project Estimates</h1>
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
      ) : (
        <div className="demand__projects">
          {data.projects.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              collapsed={collapsedIds.has(project.id)}
              onToggleCollapsed={() => toggleCollapsed(project.id)}
            />
          ))}
        </div>
      )}

      <DemandRollup />
    </div>
  );
}

export default Demand;
