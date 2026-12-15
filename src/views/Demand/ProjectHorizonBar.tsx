// ProjectHorizonBar — a single project's own estimate horizon control. The
// project's months, grouped by calendar quarter as chips, plus "+ month" /
// "+ quarter" to extend at either end (always contiguous — never leaves a gap).
// EVERY month chip is removable (down to one), so a project can start/end on any
// month: e.g. trim Jul–Sep to make it start in October. Removing a month drops
// that month's estimates for this project.

import { useMemo } from 'react';
import type { Project } from '@/domain/types';
import { monthLabel, orderedQuarters, quarterKeyOf } from '@/engine';
import { useStore } from '@/state/store';
import { Button } from '@/components/ui';
import { CloseIcon } from '@/components/ui';
import { projectMonths } from '@/derive/project';

export interface ProjectHorizonBarProps {
  project: Project;
}

export function ProjectHorizonBar({ project }: ProjectHorizonBarProps) {
  const extend = useStore((s) => s.extendProjectHorizon);
  const removeMonth = useStore((s) => s.removeProjectEstimateMonth);
  const addMonth = (id: string) => extend(id, { edge: 'end', months: 1 });
  const addQuarter = (id: string) => extend(id, { edge: 'end', months: 3 });
  const addMonthBefore = (id: string) => extend(id, { edge: 'start', months: 1 });
  const addQuarterBefore = (id: string) => extend(id, { edge: 'start', months: 3 });

  const sortedMonths = useMemo(() => projectMonths(project), [project]);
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
    <div
      className="horizon horizon--project"
      role="group"
      aria-label={`${project.name} estimate horizon`}
    >
      <span className="horizon__label">Horizon</span>

      <div className="horizon__actions horizon__actions--before">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => addQuarterBefore(project.id)}
          title="Add the previous quarter (3 earlier months) to the front of this project"
          aria-label={`Add previous quarter (3 earlier months) to ${project.name}`}
        >
          ◂ quarter
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => addMonthBefore(project.id)}
          title="Add one earlier month to the front of this project"
          aria-label={`Add one earlier month to ${project.name}`}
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
                      <CloseIcon size={9} />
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
          variant="secondary"
          size="sm"
          onClick={() => addMonth(project.id)}
          title="Add one more month column to the end of this project"
          aria-label={`Add one more month to ${project.name}`}
        >
          month ▸
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => addQuarter(project.id)}
          title="Add the next full quarter (3 months) to the end of this project"
          aria-label={`Add next quarter (3 months) to ${project.name}`}
        >
          quarter ▸
        </Button>
      </div>
    </div>
  );
}

export default ProjectHorizonBar;
