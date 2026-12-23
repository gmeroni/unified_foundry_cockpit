'use client';

// The Burn view: the ledger as the main region and, from 1400px, the selected
// row's chart, stat strip and stories list in the rail beside it.
//
// BELOW 1400 THE CHART SITS ABOVE THE LEDGER. Choosing a row changes the chart,
// and a chart parked under a thirty-row ledger changes off screen: the click
// would answer nowhere the reader is looking. The rail is first in the DOM for
// that reason, so reading order and visual order agree at every width; from
// 1400 the sheet moves it to the second column.
//
// WHICH ROW THE CHART SHOWS. `selectedGroupId` comes from the shell, which falls
// back to the first live row; that row can be one the ledger folds (a quotation
// with no DevOps work). The chart then shows the first listed row instead, so the
// highlighted row and the chart always agree. Archiving the selected row lands
// here too: it is no longer a live row, so the chart falls to the first one that
// is. With no listed row there is no rail.
//
// ARCHIVE is the page's to perform: `onArchive` / `onRestore` receive the row's
// project names (BurnLedger.tsx has the buttons; `canEdit` gates them).
//
// THE PAGE IS A FRAGMENT-LEVEL BLOCK: `.layout` is a direct child of <main>
// (the `.shell:has(.layout)` rule in src/features/team/index.tsx's comment).

import { BurnLedger } from './BurnLedger';
import { BurnStories } from './BurnStories';
import { BurnStrip } from './BurnStrip';
import { BurnUpChart } from './BurnUpChart';
import { ledgerSections, hasEffort } from './burnModel';
import type { PlansModel } from './plansModel';

export interface PlanBurnProps {
  model: PlansModel;
  /** The row the chart shows; null only when there are no live rows. */
  selectedGroupId: string | null;
  onSelectGroup: (groupId: string) => void;
  /** The session may archive and restore. A hint: the store's endpoint decides. */
  canEdit: boolean;
  /** Hide these project names from the burn. */
  onArchive: (names: string[]) => void;
  /** Bring these project names back. */
  onRestore: (names: string[]) => void;
}

export function PlanBurn({
  model,
  selectedGroupId,
  onSelectGroup,
  canEdit,
  onArchive,
  onRestore,
}: PlanBurnProps) {
  const { rows } = ledgerSections(model);
  const chartRow = rows.find((r) => r.group.id === selectedGroupId) ?? rows[0] ?? null;
  const effort = chartRow !== null && hasEffort(model, chartRow);

  return (
    <div className={`layout page-inset pb-layout${chartRow ? '' : ' pb-layout--solo'}`}>
      {chartRow && (
        <aside className="pb-aside" aria-label="Selected project">
          <div className="layout__rail pb-rail">
            <h3 className="pb-rail__t">{chartRow.label}</h3>
            {model.devopsImport === null ? (
              <p className="pb-chart__empty">
                The burn-up needs a DevOps extract: it draws burned effort against the quote.
              </p>
            ) : (
              <>
                <BurnUpChart row={chartRow} asOf={model.asOf} />
                {effort && <BurnStrip row={chartRow} mdPerSp={model.mdPerSp} />}
                <BurnStories row={chartRow} />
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
          canEdit={canEdit}
          onArchive={onArchive}
          onRestore={onRestore}
        />
      </div>
    </div>
  );
}
