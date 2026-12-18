'use client';

// Data & Settings — seven panels, one measure, and a rail.
//
// THIS IS THE ONE VIEW THAT KEEPS A FIXED MEASURE AT EVERY WIDTH, and
// DESIGN.md carves it out by name: everywhere else reclaimed width becomes a
// second region, here the form column is capped at `.meas` (1240) and stays
// there from 1280 to 3440. A label, its control and its help line are one
// object about forty characters wide; stretching that object across a 2552px
// container puts "Billing 21 days, 2 under the calendar" two feet from the
// field it describes.
//
// NOTHING IS DERIVED IN THIS FILE OR IN ANY PANEL. Every figure, every
// footnote and every disabled reason comes out of `buildDataModel` in one pass
// over one snapshot, so the hero's "nine skills and five day rates", the
// band's claim, the rail's property list and the eight blocked Remove buttons
// cannot disagree with each other. The panels take the model and the store;
// they count nothing themselves.
//
// `.data-layout` AND NOT `.layout`, AND THAT IS A WIDTH DECISION RATHER THAN
// A STYLE ONE. The shell grows its container to --page-wide (2680) for any
// page that declares `.layout`, and grows the top nav with it. This screen has
// a rail and still must not take that width: its own measurement is that it
// earns no ultrawide dividend of either kind, so a 2680 container would hold a
// 1764 page and 900px of nothing, and the hero would be capped and
// left-aligned by `.shell:has(.layout) .shell__content > :not(.layout)` while
// the grid beside it was not — two left edges, which is the exact failure that
// selector exists to prevent. Without `.layout` the container settles at
// --page-col + gutters (1928), the nav matches it, and 1240 + 64 + rail fills
// it exactly. The cost is stated in the report: at 2560 and up this nav is
// narrower than the Cockpit's, which is the shell's existing behaviour for
// every one-column page and not something this view invents.
//
// `.page-inset` ON EVERY DIRECT CHILD BELOW THE HERO, which is what holds
// `wordmark.left === h1.left`: the hero is a card with a keyline and sp-4 of
// padding, so its copy starts 17px inside the container, and the inset puts
// the band and the grid on the same line.

import { useMemo } from 'react';
import { Band, PageHero } from '@/components/ui';
import { useCost, useData } from '@/state/hooks';
import { buildDataModel, dataModelInputFromState } from './dataModel';
import { SkillProfilesPanel } from './SkillProfilesPanel';
import { RateConfigPanel } from './RateConfigPanel';
import { DevopsConversionPanel } from './DevopsConversionPanel';
import { BusinessDaysPanel } from './BusinessDaysPanel';
import { SowRegistryPanel } from './SowRegistryPanel';
import { ProjectNamesPanel } from './ProjectNamesPanel';
import { DatasetPanel } from './DatasetPanel';
import { DataRail } from './DataRail';
import { RateIssueBanner } from './RateIssueBanner';
import { RateLadder } from './RateLadder';
import { exportJson } from '@/state/persistence';
import { formatMoney } from '@/lib/format';

/** `canEdit` is a hint from the server page: a viewer sees the conversion factor as text. The endpoint is the authority. */
export function Data({ canEdit = true }: { canEdit?: boolean } = {}) {
  const data = useData();
  const cost = useCost();

  const model = useMemo(() => buildDataModel(dataModelInputFromState(data, cost)), [data, cost]);

  const span =
    model.rateSpan == null
      ? null
      : model.rateSpan.min === model.rateSpan.max
        ? `${formatMoney(model.rateSpan.min, model.currency)} a day, flat`
        : `${formatMoney(model.rateSpan.min, model.currency)} to ${formatMoney(model.rateSpan.max, model.currency)} a day`;

  return (
    <>
      <PageHero
        eyebrow={model.eyebrow}
        headline={model.headline}
        lede={model.lede}
        // THE ONE FILLED PILL DOES THE THING IT SAYS. An "Export before you
        // change anything" that scrolls you to a panel with an export button
        // on it is a signpost wearing a button's clothes; this writes the
        // file. When the card has an anomaly the pill becomes the jump,
        // because the fix is six fields away and no single click performs it.
        primary={
          model.issues.length > 0
            ? { label: 'Fix the rate card', href: '#rates' }
            : { label: 'Export before you change anything', onClick: () => exportJson(data) }
        }
        secondary={{ label: 'See what it prices →', href: '/contract' }}
        figures={[
          {
            id: 'rates',
            lead: true,
            label: 'Day rates',
            value: model.rateCount,
            notes: [
              span ? { text: span, numeric: true } : { text: 'nothing to price with' },
              { text: 'every estimate resolves to one of them' },
            ],
          },
          {
            id: 'skills',
            label: 'Skill profiles',
            value: model.skillCount,
            notes: [
              { text: `${model.premiumFlexCount} bill premium flex`, numeric: true },
              {
                text: `${model.peopleTotal} people mapped to them`,
                numeric: true,
              },
            ],
          },
          {
            id: 'days',
            label: 'Months on file',
            value: model.monthCount,
            notes: [
              { text: `${model.overriddenCount} set by hand`, numeric: true },
              {
                // ONLY SAY "AGAINST N ON THE CALENDAR" WHEN THE TWO DIFFER.
                // On the committed seed all three overrides are set to the
                // Mon–Fri count they replace, so the honest second line is
                // that nothing has moved — not two identical figures printed
                // as though they were a comparison.
                text:
                  model.effectiveDays === model.calendarDays
                    ? `${model.effectiveDays} business days, exactly the calendar`
                    : `${model.effectiveDays} business days billed, ${model.calendarDays} on the calendar`,
                numeric: true,
              },
            ],
          },
          {
            id: 'wo',
            label: 'Work Orders',
            value: model.sowCount,
            notes: [
              {
                text: `${model.contractedProjects} of ${model.projectCount} projects contracted`,
                numeric: true,
              },
              { text: 'the rest is pipeline' },
            ],
          },
        ]}
      />

      <Band
        headingId="data-band-h"
        claim={model.bandClaim}
        note={model.bandNote}
        lead={model.issues.length > 0 ? <RateIssueBanner issues={model.issues} /> : undefined}
        figures={<RateLadder model={model} />}
      />

      <div className="data-layout page-inset">
        <div className="meas data-col">
          <SkillProfilesPanel model={model} />
          <RateConfigPanel model={model} />
          <DevopsConversionPanel canEdit={canEdit} />
          <BusinessDaysPanel model={model} />
          <SowRegistryPanel model={model} />
          <ProjectNamesPanel model={model} />
          <DatasetPanel model={model} />
        </div>
        <aside>
          <DataRail model={model} />
        </aside>
      </div>
    </>
  );
}

export default Data;
