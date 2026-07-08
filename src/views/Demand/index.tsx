// Demand view — T4 project estimates (editable) + attributes, and the T3
// demand-by-skill rollup. Owns: this file, ProjectCard, ProjectAttributeBar,
// ProjectEstimateGrid, DemandRollup, demand.css.

import { useCallback, useMemo, useState } from 'react';
import type { MonthKey } from '../../domain/types';
import { monthLabel, orderedQuarters, quarterKeyOf } from '../../engine/index';
import { useData } from '../../state/hooks';
import { useStore } from '../../state/store';
import { Button, EmptyState } from '../../components/ui';
import { ProjectCard } from './ProjectCard';
import { DemandRollup } from './DemandRollup';
import './demand.css';

/** Groups the estimate horizon's months by calendar quarter, chronological. */
function useHorizonByQuarter(months: MonthKey[]) {
  return useMemo(
    () =>
      orderedQuarters(months).map((quarterKey) => ({
        quarterKey,
        months: months.filter((m) => quarterKeyOf(m) === quarterKey),
      })),
    [months],
  );
}

/**
 * The estimate horizon (`estimateMonths`) is global — shared by every
 * project's grid — so it's controlled once here rather than per-card.
 * Capacity-quarter (Q3) months are load-bearing for supply/demand/gap: shown
 * as locked chips with no remove control. Months beyond Q3 can be added one
 * at a time (always the next chronological month) and removed individually.
 */
function EstimateHorizonBar() {
  const data = useData();
  const addEstimateMonth = useStore((s) => s.addEstimateMonth);
  const addEstimateQuarter = useStore((s) => s.addEstimateQuarter);
  const removeEstimateMonth = useStore((s) => s.removeEstimateMonth);
  const quarterGroups = useHorizonByQuarter(data.estimateMonths);

  return (
    <div className="horizon" role="group" aria-label="Estimate horizon">
      <span className="horizon__label">Horizon</span>

      <div className="horizon__quarters">
        {quarterGroups.map(({ quarterKey, months }) => (
          <div className="horizon__quarter" key={quarterKey}>
            <span className="horizon__quarter-key">{quarterKey}</span>
            <div className="horizon__chips">
              {months.map((month) => {
                const locked = data.period.months.includes(month);
                return (
                  <span
                    key={month}
                    className={'chip horizon__chip' + (locked ? ' horizon__chip--locked' : '')}
                  >
                    {monthLabel(month)}
                    {!locked && (
                      <button
                        type="button"
                        className="horizon__chip-remove"
                        aria-label={`Remove ${monthLabel(month)} from the estimate horizon`}
                        onClick={() => removeEstimateMonth(month)}
                      >
                        ×
                      </button>
                    )}
                  </span>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="horizon__actions">
        <Button
          variant="subtle"
          size="sm"
          onClick={() => addEstimateMonth()}
          title="Extend the estimate horizon by one more month"
        >
          + Add month
        </Button>
        <Button
          variant="subtle"
          size="sm"
          onClick={() => addEstimateQuarter()}
          title="Extend the estimate horizon by the next full quarter (3 months)"
        >
          + Add quarter
        </Button>
      </div>
    </div>
  );
}

export function Demand() {
  const data = useData();
  const addProject = useStore((s) => s.addProject);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());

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
            <Button onClick={() => addProject('New project')}>Add project</Button>
          </div>
        </div>
        <EstimateHorizonBar />
      </header>

      {data.projects.length === 0 ? (
        <EmptyState
          title="No projects yet"
          hint="Add a project to start building T4 role estimates."
          action={<Button onClick={() => addProject('New project')}>Add project</Button>}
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
