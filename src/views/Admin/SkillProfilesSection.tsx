import { useMemo, useState } from 'react';
import { Badge, Button, useToast } from '../../components/ui';
import { useStore } from '../../state/store';
import { useData } from '../../state/hooks';
import { formatMoney } from '../../lib/format';
import type { SkillProfile } from '../../domain/types';

/** Editable name cell with commit-on-blur / Enter. */
function NameCell({ profile }: { profile: SkillProfile }) {
  const updateSkillProfile = useStore((s) => s.updateSkillProfile);
  const [draft, setDraft] = useState(profile.name);

  const commit = () => {
    const next = draft.trim();
    if (next.length === 0) {
      setDraft(profile.name); // revert empty
      return;
    }
    if (next !== profile.name) updateSkillProfile(profile.id, { name: next });
  };

  return (
    <input
      className="admin-input"
      aria-label={`Name for ${profile.name}`}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setDraft(profile.name);
      }}
    />
  );
}

export default function SkillProfilesSection() {
  const data = useData();
  const addSkillProfile = useStore((s) => s.addSkillProfile);
  const updateSkillProfile = useStore((s) => s.updateSkillProfile);
  const removeSkillProfile = useStore((s) => s.removeSkillProfile);
  const reorderSkillProfiles = useStore((s) => s.reorderSkillProfiles);
  const toast = useToast();

  const [newName, setNewName] = useState('');
  const [newPremium, setNewPremium] = useState(false);

  const profiles = useMemo(
    () => [...data.skillProfiles].sort((a, b) => a.order - b.order),
    [data.skillProfiles],
  );

  const premiumRate = data.rateCard.flexPremiumPerDay;

  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= profiles.length) return;
    const ids = profiles.map((p) => p.id);
    const [id] = ids.splice(index, 1);
    ids.splice(target, 0, id);
    reorderSkillProfiles(ids);
  };

  const onAdd = () => {
    const name = newName.trim();
    if (name.length === 0) {
      toast.show('Enter a profile name.', 'warn');
      return;
    }
    addSkillProfile(name, newPremium);
    setNewName('');
    setNewPremium(false);
  };

  const onRemove = (profile: SkillProfile) => {
    const res = removeSkillProfile(profile.id);
    if (!res.ok && res.usage) {
      toast.show(
        `Used by ${res.usage.resources} resources and ${res.usage.demandLines} demand lines; reassign first`,
        'error',
        6000,
      );
    }
  };

  return (
    <section className="admin-card" aria-labelledby="admin-skills-title">
      <div className="admin-card__head">
        <h3 className="admin-card__title" id="admin-skills-title">
          Skill profiles
        </h3>
        <p className="admin-card__hint">
          Premium flex prices the Flex class at {formatMoney(premiumRate)}/day; standard flex uses
          the lower flex rate. Reorder to control display priority across the cockpit.
        </p>
      </div>

      <table className="admin-table">
        <thead>
          <tr>
            <th scope="col" style={{ width: '36%' }}>
              Name
            </th>
            <th scope="col">Premium flex</th>
            <th scope="col">Order</th>
            <th scope="col" style={{ textAlign: 'right' }}>
              Actions
            </th>
          </tr>
        </thead>
        <tbody>
          {profiles.map((p, i) => (
            <tr key={p.id}>
              <td>
                <NameCell profile={p} />
              </td>
              <td>
                <label className="admin-toggle">
                  <input
                    type="checkbox"
                    aria-label={`Premium flex for ${p.name}`}
                    checked={p.premiumFlex}
                    onChange={(e) =>
                      updateSkillProfile(p.id, { premiumFlex: e.target.checked })
                    }
                  />
                  {p.premiumFlex ? (
                    <Badge tone="accent">{formatMoney(premiumRate)}/day</Badge>
                  ) : (
                    <span>Standard</span>
                  )}
                </label>
              </td>
              <td className="admin-table__num">{p.order}</td>
              <td>
                <div className="admin-table__actions">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Move ${p.name} up`}
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                  >
                    ↑
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Move ${p.name} down`}
                    disabled={i === profiles.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    ↓
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    aria-label={`Remove ${p.name}`}
                    onClick={() => onRemove(p)}
                  >
                    Remove
                  </Button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="admin-addrow">
        <div className="admin-field">
          <label className="admin-field__label" htmlFor="admin-new-skill-name">
            New profile
          </label>
          <input
            id="admin-new-skill-name"
            className="admin-input"
            placeholder="e.g. Cloud Engineer"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onAdd();
            }}
          />
        </div>
        <label className="admin-toggle">
          <input
            type="checkbox"
            aria-label="New profile premium flex"
            checked={newPremium}
            onChange={(e) => setNewPremium(e.target.checked)}
          />
          Premium flex
        </label>
        <Button variant="primary" onClick={onAdd}>
          Add profile
        </Button>
      </div>
    </section>
  );
}
