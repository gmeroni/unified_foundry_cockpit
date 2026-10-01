'use client';

// Contract & SOW — the ledger screen.
//
// THE DISCIPLINE IS THAT EVERY FIGURE FOOTS VISIBLY. Not "the totals are
// right": right and unshown is what the previous version had, and a reader who
// has to do the arithmetic to find the claim will not do the arithmetic. So
// each of the four tables carries its identity in the caption directly beneath
// it, in words, naming the two numbers and the third they make — and every one
// of those captions is DERIVED in contractModel.ts, beside the figures it
// claims about, and pinned in contractModel.test.ts.
//
// THE FOUR, AND WHAT EACH FOOTS TO:
//
//   1. the portfolio by quarter   contracted + net pipeline = portfolio,
//                                 every quarter column the same way
//   2. the same work at cost      on a Work Order + on nothing = internal cost
//   3. the Work Order ledger      Σ effective = contracted; Σ cost = internal
//                                 cost, with the Unassigned row equal to (2)'s
//                                 "on nothing" row
//   4. the rail's ask             Σ unsigned project-quarters = the exposure,
//                                 which is (3)'s Unassigned row again
//
// TWO BASES, AND NAMING THEM IS THE REBUILD. The app holds a client ESTIMATE
// (what the contract is written in) and an internal FTE × rate COST (what the
// work costs). The old screen printed a 56px "€0" portfolio from the first and
// a €618,480 funding table from the second, on the same scroll, with nothing
// in between saying they measured different things. Both figures were correct.
// The page was not.
//
// NOTHING IS DERIVED IN THIS FILE, for the reason views/Cockpit/index.tsx
// gives: one model pass means the hero's claim, the band's tables, the
// ledgers and the rail cannot disagree with each other.
//
// A FRAGMENT, NOT A WRAPPER, AND THE SHELL IS WHY. AppShell.css widens the
// container past 1800 only for a page that declares a second region, with
// `.shell:has(.layout) .shell__content > :not(.layout)` — a DIRECT-CHILD
// selector at (0,5,0), so a wrapping <div> would absorb it and cancel the
// ultrawide behaviour. The rhythm between the blocks is margin, in
// contract.css.

import { useMemo } from 'react';
import { EmptyState, PageHero } from '@/components/ui';
import { useCost, useData, useKnownWoCodes } from '@/state/hooks';
import { useOfficialContract } from '@/derive/contractOfficial';
import { buildContractModel } from './contractModel';
import { heroFigures } from './contractHero';
import { PortfolioRead } from './PortfolioRead';
import { WorkOrderLedger } from './WorkOrderLedger';
import { FundingLedger } from './FundingLedger';
import { ExposureRail } from './ExposureRail';

export function Contract() {
  const data = useData();
  const cost = useCost();
  const official = useOfficialContract();
  const knownWoCodes = useKnownWoCodes();

  const model = useMemo(
    () => buildContractModel({ projects: data.projects, official, cost, knownWoCodes }),
    [data.projects, official, cost, knownWoCodes],
  );

  if (model.quarterKeys.length === 0) {
    return (
      <div className="card">
        <EmptyState
          title="No horizon to contract against"
          hint="Give a project an estimate month in Project Estimates and this page gets a ledger."
        />
      </div>
    );
  }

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
        figures={heroFigures(model)}
      />

      <PortfolioRead model={model} />

      <div className="layout page-inset">
        <div className="ct2">
          <WorkOrderLedger model={model} />
          <FundingLedger model={model} />
        </div>
        <aside>
          <ExposureRail model={model} />
        </aside>
      </div>
    </>
  );
}

export default Contract;
