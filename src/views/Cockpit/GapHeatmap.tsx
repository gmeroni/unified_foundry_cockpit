// The hero surface: supply-vs-demand gap for every skill, every month of the
// quarter, as a bespoke opaque-cell CSS grid (never a <table>, never .glass).

import { useMemo, type CSSProperties } from 'react';
import type { MonthKey } from '../../domain/types';
import { useGapBySkillMonth, useOrderedSkills } from '../../state/hooks';
import { maxAbsGap, monthLabel } from '../../engine';
import type { GapCell } from '../../engine';
import { formatFte } from '../../lib/format';
import { EmptyState } from '../../components/ui';
import { HeatCell } from './HeatCell';

export interface GapHeatmapProps {
  /** The 3 calendar months of the selected quarter. */
  months: MonthKey[];
}

export function GapHeatmap({ months }: GapHeatmapProps) {
  const skills = useOrderedSkills();
  const gapCells = useGapBySkillMonth(months);

  const byKey = useMemo(() => {
    const map = new Map<string, GapCell>();
    for (const c of gapCells) map.set(`${c.skillProfileId}|${c.monthKey}`, c);
    return map;
  }, [gapCells]);

  const maxAbs = useMemo(() => maxAbsGap(gapCells), [gapCells]);

  if (skills.length === 0) {
    return (
      <div className="heatmap-wrap card">
        <EmptyState
          title="No skills configured yet"
          hint="Add skill profiles in Admin to populate the gap heatmap."
        />
      </div>
    );
  }

  const gridStyle = {
    gridTemplateColumns: `minmax(160px, 1fr) repeat(${months.length}, minmax(110px, 1.1fr))`,
  } as CSSProperties;

  return (
    <div className="heatmap-wrap card">
      <div className="heatmap-scroll">
        <div
          className="heatmap"
          role="table"
          aria-label="Supply minus demand gap, by skill and month"
          style={gridStyle}
        >
          <div className="heatmap__row heatmap__row--head" role="row">
            <div className="heatmap__corner" role="columnheader" aria-hidden="true" />
            {months.map((m) => (
              <div key={m} className="heatmap__col-head" role="columnheader">
                {monthLabel(m)}
              </div>
            ))}
          </div>

          {skills.map((skill) => (
            <div key={skill.id} className="heatmap__row" role="row">
              <div className="heatmap__row-head" role="rowheader">
                {skill.name}
              </div>
              {months.map((m) => {
                const cell = byKey.get(`${skill.id}|${m}`);
                const supplyFTE = cell?.supplyFTE ?? 0;
                const demandFTE = cell?.demandFTE ?? 0;
                const gap = cell?.gap ?? 0;
                return (
                  <div
                    key={m}
                    role="gridcell"
                    className="heatmap__cell"
                    aria-label={`${skill.name}, ${monthLabel(m)}: supply ${formatFte(
                      supplyFTE,
                    )}, demand ${formatFte(demandFTE)}, gap ${formatFte(gap)}`}
                  >
                    <HeatCell supplyFTE={supplyFTE} demandFTE={demandFTE} gap={gap} maxAbs={maxAbs} />
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <div className="heatmap-legend" aria-hidden="true">
        <span className="heatmap-legend__item">
          <span className="heatmap-legend__swatch heatmap-legend__swatch--deficit" />
          Deficit
        </span>
        <span className="heatmap-legend__item">
          <span className="heatmap-legend__swatch heatmap-legend__swatch--neutral" />
          Balanced
        </span>
        <span className="heatmap-legend__item">
          <span className="heatmap-legend__swatch heatmap-legend__swatch--surplus" />
          Surplus
        </span>
      </div>
    </div>
  );
}

export default GapHeatmap;
