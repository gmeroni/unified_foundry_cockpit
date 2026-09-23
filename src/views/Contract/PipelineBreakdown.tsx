// Pipeline drilldown, shown inside the Contract detail card's "Pipeline" view.
//
// Two stacked matrices that SHARE the same quarter columns (both use DataGrid
// `fit`, so a quarter lines up straight down the panel):
//
//   Block 1 — Summary "Contracted vs pipeline, by quarter" (how much):
//     rows Contracted / Pipeline (net) / Total portfolio, a column per quarter
//     (FY-banded) + a Total column, with a slim proportional split bar on top.
//   Block 2 — Pipeline projects × quarter (from what): one row per project that
//     carries a pipeline part, plus descoped projects as negative rows; a
//     Gross / Descoped / Net footer per quarter.
//
// OFFICIAL VALUES (via useOfficialContract, display-only): Contracted uses WO
// EFFECTIVE (override-aware) phased by quarter; pipeline uses client ESTIMATES
// (not computed Actuals). Contracted does not fully reconcile by quarter — lump
// / off-horizon WOs have no quarter home, surfaced as a footnote; pipeline +
// portfolio DO foot. Descoped is the engine's (already Estimate-based) spread.

import { useCallback, useMemo } from 'react';
import {
  DataGrid,
  type DataGridColumn,
  type DataGridFooterCell,
  type DataGridGroup,
} from '@/components/DataGrid';
import type { Project } from '@/domain/types';
import { fiscalYearLabel, fiscalYearOf, orderedFiscalYears } from '@/engine';
import { formatMoney, formatMoneyK } from '@/lib/format';
import { useData, useKnownWoCodes } from '@/state/hooks';
import { useOfficialContract } from '@/derive/contractOfficial';
import { bandGroups } from '@/components/bandGroups';
import { projectQuarters, reducesNetPipeline, woFor } from '@/derive/project';

const LABEL_W = '176px';
const TOTAL_W = '112px';

/* ---- Block 1: summary rows ------------------------------------------------ */

type SummaryKind = 'bar' | 'contracted' | 'pipeline' | 'portfolio';

interface SummaryRow {
  key: string;
  kind: SummaryKind;
  label: string;
  cell: (quarterKey: string) => number;
  total: number;
}

/* ---- Block 2: project rows ------------------------------------------------ */

interface QuarterPart {
  wo: string | null; // WO code when contracted, else null (pipeline)
  value: number; // Estimate € for pipeline parts
}

interface ActiveRow {
  kind: 'active';
  project: Project;
  parts: Map<string, QuarterPart>;
  value: number; // Σ pipeline (no-WO) Estimate parts
  crossing: boolean;
}

interface DescopedRow {
  kind: 'descoped';
  project: Project;
  quarters: Set<string>;
  value: number; // −clientEstimate
}

type PipelineRow = ActiveRow | DescopedRow;

/** Proportional two-segment bar (contracted | pipeline). Decorative. */
function MiniBar({ contracted, pipeline }: { contracted: number; pipeline: number }) {
  const c = Math.max(0, contracted);
  const p = Math.max(0, pipeline);
  if (c + p <= 0) return <span className="pb-bar pb-bar--empty" aria-hidden="true" />;
  return (
    <span className="pb-bar" aria-hidden="true">
      {c > 0 && <span className="pb-bar__seg pb-bar__seg--contracted" style={{ flexGrow: c }} />}
      {p > 0 && <span className="pb-bar__seg pb-bar__seg--pipeline" style={{ flexGrow: p }} />}
    </span>
  );
}

export function PipelineBreakdown() {
  const data = useData();
  const official = useOfficialContract();

  const quarterKeys = official.quarterKeys;
  const fiscalYears = useMemo(() => orderedFiscalYears(quarterKeys), [quarterKeys]);

  // useCallback, not plain functions: three memos below call these, and a
  // fresh identity each render meant their dependency arrays could never be
  // honest about what they read.
  const contractedOf = useCallback(
    (qk: string) => official.contractedByQuarter.get(qk) ?? 0,
    [official],
  );
  const netOf = useCallback((qk: string) => official.netPipelineByQuarter.get(qk) ?? 0, [official]);

  const netPipeline = official.netPipelineTotal;
  const portfolio = official.contractedTotal + netPipeline;
  const unphasedContracted = official.contractedUnphased;

  // FY column bands, shared by both grids: [label col][FY…][total col].
  const groups = useMemo<DataGridGroup[]>(() => {
    return bandGroups({
      keys: fiscalYears,
      span: (fy) => quarterKeys.filter((q) => fiscalYearOf(q) === fy).length,
      label: fiscalYearLabel,
      className: () => 'pb-fyband',
      leading: 1, // the row-label column
      trailing: 1, // the total column
    });
  }, [fiscalYears, quarterKeys]);

  /* ---- Block 1 rows ---- */
  const summaryRows = useMemo<SummaryRow[]>(
    () => [
      { key: 'bar', kind: 'bar', label: 'Split', cell: () => 0, total: 0 },
      {
        key: 'contracted',
        kind: 'contracted',
        label: 'Contracted',
        cell: contractedOf,
        total: official.contractedTotal,
      },
      {
        key: 'pipeline',
        kind: 'pipeline',
        label: 'Pipeline — net',
        cell: netOf,
        total: netPipeline,
      },
      {
        key: 'portfolio',
        kind: 'portfolio',
        label: 'Total portfolio',
        cell: (qk) => contractedOf(qk) + netOf(qk),
        total: portfolio,
      },
    ],
    [official, netPipeline, portfolio, contractedOf, netOf],
  );

  const summaryColumns = useMemo<DataGridColumn<SummaryRow>[]>(() => {
    const cols: DataGridColumn<SummaryRow>[] = [
      {
        key: 'label',
        header: 'By quarter',
        sticky: true,
        width: LABEL_W,
        render: (row) =>
          row.kind === 'bar' ? (
            <span className="pb-sum__barlabel">Mix</span>
          ) : (
            <span className={`pb-sum__label pb-sum__label--${row.kind}`}>{row.label}</span>
          ),
      },
    ];
    for (const qk of quarterKeys) {
      cols.push({
        key: qk,
        header: qk,
        align: 'right',
        render: (row) =>
          row.kind === 'bar' ? (
            <MiniBar contracted={contractedOf(qk)} pipeline={netOf(qk)} />
          ) : (
            <span className={`num pb-sum__val pb-sum__val--${row.kind}`}>
              {formatMoneyK(row.cell(qk))}
            </span>
          ),
      });
    }
    cols.push({
      key: 'total',
      header: 'Total',
      align: 'right',
      width: TOTAL_W,
      render: (row) =>
        row.kind === 'bar' ? (
          <MiniBar contracted={official.contractedTotal} pipeline={netPipeline} />
        ) : (
          <span className={`num pb-sum__val pb-sum__val--${row.kind} pb-sum__val--total`}>
            {formatMoney(row.total)}
          </span>
        ),
    });
    return cols;
  }, [quarterKeys, official, netPipeline, contractedOf, netOf]);

  /* ---- Block 2 rows ---- */
  const knownWo = useKnownWoCodes();

  const activeRows = useMemo<ActiveRow[]>(() => {
    const out: ActiveRow[] = [];
    for (const project of data.projects) {
      if (project.archived || project.descoped) continue;
      const estMap = official.pipelineEstByProject.get(project.id);
      if (!estMap || estMap.size === 0) continue; // no pipeline part
      const parts = new Map<string, QuarterPart>();
      let hasContracted = false;
      let value = 0;
      for (const qk of projectQuarters(project)) {
        const wo = woFor(project, qk);
        if (wo !== null) {
          parts.set(qk, { wo, value: 0 });
          hasContracted = true;
        } else {
          const v = estMap.get(qk) ?? 0;
          if (v === 0) continue;
          parts.set(qk, { wo: null, value: v });
          value += v;
        }
      }
      out.push({ kind: 'active', project, parts, value, crossing: hasContracted });
    }
    return out.sort((a, b) => a.project.order - b.project.order);
  }, [data.projects, official]);

  const descopedRows = useMemo<DescopedRow[]>(
    () =>
      data.projects
        .filter((p) => !p.archived && reducesNetPipeline(p, knownWo))
        .sort((a, b) => a.order - b.order)
        .map((project) => ({
          kind: 'descoped' as const,
          project,
          quarters: new Set(projectQuarters(project)),
          value: -(project.clientEstimate ?? 0),
        })),
    [data.projects, knownWo],
  );

  const projectRows = useMemo<PipelineRow[]>(
    () => [...activeRows, ...descopedRows],
    [activeRows, descopedRows],
  );

  const descopedTint = (row: PipelineRow) =>
    row.kind === 'descoped' ? { background: 'var(--c-surface-2)' } : undefined;

  const projectColumns = useMemo<DataGridColumn<PipelineRow>[]>(() => {
    const cols: DataGridColumn<PipelineRow>[] = [
      {
        key: 'project',
        header: 'Project',
        sticky: true,
        width: LABEL_W,
        cellStyle: descopedTint,
        render: (row) => (
          <span className="pb-proj">
            <span className="pb-proj__name">{row.project.name}</span>
            {row.kind === 'active' && row.crossing && (
              <span
                className="pb-proj__tag"
                title="Crosses quarters: part contracted, part pipeline"
              >
                split
              </span>
            )}
            {row.kind === 'descoped' && <span className="chip chip--descoped">Descoped</span>}
          </span>
        ),
      },
    ];
    for (const qk of quarterKeys) {
      cols.push({
        key: qk,
        header: qk,
        align: 'right',
        cellStyle: descopedTint,
        render: (row) => {
          if (row.kind === 'descoped') {
            return row.quarters.has(qk) ? (
              <span className="pb-cell-muted" aria-hidden="true">
                ·
              </span>
            ) : (
              <span className="pb-cell-empty" aria-hidden="true">
                —
              </span>
            );
          }
          const part = row.parts.get(qk);
          if (!part) {
            return (
              <span className="pb-cell-empty" aria-hidden="true">
                —
              </span>
            );
          }
          if (part.wo !== null) {
            return (
              <span className="num pb-wo" title={`Contracted · ${part.wo}`}>
                {part.wo}
              </span>
            );
          }
          return <span className="num pb-cell-pipe">{formatMoneyK(part.value)}</span>;
        },
      });
    }
    cols.push({
      key: 'total',
      header: 'Pipeline',
      align: 'right',
      width: TOTAL_W,
      cellStyle: descopedTint,
      render: (row) =>
        row.kind === 'descoped' ? (
          <span className="num pb-total pb-total--neg">{formatMoney(-row.value)}</span>
        ) : (
          <span className="num pb-total pb-cell-pipe">{formatMoney(row.value)}</span>
        ),
    });
    return cols;
  }, [quarterKeys]);

  const footerRows = useMemo<DataGridFooterCell[][]>(() => {
    const gross: DataGridFooterCell[] = [
      { key: 'l', content: 'Gross pipeline', sticky: true, align: 'left' },
      ...quarterKeys.map((qk) => ({
        key: qk,
        content: formatMoneyK(official.grossPipelineByQuarter.get(qk) ?? 0),
        align: 'right' as const,
      })),
      { key: 't', content: formatMoney(official.grossPipelineTotal), align: 'right' as const },
    ];
    const net: DataGridFooterCell[] = [
      { key: 'l', content: 'Net pipeline', sticky: true, align: 'left', className: 'pb-foot-net' },
      ...quarterKeys.map((qk) => ({
        key: qk,
        content: formatMoneyK(netOf(qk)),
        align: 'right' as const,
        className: 'pb-foot-net',
      })),
      {
        key: 't',
        content: formatMoney(netPipeline),
        align: 'right' as const,
        className: 'pb-foot-net',
      },
    ];
    if (official.descopedTotal > 0) {
      const descoped: DataGridFooterCell[] = [
        { key: 'l', content: 'Descoped', sticky: true, align: 'left' },
        ...quarterKeys.map((qk) => {
          const d = official.descopedByQuarter.get(qk) ?? 0;
          return {
            key: qk,
            content: d > 0 ? `-${formatMoneyK(d)}` : '—',
            align: 'right' as const,
            className: 'pb-foot-neg',
          };
        }),
        {
          key: 't',
          content: `-${formatMoney(official.descopedTotal)}`,
          align: 'right' as const,
          className: 'pb-foot-neg',
        },
      ];
      return [gross, descoped, net];
    }
    return [gross, net];
  }, [quarterKeys, official, netPipeline, netOf]);

  return (
    <div className="pipeline-breakdown">
      <section className="pb-block" aria-label="Contracted vs pipeline, by quarter">
        <header className="pb-block__head">
          <h3 className="pb-block__title">Contracted vs pipeline, by quarter</h3>
          <p className="pb-block__caption">
            Official values — contracted at Work-Order effective value, pipeline at client Estimate.
          </p>
        </header>
        <DataGrid<SummaryRow>
          columns={summaryColumns}
          groups={groups}
          rows={summaryRows}
          rowKey={(row) => row.key}
          fit
          dense
          caption="Contracted (WO effective) and net-pipeline (client Estimate) value per quarter, with portfolio totals."
        />
        {Math.abs(unphasedContracted) >= 1 && (
          <p className="pb-note">
            Contracted total includes <span className="num">{formatMoney(unphasedContracted)}</span>{' '}
            in lump-sum / out-of-horizon Work Orders not phased to a single quarter.
          </p>
        )}
      </section>

      <section className="pb-block" aria-label="Pipeline projects by quarter">
        <header className="pb-block__head">
          <h3 className="pb-block__title">Pipeline projects, by quarter</h3>
          <p className="pb-block__caption">
            Projects carrying a pipeline part, at client Estimate split by quarter. Contracted
            quarters show their WO code (counted in the Contracted tab); descoped projects follow as
            negative rows.
          </p>
        </header>
        <DataGrid<PipelineRow>
          columns={projectColumns}
          groups={groups}
          footerRows={footerRows}
          rows={projectRows}
          rowKey={(row) => `${row.kind}-${row.project.id}`}
          fit
          dense
          caption="Each pipeline project's Estimate per quarter; footer foots to gross, descoped and net pipeline."
          emptyTitle="No pipeline"
          emptyHint="Every priced project is fully on a Work Order, and nothing has been descoped."
        />
      </section>
    </div>
  );
}

export default PipelineBreakdown;
