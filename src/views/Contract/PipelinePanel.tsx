// Pipeline panel — the overall opportunity NOT yet fully on a Work Order.
//
// Shows ONE table with two kinds of rows:
//   - ACTIVE rows: projects that carry a pipeline part — pipeline-only projects
//     AND split projects that cross quarters (part contracted, part pipeline).
//     Projects whose every estimated quarter sits on a Work Order are fully
//     contracted and are excluded here (they live in the Work-Order table above).
//   - DESCOPED rows: removed opportunity — a project that was priced (has a
//     client Estimate) and then pulled from scope. Rendered as a NEGATIVE
//     value so the table foots to the same net figure as the totals tiles.
// Active rows sort first (by project order), then descoped rows (by project
// order), so the table reads gross-to-net top-to-bottom.
//
// Net pipeline = gross (Σ active) − descoped (Σ |descoped|).

import { useMemo } from 'react';
import { DataGrid, type DataGridColumn } from '../../components/DataGrid';
import type { Project } from '../../domain/types';
import { orderedQuarters, resolveCreditWo } from '../../engine/index';
import { formatMoney } from '../../lib/format';
import { useCost, useData } from '../../state/hooks';
import './PipelinePanel.css';

interface QuarterPart {
  key: string;
  wo: string | null; // WO code when contracted, else null (pipeline)
  value: number; // this project's cost in the quarter
}

interface ActiveRow {
  kind: 'active';
  project: Project;
  quarters: QuarterPart[];
  value: number; // Σ value of the pipeline (no-WO) quarters — positive
  crossing: boolean; // has BOTH a contracted and a pipeline quarter
}

interface DescopedRow {
  kind: 'descoped';
  project: Project;
  quarters: string[]; // this project's estimate quarters, muted
  value: number; // −(clientEstimate) — negative
}

type PipelineRow = ActiveRow | DescopedRow;

export function PipelinePanel() {
  const data = useData();
  const cost = useCost();

  const activeRows = useMemo<ActiveRow[]>(() => {
    const out: ActiveRow[] = [];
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
      const value = pipelineParts.reduce((s, q) => s + q.value, 0);
      out.push({
        kind: 'active',
        project,
        quarters,
        value,
        crossing: pipelineParts.length > 0 && quarters.some((q) => q.wo !== null),
      });
    }
    return out.sort((a, b) => a.project.order - b.project.order);
  }, [data.projects, cost.projectCostByQuarter]);

  // Descoped projects with a client Estimate — removed opportunity (net negatives).
  // A descoped project whose credit is assigned to an EXISTING WO is excluded:
  // its estimate credits that WO's contracted value, so it's no longer pipeline.
  const knownWo = useMemo(() => new Set(data.sows.map((s) => s.code)), [data.sows]);
  const descopedRows = useMemo<DescopedRow[]>(
    () =>
      data.projects
        .filter(
          (p) => p.descoped && (p.clientEstimate ?? 0) > 0 && !resolveCreditWo(p, knownWo),
        )
        .sort((a, b) => a.order - b.order)
        .map((project) => ({
          kind: 'descoped' as const,
          project,
          quarters: orderedQuarters(project.estimateMonths),
          value: -(project.clientEstimate ?? 0),
        })),
    [data.projects, knownWo],
  );

  const rows = useMemo<PipelineRow[]>(() => [...activeRows, ...descopedRows], [activeRows, descopedRows]);

  const descopedTotal = cost.descopedEstimateTotal;
  const grossPipeline = cost.pipelineValue;
  const netPipeline = grossPipeline - descopedTotal;

  // Muted background + dashed accent for descoped rows — applied per-cell via
  // DataGrid's `cellStyle` hook (the sanctioned way to tint a row without
  // touching DataGrid itself).
  const descopedTint = (row: PipelineRow, accent: boolean) =>
    row.kind === 'descoped'
      ? { background: 'var(--c-surface-2)', ...(accent ? { borderLeft: '2px dashed var(--c-deficit)' } : {}) }
      : undefined;

  const columns: DataGridColumn<PipelineRow>[] = [
    {
      key: 'project',
      header: 'Project',
      sticky: true,
      width: '150px',
      cellStyle: (row) => descopedTint(row, true),
      render: (row) => (
        <span className="pipeline-row__project">
          <span className="pipeline-row__name">{row.project.name}</span>
          {row.kind === 'active' && row.crossing && (
            <span className="pipeline-cross" title="Crosses quarters: part contracted, part pipeline">
              split
            </span>
          )}
          {row.kind === 'descoped' && <span className="chip chip--descoped">Descoped</span>}
        </span>
      ),
    },
    {
      key: 'quarters',
      header: 'Quarters',
      cellStyle: (row) => descopedTint(row, false),
      render: (row) => {
        if (row.kind === 'active') {
          return (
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
          );
        }
        if (row.quarters.length === 0) {
          return <span className="pipeline-quarters__note">Descoped</span>;
        }
        return (
          <span className="pipeline-quarters pipeline-quarters--muted">
            {row.quarters.map((key) => (
              <span key={key} className="chip chip--descoped" title={`${key} · Descoped`}>
                {key}
              </span>
            ))}
          </span>
        );
      },
    },
    {
      key: 'value',
      header: 'Pipeline value',
      align: 'right',
      width: '110px',
      cellStyle: (row) => descopedTint(row, false),
      render: (row) =>
        row.kind === 'descoped' ? (
          <span className="num pipeline-row__amount pipeline-row__amount--neg">
            −{formatMoney(-row.value)}
          </span>
        ) : (
          <span className="num pipeline-row__amount">{formatMoney(row.value)}</span>
        ),
    },
  ];

  return (
    <section className="pipeline-panel glass">
      <header className="pipeline-panel__header">
        <h2 className="pipeline-panel__title">Pipeline — not yet on a Work Order</h2>
        <p className="pipeline-panel__caption">
          Projects carrying a pipeline part, plus descoped projects as removed opportunity (negative
          rows). Fully-contracted projects sit in the Work-Order table above.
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
          rowKey={(row) => `${row.kind}-${row.project.id}`}
          caption="Each project's estimated quarters tagged with the WO that covers them, or “Pipeline” when none does yet; descoped projects follow as negative rows — removed opportunity."
          emptyTitle="No pipeline"
          emptyHint="Every priced project is fully on a Work Order, and nothing has been descoped."
        />
      </div>
    </section>
  );
}

export default PipelinePanel;
