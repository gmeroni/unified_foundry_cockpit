'use client';

// Financials settings (/data, once Data & Settings) — six panels, one measure,
// and a rail.
//
// EVERY PANEL COLLAPSES, all closed on a first visit (panelState.tsx remembers what you
// open; Panel.tsx draws the header as the disclosure). The six summaries come
// from the model, like everything else here.
//
// THE DEVOPS CONVERSION IS NOT HERE ANY MORE. It is Delivery Monitor's setting and
// renders on /plans/settings (views/PlansSettings); its file stays in this folder
// because it is drawn with this screen's Panel and sheet. With it went the only
// thing `canEdit` was for, so this view takes no props. No other panel ever read
// it; PUT /api/state is the authority for all of them.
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
// A STYLE ONE. The container and the nav are the same --page-wide frame on every
// route, this one included (AppShell.css). This screen has a rail and still must
// not spend that width: its own measurement is that it earns no ultrawide
// dividend of either kind. So the grid is capped at --page-col and aligned left
// by `.shell__content > :not(.layout):not(.meas)`, like the hero above it:
// one left edge for hero, band and grid, the wordmark's, and 1240 + 64 + rail
// fills the cap exactly. The space on the right is empty, which is accepted.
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
import { BusinessDaysPanel } from './BusinessDaysPanel';
import { SowRegistryPanel } from './SowRegistryPanel';
import { ProjectNamesPanel } from './ProjectNamesPanel';
import { DatasetPanel } from './DatasetPanel';
import { DataRail } from './DataRail';
import { PanelsProvider, PanelsToolbar } from './panelState';
import { RateIssueBanner } from './RateIssueBanner';
import { RateLadder } from './RateLadder';
import { exportJson } from '@/state/persistence';
import { formatMoney } from '@/lib/format';

export function Data() {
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
        <PanelsProvider summaries={model.summaries}>
          <div className="meas data-col">
            <PanelsToolbar />
            <SkillProfilesPanel model={model} />
            <RateConfigPanel model={model} />
            <BusinessDaysPanel model={model} />
            <SowRegistryPanel model={model} />
            <ProjectNamesPanel model={model} />
            <DatasetPanel model={model} />
          </div>
        </PanelsProvider>
        <aside>
          <DataRail model={model} />
        </aside>
      </div>
    </>
  );
}

export default Data;
