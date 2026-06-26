import { useState } from 'react';
import { Button, EmptyState } from '../../components/ui';
import type { SOW } from '../../domain/types';
import { useStore } from '../../state/store';
import './projects.css';

export interface SowManagerProps {
  sows: SOW[];
}

export function SowManager({ sows }: SowManagerProps) {
  const addSow = useStore((s) => s.addSow);
  const updateSow = useStore((s) => s.updateSow);
  const removeSow = useStore((s) => s.removeSow);

  const [blockedMsg, setBlockedMsg] = useState<string | null>(null);

  function handleAdd() {
    const n = sows.length + 1;
    addSow({ name: `SOW${n}` });
  }

  function handleRemove(id: string) {
    const result = removeSow(id);
    if (!result.ok) {
      const n = result.usedByProjects ?? 0;
      setBlockedMsg(
        `Used by ${n} project${n === 1 ? '' : 's'}; unlink them first.`,
      );
    } else {
      setBlockedMsg(null);
    }
  }

  return (
    <section aria-labelledby="pj-sow-heading">
      <div className="pj__head">
        <h3 className="pj__section-title" id="pj-sow-heading">
          Statements of work
        </h3>
        <Button variant="primary" size="sm" onClick={handleAdd}>
          Add SOW
        </Button>
      </div>

      {blockedMsg && (
        <div className="pj-sow__alert" role="alert" data-testid="sow-blocked">
          {blockedMsg}
        </div>
      )}

      {sows.length === 0 ? (
        <EmptyState
          title="No statements of work"
          description="Use the Add SOW button to group projects under a priced commitment."
        />
      ) : (
        <div className="pj-sow__table-wrap">
          <table className="pj-table">
            <thead>
              <tr>
                <th scope="col">SOW</th>
                <th scope="col" className="pj-table__num">
                  Value €
                </th>
                <th scope="col">Notes</th>
                <th scope="col" aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {sows.map((s) => (
                <tr key={s.id} data-testid={`sow-row-${s.id}`}>
                  <td>
                    <input
                      className="pj-table__name-input"
                      aria-label={`SOW name for ${s.name}`}
                      value={s.name}
                      onChange={(e) =>
                        updateSow(s.id, { name: e.target.value })
                      }
                    />
                  </td>
                  <td className="pj-table__num">
                    <input
                      type="number"
                      className="pj-input pj-input--num"
                      aria-label={`SOW value for ${s.name}`}
                      value={s.value ?? ''}
                      min={0}
                      placeholder="—"
                      onChange={(e) => {
                        const raw = e.target.value;
                        updateSow(s.id, {
                          value: raw === '' ? undefined : Number(raw),
                        });
                      }}
                    />
                  </td>
                  <td>
                    <input
                      className="pj-input pj-input--block"
                      aria-label={`SOW notes for ${s.name}`}
                      value={s.notes ?? ''}
                      placeholder="Optional"
                      onChange={(e) =>
                        updateSow(s.id, {
                          notes: e.target.value || undefined,
                        })
                      }
                    />
                  </td>
                  <td className="pj-table__num">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Remove ${s.name}`}
                      onClick={() => handleRemove(s.id)}
                    >
                      Remove
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default SowManager;
