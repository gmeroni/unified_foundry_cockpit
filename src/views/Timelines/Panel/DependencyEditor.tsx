'use client';

// The dependency editor of the item drawer: one "Dependencies" section with two
// lists, "Waits for" (this row is the successor) and "Blocks" (it is the
// predecessor). Each link has a type select in plain names (Finish to start,
// Start to start, Finish to finish, Start to finish; the values stay FS SS FF
// SF), a lag stepper (working days, +/-365), a Flexible | Strict switch, a
// remove button and a "Not met" mark when violated, with one help line under the
// row for the chosen strictness. A picker of the board's "#num name" rows adds a
// link.
//
// THE SWITCH SHOWS THE EFFECTIVE VALUE (the link's own, else the board's default)
// and choosing writes it explicitly. On a Record only board nothing moves, so the
// switch is disabled and the help line says why. It is a radio group, not tabs:
// it picks a value, it does not swap a panel.
//
// ONE STEP TO ADD: picking a row in "Add a task this waits for" / "...blocks"
// links it as Finish to start with no lag and the board's default strictness
// (the store decides); the rest is edited in the list. The picker offers only
// rows the engine would accept (no self, group or sub-item link, no cycle), so a
// refusal here is the store's last word, shown in the drawer's status line.
//
// READERS get the same lists as text: no select, stepper, switch, remove or
// picker.

import { useMemo, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { TL_DEP_TYPES } from '@/domain/timelines';
import type { TlDepStrictness, TlDependencyMode, TlDepType } from '@/domain/timelines';
import { Button, Select } from '@/components/ui';
import { effectiveStrictness } from '@/engine/timelines';
import { useBoard, useBoardApi } from '@/state/timelines';
import type { CommandResult } from '@/state/timelines';
import {
  DEP_TYPE_NAME,
  LAG_MAX,
  RECORD_ONLY_NOTE,
  STRICTNESS_LABEL,
  candidates,
  clampLag,
  depText,
  linksOf,
  rowLabel,
  strictnessHelp,
} from './dependencyModel';
import type { LinkLine } from './dependencyModel';
import { FlagIcon } from '../ui/StatusBadge';

export interface DependencyEditorProps {
  rowId: string;
  canEdit: boolean;
  /** Reports a store refusal (or clears it with null). */
  report(r: CommandResult): void;
}

const STRICTNESS_OPTIONS: readonly TlDepStrictness[] = ['flexible', 'strict'];

/** Flexible | Strict as a radio group: one tab stop, arrows move and select. */
function StrictnessSwitch({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: TlDepStrictness;
  disabled: boolean;
  onChange(v: TlDepStrictness): void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (to: number) => {
    const i = (to + STRICTNESS_OPTIONS.length) % STRICTNESS_OPTIONS.length;
    onChange(STRICTNESS_OPTIONS[i]);
    refs.current[i]?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      move(i + 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      move(i - 1);
    }
  };
  return (
    <div
      className="seg-switch tl-dep__switch"
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
    >
      {STRICTNESS_OPTIONS.map((o, i) => (
        <button
          key={o}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={o === value}
          tabIndex={o === value ? 0 : -1}
          disabled={disabled}
          className={`seg-switch__opt${o === value ? ' is-active' : ''}`}
          onClick={() => onChange(o)}
          onKeyDown={(e) => onKeyDown(e, i)}
        >
          {STRICTNESS_LABEL[o]}
        </button>
      ))}
    </div>
  );
}

function LinkItem({
  line,
  side,
  canEdit,
  recordOnly,
  mode,
  violated,
  report,
}: {
  line: LinkLine;
  side: 'waits' | 'blocks';
  canEdit: boolean;
  recordOnly: boolean;
  mode: TlDependencyMode;
  violated: boolean;
  report(r: CommandResult): void;
}) {
  const api = useBoardApi();
  const { dep, other } = line;
  // The value the switch shows: what the cascade would do (the link's own, else
  // the board's default). A record-only board has none, so show what is stored.
  const eff = effectiveStrictness(dep, mode);
  const shown: TlDepStrictness = eff === 'none' ? (dep.strictness ?? 'flexible') : eff;
  return (
    <li className={`tl-dep${violated ? ' is-violated' : ''}`}>
      <span className="tl-dep__name">
        <span className="tl-dep__num">#{other.num}</span> {other.name}
      </span>
      {canEdit ? (
        <>
          <Select
            size="sm"
            ariaLabel={`Dependency type, ${rowLabel(other)}`}
            value={dep.type}
            options={TL_DEP_TYPES.map((t) => ({ value: t, label: DEP_TYPE_NAME[t] }))}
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
          <StrictnessSwitch
            label={`Strictness, ${rowLabel(other)}`}
            value={shown}
            disabled={recordOnly}
            onChange={(v) => report(api.getState().updateDependency(dep.id, { strictness: v }))}
          />
        </>
      ) : (
        <span className="tl-dep__text">
          {depText(other, dep)}
          {recordOnly ? '' : ` · ${STRICTNESS_LABEL[shown]}`}
        </span>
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
          aria-label={`Remove dependency, ${rowLabel(other)}`}
          onClick={() => report(api.getState().removeDependency(dep.id))}
        >
          Remove
        </Button>
      ) : null}
      {canEdit ? (
        <p className="tl-dep__help tl-muted" style={{ flexBasis: '100%', margin: 0 }}>
          {recordOnly ? RECORD_ONLY_NOTE : strictnessHelp(side, shown, other)}
        </p>
      ) : null}
    </li>
  );
}

function Picker({
  side,
  rowId,
  report,
}: {
  side: 'waits' | 'blocks';
  rowId: string;
  report(r: CommandResult): void;
}) {
  const api = useBoardApi();
  const tree = useBoard((s) => s.tree);
  const depsMap = useBoard((s) => s.deps);
  const options = useMemo(
    () => candidates(tree, [...depsMap.values()], rowId, side === 'waits' ? 'pred' : 'succ'),
    [tree, depsMap, rowId, side],
  );
  const label = side === 'waits' ? 'Add a task this waits for' : 'Add a task this blocks';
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
          side === 'waits'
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
  const mode = useBoard((s) => s.board?.dependencyMode ?? 'none');
  const recordOnly = mode === 'none';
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
          {canEdit ? 'Add a task this waits for to hold it until another is done.' : null}
        </p>
      ) : null}

      <h3 className="tl-drawer__h3">Waits for</h3>
      {links.preds.length > 0 ? (
        <ul className="tl-deps__list" aria-label="Waits for">
          {links.preds.map((l) => (
            <LinkItem
              key={l.dep.id}
              line={l}
              side="waits"
              canEdit={canEdit}
              recordOnly={recordOnly}
              mode={mode}
              violated={violated.has(l.dep.id)}
              report={report}
            />
          ))}
        </ul>
      ) : null}
      {canEdit ? <Picker side="waits" rowId={rowId} report={report} /> : null}

      <h3 className="tl-drawer__h3">Blocks</h3>
      {links.succs.length > 0 ? (
        <ul className="tl-deps__list" aria-label="Blocks">
          {links.succs.map((l) => (
            <LinkItem
              key={l.dep.id}
              line={l}
              side="blocks"
              canEdit={canEdit}
              recordOnly={recordOnly}
              mode={mode}
              violated={violated.has(l.dep.id)}
              report={report}
            />
          ))}
        </ul>
      ) : null}
      {canEdit ? <Picker side="blocks" rowId={rowId} report={report} /> : null}
    </section>
  );
}
