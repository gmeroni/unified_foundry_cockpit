// Pipeline panel — the overall opportunity NOT yet fully on a Work Order.
//
// Shows ONLY projects that carry a pipeline part: pipeline-only projects AND
// split projects that cross quarters (part contracted, part pipeline). Projects
// whose every estimated quarter sits on a Work Order are fully contracted and are
// excluded here (they live in the Work-Order table above). Each row lays out the
// project's estimated quarters as contracted (WO) / pipeline chips so a crossing
// reads at a glance, plus the project's pipeline € (the sum of its pipeline
// quarters). Net pipeline = gross − descoped removed opportunity.

import { useMemo } from 'react';
import { DataGrid, type DataGridColumn } from '../../components/DataGrid';
import type { Project } from '../../domain/types';
import { orderedQuarters } from '../../engine/index';
import { formatMoney } from '../../lib/format';
import { useCost, useData } from '../../state/hooks';

interface QuarterPart {
  key: string;
  wo: string | null; // WO code when contracted, else null (pipeline)
  value: number; // this project's cost in the quarter
}

interface PipelineRow {
  project: Project;
  quarters: QuarterPart[];
  pipelineValue: number; // Σ value of the pipeline (no-WO) quarters
  crossing: boolean; // has BOTH a contracted and a pipeline quarter
}

export function PipelinePanel() {
  const data = useData();
  const cost = useCost();

  const rows = useMemo<PipelineRow[]>(() => {
    const out: PipelineRow[] = [];
    for (const project of data.projects) {
      if (project.descoped) continue;
      const byQuarter = cost.projectCostByQuarter.get(project.id);
      // Estimated quarters, chronological, that actually carry effort/cost.
      const quarters = orderedQuarters(project.estimateMonths)
        .map<QuarterPart>((key) => {
          const woRaw = project.woByQuarter[key];
          const wo = typeof woRaw === 'string' && woRaw.length > 0 ? woRaw : null;
          return { key, wo, value: byQuarter?.get(key) ?? 0 };
        })
        .filter((q) => q.value > 0 || q.wo !== null);
      const pipelineParts = quarters.filter((q) => q.wo === null);
      if (pipelineParts.length === 0) continue; // fully contracted → not pipeline
      const pipelineValue = pipelineParts.reduce((s, q) => s + q.value, 0);
      out.push({
        project,
        quarters,
        pipelineValue,
        crossing: pipelineParts.length > 0 && quarters.some((q) => q.wo !== null),
      });
    }
    return out.sort((a, b) => a.project.order - b.project.order);
  }, [data.projects, cost.projectCostByQuarter]);

  // Descoped projects with a client Estimate — removed opportunity (net negatives).
  const descoped = useMemo(
    () =>
      data.projects
        .filter((p) => p.descoped && (p.clientEstimate ?? 0) > 0)
        .sort((a, b) => a.order - b.order),
    [data.projects],
  );

  const descopedTotal = cost.descopedEstimateTotal;
  const grossPipeline = cost.pipelineValue;
  const netPipeline = grossPipeline - descopedTotal;

  const columns: DataGridColumn<PipelineRow>[] = [
    {
      key: 'project',
      header: 'Project',
      sticky: true,
      width: '260px',
      render: (row) => (
        <span className="pipeline-alloc__project-name">
          {row.project.name}
          {row.crossing && (
            <span className="pipeline-cross" title="Crosses quarters: part contracted, part pipeline">
              split
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'quarters',
      header: 'Quarters',
      render: (row) => (
        <span className="pipeline-quarters">
          {row.quarters.map((q) => {
            const contracted = q.wo !== null;
            return (
              <span
                key={q.key}
                className={`chip chip--${contracted ? 'contracted' : 'pipeline'}`}
                title={`${q.key} · ${contracted ? q.wo : 'Pipeline'} · ${formatMoney(q.value)}`}
              >
                {q.key} · {contracted ? q.wo : 'Pipeline'}
              </span>
            );
          })}
        </span>
      ),
    },
    {
      key: 'pipelineValue',
      header: 'Pipeline value',
      align: 'right',
      width: '160px',
      render: (row) => <span className="pipeline-alloc__amount num">{formatMoney(row.pipelineValue)}</span>,
    },
  ];

  return (
    <section className="pipeline-panel glass">
      <header className="pipeline-panel__header">
        <h2 className="pipeline-panel__title">Pipeline — not yet on a Work Order</h2>
        <p className="pipeline-panel__caption">
          Projects carrying a pipeline part — pipeline-only, plus split projects that cross quarters
          (part contracted, part pipeline). Fully-contracted projects sit in the Work-Order table
          above. Net of descoped scope.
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

      <div className="pipeline-alloc">
        <DataGrid<PipelineRow>
          columns={columns}
          rows={rows}
          rowKey={(row) => row.project.id}
          caption="Each project's estimated quarters tagged with the WO that covers them, or “Pipeline” when none does yet; value column is the project's uncontracted (pipeline) €."
          emptyTitle="No pipeline"
          emptyHint="Every priced project is fully on a Work Order."
        />
      </div>

      {descoped.length > 0 && (
        <div className="pipeline-descoped">
          <span className="pipeline-descoped__title">Descoped — removed opportunity</span>
          <ul className="pipeline-descoped__list">
            {descoped.map((p) => (
              <li key={p.id} className="pipeline-descoped__row">
                <span className="chip chip--descoped">Descoped</span>
                <span className="pipeline-descoped__name">{p.name}</span>
                <span className="num pipeline-descoped__amount">
                  −{formatMoney(p.clientEstimate ?? 0)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export default PipelinePanel;
