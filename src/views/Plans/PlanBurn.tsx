'use client';

// The Burn view: the delivery-group ledger as the main region and, from 1400px,
// the selected group's chart and stat strip in the rail beside it.
//
// BELOW 1400 THE CHART SITS ABOVE THE LEDGER. Choosing a row changes the chart,
// and a chart parked under a thirty-row ledger changes off screen: the click
// would answer nowhere the reader is looking. The rail is first in the DOM for
// that reason, so reading order and visual order agree at every width; from
// 1400 the sheet moves it to the second column.
//
// WHICH GROUP THE CHART SHOWS. `selectedGroupId` comes from the shell, which
// falls back to the first group; that group can be one the ledger folds (a quiet
// quotation) or one it does not list as a row (a plan nobody linked). The chart
// then shows the first listed group instead, so the highlighted row and the
// chart always agree. With no listed group there is no rail.
//
// THE PAGE IS A FRAGMENT-LEVEL BLOCK: `.layout` is a direct child of <main>
// (the `.shell:has(.layout)` rule in src/views/Team/index.tsx's comment).

import { BurnLedger } from './BurnLedger';
import { BurnStrip } from './BurnStrip';
import { BurnUpChart } from './BurnUpChart';
import { ledgerSections, hasEffort } from './burnModel';
import type { PlansModel } from './plansModel';

export interface PlanBurnProps {
  model: PlansModel;
  /** The group the chart shows; null only when there are no groups. */
  selectedGroupId: string | null;
  onSelectGroup: (groupId: string) => void;
}

export function PlanBurn({ model, selectedGroupId, onSelectGroup }: PlanBurnProps) {
  const { rows } = ledgerSections(model);
  const chartRow = rows.find((r) => r.group.id === selectedGroupId) ?? rows[0] ?? null;
  const effort = chartRow !== null && hasEffort(model, chartRow);

  return (
    <div className={`layout page-inset pb-layout${chartRow ? '' : ' pb-layout--solo'}`}>
      {chartRow && (
        <aside className="pb-aside" aria-label="Selected group">
          <div className="layout__rail pb-rail">
            <h3 className="pb-rail__t">{chartRow.label}</h3>
            {model.devopsImport === null ? (
              <p className="pb-chart__empty">
                The burn-up needs a DevOps extract: it draws burned effort against the plan and the
                quote.
              </p>
            ) : (
              <>
                <BurnUpChart row={chartRow} asOf={model.asOf} />
                {effort && <BurnStrip row={chartRow} asOf={model.asOf} />}
              </>
            )}
          </div>
        </aside>
      )}
      <div className="pb-main">
        <BurnLedger
          model={model}
          chartGroupId={chartRow?.group.id ?? null}
          onSelectGroup={onSelectGroup}
        />
      </div>
    </div>
  );
}
