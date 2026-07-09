// DemandSummaryDrawer — the demand-by-skill roll-up as a tile docked to the
// bottom of the view. Collapsed, it's a slim handle showing the grand-total
// FTE; clicking it slides the full roll-up up from the bottom. Keeps the long
// project list uncluttered while the summary stays one click away.

import { useMemo, useState } from 'react';
import { ChevronIcon } from '../../components/ui';
import { formatFte } from '../../lib/format';
import { useData, useDemandBySkillMonth } from '../../state/hooks';
import { DemandRollup } from './DemandRollup';

export function DemandSummaryDrawer({ projectIds }: { projectIds?: ReadonlyArray<string> }) {
  const [open, setOpen] = useState(false);
  const data = useData();
  const months = useMemo(() => [...data.estimateMonths].sort(), [data.estimateMonths]);
  const demand = useDemandBySkillMonth(months, projectIds);
  const total = useMemo(() => demand.reduce((sum, c) => sum + c.fte, 0), [demand]);

  return (
    <aside className={'demand-drawer glass' + (open ? ' is-open' : '')} aria-label="Demand summary">
      <div className="demand-drawer__body" id="demand-drawer-body" inert={open ? undefined : true}>
        <div className="demand-drawer__inner">
          <DemandRollup projectIds={projectIds} />
        </div>
      </div>
      <button
        type="button"
        className="demand-drawer__handle"
        aria-expanded={open}
        aria-controls="demand-drawer-body"
        onClick={() => setOpen((o) => !o)}
      >
        <span className="demand-drawer__handle-titles">
          <span className="demand-drawer__handle-title">Demand summary</span>
          <span className="demand-drawer__handle-sub">by skill &times; month</span>
        </span>
        <span className="demand-drawer__handle-total num">
          <span className="demand-drawer__handle-total-label">Total</span>
          {formatFte(total)} FTE
        </span>
        <ChevronIcon dir={open ? 'down' : 'up'} />
      </button>
    </aside>
  );
}

export default DemandSummaryDrawer;
