// Pipeline panel — the overall pipeline NOT yet on a Work Order.
//
// Net pipeline = gross pipeline (priced project-quarters with no WO) − descoped
// projects (each subtracts its manual client Estimate €, attributed per quarter).
// The per-project allocation is scoped to ONE selected quarter (a quarter picker
// keeps it flat as the horizon grows toward 2028 — no exploding column matrix):
// each row is a project with a priced estimate that quarter, tagged with its WO
// (contracted) or "Pipeline". Descoped projects for the quarter are listed as
// explicit negatives.

import { useEffect, useMemo, useState } from 'react';
import { DataGrid, type DataGridColumn } from '../../components/DataGrid';
import { QuarterSelect } from '../../components/QuarterSelect';
import type { Project } from '../../domain/types';
import { currentQuarterKey, orderedQuarters, quarterKeyOf } from '../../engine/index';
import { formatMoney } from '../../lib/format';
import { useCost, useData } from '../../state/hooks';

export function PipelinePanel() {
  const data = useData();
  const cost = useCost();

  const quarterKeys = useMemo(() => orderedQuarters(data.estimateMonths), [data.estimateMonths]);

  const [selectedQuarter, setSelectedQuarter] = useState(() => {
    const current = currentQuarterKey();
    return (quarterKeys.includes(current) ? current : quarterKeys[0]) ?? current;
  });
  // Keep the selection valid as the horizon changes.
  useEffect(() => {
    if (quarterKeys.length > 0 && !quarterKeys.includes(selectedQuarter)) {
      setSelectedQuarter(quarterKeys[0]);
    }
  }, [quarterKeys, selectedQuarter]);

  const rowById = useMemo(
    () => new Map(data.estimateRows.map((r) => [r.id, r])),
    [data.estimateRows],
  );

  // projectId -> set of quarter keys where that project has a priced (fte>0) cell.
  const estimatedQuartersByProject = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const est of data.estimates) {
      if (est.fte <= 0) continue;
      const row = rowById.get(est.rowId);
      if (!row) continue;
      const q = quarterKeyOf(est.monthKey);
      let set = map.get(row.projectId);
      if (!set) {
        set = new Set();
        map.set(row.projectId, set);
      }
      set.add(q);
    }
    return map;
  }, [data.estimates, rowById]);

  // Active (non-descoped) projects with an estimate in the SELECTED quarter.
  const activeProjects = useMemo(
    () =>
      data.projects
        .filter(
          (p) => !p.descoped && (estimatedQuartersByProject.get(p.id)?.has(selectedQuarter) ?? false),
        )
        .sort((a, b) => a.order - b.order),
    [data.projects, estimatedQuartersByProject, selectedQuarter],
  );

  // Descoped projects that had effort in the selected quarter (negatives).
  const descoped = useMemo(
    () =>
      data.projects
        .filter(
          (p) =>
            p.descoped &&
            (p.clientEstimate ?? 0) > 0 &&
            (estimatedQuartersByProject.get(p.id)?.has(selectedQuarter) ?? false),
        )
        .sort((a, b) => a.order - b.order),
    [data.projects, estimatedQuartersByProject, selectedQuarter],
  );

  const descopedTotal = cost.descopedEstimateTotal;
  const grossPipeline = cost.pipelineValue;
  const netPipeline = grossPipeline - descopedTotal;

  const grossQ = cost.pipelineByQuarter.get(selectedQuarter) ?? 0;
  const descopedQ = cost.descopedEstimateByQuarter.get(selectedQuarter) ?? 0;
  const netQ = grossQ - descopedQ;

  const columns: DataGridColumn<Project>[] = [
    {
      key: 'project',
      header: 'Project',
      sticky: true,
      width: '260px',
      render: (row) => <span className="pipeline-alloc__project-name">{row.name}</span>,
    },
    {
      key: 'amount',
      header: 'Value',
      align: 'right',
      width: '160px',
      render: (row) => {
        const amount = cost.projectCostByQuarter.get(row.id)?.get(selectedQuarter) ?? 0;
        const woCode = row.woByQuarter[selectedQuarter];
        const contracted = typeof woCode === 'string' && woCode.length > 0;
        return (
          <span
            className={
              'pipeline-alloc__cell ' +
              (contracted ? 'pipeline-alloc__cell--contracted' : 'pipeline-alloc__cell--pipeline')
            }
          >
            <span className="pipeline-alloc__amount num">{formatMoney(amount)}</span>
            <span
              className={
                'chip pipeline-alloc__tag ' +
                (contracted ? 'pipeline-alloc__tag--contracted' : 'pipeline-alloc__tag--pipeline')
              }
            >
              {contracted ? woCode : 'Pipeline'}
            </span>
          </span>
        );
      },
    },
  ];

  return (
    <section className="pipeline-panel glass">
      <header className="pipeline-panel__header">
        <h3 className="pipeline-panel__title">Pipeline — not yet on a Work Order</h3>
        <p className="pipeline-panel__caption">
          Priced estimates with no WO, net of descoped scope. Each descoped project subtracts its
          client Estimate as removed opportunity.
        </p>
      </header>

      <div className="pipeline-panel__totals">
        <div className="pipeline-total">
          <span className="pipeline-total__label">Gross pipeline</span>
          <span className="pipeline-total__value num">{formatMoney(grossPipeline)}</span>
        </div>
        <div className="pipeline-total">
          <span className="pipeline-total__label">Descoped</span>
          <span className="pipeline-total__value num pipeline-total__value--neg">
            {descopedTotal > 0 ? `−${formatMoney(descopedTotal)}` : formatMoney(0)}
          </span>
        </div>
        <div className="pipeline-total pipeline-total--net">
          <span className="pipeline-total__label">Net pipeline</span>
          <span className="pipeline-total__value num">{formatMoney(netPipeline)}</span>
        </div>
      </div>

      <div className="pipeline-panel__quarterbar">
        <QuarterSelect
          value={selectedQuarter}
          options={quarterKeys}
          onChange={setSelectedQuarter}
          ariaLabel="Pipeline quarter"
        />
        <span className="pipeline-panel__quartertotal">
          <span className="pipeline-panel__quartertotal-label">Net pipeline · {selectedQuarter}</span>
          <span className="pipeline-panel__quartertotal-value num">{formatMoney(netQ)}</span>
          {descopedQ > 0 && (
            <span className="pipeline-panel__quarter-note num">incl. −{formatMoney(descopedQ)}</span>
          )}
        </span>
      </div>

      <div className="pipeline-alloc">
        <DataGrid<Project>
          columns={columns}
          rows={activeProjects}
          rowKey={(row) => row.id}
          caption={`Per-project allocation for ${selectedQuarter}: amount tagged with the WO that covers it, or "Pipeline" when none does yet.`}
        />
      </div>

      {descoped.length > 0 && (
        <div className="pipeline-descoped">
          <span className="pipeline-descoped__title">Descoped — removed from {selectedQuarter}</span>
          <ul className="pipeline-descoped__list">
            {descoped.map((p) => (
              <li key={p.id} className="pipeline-descoped__row">
                <span className="chip pipeline-alloc__descoped-chip">Descoped</span>
                <span className="pipeline-descoped__name">{p.name}</span>
                <span className="num pipeline-descoped__amount">
                  −{formatMoney(attributedToQuarter(p, selectedQuarter, estimatedQuartersByProject))}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/**
 * A descoped project's client Estimate share attributed to one quarter, by its
 * even spread across the quarters it had effort in (matches the engine's MD
 * split for single-quarter projects; a light approximation for multi-quarter,
 * used only for this per-row display).
 */
function attributedToQuarter(
  p: Project,
  quarter: string,
  estimatedQuartersByProject: Map<string, Set<string>>,
): number {
  const qs = estimatedQuartersByProject.get(p.id);
  if (!qs || qs.size === 0 || !qs.has(quarter)) return 0;
  return (p.clientEstimate ?? 0) / qs.size;
}

export default PipelinePanel;
