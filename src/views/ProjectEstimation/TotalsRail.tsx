import type { MonthKey, QuarterKey } from '../../domain/types';
import { formatMoney } from '../../lib/format';

export interface QuarterTotal {
  quarterKey: QuarterKey;
  label: string;
  months: { monthKey: MonthKey; label: string; cost: number }[];
  cost: number;
}

export interface TotalsRailProps {
  quarters: QuarterTotal[];
  projectTotal: number;
}

/** Live € roll-up: cost per month, per quarter, and the project total. */
export function TotalsRail({ quarters, projectTotal }: TotalsRailProps) {
  return (
    <aside className="pe__rail" aria-label="Live cost totals">
      <div className="pe__rail-title">Live cost</div>

      {quarters.map((q) => (
        <div className="pe__rail-section" key={q.quarterKey}>
          <div
            className="pe__rail-row pe__rail-row--quarter"
            data-quarter={q.quarterKey}
          >
            <span className="pe__rail-label">{q.label}</span>
            <span className="pe__rail-value" data-testid={`q-total-${q.quarterKey}`}>
              {formatMoney(q.cost)}
            </span>
          </div>
          {q.months.map((m) => (
            <div className="pe__rail-row" key={m.monthKey}>
              <span className="pe__rail-label">{m.label}</span>
              <span
                className="pe__rail-value"
                data-testid={`m-total-${m.monthKey}`}
              >
                {formatMoney(m.cost)}
              </span>
            </div>
          ))}
        </div>
      ))}

      <div className="pe__rail-section">
        <div className="pe__rail-row pe__rail-row--total">
          <span className="pe__rail-label">Project total</span>
          <span className="pe__rail-value" data-testid="project-total">
            {formatMoney(projectTotal)}
          </span>
        </div>
      </div>
    </aside>
  );
}

export default TotalsRail;
