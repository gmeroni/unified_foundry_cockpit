// Team Capacity view (T1 weekly capacity + T2 supply roll-up). Add resources,
// edit their weekly FTE per area, and read the resulting skill × month supply.

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AREAS } from '../../domain/period';
import type { Area } from '../../domain/types';
import { useData, useOrderedSkills, useSupplyBySkillMonth } from '../../state/hooks';
import { useStore } from '../../state/store';
import { useSelectedQuarter } from '../../state/quarter';
import { quarterMonths } from '../../engine/index';
import { formatFte } from '../../lib/format';
import { Button, Select } from '../../components/ui';
import { QuarterSelect } from '../../components/QuarterSelect';
import { SummaryDrawer } from '../../components/SummaryDrawer';
import { WeeklyCapacityGrid } from './WeeklyCapacityGrid';
import { SupplyRollup } from './SupplyRollup';
import './capacity.css';

export function Capacity() {
  const data = useData();
  const skills = useOrderedSkills();
  const addResource = useStore((s) => s.addResource);
  const { selectedQuarter, setSelectedQuarter, availableQuarters } = useSelectedQuarter();
  const months = useMemo(() => quarterMonths(selectedQuarter), [selectedQuarter]);

  const [name, setName] = useState('');
  const [area, setArea] = useState<Area>(AREAS[0]);
  const [skillProfileId, setSkillProfileId] = useState(() => skills[0]?.id ?? '');

  // Keep the selected skill valid if the skill list changes underneath us.
  useEffect(() => {
    if (skillProfileId && skills.some((s) => s.id === skillProfileId)) return;
    setSkillProfileId(skills[0]?.id ?? '');
  }, [skills, skillProfileId]);

  const areasWithResources = useMemo(
    () => AREAS.filter((a) => data.resources.some((r) => r.area === a)),
    [data.resources],
  );

  const supply = useSupplyBySkillMonth(months);
  const totalSupply = useMemo(() => supply.reduce((sum, c) => sum + c.fte, 0), [supply]);
  const teamFteQAvg = totalSupply / (months.length || 1);

  const canAdd = name.trim().length > 0 && skillProfileId.length > 0;

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canAdd) return;
    addResource({ name: name.trim(), area, skillProfileId });
    setName('');
  };

  return (
    <div className="capacity">
      <header className="capacity__header">
        <div className="capacity__header-row">
          <h1>Team Capacity — {selectedQuarter}</h1>
          <QuarterSelect
            value={selectedQuarter}
            options={availableQuarters}
            onChange={setSelectedQuarter}
          />
        </div>
        <p className="capacity__caption">
          Monthly FTE = plain average of the 4 weeks. Weekly capacity is entered per quarter —
          switch quarters above to staff a different one.
        </p>
      </header>

      <div className="capacity__summary">
        <div className="capacity__stat glass">
          <span className="capacity__stat-label">Headcount</span>
          <span className="capacity__stat-value num">{data.resources.length}</span>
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

      <form className="capacity__add" onSubmit={handleSubmit} aria-label="Add resource">
        <span className="capacity__add-label">Add resource</span>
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
          options={AREAS.map((a) => ({ value: a, label: a }))}
          ariaLabel="Area"
        />
        <Select
          value={skillProfileId}
          onChange={setSkillProfileId}
          options={skills.map((s) => ({ value: s.id, label: s.name }))}
          ariaLabel="Skill"
        />
        <Button type="submit" variant="subtle" disabled={!canAdd}>
          Add
        </Button>
      </form>

      {areasWithResources.map((a) => (
        <section key={a} className="capacity__section">
          <h2 className="capacity__section-title">{a}</h2>
          <WeeklyCapacityGrid area={a} months={months} />
        </section>
      ))}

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
