// ProjectHorizonBar — a single project's own estimate horizon control. The
// project's months, grouped by calendar quarter as chips, plus "+ month" /
// "+ quarter" to extend at either end (always contiguous — never leaves a gap).
// EVERY month chip is removable (down to one), so a project can start/end on any
// month: e.g. trim Jul–Sep to make it start in October. Removing a month drops
// that month's estimates for this project.

import { useMemo } from 'react';
import type { Project } from '../../domain/types';
import { monthLabel, orderedQuarters, quarterKeyOf } from '../../engine/index';
import { useStore } from '../../state/store';
import { Button } from '../../components/ui';

export interface ProjectHorizonBarProps {
  project: Project;
}

export function ProjectHorizonBar({ project }: ProjectHorizonBarProps) {
  const addMonth = useStore((s) => s.addProjectEstimateMonth);
  const addQuarter = useStore((s) => s.addProjectEstimateQuarter);
  const addMonthBefore = useStore((s) => s.addProjectEstimateMonthBefore);
  const addQuarterBefore = useStore((s) => s.addProjectEstimateQuarterBefore);
  const removeMonth = useStore((s) => s.removeProjectEstimateMonth);

  const sortedMonths = useMemo(() => [...project.estimateMonths].sort(), [project.estimateMonths]);
  const canRemove = sortedMonths.length > 1;

  const quarterGroups = useMemo(
    () =>
      orderedQuarters(sortedMonths).map((quarterKey) => ({
        quarterKey,
        months: sortedMonths.filter((m) => quarterKeyOf(m) === quarterKey),
      })),
    [sortedMonths],
  );

  return (
    <div className="horizon horizon--project" role="group" aria-label={`${project.name} estimate horizon`}>
      <span className="horizon__label">Horizon</span>

      <div className="horizon__actions horizon__actions--before">
        <Button
          variant="subtle"
          size="sm"
          onClick={() => addQuarterBefore(project.id)}
          title="Add the previous quarter (3 earlier months) to the front of this project"
        >
          ◂ quarter
        </Button>
        <Button
          variant="subtle"
          size="sm"
          onClick={() => addMonthBefore(project.id)}
          title="Add one earlier month to the front of this project"
        >
          ◂ month
        </Button>
      </div>

      <div className="horizon__quarters">
        {quarterGroups.map(({ quarterKey, months }) => (
          <div className="horizon__quarter" key={quarterKey}>
            <span className="horizon__quarter-key">{quarterKey}</span>
            <div className="horizon__chips">
              {months.map((month) => (
                <span key={month} className="chip horizon__chip">
                  {monthLabel(month)}
                  {canRemove && (
                    <button
                      type="button"
                      className="horizon__chip-remove"
                      aria-label={`Remove ${monthLabel(month)} from ${project.name}`}
                      title={`Remove ${monthLabel(month)}`}
                      onClick={() => removeMonth(project.id, month)}
                    >
                      <svg width="9" height="9" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                        <path
                          d="M4 4l8 8M12 4l-8 8"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                        />
                      </svg>
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="horizon__actions">
        <Button
          variant="subtle"
          size="sm"
          onClick={() => addMonth(project.id)}
          title="Add one more month column to the end of this project"
        >
          month ▸
        </Button>
        <Button
          variant="subtle"
          size="sm"
          onClick={() => addQuarter(project.id)}
          title="Add the next full quarter (3 months) to the end of this project"
        >
          quarter ▸
        </Button>
      </div>
    </div>
  );
}

export default ProjectHorizonBar;
