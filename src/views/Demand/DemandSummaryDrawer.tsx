// DemandSummaryDrawer — the demand-by-skill roll-up in a sticky bottom drawer
// (see SummaryDrawer). Always visible, aligned to the project cards; the handle
// teases the SELECTED QUARTER's average monthly demand FTE (labeled with the
// quarter so "average of what?" is unambiguous), clicking slides the full
// roll-up up.

import { useMemo } from 'react';
import { SummaryDrawer } from '../../components/SummaryDrawer';
import { quarterMonths } from '../../engine/index';
import { formatFte } from '../../lib/format';
import { useDemandBySkillMonth } from '../../state/hooks';
import { useSelectedQuarter } from '../../state/quarter';
import { DemandRollup } from './DemandRollup';

export function DemandSummaryDrawer({ projectIds }: { projectIds?: ReadonlyArray<string> }) {
  const { selectedQuarter } = useSelectedQuarter();
  const months = useMemo(() => quarterMonths(selectedQuarter), [selectedQuarter]);
  const demand = useDemandBySkillMonth(months, projectIds);
  // Σ(all cells this quarter) / months in the quarter = the average monthly team
  // demand for the selected quarter.
  const avgMonthly = useMemo(
    () => demand.reduce((sum, c) => sum + c.fte, 0) / (months.length || 1),
    [demand, months.length],
  );

  return (
    <SummaryDrawer
      title="Demand summary"
      subtitle="by skill × month"
      teaser={
        <>
          <span className="summary-drawer__teaser-label">Avg · {selectedQuarter}</span>
          {formatFte(avgMonthly)} FTE/mo
        </>
      }
    >
      <DemandRollup projectIds={projectIds} />
    </SummaryDrawer>
  );
}

export default DemandSummaryDrawer;
