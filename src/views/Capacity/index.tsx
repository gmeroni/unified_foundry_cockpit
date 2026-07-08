// Team Capacity view (T1 weekly capacity + T2 supply roll-up). Add resources,
// edit their weekly FTE per area, and read the resulting skill × month supply.

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AREAS } from '../../domain/period';
import type { Area } from '../../domain/types';
import { useData, useOrderedSkills } from '../../state/hooks';
import { useStore } from '../../state/store';
import { useSelectedQuarter } from '../../state/quarter';
import { quarterMonths } from '../../engine/index';
import { Button, Select } from '../../components/ui';
import { WeeklyCapacityGrid } from './WeeklyCapacityGrid';
import { SupplyRollup } from './SupplyRollup';
import './capacity.css';

/** Segmented control bound to useSelectedQuarter(). Shown even with a single
 * option (disabled) so the view always states which quarter is on screen. */
function QuarterSwitch({
  value,
  options,
  onChange,
}: {
  value: string;
  options: string[];
  onChange: (q: string) => void;
}) {
  const single = options.length <= 1;
  return (
    <div className="quarter-switch" role="radiogroup" aria-label="Quarter">
      {options.map((q) => {
        const active = q === value;
        return (
          <button
            key={q}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={single}
            className={'quarter-switch__opt' + (active ? ' quarter-switch__opt--active' : '')}
            onClick={() => onChange(q)}
          >
            {q}
          </button>
        );
      })}
    </div>
  );
}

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
          <QuarterSwitch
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

      <form className="capacity__add glass" onSubmit={handleSubmit} aria-label="Add resource">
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
        <Button type="submit" disabled={!canAdd}>
          Add resource
        </Button>
      </form>

      {areasWithResources.map((a) => (
        <section key={a} className="capacity__section">
          <h2 className="capacity__section-title">{a}</h2>
          <WeeklyCapacityGrid area={a} months={months} />
        </section>
      ))}

      <SupplyRollup months={months} />
    </div>
  );
}

export default Capacity;
