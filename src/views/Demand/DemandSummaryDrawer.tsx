// DemandSummaryDrawer — the demand-by-skill roll-up in a sticky bottom drawer
// (see SummaryDrawer). Always visible, aligned to the project cards; the handle
// teases the grand-total demand FTE, clicking slides the full roll-up up.

import { useMemo } from 'react';
import { SummaryDrawer } from '../../components/SummaryDrawer';
import { formatFte } from '../../lib/format';
import { useData, useDemandBySkillMonth } from '../../state/hooks';
import { DemandRollup } from './DemandRollup';

export function DemandSummaryDrawer({ projectIds }: { projectIds?: ReadonlyArray<string> }) {
  const data = useData();
  const months = useMemo(() => [...data.estimateMonths].sort(), [data.estimateMonths]);
  const demand = useDemandBySkillMonth(months, projectIds);
  // FTE averages across months; sums across skills within a month. So the
  // headline is the average monthly team demand: Σ(all cells) / months.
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
          <span className="summary-drawer__teaser-label">Avg</span>
          {formatFte(avgMonthly)} FTE/mo
        </>
      }
    >
      <DemandRollup projectIds={projectIds} />
    </SummaryDrawer>
  );
}

export default DemandSummaryDrawer;
