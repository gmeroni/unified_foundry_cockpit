import { Badge, Button } from '../../components/ui';
import type { Resource, SkillProfile } from '../../domain/types';
import { orderResources } from './helpers';

export interface ResourcePanelProps {
  resources: Resource[];
  skillProfiles: SkillProfile[];
  onAdd: () => void;
  onToggleActive: (id: string, active: boolean) => void;
  onRemove: (id: string) => void;
}

export function ResourcePanel({
  resources,
  skillProfiles,
  onAdd,
  onToggleActive,
  onRemove,
}: ResourcePanelProps) {
  const profileName = (id: string) =>
    skillProfiles.find((p) => p.id === id)?.name ?? 'Unknown';

  const ordered = orderResources(resources);

  return (
    <aside className="tm-panel" aria-label="Resources">
      <div className="tm-panel__head">
        <h3 className="tm-panel__title">Resources</h3>
        <Button size="sm" variant="primary" onClick={onAdd}>
          Add resource
        </Button>
      </div>

      <ul className="tm-roster">
        {ordered.map((r) => (
          <li
            key={r.id}
            className={'tm-roster__row' + (r.active ? '' : ' is-inactive')}
          >
            <div className="tm-roster__main">
              <span className="tm-roster__name">{r.name}</span>
              <span className="tm-roster__meta">
                <Badge tone="accent">{profileName(r.skillProfileId)}</Badge>
                <span
                  className={
                    'tm-chip tm-chip--' + r.resourceClass.toLowerCase()
                  }
                >
                  {r.resourceClass}
                </span>
              </span>
            </div>
            <div className="tm-roster__actions">
              <label className="tm-toggle" title="Active">
                <input
                  type="checkbox"
                  checked={r.active}
                  onChange={(e) => onToggleActive(r.id, e.target.checked)}
                  aria-label={`${r.name} active`}
                />
                <span className="tm-toggle__label">Active</span>
              </label>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Remove ${r.name}`}
                onClick={() => onRemove(r.id)}
              >
                Remove
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </aside>
  );
}

export default ResourcePanel;
