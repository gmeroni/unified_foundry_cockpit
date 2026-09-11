'use client';

// Team Capacity view (T1 weekly capacity + T2 supply roll-up). Staff the
// selected quarter, edit its weekly FTE per area, and read the resulting
// skill × month supply.
//
// EVERY PERSON COUNT ON THIS PAGE IS THE SELECTED QUARTER'S ROSTER, never
// `data.resources`. The two differ the moment anybody is staffed in one quarter
// and not another, which is the normal case: `data.resources` is the set of
// people the engagement has ever had, and this view is about who is on the team
// in Q4. Reading the global list here is what made Headcount identical in every
// quarter and made a person added while viewing Q4 appear in Q3 as well.

import { useMemo, useState, type FormEvent } from 'react';
import { AREAS } from '@/domain/period';
import type { Area } from '@/domain/types';
import { useData, useOrderedSkills, useQuarterRoster, useSupplyBySkillMonth } from '@/state/hooks';
import { useStore } from '@/state/store';
import { useSelectedQuarter } from '@/state/quarter';
import { quarterMonths } from '@/engine';
import { formatFte } from '@/lib/format';
import { Button, EmptyState, Select } from '@/components/ui';
import { SummaryDrawer } from '@/components/SummaryDrawer';
import { WeeklyCapacityGrid } from './WeeklyCapacityGrid';
import { CopyRosterControl } from './CopyRosterControl';
import { SupplyRollup } from './SupplyRollup';
import { areaOptions, areaSections } from './areaSections';
import { averageMonthlyTotal } from '@/engine/rollup';

/** The Add form's "not an existing person" sentinel. Not a valid resource id. */
const NEW_PERSON = '';

export function Capacity() {
  const data = useData();
  const skills = useOrderedSkills();
  const addResource = useStore((s) => s.addResource);
  const addExistingResourceToQuarter = useStore((s) => s.addExistingResourceToQuarter);
  const { selectedQuarter, availableQuarters } = useSelectedQuarter();
  const months = useMemo(() => quarterMonths(selectedQuarter), [selectedQuarter]);
  const roster = useQuarterRoster(selectedQuarter);

  // What the Add form's Area dropdown offers. Every area the engagement uses,
  // then the configured names nobody is on yet — see ./areaSections.ts. Built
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
  // Restricting to the switcher's quarters keeps the ordering honest without a
  // second quarter-key parser, and a quarter you cannot navigate to is not one
  // whose copy you could go and check.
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

  // The DATA decides which sections exist; AREAS only decides the order of the
  // ones it knows about. ./areaSections.ts carries why that distinction is not
  // a nicety — as a filter it returned [] for the live store and the view went
  // blank under a Headcount tile still reading 15.
  const areasWithResources = useMemo(() => areaSections(AREAS, roster), [roster]);

  const supply = useSupplyBySkillMonth(months);
  const teamFteQAvg = averageMonthlyTotal(supply, months);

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
        placement={roster.length === 0 ? 'empty' : 'toolbar'}
      />
    ) : null;

  return (
    <div className="capacity">
      <header className="capacity__header">
        <div className="capacity__header-row">
          <h1>Team Capacity — {selectedQuarter}</h1>
        </div>
        <p className="capacity__caption">
          Every quarter carries its own roster and its own weekly FTE: staffing someone here staffs
          them in {selectedQuarter} and nowhere else. Copy a quarter forward when the team carries
          over, then edit what changed. Monthly FTE is the plain average of the 4 weeks.
        </p>
      </header>

      <div className="capacity__summary">
        <div className="capacity__stat glass">
          <span className="capacity__stat-label">Headcount</span>
          <span className="capacity__stat-value num">{roster.length}</span>
        </div>
        <div className="capacity__stat glass">
          <span className="capacity__stat-label">Team FTE · Q avg</span>
          <span className="capacity__stat-value num">
            {formatFte(teamFteQAvg)}
            <span className="capacity__stat-unit">FTE</span>
          </span>
        </div>
        <div className="capacity__stat glass">
          <span className="capacity__stat-label">Areas staffed</span>
          <span className="capacity__stat-value num">{areasWithResources.length}</span>
        </div>
      </div>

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
          <Button type="submit" variant="subtle" disabled={!canAdd}>
            Add
          </Button>
        </form>

        {roster.length > 0 && copyControl}
      </div>

      {/* An unstaffed quarter used to be a BLANK PAGE: the sections below are one
          per staffed area, so zero areas rendered zero sections and DataGrid's
          own empty state never mounted to say anything. */}
      {roster.length === 0 ? (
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
        areasWithResources.map((a) => (
          <section key={a} className="capacity__section">
            <h2 className="capacity__section-title">{a}</h2>
            <WeeklyCapacityGrid area={a} months={months} quarterKey={selectedQuarter} />
          </section>
        ))
      )}

      <SummaryDrawer
        title="Supply by skill and month"
        teaser={
          <>
            <span className="summary-drawer__teaser-label">Avg</span>
            {formatFte(teamFteQAvg)} FTE/mo
          </>
        }
      >
        <SupplyRollup months={months} />
      </SummaryDrawer>
    </div>
  );
}

export default Capacity;
