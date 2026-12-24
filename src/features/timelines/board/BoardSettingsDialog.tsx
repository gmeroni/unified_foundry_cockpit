'use client';

// Board settings (design.md §11.2): name, the UF Key Contacts (Functional, Backend,
// Frontend, each optional: RQ-0018), planned MD, budget group, how dependencies
// schedule, the working week, ADO ids and the linked quotations.
//
// SCHEDULING IS TWO CHOICES OVER ONE COLUMN (tl_board.dependency_mode). "Record
// only" is 'none'. "Automatic" is 'flexible' or 'strict', and the second choice,
// "New dependencies are", is which: the strictness NEW links start with (each
// link can then be switched on its own, in the item drawer). Switching to Record
// only and back keeps the default the person had picked. One `updateBoard` with only the fields that changed, so the
// whole dialog is one batch and an untouched field is never overwritten. (Board
// fields are a plain commit in the store: Ctrl+Z does not take them back.)
//
// MOUNTED OPEN ONLY, so the form starts from the board each time without an effect
// that copies store values into state. Quotation links apply at once (they are
// their own ops) and are listed with Unlink; adding one is the picker's job.

import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Field, Modal } from '@/components/ui';
import { TL_KEY_CONTACT_ROLES } from '@/domain/timelines';
import type { TlBoard, TlDependencyMode, TlKeyContactField } from '@/domain/timelines';
import { useBoardApi, useWorkspace } from '@/features/timelines/state';
import type { TlBoardEditable } from '@/domain/timelines';
import { PersonPicker } from '../ui/PersonPicker';
import { daysFromMask, maskFromDays, mdFromTenths, tenthsFromMd } from './boardLogic';

type Scheduling = 'automatic' | 'record';
type Default = Exclude<TlDependencyMode, 'none'>;

const SCHEDULING: { value: Scheduling; label: string; help: string }[] = [
  {
    value: 'automatic',
    label: 'Automatic',
    help: 'Moving a task reschedules the tasks that wait for it.',
  },
  {
    value: 'record',
    label: 'Record only',
    help: 'Dependencies are recorded and broken ones are flagged. Nothing moves. Imported boards start here, so real dates never shift on import.',
  },
];
const DEFAULTS: { value: Default; label: string; help: string }[] = [
  {
    value: 'flexible',
    label: 'Flexible',
    help: 'A task moves only when its dependency breaks, and only as far as needed.',
  },
  {
    value: 'strict',
    label: 'Strict',
    help: 'A task keeps its gap: it moves whenever the task it waits for moves.',
  },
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
  const [contacts, setContacts] = useState<Record<TlKeyContactField, string | null>>(() => ({
    functionalContactId: board.functionalContactId,
    backendContactId: board.backendContactId,
    frontendContactId: board.frontendContactId,
  }));
  const [planned, setPlanned] = useState(mdFromTenths(board.plannedMdTenths));
  const [groupId, setGroupId] = useState(board.budgetGroupId ?? '');
  const [scheduling, setScheduling] = useState<Scheduling>(
    board.dependencyMode === 'none' ? 'record' : 'automatic',
  );
  const [newLinks, setNewLinks] = useState<Default>(
    board.dependencyMode === 'strict' ? 'strict' : 'flexible',
  );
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
    for (const { field } of TL_KEY_CONTACT_ROLES) {
      if (contacts[field] !== board[field]) patch[field] = contacts[field];
    }
    const tenths = tenthsFromMd(planned);
    if (Number.isNaN(tenths)) problems.planned = 'Enter a number of man-days, such as 120 or 12.5.';
    else if (tenths !== board.plannedMdTenths) patch.plannedMdTenths = tenths;
    if ((groupId || null) !== board.budgetGroupId) patch.budgetGroupId = groupId || null;
    const mode: TlDependencyMode = scheduling === 'record' ? 'none' : newLinks;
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
        <fieldset className="tl-form__group">
          <legend className="tl-form__legend">UF Key Contacts</legend>
          {TL_KEY_CONTACT_ROLES.map(({ field, label }) => (
            <div key={field} className="tl-form__field">
              <span className="ui-field-label">{label}</span>
              <PersonPicker
                value={contacts[field]}
                onChange={(id) => setContacts((prev) => ({ ...prev, [field]: id }))}
                label={`${label} contact`}
                allowEmpty
              />
            </div>
          ))}
        </fieldset>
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
          <legend className="tl-form__legend">Scheduling</legend>
          {SCHEDULING.map((m) => (
            <label key={m.value} className="tl-form__radio">
              <input
                type="radio"
                name="scheduling"
                checked={scheduling === m.value}
                onChange={() => setScheduling(m.value)}
              />
              {m.label}
            </label>
          ))}
          <p className="tl-form__help">{SCHEDULING.find((m) => m.value === scheduling)?.help}</p>
        </fieldset>
        {scheduling === 'automatic' ? (
          <fieldset className="tl-form__group">
            <legend className="tl-form__legend">New dependencies are</legend>
            {DEFAULTS.map((m) => (
              <label key={m.value} className="tl-form__radio">
                <input
                  type="radio"
                  name="new-links"
                  checked={newLinks === m.value}
                  onChange={() => setNewLinks(m.value)}
                />
                {m.label}
              </label>
            ))}
            <p className="tl-form__help">{DEFAULTS.find((m) => m.value === newLinks)?.help}</p>
          </fieldset>
        ) : null}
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
