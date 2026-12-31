'use client';

// Contracting (/contract; it was Contract & WOs) — the ledger screen.
//
// THE DISCIPLINE IS THAT EVERY FIGURE FOOTS VISIBLY. Not "the totals are
// right": right and unshown is what the previous version had, and a reader who
// has to do the arithmetic to find the claim will not do the arithmetic. So each
// block that carries a total carries its identity in words directly beneath it,
// and every one of those sentences is DERIVED in contractModel.ts, beside the
// figures it claims about, and pinned in contractModel.test.ts.
//
// THE ORDER IS THE ARGUMENT, TOP TO BOTTOM:
//
//   1. the banner      one number, the portfolio, and one bar that splits it into
//                      contracted and pipeline; under it a thinner bar for the
//                      internal cost of the same work, on the SAME scale
//   2. the funding     what that cost is paid out of: four sources, one bar,
//                      four tiles, on the cost basis
//   3. the year        the contract by calendar year, each year its own split;
//                      the question people ask ("what did we sign for 26?"),
//                      so it sits directly above the quarters it sums
//   4. the portfolio   the contract by quarter, at the basis it is written in
//   5. the WO table    which orders make up Contracted, who owns them, what
//      beside the rail they run to, and the one editable cell; beside it the work
//                      running outside any of them
//
// TWO BASES, AND NAMING THEM IS THE REBUILD. The app holds a client ESTIMATE
// (what the contract is written in) and an internal FTE × rate COST (what the
// work costs). The old screen printed a 56px "€0" portfolio from the first and a
// €618,480 funding table from the second, on the same scroll, with nothing in
// between saying they measured different things. Both figures were correct. The
// page was not. The banner now puts them on one scale, and every block says
// which basis it is in.
//
// NOTHING IS DERIVED IN THIS FILE, for the reason features/team/gap/index.tsx gives:
// one model pass means the banner's claim, the bands' figures, the table and the
// rail cannot disagree with each other. The one thing read from the environment
// is TODAY, once, and handed to the model — which Work Orders are archived is a
// fact about the date, and the model stays pure by being told it.
//
// A FRAGMENT, NOT A WRAPPER, AND THE SHELL IS WHY. AppShell.css caps every non-grid child at 1800 in a 2680
// container, with
// `.shell__content > :not(.layout)` — a DIRECT-CHILD
// selector at (0,3,0), so a wrapping <div> would absorb it and cancel the
// ultrawide behaviour. The rhythm between the blocks is margin, in page.css.

import { useMemo } from 'react';
import { EmptyState, PageHero, type HeroFigure } from '@/components/ui';
import { formatMoney } from '@/lib/format';
import { useCost, useData, useKnownWoCodes } from '@/state/hooks';
import { useOfficialContract } from './useOfficialContract';
import { todayIso } from '@/derive/workOrderTerm';
import { buildContractModel } from './contractModel';
import { HeroBars } from './HeroBars';
import { PortfolioRead } from './PortfolioRead';
import { YearRead } from './YearRead';
import { WorkOrderLedger } from './WorkOrderLedger';
import { FundingLedger } from './FundingLedger';
import { ExposureRail } from './ExposureRail';
import { ExportCsvButton } from '@/components/ExportCsvButton';
import { PrintButton } from '@/components/PrintButton';
import { ViewActions } from '@/components/ViewActions';
import { contractCsvRows, contractQuarterLabel } from './contractCsv';

export function Contract() {
  const data = useData();
  const cost = useCost();
  const official = useOfficialContract();
  const knownWoCodes = useKnownWoCodes();
  // Once per mount. A tab left open across midnight archives a day late, which
  // costs nothing: nothing is written from this value.
  const today = useMemo(() => todayIso(), []);

  const model = useMemo(
    () =>
      buildContractModel({
        projects: data.projects,
        official,
        cost,
        knownWoCodes,
        sows: data.sows,
        today,
      }),
    [data.projects, data.sows, official, cost, knownWoCodes, today],
  );

  if (model.quarterKeys.length === 0) {
    return (
      <div className="card">
        <EmptyState
          title="No horizon to contract against"
          hint="Give a project an estimate month in Quotations and this page gets a ledger."
        />
      </div>
    );
  }

  // ONE FIGURE, AND IT IS THE LEAD TILE. The portfolio is the number the page is
  // about; contracted, pipeline and cost are the bars under it (HeroBars), not
  // three more figures of the same size competing for the reading.
  const figures: HeroFigure[] = [
    {
      id: 'portfolio',
      lead: true,
      label: 'Total portfolio',
      value: <span className="ct-hero__v">{formatMoney(model.portfolio)}</span>,
      notes: [
        {
          text: `Client estimate · ${model.projectCount} ${model.projectCount === 1 ? 'project' : 'projects'}`,
        },
        { text: <HeroBars model={model} /> },
      ],
    },
  ];

  return (
    <>
      {/* `register` IS LEFT AT ITS DEFAULT, WHICH IS COMPACT. DESIGN.md lists
          contract among the four screens that take the compact register, and
          the reason applies here as hard as anywhere: the instrument is the
          ledger, and somebody opens this page to check whether a figure foots,
          not to be persuaded that the portfolio exists. */}
      <PageHero
        eyebrow={model.eyebrow}
        headline={model.headline}
        lede={model.lede}
        primary={{ label: model.ctaLabel, href: '/demand' }}
        secondary={{ label: 'See when it lands →', href: '/roadmap' }}
        figures={figures}
      />

      <ViewActions printScale={55}>
        <ExportCsvButton
          view="Contract"
          quarter={contractQuarterLabel(model)}
          getRows={() => contractCsvRows(model)}
          title="Download the quarter and year ledgers as a CSV"
        />
        <PrintButton view="Contract" quarter={contractQuarterLabel(model)} />
      </ViewActions>

      <div className="print-hide">
        <FundingLedger model={model} />
      </div>

      <div className="print-hide">
        <YearRead model={model} />
      </div>

      <PortfolioRead model={model} />

      <div className="layout page-inset print-hide">
        <div>
          <WorkOrderLedger model={model} projects={data.projects} today={today} />
        </div>
        <aside>
          <ExposureRail model={model} />
        </aside>
      </div>
    </>
  );
}

export default Contract;
