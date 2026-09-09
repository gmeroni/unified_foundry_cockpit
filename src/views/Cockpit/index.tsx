// Cockpit — the hero, read-only surface. KPI strip, the supply/demand gap
// heatmap, then the five sharpest shortfalls. Nothing here mutates state.

import { useMemo, useState } from 'react';
import { useOrderedSkills, useSkillMonthRollup } from '@/state/hooks';
import { useSelectedQuarter } from '@/state/quarter';
import { divergingTint, divergingTintStyle } from '@/lib/tint';
import { biggestDeficits, gapTone, maxAbsGap, monthLabel, quarterMonths } from '@/engine';
import { formatSignedFte } from '@/lib/format';
import { EmptyState } from '@/components/ui';
import { KpiStrip } from './KpiStrip';
import { GapHeatmap } from './GapHeatmap';
import type { HeatMode } from './HeatCell';
import './cockpit.css';

const HEAT_MODES: { value: HeatMode; label: string }[] = [
  { value: 'gap', label: 'Gap' },
  { value: 'demand', label: 'Demand' },
];

export function Cockpit() {
  const { selectedQuarter, availableQuarters } = useSelectedQuarter();
  const [mode, setMode] = useState<HeatMode>('gap');
  const months = useMemo(() => quarterMonths(selectedQuarter), [selectedQuarter]);
  const prevMonths = useMemo(() => {
    const i = availableQuarters.indexOf(selectedQuarter);
    return i > 0 ? quarterMonths(availableQuarters[i - 1]) : [];
  }, [availableQuarters, selectedQuarter]);
  // Same (snapshot, months) roll-up the KPI strip and heatmap read — one pass.
  const { gap: gapCells } = useSkillMonthRollup(months);
  const skills = useOrderedSkills();

  const skillName = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of skills) map.set(s.id, s.name);
    return map;
  }, [skills]);

  const maxAbs = useMemo(() => maxAbsGap(gapCells), [gapCells]);
  const deficits = useMemo(() => biggestDeficits(gapCells, 5), [gapCells]);

  return (
    <section className="cockpit">
      <header className="cockpit__header">
        <div className="cockpit__header-row">
          <div>
            <h1 className="cockpit__title">{selectedQuarter} Cockpit</h1>
            <p className="cockpit__subtitle">Supply, demand, and where the quarter is exposed.</p>
          </div>
        </div>
      </header>

      <KpiStrip months={months} prevMonths={prevMonths} />

      <div className="cockpit__section">
        <div className="cockpit__section-head">
          <div>
            <h2 className="cockpit__section-title">
              {mode === 'gap' ? 'Supply vs. demand, by skill' : 'Demand intensity, by skill'}
            </h2>
            <p className="cockpit__section-sub">
              {mode === 'gap'
                ? 'Each tile is supply minus demand for that skill and month.'
                : 'Each tile is the demand this skill needs that month, shaded by intensity.'}
            </p>
          </div>
          <div className="heat-switch" role="tablist" aria-label="Heatmap view">
            {HEAT_MODES.map((m) => (
              <button
                key={m.value}
                type="button"
                role="tab"
                aria-selected={mode === m.value}
                className={`heat-switch__opt${mode === m.value ? ' is-active' : ''}`}
                onClick={() => setMode(m.value)}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
        <GapHeatmap months={months} mode={mode} />
      </div>

      <div className="cockpit__section">
        <h2 className="cockpit__section-title">Where you&apos;re short</h2>
        {deficits.length === 0 ? (
          <EmptyState
            title="No shortfalls"
            hint="Staffed supply covers demand across every skill and month this quarter."
          />
        ) : (
          <ol className="deficit-list">
            {deficits.map((c, i) => {
              const tone = gapTone(c.gap);
              // The SAME quantised scale as the heatmap above it — this list
              // used a continuous ramp, so the two disagreed on the same gap.
              const intensity = divergingTint(c.gap, maxAbs);
              const style = divergingTintStyle(c.gap, maxAbs);
              return (
                <li
                  key={`${c.skillProfileId}|${c.monthKey}`}
                  className={`deficit-row deficit-row--${tone}`}
                  style={style}
                >
                  <span className="deficit-row__rank num" aria-hidden="true">
                    {i + 1}
                  </span>
                  <span className="deficit-row__skill">
                    {skillName.get(c.skillProfileId) ?? c.skillProfileId}
                  </span>
                  <span className="deficit-row__month">{monthLabel(c.monthKey)}</span>
                  <span className="deficit-row__bar" aria-hidden="true">
                    <span
                      className="deficit-row__bar-fill"
                      style={{ width: `${Math.round(intensity * 100)}%` }}
                    />
                  </span>
                  <span className="deficit-row__gap num">{formatSignedFte(c.gap)} FTE</span>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}

export default Cockpit;
