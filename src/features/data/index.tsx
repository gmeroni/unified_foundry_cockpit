'use client';

// Financials settings (/data, once Data & Settings) — six panels, full width,
// under one strip that says what a save here costs.
//
// EVERY PANEL COLLAPSES, all closed on a first visit (panelState.tsx remembers what you
// open; Panel.tsx draws the header as the disclosure). The six summaries come
// from the model, like everything else here.
//
// THE DEVOPS CONVERSION IS NOT HERE ANY MORE. It is Delivery Monitor's setting and
// renders on /plans/settings (features/plans/settings); its file stays in this folder
// because it is drawn with this screen's Panel and sheet. With it went the only
// thing `canEdit` was for, so this view takes no props. No other panel ever read
// it; PUT /api/state is the authority for all of them.
//
// NO RAIL, AND THE WIDTH IT HELD GOES TO THE PANELS (2026-12-22). The rail was a
// table of contents and the save-cost card. Once every panel folded to one line,
// the closed panels ARE the table of contents — six names, each beside the fact
// you would open it for — so the rail listed the same six names twice, side by
// side, and cost the form column 424px it then could not even fill (`.meas` is
// `margin-inline: 0 auto`, and an auto margin on a grid item turns off stretch,
// so the column shrink-wrapped to whichever panels were open: 680px with only
// the Work Order registry open at 1536, its Owner, Start and End wrapping onto
// three lines). The save-cost card is now a strip above the panels.
//
// WIDER IS NOT A STRETCHED FORM. From 1400 each open panel is two regions, the
// band's shape again: its description and footnote in a left column as wide as
// the band's copy, and its controls on the right, starting on the band's
// figures edge. The controls keep the width they were tuned at (~900px); the
// page gets shorter rather than the fields getting longer. Below 1400 the panel
// stacks, and its controls take the whole width. data.css has the numbers.
//
// NOTHING IS DERIVED IN THIS FILE OR IN ANY PANEL. Every figure, every
// footnote and every disabled reason comes out of `buildDataModel` in one pass
// over one snapshot, so the hero's "nine skills and five day rates", the
// band's claim, the save-cost strip and the eight blocked Remove buttons
// cannot disagree with each other. The panels take the model and the store;
// they count nothing themselves.
//
// NOT `.meas` AND NOT `.layout`: a plain column, so at 2560+ it caps at
// --page-col and aligns left by `.shell__content > :not(.layout):not(.meas)`,
// exactly like the hero and the band above it — one left edge and one right
// edge for all three.
//
// `.page-inset` ON EVERY DIRECT CHILD BELOW THE HERO, which is what holds
// `wordmark.left === h1.left`: the hero is a card with a keyline and sp-4 of
// padding, so its copy starts 17px inside the container, and the inset puts
// the band and the panels on the same line.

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
import { SaveCost } from './SaveCost';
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

      <div className="data-col data-main page-inset">
        <SaveCost model={model} />
        <PanelsProvider summaries={model.summaries}>
          <PanelsToolbar />
          <SkillProfilesPanel model={model} />
          <RateConfigPanel model={model} />
          <BusinessDaysPanel model={model} />
          <SowRegistryPanel model={model} />
          <ProjectNamesPanel model={model} />
          <DatasetPanel model={model} />
        </PanelsProvider>
      </div>
    </>
  );
}

export default Data;
