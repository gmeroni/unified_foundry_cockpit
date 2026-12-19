'use client';

// Board settings (design.md §11.2): name, lead, planned MD, budget group, what
// happens to successors when a predecessor moves, the working week, ADO ids and the
// linked quotations. One `updateBoard` with only the fields that changed, so the
// whole dialog is one undo step and an untouched field is never overwritten.
//
// MOUNTED OPEN ONLY, so the form starts from the board each time without an effect
// that copies store values into state. Quotation links apply at once (they are
// their own ops) and are listed with Unlink; adding one is the picker's job.

import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Field, Modal } from '@/components/ui';
import type { TlBoard, TlDependencyMode } from '@/domain/timelines';
import { useBoardApi, useWorkspace } from '@/state/timelines';
import type { TlBoardEditable } from '@/domain/timelines';
import { PersonPicker } from '../ui/PersonPicker';
import { daysFromMask, maskFromDays, mdFromTenths, tenthsFromMd } from './boardLogic';

const MODES: { value: TlDependencyMode; label: string }[] = [
  { value: 'none', label: 'Leave other items where they are' },
  { value: 'flexible', label: 'Push items that would start too early' },
  { value: 'strict', label: 'Move every later item by the same amount' },
];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export interface BoardSettingsDialogProps {
  board: TlBoard;
  canLinkQuotation: boolean;
  linkNames: ReadonlyMap<string, string> | null;
  linkIds: readonly string[];
  onUnlink(projectId: string): void;
  onLinkQuotation(): void;
  onClose(): void;
}

export function BoardSettingsDialog({
  board,
  canLinkQuotation,
  linkNames,
  linkIds,
  onUnlink,
  onLinkQuotation,
  onClose,
}: BoardSettingsDialogProps) {
  const api = useBoardApi();
  const groups = useWorkspace((s) => s.budgetGroups);
  const [name, setName] = useState(board.name);
  const [leadId, setLeadId] = useState<string | null>(board.leadId);
  const [planned, setPlanned] = useState(mdFromTenths(board.plannedMdTenths));
  const [groupId, setGroupId] = useState(board.budgetGroupId ?? '');
  const [mode, setMode] = useState<TlDependencyMode>(board.dependencyMode);
  const [days, setDays] = useState(() => daysFromMask(board.workingDays));
  const [ado, setAdo] = useState(board.adoFeatureId === null ? '' : String(board.adoFeatureId));
  const [area, setArea] = useState(board.adoAreaPath ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const problems: Record<string, string> = {};
    const patch: Partial<TlBoardEditable> = {};
    const trimmed = name.trim();
    if (trimmed === '') problems.name = 'Every board needs a name.';
    else if (trimmed !== board.name) patch.name = trimmed;
    if (leadId !== board.leadId) patch.leadId = leadId;
    const tenths = tenthsFromMd(planned);
    if (Number.isNaN(tenths)) problems.planned = 'Enter a number of man-days, such as 120 or 12.5.';
    else if (tenths !== board.plannedMdTenths) patch.plannedMdTenths = tenths;
    if ((groupId || null) !== board.budgetGroupId) patch.budgetGroupId = groupId || null;
    if (mode !== board.dependencyMode) patch.dependencyMode = mode;
    const mask = maskFromDays(days);
    if (mask === 0) problems.days = 'Tick at least one working day.';
    else if (mask !== board.workingDays) patch.workingDays = mask;
    const adoText = ado.trim();
    if (adoText !== '' && !/^[1-9]\d*$/.test(adoText)) problems.ado = 'ADO ids are whole numbers.';
    else {
      const adoId = adoText === '' ? null : Number(adoText);
      if (adoId !== board.adoFeatureId) patch.adoFeatureId = adoId;
    }
    const areaText = area.trim() === '' ? null : area.trim();
    if (areaText !== board.adoAreaPath) patch.adoAreaPath = areaText;

    setErrors(problems);
    if (Object.keys(problems).length > 0) return;
    if (Object.keys(patch).length === 0) return onClose();
    const r = api.getState().updateBoard(patch);
    if (!r.ok) return setErrors({ form: r.reason });
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Board settings"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="tl-settings-form">
            Save settings
          </Button>
        </>
      }
    >
      <form id="tl-settings-form" className="tl-root tl-form tl-form--settings" onSubmit={submit}>
        {errors.form ? (
          <p className="tl-form__error" role="alert">
            {errors.form}
          </p>
        ) : null}
        <Field
          label="Name"
          value={name}
          block
          onChange={(e) => setName(e.target.value)}
          error={errors.name}
        />
        <div className="tl-form__field">
          <span className="ui-field-label" id="tl-lead-label">
            Lead
          </span>
          <PersonPicker value={leadId} onChange={setLeadId} label="Lead" allowEmpty />
        </div>
        <Field
          label="Planned MD"
          value={planned}
          inputMode="decimal"
          block
          onChange={(e) => setPlanned(e.target.value)}
          error={errors.planned}
        />
        <div className="tl-form__field">
          <label className="ui-field-label" htmlFor="tl-budget-group">
            Budget group
          </label>
          <select
            id="tl-budget-group"
            className="ui-select"
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
          >
            <option value="">No budget group</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>
        <fieldset className="tl-form__group">
          <legend className="tl-form__legend">When a predecessor moves</legend>
          {MODES.map((m) => (
            <label key={m.value} className="tl-form__radio">
              <input
                type="radio"
                name="mode"
                checked={mode === m.value}
                onChange={() => setMode(m.value)}
              />
              {m.label}
            </label>
          ))}
          <p className="tl-form__help">
            Imported boards start on the first option, so real dates never shift on import.
          </p>
        </fieldset>
        <fieldset className="tl-form__group">
          <legend className="tl-form__legend">Working week</legend>
          <div className="tl-form__days">
            {DAYS.map((d, i) => (
              <label key={d} className="tl-form__check">
                <input
                  type="checkbox"
                  checked={days[i]}
                  onChange={(e) =>
                    setDays((prev) => prev.map((v, j) => (j === i ? e.target.checked : v)))
                  }
                />
                {d}
              </label>
            ))}
          </div>
          <p className={errors.days ? 'tl-form__error' : 'tl-form__help'}>
            {errors.days ?? 'Durations and lags count only the ticked days.'}
          </p>
        </fieldset>
        <Field
          label="ADO feature id"
          value={ado}
          inputMode="numeric"
          block
          onChange={(e) => setAdo(e.target.value)}
          error={errors.ado}
        />
        <Field label="ADO area path" value={area} block onChange={(e) => setArea(e.target.value)} />
        {canLinkQuotation || linkIds.length > 0 ? (
          <fieldset className="tl-form__group">
            <legend className="tl-form__legend">Linked quotations</legend>
            {linkIds.length === 0 ? <p className="tl-form__help">No quotation is linked.</p> : null}
            <ul className="tl-form__links">
              {linkIds.map((id) => (
                <li key={id}>
                  <span>{linkNames?.get(id) ?? id}</span>
                  {canLinkQuotation ? (
                    <Button variant="ghost" size="sm" onClick={() => onUnlink(id)}>
                      Unlink
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
            {canLinkQuotation ? (
              <Button variant="secondary" size="sm" onClick={onLinkQuotation}>
                Link a quotation
              </Button>
            ) : null}
          </fieldset>
        ) : null}
      </form>
    </Modal>
  );
}
