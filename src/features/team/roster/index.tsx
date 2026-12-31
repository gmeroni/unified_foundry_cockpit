'use client';

// The roster — the weekly-capacity view of the Team page, without its hero.
//
// THIS WAS A PAGE (Team Capacity, `/capacity`) AND IS NOT ONE ANY MORE. `/` is
// the Team page (features/team/index.tsx), which owns the hero, the view switch and
// the URL; this file is what it renders in the "Weekly roster" view, and
// `/capacity` redirects to `/?view=roster`. Everything below the hero is
// unchanged in behaviour: the Add form (whose landmark e2e/fixtures.ts waits on),
// one grid per area, the legend, the skill rail and the orphan warning.
//
// EVERY PERSON COUNT ON THIS VIEW IS THE SELECTED QUARTER'S ROSTER, never
// `data.resources`. See useCapacityModel.ts for the argument; the one place this
// file reads the global list on purpose is the Add form, below.
//
// THE SHAPE IS design/mockups/02-capacity-stripi.html, WITH ONE DEPARTURE: the
// skill roll-up is the rail rather than a soft band between the hero and the
// grids, so the first cell you can type in is no longer a screen below the fold
// and the table is read beside the roster it is worked out from. DESIGN.md is the
// law where the two disagree, and features/team/gap/ is the pattern this follows — a
// model file computes every figure and every sentence in one pass, so the hero,
// the grids and the rail cannot disagree with each other.
//
// NOTHING IS DERIVED IN THIS FILE except what the Add form needs to offer. The
// numbers come out of capacityModel.ts.
//
// A FRAGMENT, NOT A WRAPPER, AND THE SHELL IS WHY. AppShell.css caps every non-grid child at 1800 in a 2680
// container, with `.shell__content > :not(.layout)` — a
// DIRECT-CHILD selector, so the blocks have to be children of <main>. One
// wrapper <div> around them caps the rail grid at 1800 on a 3440 screen and
// quietly cancels the ultrawide behaviour. The Team page composes this as a
// sibling of its own hero and head for the same reason.

import { useMemo, useState, type FormEvent } from 'react';
import { AREAS } from '@/domain/period';
import type { Area } from '@/domain/types';
import { useData, useOrderedSkills, useQuarterRoster } from '@/state/hooks';
import { useStore } from '@/state/store';
import { useSelectedQuarter } from '@/state/quarter';
import { formatFte } from '@/lib/format';
import { Button, EmptyState, SectionCaption, SectionHead, Select } from '@/components/ui';
import { WeeklyCapacityGrid } from './WeeklyCapacityGrid';
import { CopyRosterControl } from './CopyRosterControl';
import { RosterExportButton } from './RosterExportButton';
import { ExportCsvButton } from '@/components/ExportCsvButton';
import { capacityCsvRows } from './capacityCsv';
import { OrphanBanner } from './OrphanBanner';
import { SkillRail } from './SkillRail';
import { areaOptions } from '@/derive/areaSections';
import type { CapacityModel } from './capacityModel';

/** The Add form's "not an existing person" sentinel. Not a valid resource id. */
const NEW_PERSON = '';

/** The roster block's id. Kept from when the hero's pill scrolled here; e2e and deep links may use it. */
const ROSTER_ANCHOR = 'capacity-roster';

export interface CapacityRosterBodyProps {
  model: CapacityModel;
}

export function CapacityRosterBody({ model }: CapacityRosterBodyProps) {
  const data = useData();
  const skills = useOrderedSkills();
  const addResource = useStore((s) => s.addResource);
  const addExistingResourceToQuarter = useStore((s) => s.addExistingResourceToQuarter);
  const { selectedQuarter, availableQuarters, setSelectedQuarter } = useSelectedQuarter();
  const months = model.months;
  const roster = useQuarterRoster(selectedQuarter);

  // What the Add form's Area dropdown offers. Every area the engagement uses,
  // then the configured names nobody is on yet — see src/derive/areaSections.ts. Built
  // from `data.resources` and NOT from `roster`, the one place on this page
  // that reads the global list on purpose: a fresh quarter's roster is empty,
  // and the first person staffed into it still belongs to a real area.
  const areaChoices = useMemo(() => areaOptions(AREAS, data.resources), [data.resources]);

  const [name, setName] = useState('');
  const [area, setArea] = useState<Area>(() => areaChoices[0] ?? AREAS[0]);
  const [skillProfileId, setSkillProfileId] = useState(() => skills[0]?.id ?? '');
  const [existingId, setExistingId] = useState<string>(NEW_PERSON);

  // Keep the selected skill valid if the skill list changes underneath us
  // (a profile renamed or removed in Data & Settings). Adjusted during render
  // rather than in an effect — the Add form would otherwise submit against a
  // skill id that no longer exists for one frame.
  if (skillProfileId && !skills.some((s) => s.id === skillProfileId)) {
    setSkillProfileId(skills[0]?.id ?? '');
  }

  // Same correction for the area: the offered list is derived from the store,
  // so removing the last person on an area retires it while it is selected.
  if (!areaChoices.includes(area)) {
    setArea(areaChoices[0] ?? AREAS[0]);
  }

  // People the engagement has who are NOT on this quarter's roster. Offering
  // them is not convenience: `addResource` always mints a new id, so re-staffing
  // someone next quarter through the name field forks them into two `Resource`s
  // with the same name — two rows in the grid, two heads in the count, and their
  // history split across both. `addExistingResourceToQuarter` adds the
  // membership and nothing else.
  const offRoster = useMemo(() => {
    const staffed = new Set(roster.map((r) => r.id));
    return data.resources.filter((r) => !staffed.has(r.id));
  }, [data.resources, roster]);

  // Same render-time correction as the skill choice above, for the same reason:
  // the offered list shrinks as people are added, and the quarter switcher can
  // replace it wholesale.
  if (existingId !== NEW_PERSON && !offRoster.some((r) => r.id === existingId)) {
    setExistingId(NEW_PERSON);
  }
  const picked = offRoster.find((r) => r.id === existingId) ?? null;

  const skillNameById = useMemo(
    () => new Map(data.skillProfiles.map((s) => [s.id, s.name])),
    [data.skillProfiles],
  );

  // Quarters that could be copied FROM: they hold a roster, they are not this
  // one, and the switcher offers them — chronological, because that list is.
  const sourceQuarters = useMemo(() => {
    const staffed = new Set(data.resourceQuarters.map((m) => m.quarterKey));
    return availableQuarters.filter((q) => q !== selectedQuarter && staffed.has(q));
  }, [data.resourceQuarters, availableQuarters, selectedQuarter]);

  // Carrying the team forward is the common move, so start on the nearest
  // quarter BEFORE this one; failing that, the nearest after it.
  const defaultSource = useMemo(() => {
    const here = availableQuarters.indexOf(selectedQuarter);
    const before = sourceQuarters.filter((q) => availableQuarters.indexOf(q) < here);
    return before.at(-1) ?? sourceQuarters[0] ?? '';
  }, [sourceQuarters, availableQuarters, selectedQuarter]);

  const canAdd = picked !== null || (name.trim().length > 0 && skillProfileId.length > 0);

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canAdd) return;
    if (picked) {
      addExistingResourceToQuarter(picked.id, selectedQuarter);
      setExistingId(NEW_PERSON);
      return;
    }
    addResource({ name: name.trim(), area, skillProfileId, quarterKey: selectedQuarter });
    setName('');
  };

  // The copy control is mounted in exactly one place at a time — see its header.
  const copyControl =
    sourceQuarters.length > 0 ? (
      <CopyRosterControl
        target={selectedQuarter}
        sources={sourceQuarters}
        defaultSource={defaultSource}
        placement={model.empty ? 'empty' : 'toolbar'}
      />
    ) : null;

  return (
    <>
      {/* THE ORPHAN WARNING IS A DIRECT CHILD OF <main>, FULL WIDTH, UNDER THE
          HERO. It rode `Band`'s `lead` slot while the skill roll-up was a band;
          with the band gone it needs its own box, and that box needs two things
          the slot used to supply — the page inset, so its left edge is the
          hero's and the nav's, and the rhythm, which page.css's
          `:is(.hero, .band) + :is(.band, .layout, ...)` cannot give a block
          wedged between the hero and the layout (see `.cap-orphan-slot` in
          capacity.css). A DIV AND NOT A WRAPPER AROUND THE PAGE: AppShell.css's
          cap is a direct-child selector, and one child of <main> owning only
          the banner leaves the layout grid a direct child too. */}
      {model.orphans ? (
        <div className="cap-orphan-slot page-inset">
          <OrphanBanner report={model.orphans} onGoToQuarter={setSelectedQuarter} />
        </div>
      ) : null}

      <div className="layout page-inset capacity-layout">
        <div id={ROSTER_ANCHOR}>
          <div className="capacity__toolbar">
            {/* aria-label="Add resource" is the landmark e2e/fixtures.ts waits on for
                every capacity assertion, so this form stays mounted in every state
                of the view and keeps that exact name. Extend it; never rename it. */}
            <form className="capacity__add" onSubmit={handleSubmit} aria-label="Add resource">
              <span className="capacity__add-label">Add resource</span>
              {offRoster.length > 0 && (
                <Select
                  value={existingId}
                  onChange={setExistingId}
                  options={[
                    { value: NEW_PERSON, label: 'New person…' },
                    ...offRoster.map((r) => ({
                      value: r.id,
                      label: r.name,
                      title: `${r.area} · ${skillNameById.get(r.skillProfileId) ?? '—'}`,
                    })),
                  ]}
                  ariaLabel="Who to add"
                />
              )}
              {picked ? (
                // Name, area and skill are person-level facts, shared by every
                // quarter they are staffed in and already set. Showing the inputs
                // would invite an edit this form does not make — the grid's
                // inline-editable name and Data & Settings are where that happens.
                <span className="capacity__add-note">
                  {picked.area} · {skillNameById.get(picked.skillProfileId) ?? '—'} · already on the
                  team, joining {selectedQuarter}
                </span>
              ) : (
                <>
                  <input
                    className="capacity__add-input"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Resource name"
                    aria-label="Resource name"
                  />
                  <Select
                    value={area}
                    onChange={setArea}
                    options={areaChoices.map((a) => ({ value: a, label: a }))}
                    ariaLabel="Area"
                  />
                  <Select
                    value={skillProfileId}
                    onChange={setSkillProfileId}
                    options={skills.map((s) => ({ value: s.id, label: s.name }))}
                    ariaLabel="Skill"
                  />
                </>
              )}
              <Button type="submit" variant="secondary" aria-disabled={!canAdd || undefined}>
                Add
              </Button>
            </form>

            {!model.empty && copyControl}

            {/* In both states: an empty quarter still exports, header only (RQ-0012). */}
            <RosterExportButton quarter={selectedQuarter} />
            {!model.empty && (
              <ExportCsvButton
                view="Capacity"
                quarter={selectedQuarter}
                label="Weekly grid CSV"
                getRows={() => capacityCsvRows(model)}
                title={`Download the ${selectedQuarter} weekly FTE grid as a CSV`}
              />
            )}

            {!model.empty ? (
              <span className="capacity__count num">
                {model.headcount} {model.headcount === 1 ? 'person' : 'people'} · {model.cellCount}{' '}
                editable cells · {formatFte(model.qAvg)} FTE/mo
              </span>
            ) : null}
          </div>

          {/* An unstaffed quarter used to be a BLANK PAGE: the sections below are one
              per staffed area, so zero areas rendered zero sections and DataGrid's
              own empty state never mounted to say anything. */}
          {model.empty ? (
            <EmptyState
              title={`Nobody is staffed in ${selectedQuarter}`}
              hint={
                copyControl
                  ? // The copied FTE is a starting point and the hint has to say so:
                    // the live data staffs Q3.26 and Q4.26 at genuinely different
                    // levels, so a copy taken as the answer would be wrong.
                    'Copy a quarter that already has one, or add someone above. Copied FTE is a starting point to edit — quarters are rarely staffed alike.'
                  : 'Add someone above to start the roster. Once another quarter is staffed you can copy it forward instead of typing the team out twice.'
              }
              action={copyControl}
            />
          ) : (
            model.areas.map((section) => (
              <section
                key={section.area}
                className="capacity__section"
                aria-labelledby={`cap-area-${section.area}`}
              >
                <SectionHead
                  id={`cap-area-${section.area}`}
                  title={section.area}
                  note={
                    <>
                      {section.people.length} {section.people.length === 1 ? 'person' : 'people'} ·{' '}
                      {formatFte(section.qAvg)} FTE · {section.note}
                    </>
                  }
                />
                <WeeklyCapacityGrid
                  section={section}
                  months={months}
                  quarterKey={selectedQuarter}
                />
              </section>
            ))
          )}

          {/* THE LEGEND'S SWATCHES ARE THIS SCREEN'S OWN MARKS, which is the
              mockup's note about it: every mark in these grids is a box holding
              a figure, and a legend drawn as coloured bars would not match the
              field it explains. */}
          {!model.empty ? (
            <div className="cap-leg">
              <span className="cap-leg__i">
                <i className="cap-leg__c num">1</i> a week you can type in
              </span>
              <span className="cap-leg__i">
                <i className="cap-leg__c cap-leg__c--ro num">0.88</i> computed, read-only
              </span>
              <span className="cap-leg__i">
                A month average is four weeks. A quarter average is {model.months.length} months.
              </span>
            </div>
          ) : null}

          <div className="capacity__note">
            <SectionCaption>{model.pageNote}</SectionCaption>
          </div>
        </div>

        <aside>
          <SkillRail model={model} />
        </aside>
      </div>
    </>
  );
}

export default CapacityRosterBody;
