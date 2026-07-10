// The hero surface: a bespoke opaque-tile heatmap of the quarter, by skill ×
// month. Two modes (never a <table>, never .glass):
//   - 'gap'    — supply − demand on a diverging scale.
//   - 'demand' — demand FTE on a sequential accent ramp.
// Each row carries a trailing per-skill quarter average; a totals row closes it.

import { useMemo, type CSSProperties } from 'react';
import type { MonthKey } from '../../domain/types';
import { useDemandBySkillMonth, useGapBySkillMonth, useOrderedSkills } from '../../state/hooks';
import { gapTone, maxAbsGap, monthLabel } from '../../engine';
import type { GapCell, SkillMonthCell } from '../../engine';
import { formatFte } from '../../lib/format';
import { EmptyState } from '../../components/ui';
import { HeatCell, type HeatMode } from './HeatCell';

export interface GapHeatmapProps {
  /** The 3 calendar months of the selected quarter. */
  months: MonthKey[];
  mode: HeatMode;
}

function signed(n: number): string {
  const formatted = formatFte(n);
  return n > 0 ? `+${formatted}` : formatted;
}

export function GapHeatmap({ months, mode }: GapHeatmapProps) {
  const skills = useOrderedSkills();
  const gapCells = useGapBySkillMonth(months);
  const demandCells = useDemandBySkillMonth(months);

  const gapByKey = useMemo(() => {
    const map = new Map<string, GapCell>();
    for (const c of gapCells) map.set(`${c.skillProfileId}|${c.monthKey}`, c);
    return map;
  }, [gapCells]);

  const demandByKey = useMemo(() => {
    const map = new Map<string, SkillMonthCell>();
    for (const c of demandCells) map.set(`${c.skillProfileId}|${c.monthKey}`, c);
    return map;
  }, [demandCells]);

  const maxAbs = useMemo(() => maxAbsGap(gapCells), [gapCells]);
  const maxDemand = useMemo(
    () => demandCells.reduce((m, c) => (c.fte > m ? c.fte : m), 0),
    [demandCells],
  );

  const monthCount = months.length || 1;

  if (skills.length === 0) {
    return (
      <div className="heatmap-wrap card">
        <EmptyState
          title="No skills configured yet"
          hint="Add skill profiles in Data & Settings to populate the heatmap."
        />
      </div>
    );
  }

  const gridStyle = {
    gridTemplateColumns: `minmax(150px, 1.3fr) repeat(${months.length}, minmax(104px, 1fr)) minmax(92px, 0.85fr)`,
  } as CSSProperties;

  // Per-skill quarter average (the trailing summary column).
  const skillAvg = (skillId: string): { gap: number; demand: number } => {
    let g = 0;
    let d = 0;
    for (const m of months) {
      g += gapByKey.get(`${skillId}|${m}`)?.gap ?? 0;
      d += demandByKey.get(`${skillId}|${m}`)?.fte ?? 0;
    }
    return { gap: g / monthCount, demand: d / monthCount };
  };

  // Totals row: per month, summed across skills (net gap / total demand).
  const monthTotal = (m: MonthKey): { gap: number; demand: number } => {
    let g = 0;
    let d = 0;
    for (const s of skills) {
      g += gapByKey.get(`${s.id}|${m}`)?.gap ?? 0;
      d += demandByKey.get(`${s.id}|${m}`)?.fte ?? 0;
    }
    return { gap: g, demand: d };
  };
  const grandGap = months.reduce((s, m) => s + monthTotal(m).gap, 0) / monthCount;
  const grandDemand = months.reduce((s, m) => s + monthTotal(m).demand, 0) / monthCount;

  return (
    <div className={`heatmap-wrap card heatmap-wrap--${mode}`}>
      <div className="heatmap-scroll">
        <div
          className="heatmap"
          role="table"
          aria-label={
            mode === 'gap'
              ? 'Supply minus demand gap, by skill and month'
              : 'Demand FTE, by skill and month'
          }
          style={gridStyle}
        >
          <div className="heatmap__row heatmap__row--head" role="row">
            <div className="heatmap__corner" role="columnheader">
              Skill
            </div>
            {months.map((m) => (
              <div key={m} className="heatmap__col-head" role="columnheader">
                {monthLabel(m)}
              </div>
            ))}
            <div className="heatmap__col-head heatmap__col-head--summary" role="columnheader">
              Q avg
            </div>
          </div>

          {skills.map((skill) => {
            const avg = skillAvg(skill.id);
            const avgTone = mode === 'gap' ? gapTone(avg.gap) : 'neutral';
            return (
              <div key={skill.id} className="heatmap__row" role="row">
                <div className="heatmap__row-head" role="rowheader">
                  {skill.name}
                </div>
                {months.map((m) => {
                  const gcell = gapByKey.get(`${skill.id}|${m}`);
                  const supplyFTE = gcell?.supplyFTE ?? 0;
                  const demandFTE = gcell?.demandFTE ?? 0;
                  const gap = gcell?.gap ?? 0;
                  return (
                    <div
                      key={m}
                      role="gridcell"
                      className="heatmap__cell"
                      aria-label={`${skill.name}, ${monthLabel(m)}: supply ${formatFte(
                        supplyFTE,
                      )}, demand ${formatFte(demandFTE)}, gap ${formatFte(gap)}`}
                    >
                      <HeatCell
                        mode={mode}
                        supplyFTE={supplyFTE}
                        demandFTE={demandFTE}
                        gap={gap}
                        maxAbs={maxAbs}
                        maxDemand={maxDemand}
                      />
                    </div>
                  );
                })}
                <div
                  role="gridcell"
                  className={`heatmap__summary heatmap__summary--${avgTone}`}
                >
                  <span className="num">
                    {mode === 'gap' ? signed(avg.gap) : formatFte(avg.demand)}
                  </span>
                </div>
              </div>
            );
          })}

          <div className="heatmap__row heatmap__row--foot" role="row">
            <div className="heatmap__foot-label" role="rowheader">
              {mode === 'gap' ? 'Net gap' : 'Total demand'}
            </div>
            {months.map((m) => {
              const t = monthTotal(m);
              const val = mode === 'gap' ? t.gap : t.demand;
              const tone = mode === 'gap' ? gapTone(t.gap) : 'neutral';
              return (
                <div key={m} className={`heatmap__foot-cell heatmap__foot-cell--${tone}`} role="cell">
                  <span className="num">{mode === 'gap' ? signed(val) : formatFte(val)}</span>
                </div>
              );
            })}
            <div className="heatmap__foot-cell heatmap__foot-cell--summary" role="cell">
              <span className="num">
                {mode === 'gap' ? signed(grandGap) : formatFte(grandDemand)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {mode === 'gap' ? (
        <div className="heatmap-legend" aria-hidden="true">
          <div className="heatmap-legend__ramp heatmap-legend__ramp--diverging" />
          <div className="heatmap-legend__ticks">
            <span>−{formatFte(maxAbs)} FTE short</span>
            <span>balanced</span>
            <span>+{formatFte(maxAbs)} FTE free</span>
          </div>
        </div>
      ) : (
        <div className="heatmap-legend" aria-hidden="true">
          <div className="heatmap-legend__ramp heatmap-legend__ramp--sequential" />
          <div className="heatmap-legend__ticks">
            <span>0 FTE</span>
            <span>demand intensity</span>
            <span>{formatFte(maxDemand)} FTE busiest</span>
          </div>
        </div>
      )}
    </div>
  );
}

export default GapHeatmap;
