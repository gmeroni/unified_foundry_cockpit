// Skill Profiles admin panel: rename, toggle premium-flex tier, reorder,
// add, and guarded-remove skill profiles (removal is blocked in the store
// when the skill is still referenced by resources or estimate rows).

import { useState, type ChangeEvent, type KeyboardEvent } from 'react';
import type { SkillProfile } from '@/domain/types';
import { useOrderedSkills } from '@/state/hooks';
import { useStore } from '@/state/store';
import { useCommittedDraft } from '@/lib/useCommittedDraft';
import { Button, ChevronIcon, Toggle, useToast } from '@/components/ui';

interface SkillRowProps {
  skill: SkillProfile;
  isFirst: boolean;
  isLast: boolean;
  onMove: (id: string, dir: -1 | 1) => void;
}

function SkillRow({ skill, isFirst, isLast, onMove }: SkillRowProps) {
  const updateSkillProfile = useStore((s) => s.updateSkillProfile);
  const removeSkillProfile = useStore((s) => s.removeSkillProfile);
  const toast = useToast();
  const { inputProps } = useCommittedDraft<string>({
    value: skill.name,
    toDraft: (v) => v,
    parse: (d) => {
      const trimmed = d.trim();
      return trimmed.length > 0 ? trimmed : null;
    },
    onCommit: (next) => updateSkillProfile(skill.id, { name: next }),
  });

  const handleRemove = () => {
    const result = removeSkillProfile(skill.id);
    if (!result.ok && result.usage) {
      toast.show(
        `In use by ${result.usage.resources} resources / ${result.usage.estimateRows} rows`,
        'error',
      );
    }
  };

  return (
    <li className="data-row">
      <input
        className="data-input data-input--inline data-row__name"
        {...inputProps}
        aria-label={`Skill name for ${skill.name}`}
      />
      <Toggle
        checked={skill.premiumFlex}
        onChange={(next) => updateSkillProfile(skill.id, { premiumFlex: next })}
        label="Premium flex"
      />
      <div className="data-row__actions">
        <Button
          variant="icon"
          onClick={() => onMove(skill.id, -1)}
          disabled={isFirst}
          aria-label={`Move ${skill.name} up`}
        >
          <ChevronIcon dir="up" />
        </Button>
        <Button
          variant="icon"
          onClick={() => onMove(skill.id, 1)}
          disabled={isLast}
          aria-label={`Move ${skill.name} down`}
        >
          <ChevronIcon dir="down" />
        </Button>
        <Button variant="danger-ghost" size="sm" onClick={handleRemove}>
          Remove
        </Button>
      </div>
    </li>
  );
}

export function SkillProfilesPanel() {
  const skills = useOrderedSkills();
  const reorderSkillProfiles = useStore((s) => s.reorderSkillProfiles);
  const addSkillProfile = useStore((s) => s.addSkillProfile);
  const [newName, setNewName] = useState('');

  const handleMove = (id: string, dir: -1 | 1) => {
    const ids = skills.map((s) => s.id);
    const index = ids.indexOf(id);
    const target = index + dir;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    reorderSkillProfiles(ids);
  };

  const handleAdd = () => {
    const trimmed = newName.trim();
    if (trimmed.length === 0) return;
    addSkillProfile(trimmed);
    setNewName('');
  };

  return (
    <section className="card panel data-panel">
      <h2 className="data-panel__heading">Skill Profiles</h2>
      <p className="data-panel__hint">
        Skills drive the capacity/demand heatmap and the rate card. Premium-flex skills bill the
        premium flex rate once work exceeds the baseline pool.
      </p>
      <ul className="data-list">
        {skills.map((skill, i) => (
          <SkillRow
            key={skill.id}
            skill={skill}
            isFirst={i === 0}
            isLast={i === skills.length - 1}
            onMove={handleMove}
          />
        ))}
      </ul>
      <div className="data-add-row">
        <input
          className="data-input"
          placeholder="New skill name"
          value={newName}
          onChange={(e: ChangeEvent<HTMLInputElement>) => setNewName(e.target.value)}
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
            if (e.key === 'Enter') handleAdd();
          }}
        />
        <Button variant="primary" size="sm" onClick={handleAdd}>
          Add skill
        </Button>
      </div>
    </section>
  );
}

export default SkillProfilesPanel;
