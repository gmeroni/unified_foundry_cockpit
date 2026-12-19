'use client';

// The dependency editor of the item drawer: predecessors and successors as
// lists with a type select (FS SS FF SF), a lag stepper (working days, +/-365),
// a remove button and a "Not met" mark on a violated link, plus a picker of the
// board's "#num name" rows to add one.
//
// ONE STEP TO ADD: picking a row in "Add predecessor" links it as FS with no
// lag; the type and lag are then edited in the list. The picker offers only rows
// the engine would accept (no self, group or sub-item link, no cycle), so a
// refusal here is the store's last word, shown in the drawer's status line.
//
// READERS get the same lists as text: no select, stepper, remove or picker.

import { useMemo } from 'react';
import { TL_DEP_TYPES } from '@/domain/timelines';
import type { TlDepType } from '@/domain/timelines';
import { Button, Select } from '@/components/ui';
import { useBoard, useBoardApi } from '@/state/timelines';
import type { CommandResult } from '@/state/timelines';
import { LAG_MAX, candidates, clampLag, depText, linksOf, rowLabel } from './dependencyModel';
import type { LinkLine } from './dependencyModel';
import { FlagIcon } from '../ui/StatusBadge';

export interface DependencyEditorProps {
  rowId: string;
  canEdit: boolean;
  /** Reports a store refusal (or clears it with null). */
  report(r: CommandResult): void;
}

function LinkItem({
  line,
  side,
  canEdit,
  violated,
  report,
}: {
  line: LinkLine;
  side: 'pred' | 'succ';
  canEdit: boolean;
  violated: boolean;
  report(r: CommandResult): void;
}) {
  const api = useBoardApi();
  const { dep, other } = line;
  const verb = side === 'pred' ? 'Predecessor' : 'Successor';
  return (
    <li className={`tl-dep${violated ? ' is-violated' : ''}`}>
      <span className="tl-dep__name">
        <span className="tl-dep__num">#{other.num}</span> {other.name}
      </span>
      {canEdit ? (
        <>
          <Select
            size="sm"
            ariaLabel={`${verb} link type, ${rowLabel(other)}`}
            value={dep.type}
            options={TL_DEP_TYPES.map((t) => ({ value: t, label: t }))}
            onChange={(v) =>
              report(api.getState().updateDependency(dep.id, { type: v as TlDepType }))
            }
          />
          <span
            className="tl-stepper"
            role="group"
            aria-label={`Lag in working days, ${rowLabel(other)}`}
          >
            <button
              type="button"
              aria-label="Decrease lag by 1"
              disabled={dep.lagDays <= -LAG_MAX}
              onClick={() =>
                report(
                  api.getState().updateDependency(dep.id, { lagDays: clampLag(dep.lagDays - 1) }),
                )
              }
            >
              −
            </button>
            <input
              key={dep.lagDays}
              type="number"
              min={-LAG_MAX}
              max={LAG_MAX}
              step={1}
              autoComplete="off"
              defaultValue={dep.lagDays}
              aria-label="Lag, working days"
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
              onBlur={(e) => {
                const n = clampLag(Number(e.currentTarget.value));
                if (n === dep.lagDays) {
                  e.currentTarget.value = String(dep.lagDays);
                  return;
                }
                report(api.getState().updateDependency(dep.id, { lagDays: n }));
              }}
            />
            <button
              type="button"
              aria-label="Increase lag by 1"
              disabled={dep.lagDays >= LAG_MAX}
              onClick={() =>
                report(
                  api.getState().updateDependency(dep.id, { lagDays: clampLag(dep.lagDays + 1) }),
                )
              }
            >
              +
            </button>
          </span>
        </>
      ) : (
        <span className="tl-dep__text">{depText(other, dep)}</span>
      )}
      {violated ? (
        <span className="tl-dep__flag">
          <FlagIcon />
          Not met
        </span>
      ) : null}
      {canEdit ? (
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Remove link to ${rowLabel(other)}`}
          onClick={() => report(api.getState().removeDependency(dep.id))}
        >
          Remove
        </Button>
      ) : null}
    </li>
  );
}

function Picker({
  side,
  rowId,
  report,
}: {
  side: 'pred' | 'succ';
  rowId: string;
  report(r: CommandResult): void;
}) {
  const api = useBoardApi();
  const tree = useBoard((s) => s.tree);
  const depsMap = useBoard((s) => s.deps);
  const options = useMemo(
    () => candidates(tree, [...depsMap.values()], rowId, side),
    [tree, depsMap, rowId, side],
  );
  const label = side === 'pred' ? 'Add predecessor' : 'Add successor';
  return (
    <Select
      size="sm"
      ariaLabel={label}
      value=""
      options={[
        { value: '', label: `${label}…` },
        ...options.map((r) => ({ value: r.id, label: rowLabel(r) })),
      ]}
      onChange={(id) => {
        if (id === '') return;
        report(
          side === 'pred'
            ? api.getState().addDependency(id, rowId)
            : api.getState().addDependency(rowId, id),
        );
      }}
    />
  );
}

export function DependencyEditor({ rowId, canEdit, report }: DependencyEditorProps) {
  const rows = useBoard((s) => s.rows);
  const deps = useBoard((s) => s.deps);
  const violated = useBoard((s) => s.violated);
  const links = useMemo(() => linksOf(rowId, deps.values(), rows), [rowId, deps, rows]);
  const empty = links.preds.length === 0 && links.succs.length === 0;

  return (
    <section className="tl-deps" aria-labelledby="tl-deps-h">
      <h2 id="tl-deps-h" className="tl-drawer__h2">
        Dependencies
      </h2>
      {empty ? (
        <p className="tl-drawer__note">
          <strong>No dependencies.</strong>{' '}
          {canEdit ? 'Add a predecessor to make this item wait for another.' : null}
        </p>
      ) : null}

      <h3 className="tl-drawer__h3">Predecessors</h3>
      {links.preds.length > 0 ? (
        <ul className="tl-deps__list" aria-label="Predecessors">
          {links.preds.map((l) => (
            <LinkItem
              key={l.dep.id}
              line={l}
              side="pred"
              canEdit={canEdit}
              violated={violated.has(l.dep.id)}
              report={report}
            />
          ))}
        </ul>
      ) : null}
      {canEdit ? <Picker side="pred" rowId={rowId} report={report} /> : null}

      <h3 className="tl-drawer__h3">Successors</h3>
      {links.succs.length > 0 ? (
        <ul className="tl-deps__list" aria-label="Successors">
          {links.succs.map((l) => (
            <LinkItem
              key={l.dep.id}
              line={l}
              side="succ"
              canEdit={canEdit}
              violated={violated.has(l.dep.id)}
              report={report}
            />
          ))}
        </ul>
      ) : null}
      {canEdit ? <Picker side="succ" rowId={rowId} report={report} /> : null}
    </section>
  );
}
