// Cockpit — the hero, read-only surface. KPI strip, the supply/demand gap
// heatmap, then the five sharpest shortfalls. Nothing here mutates state.

import { useMemo, type CSSProperties } from 'react';
import { useGapBySkillMonth, useOrderedSkills } from '../../state/hooks';
import { useSelectedQuarter } from '../../state/quarter';
import { biggestDeficits, gapTone, maxAbsGap, monthLabel, quarterMonths, tintIntensity } from '../../engine';
import { formatFte } from '../../lib/format';
import { EmptyState } from '../../components/ui';
import { QuarterSelect } from '../../components/QuarterSelect';
import { KpiStrip } from './KpiStrip';
import { GapHeatmap } from './GapHeatmap';
import './cockpit.css';

function signedFte(n: number): string {
  const formatted = formatFte(n);
  return n > 0 ? `+${formatted}` : formatted;
}

export function Cockpit() {
  const { selectedQuarter, setSelectedQuarter, availableQuarters } = useSelectedQuarter();
  const months = useMemo(() => quarterMonths(selectedQuarter), [selectedQuarter]);
  const prevMonths = useMemo(() => {
    const i = availableQuarters.indexOf(selectedQuarter);
    return i > 0 ? quarterMonths(availableQuarters[i - 1]) : [];
  }, [availableQuarters, selectedQuarter]);
  const gapCells = useGapBySkillMonth(months);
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
          <QuarterSelect
            value={selectedQuarter}
            options={availableQuarters}
            onChange={setSelectedQuarter}
          />
        </div>
      </header>

      <KpiStrip months={months} prevMonths={prevMonths} />

      <div className="cockpit__section">
        <h2 className="cockpit__section-title">Supply vs. demand, by skill</h2>
        <GapHeatmap months={months} />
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
              const intensity = tintIntensity(c.gap, maxAbs);
              const style = { '--tint': String(intensity) } as CSSProperties;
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
                    <span className="deficit-row__bar-fill" style={{ width: `${Math.round(intensity * 100)}%` }} />
                  </span>
                  <span className="deficit-row__gap num">{signedFte(c.gap)} FTE</span>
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
