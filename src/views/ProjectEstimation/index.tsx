import { useEffect, useMemo, useState } from 'react';
import { useData } from '../../state/hooks';
import { useStore } from '../../state/store';
import {
  demandLineCost,
  projectQuarterCost,
  quarterKeyOf,
  quarterLabel,
} from '../../engine';
import { DataGrid, type DataGridColumn } from '../../components/DataGrid';
import { FteCell, ClassToggle } from '../../components/cells';
import { EmptyState, Badge } from '../../components/ui';
import type {
  ResourceClass,
  SkillProfile,
} from '../../domain/types';
import { monthColumnLabel, monthRange } from './months';
import {
  cellKey,
  indexProjectLines,
  rowClass,
  rowLines,
} from './selectors';
import { TotalsRail, type QuarterTotal } from './TotalsRail';
import './ProjectEstimation.css';

export default function ProjectEstimation() {
  const data = useData();
  const upsertDemandLine = useStore((s) => s.upsertDemandLine);

  const [projectId, setProjectId] = useState<string>('');

  // Keep the picker selection valid as projects come and go.
  useEffect(() => {
    if (data.projects.length === 0) {
      if (projectId !== '') setProjectId('');
      return;
    }
    if (!data.projects.some((p) => p.id === projectId)) {
      setProjectId(data.projects[0].id);
    }
  }, [data.projects, projectId]);

  const project = data.projects.find((p) => p.id === projectId) ?? null;

  const months = useMemo(
    () => (project ? monthRange(project.startMonth, project.endMonth) : []),
    [project],
  );

  // Month columns, grouped by quarter label.
  const columns = useMemo<DataGridColumn[]>(
    () =>
      months.map((m) => ({
        key: m,
        header: monthColumnLabel(m),
        group: quarterLabel(quarterKeyOf(m, data.fiscalConfig), data.fiscalConfig),
        align: 'center',
        width: 84,
      })),
    [months, data.fiscalConfig],
  );

  // Sparse demand lines for the selected project, indexed by skill|month.
  const cells = useMemo(
    () => (project ? indexProjectLines(data.demandLines, project.id) : new Map()),
    [data.demandLines, project],
  );

  // Live totals: per month, per quarter, project total — recomputed on any
  // FTE/class change because `data` is a fresh object each mutation.
  const { quarters, projectTotal } = useMemo(() => {
    if (!project) return { quarters: [] as QuarterTotal[], projectTotal: 0 };

    const profileMap = new Map<string, SkillProfile>(
      data.skillProfiles.map((p) => [p.id, p]),
    );
    const monthCost = new Map<string, number>(months.map((m) => [m, 0]));
    for (const line of data.demandLines) {
      if (line.projectId !== project.id) continue;
      if (!monthCost.has(line.monthKey)) continue;
      const profile = profileMap.get(line.skillProfileId);
      if (!profile) continue;
      monthCost.set(
        line.monthKey,
        monthCost.get(line.monthKey)! +
          demandLineCost(line, profile, data.rateCard, data.businessDayOverrides),
      );
    }

    // Group months into quarters, preserving calendar order.
    const order: string[] = [];
    const byQuarter = new Map<string, string[]>();
    for (const m of months) {
      const qk = quarterKeyOf(m, data.fiscalConfig);
      if (!byQuarter.has(qk)) {
        byQuarter.set(qk, []);
        order.push(qk);
      }
      byQuarter.get(qk)!.push(m);
    }

    const qTotals: QuarterTotal[] = order.map((qk) => ({
      quarterKey: qk,
      label: quarterLabel(qk, data.fiscalConfig),
      cost: projectQuarterCost(project.id, qk, data),
      months: byQuarter.get(qk)!.map((m) => ({
        monthKey: m,
        label: monthColumnLabel(m),
        cost: monthCost.get(m) ?? 0,
      })),
    }));

    const total = qTotals.reduce((sum, q) => sum + q.cost, 0);
    return { quarters: qTotals, projectTotal: total };
  }, [project, months, data]);

  if (data.projects.length === 0) {
    return (
      <section className="pe">
        <h2 className="pe__title">Project Estimation</h2>
        <EmptyState
          title="No projects yet"
          description="Create a project in the Projects & SOW view, then return here to estimate its monthly demand."
        />
      </section>
    );
  }

  const onFte = (skillProfileId: string, monthKey: string, fte: number) => {
    if (!project) return;
    const current = rowClass(cells, skillProfileId);
    upsertDemandLine({
      projectId: project.id,
      skillProfileId,
      monthKey,
      fte,
      demandClass: current,
    });
  };

  // Re-price every existing cell in a row when its class flips.
  const onRowClass = (skillProfileId: string, next: ResourceClass) => {
    if (!project) return;
    for (const line of rowLines(cells, skillProfileId)) {
      upsertDemandLine({
        projectId: project.id,
        skillProfileId,
        monthKey: line.monthKey,
        fte: line.fte,
        demandClass: next,
      });
    }
  };

  return (
    <section className="pe">
      <div className="pe__head">
        <h2 className="pe__title">Project Estimation</h2>
        <label className="pe__picker">
          Project
          <select
            className="pe__select"
            aria-label="Select project"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
          >
            {data.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {project && (
            <span className="pe__span">
              {project.startMonth} → {project.endMonth}
            </span>
          )}
        </label>
      </div>

      <div className="pe__body">
        <div className="pe__grid">
          <DataGrid
            columns={columns}
            rows={data.skillProfiles}
            rowKey={(p) => p.id}
            rowHeader={(p) => {
              const cls = rowClass(cells, p.id);
              return (
                <div className="pe__rowhead">
                  <span className="pe__rowname">
                    {p.name}
                    {p.premiumFlex && (
                      <>
                        {' '}
                        <Badge tone="accent">Premium</Badge>
                      </>
                    )}
                  </span>
                  <ClassToggle
                    value={cls}
                    onChange={(v) => onRowClass(p.id, v)}
                  />
                </div>
              );
            }}
            renderCell={(p, columnKey) => {
              const line = cells.get(cellKey(p.id, columnKey));
              return (
                <FteCell
                  value={line?.fte ?? 0}
                  onCommit={(n) => onFte(p.id, columnKey, n)}
                />
              );
            }}
          />
        </div>

        <TotalsRail quarters={quarters} projectTotal={projectTotal} />
      </div>
    </section>
  );
}
