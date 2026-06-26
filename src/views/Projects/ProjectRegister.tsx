import { useState } from 'react';
import { Badge, Button, ConfirmDialog } from '../../components/ui';
import { formatMoney } from '../../lib/format';
import type { AppState, Project, SOW } from '../../domain/types';
import { useStore } from '../../state/store';
import { projectQuarterSpanLabel, projectTotalCost } from './projectTotals';
import './projects.css';

export interface ProjectRegisterProps {
  projects: Project[];
  sows: SOW[];
  data: AppState;
}

function PricedToggle({
  priced,
  onChange,
}: {
  priced: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={priced}
      aria-label="Priced"
      className="pj-toggle"
      onClick={() => onChange(!priced)}
    >
      <span
        className={`pj-toggle__track${priced ? ' pj-toggle__track--on' : ''}`}
      >
        <span className="pj-toggle__knob" />
      </span>
    </button>
  );
}

export function ProjectRegister({ projects, sows, data }: ProjectRegisterProps) {
  const updateProject = useStore((s) => s.updateProject);
  const removeProject = useStore((s) => s.removeProject);

  const [pendingRemove, setPendingRemove] = useState<Project | null>(null);

  return (
    <>
      <div className="pj__table-wrap">
        <table className="pj-table">
          <thead>
            <tr>
              <th scope="col">Project</th>
              <th scope="col">SOW</th>
              <th scope="col">Priced</th>
              <th scope="col">Start</th>
              <th scope="col">End</th>
              <th scope="col">Quarter span</th>
              <th scope="col" className="pj-table__num">
                Total €
              </th>
              <th scope="col" aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {projects.map((p) => {
              const total = projectTotalCost(p, data);
              const span = projectQuarterSpanLabel(p, data);
              return (
                <tr key={p.id} data-testid={`project-row-${p.id}`}>
                  <td>
                    <input
                      className="pj-table__name-input"
                      aria-label={`Project name for ${p.name}`}
                      value={p.name}
                      onChange={(e) =>
                        updateProject(p.id, { name: e.target.value })
                      }
                    />
                  </td>
                  <td>
                    <select
                      className="pj-select"
                      aria-label={`SOW for ${p.name}`}
                      value={p.sowId ?? ''}
                      onChange={(e) =>
                        updateProject(p.id, {
                          sowId: e.target.value || undefined,
                        })
                      }
                    >
                      <option value="">— none —</option>
                      {sows.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <div className="pj-toggle__cell">
                      <PricedToggle
                        priced={p.priced}
                        onChange={(next) =>
                          updateProject(p.id, { priced: next })
                        }
                      />
                      {!p.priced && (
                        <Badge tone="warn" data-testid={`unpriced-${p.id}`}>
                          Unpriced
                        </Badge>
                      )}
                    </div>
                  </td>
                  <td>
                    <input
                      type="month"
                      className="pj-input"
                      aria-label={`Start month for ${p.name}`}
                      value={p.startMonth}
                      onChange={(e) =>
                        updateProject(p.id, { startMonth: e.target.value })
                      }
                    />
                  </td>
                  <td>
                    <input
                      type="month"
                      className="pj-input"
                      aria-label={`End month for ${p.name}`}
                      value={p.endMonth}
                      onChange={(e) =>
                        updateProject(p.id, { endMonth: e.target.value })
                      }
                    />
                  </td>
                  <td>
                    <span className="pj-table__span">{span}</span>
                  </td>
                  <td className="pj-table__num">{formatMoney(total)}</td>
                  <td className="pj-table__num">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Remove ${p.name}`}
                      onClick={() => setPendingRemove(p)}
                    >
                      Remove
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={pendingRemove !== null}
        title="Remove project"
        destructive
        confirmLabel="Remove project"
        message={
          pendingRemove ? (
            <>
              Remove <strong>{pendingRemove.name}</strong>? This also deletes all
              of its demand lines. This cannot be undone.
            </>
          ) : (
            ''
          )
        }
        onCancel={() => setPendingRemove(null)}
        onConfirm={() => {
          if (pendingRemove) removeProject(pendingRemove.id);
          setPendingRemove(null);
        }}
      />
    </>
  );
}

export default ProjectRegister;
