import { useMemo, useState } from 'react';
import {
  useData,
  useGapBySkillMonth,
  useGapBySkillQuarter,
} from '../../state/hooks';
import { quarterLabel } from '../../engine';
import type { GapCell } from '../../engine';
import { DataGrid, type DataGridColumn } from '../../components/DataGrid';
import { EmptyState } from '../../components/ui';
import type { SkillProfile } from '../../domain/types';
import { topCallouts } from './callouts';
import {
  cellId,
  distinctPeriods,
  indexCells,
  maxAbsGap as maxAbsGapOf,
} from './gap';
import { monthLabel } from './labels';
import { HeatCell } from './HeatCell';
import './CrossReference.css';

type Granularity = 'month' | 'quarter';

export default function CrossReference() {
  const data = useData();
  const [granularity, setGranularity] = useState<Granularity>('quarter');

  const monthCells = useGapBySkillMonth();
  const quarterCells = useGapBySkillQuarter();
  const cells: GapCell[] = granularity === 'month' ? monthCells : quarterCells;

  const periods = useMemo(() => distinctPeriods(cells), [cells]);
  const byCell = useMemo(() => indexCells(cells), [cells]);
  const maxAbs = useMemo(() => maxAbsGapOf(cells), [cells]);

  const periodLabel = useMemo(() => {
    const fmt = (key: string): string =>
      granularity === 'month'
        ? monthLabel(key)
        : quarterLabel(key, data.fiscalConfig);
    const map = new Map<string, string>();
    for (const p of periods) map.set(p, fmt(p));
    return map;
  }, [periods, granularity, data.fiscalConfig]);

  const skillName = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of data.skillProfiles) map.set(s.id, s.name);
    return map;
  }, [data.skillProfiles]);

  const callouts = useMemo(
    () =>
      topCallouts(
        cells.map((c) => ({
          ...c,
          skillName: skillName.get(c.skillProfileId) ?? c.skillProfileId,
          periodLabel: periodLabel.get(c.periodKey) ?? c.periodKey,
        })),
      ),
    [cells, skillName, periodLabel],
  );

  const columns: DataGridColumn[] = useMemo(
    () =>
      periods.map((p) => ({
        key: p,
        header: periodLabel.get(p) ?? p,
        align: 'right' as const,
      })),
    [periods, periodLabel],
  );

  const isEmpty = periods.length === 0 || maxAbs === 0;

  if (isEmpty) {
    return (
      <section className="cr">
        <div className="cr__head">
          <div>
            <h2 className="cr__title">Cross-Reference</h2>
            <p className="cr__subtitle">
              Where supply meets demand, skill by skill, period by period.
            </p>
          </div>
        </div>
        <EmptyState
          title="No gaps to show yet"
          description="This view fills in once you staff resources in Team Management and estimate project demand in Project Estimation. Then every skill's surplus or shortfall lights up here."
        />
      </section>
    );
  }

  const renderCell = (skill: SkillProfile, columnKey: string) => {
    const cell = byCell.get(cellId(skill.id, columnKey));
    if (!cell) return null;
    return <HeatCell cell={cell} maxAbsGap={maxAbs} />;
  };

  return (
    <section className="cr">
      <div className="cr__head">
        <div>
          <h2 className="cr__title">Cross-Reference</h2>
          <p className="cr__subtitle">
            Supply against demand for every skill. Red means hire or pull
            in; teal means free capacity to redeploy.
          </p>
        </div>
        <div
          className="cr__toggle"
          role="group"
          aria-label="Period granularity"
        >
          <button
            type="button"
            className="cr__toggle-btn"
            aria-pressed={granularity === 'month'}
            onClick={() => setGranularity('month')}
          >
            Month
          </button>
          <button
            type="button"
            className="cr__toggle-btn"
            aria-pressed={granularity === 'quarter'}
            onClick={() => setGranularity('quarter')}
          >
            Quarter
          </button>
        </div>
      </div>

      {callouts.length > 0 && (
        <div className="cr__callouts" aria-label="Largest gaps">
          {callouts.map((c) => (
            <span
              key={c.key}
              className={`cr__callout cr__callout--${c.tone}`}
              title={c.text}
            >
              <span className="cr__callout-dot" aria-hidden="true" />
              {c.text}
            </span>
          ))}
        </div>
      )}

      <DataGrid<SkillProfile>
        columns={columns}
        rows={data.skillProfiles}
        rowKey={(s) => s.id}
        rowHeader={(s) => s.name}
        renderCell={renderCell}
      />

      <div className="cr__legend" aria-hidden="true">
        <span className="cr__legend-item">
          <span className="cr__legend-swatch cr__legend-swatch--deficit" />
          Deficit — need more
        </span>
        <span className="cr__legend-item">
          <span className="cr__legend-swatch cr__legend-swatch--neutral" />
          Balanced
        </span>
        <span className="cr__legend-item">
          <span className="cr__legend-swatch cr__legend-swatch--surplus" />
          Surplus — free capacity
        </span>
      </div>
    </section>
  );
}
