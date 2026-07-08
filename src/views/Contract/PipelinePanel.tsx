// Pipeline breakdown + the contracted-vs-pipeline allocation map. Read-only.
//
// The allocation table answers "which part of each project's estimate is in
// which WO?" — one row per project that has any estimate, one column per
// quarter in the horizon. Each cell is tagged with the WO code that covers
// that project's quarter (contracted) or "Pipeline" (no WO yet for that
// quarter), sourced straight from project.woByQuarter so it always agrees
// with what the cost engine used. Descoped projects are shown muted — their
// cost is zero everywhere (excluded from cost entirely), so cells read "—".

import { useMemo } from 'react';
import { DataGrid, type DataGridColumn } from '../../components/DataGrid';
import type { Project } from '../../domain/types';
import { orderedQuarters, quarterKeyOf } from '../../engine/index';
import { formatMoney, formatMoneyK } from '../../lib/format';
import { useCost, useData } from '../../state/hooks';

export function PipelinePanel() {
  const data = useData();
  const cost = useCost();

  const quarterKeys = useMemo(() => orderedQuarters(data.estimateMonths), [data.estimateMonths]);

  const rowById = useMemo(
    () => new Map(data.estimateRows.map((r) => [r.id, r])),
    [data.estimateRows],
  );

  // projectId -> set of quarter keys where that project has a priced (fte>0)
  // estimate cell, independent of WO/descoped status.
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

  const projectsWithEstimates = useMemo(
    () =>
      data.projects
        .filter((p) => (estimatedQuartersByProject.get(p.id)?.size ?? 0) > 0)
        .sort((a, b) => a.order - b.order),
    [data.projects, estimatedQuartersByProject],
  );

  const columns: DataGridColumn<Project>[] = [
    {
      key: 'project',
      header: 'Project',
      sticky: true,
      width: '200px',
      render: (row) => (
        <span className="pipeline-alloc__project">
          <span className="pipeline-alloc__project-name">{row.name}</span>
          {row.descoped && <span className="chip pipeline-alloc__descoped-chip">Descoped</span>}
        </span>
      ),
    },
    ...quarterKeys.map(
      (q): DataGridColumn<Project> => ({
        key: `q-${q}`,
        header: q,
        align: 'right',
        width: '150px',
        render: (row) => {
          if (row.descoped) {
            return <span className="pipeline-alloc__cell pipeline-alloc__cell--muted">—</span>;
          }
          const hasEstimate = estimatedQuartersByProject.get(row.id)?.has(q) ?? false;
          if (!hasEstimate) {
            return <span className="pipeline-alloc__cell pipeline-alloc__cell--empty">—</span>;
          }
          const amount = cost.projectCostByQuarter.get(row.id)?.get(q) ?? 0;
          const woCode = row.woByQuarter[q];
          const contracted = typeof woCode === 'string' && woCode.length > 0;
          return (
            <span
              className={
                'pipeline-alloc__cell ' +
                (contracted ? 'pipeline-alloc__cell--contracted' : 'pipeline-alloc__cell--pipeline')
              }
            >
              <span className="pipeline-alloc__amount num" title={formatMoney(amount)}>
                {formatMoneyK(amount)}
              </span>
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
      }),
    ),
  ];

  return (
    <section className="pipeline-panel glass">
      <header className="pipeline-panel__header">
        <h3 className="pipeline-panel__title">Pipeline — not yet contracted</h3>
        <p className="pipeline-panel__caption">
          {formatMoney(cost.pipelineValue)} priced with no Work Order: "New" projects, and any quarter of a
          contracted project that isn't itself covered by a WO.
        </p>
      </header>

      <div className="pipeline-panel__quarters">
        {quarterKeys.map((q) => (
          <div className="pipeline-panel__quarter-row" key={q}>
            <span className="pipeline-panel__quarter-key">{q}</span>
            <span className="pipeline-panel__quarter-value num">
              {formatMoney(cost.pipelineByQuarter.get(q) ?? 0)}
            </span>
          </div>
        ))}
      </div>

      <div className="pipeline-alloc">
        <DataGrid<Project>
          columns={columns}
          rows={projectsWithEstimates}
          rowKey={(row) => row.id}
          caption="Per-project, per-quarter allocation: amounts are tagged with the WO that covers them, or 'Pipeline' when none does yet."
        />
      </div>
    </section>
  );
}

export default PipelinePanel;
