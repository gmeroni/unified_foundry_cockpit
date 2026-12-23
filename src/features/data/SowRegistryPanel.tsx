// 04 · Work Order registry — the code is fixed, the label is yours.
//
// THE CODE IS A READ-ONLY VALUE AND NOT A CHIP. It was a `.chip`, which in
// this system is a STATUS badge — the same object as a funding code and a
// contracted marker — and a Work Order code is neither: it is the identifier
// every estimate, every contract line and every export points at. Drawn as a
// value: mono, full ink, no box, nothing to press. A control it is not, so it
// does not get a control's clothes.
//
// A REGISTER, LIKE PANEL 01, and it needs its OWN column widths. The mockup
// records why: one shared `th:first-child { width: 42px }` written for the
// skill table's ordinal squeezed this table's CODE column to 42px and broke
// "SOW-A1" across two lines. Two tables, two modifiers.
//
// REMOVAL IS BLOCKED WHILE ANY PROJECT NAMES THE CODE, like panel 01's skill
// profiles, and for the same kind of reason. It used to be confirmed rather than
// blocked, on the promise that projects "keep their code as plain text, so
// nothing breaks". That promise ended with the move to Postgres:
// `project_wo.sow_code` and `project.credit_wo` are foreign keys, so removing a
// code a project still names made the next save 400, and every save after it,
// with the edit stuck in the browser. The disabled control's tooltip names the
// projects, archived ones and descoped credits included, because those are the
// references the Projects column does not count (src/derive/sowReferences.ts).
// A code nobody names is still confirmed, because its label, owner, term and
// manual value go with it.
//
// THE MOVE AND ADD BUTTONS ARE aria-disabled, NOT disabled (a self-disabling
// button drops focus to <body>), the handlers guard, and a move returns focus to
// the pressed button and announces the new position. The duplicate-code message
// appears on blur or on an add attempt, not per keystroke.
//
// A CODE ALREADY IN THE REGISTRY CANNOT BE ADDED AGAIN. `sow.code` is the
// primary key, so a second copy was the same stuck 400 by another route.
//
// OWNER AND TERM SIT ON A SECOND LINE OF THE SAME RECORD, not in three more
// columns. Three more inputs in one row would squeeze the label column to a
// stub at the panel's width; a second line under the code keeps every field
// at a readable size and still reads as one Work Order (the keyline is drawn
// under the pair, not between them). Each field has a VISIBLE label. An end
// before the start is refused here with a message and never committed -- the
// store, db/wire.ts and the schema refuse it too (src/domain/sowFields.ts).

import { useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { announce } from '@/components/announce';
import { useStore } from '@/state/store';
import { useCommittedDraft } from '@/lib/useCommittedDraft';
import { Button, ChevronIcon, ConfirmDialog, Field, TrashIcon, useToast } from '@/components/ui';
import { describeSowReferences } from '@/derive/sowReferences';
import { Panel } from './Panel';
import { isIsoDate, isTermOrdered, SOW_OWNER_MAX_LENGTH } from '@/domain/sowFields';
import type { DataModel, SowRowModel } from './dataModel';

interface SowRowProps {
  sow: SowRowModel;
  isFirst: boolean;
  isLast: boolean;
  onMove: (code: string, dir: -1 | 1) => void;
  onRequestRemove: (code: string) => void;
}

function SowRow({ sow, isFirst, isLast, onMove, onRequestRemove }: SowRowProps) {
  const updateSow = useStore((s) => s.updateSow);
  const id = useId();
  const [termError, setTermError] = useState<string | null>(null);
  const blockedReason = sow.removalBlockedBy && `still used by ${sow.removalBlockedBy}`;

  const { inputProps } = useCommittedDraft<string>({
    value: sow.label ?? '',
    toDraft: (v) => v,
    parse: (d) => d.trim(),
    onCommit: (next) => updateSow(sow.code, { label: next.length > 0 ? next : undefined }),
  });

  const owner = useCommittedDraft<string>({
    value: sow.owner ?? '',
    toDraft: (v) => v,
    parse: (d) => d.trim().slice(0, SOW_OWNER_MAX_LENGTH),
    onCommit: (next) => updateSow(sow.code, { owner: next.length > 0 ? next : null }),
  });

  // '' clears the date. Anything else must be a real date and must leave the
  // term running forwards against the OTHER end as it is stored; otherwise the
  // draft is refused (useCommittedDraft puts the stored value back) and the
  // reason is said beside the field.
  const termProblem = (which: 'startDate' | 'endDate', d: string): string | null => {
    const next = d.trim();
    if (next === '') return null;
    if (!isIsoDate(next)) return 'That is not a calendar date. Nothing was saved.';
    const start = which === 'startDate' ? next : sow.startDate;
    const end = which === 'endDate' ? next : sow.endDate;
    if (isTermOrdered(start, end)) return null;
    return which === 'endDate'
      ? 'The end date is before the start date. Nothing was saved.'
      : 'The start date is after the end date. Nothing was saved.';
  };
  const dateField = (which: 'startDate' | 'endDate') =>
    ({
      value: sow[which] ?? '',
      toDraft: (v: string) => v,
      parse: (d: string): string | null => {
        const problem = termProblem(which, d);
        setTermError(problem);
        return problem === null ? d.trim() : null;
      },
      // Announced once, here; the paragraph below is the visible copy.
      invalidMessage: (d: string) => termProblem(which, d) ?? 'Not saved.',
      onCommit: (next: string) => updateSow(sow.code, { [which]: next === '' ? null : next }),
    }) as const;
  const start = useCommittedDraft<string>(dateField('startDate'));
  const end = useCommittedDraft<string>(dateField('endDate'));
  const errorId = `${id}-term-error`;

  return (
    <>
      <tr className="dtab__lead">
        <th scope="row" className="dtab__code num">
          {sow.code}
        </th>
        <td className="dtab__wide">
          <input
            className="ui-field ui-field--sm ui-field--block dtab__name"
            placeholder="Not labelled"
            autoComplete="off"
            {...inputProps}
            aria-label={`Label shown in the cockpit for ${sow.code}`}
          />
        </td>
        <td className="num">{sow.projects}</td>
        <td className="num">{sow.assignments}</td>
        <td className="dtab__act">
          <span className="dtab__btns">
            <Button
              variant="icon"
              onClick={() => {
                if (!isFirst) onMove(sow.code, -1);
              }}
              aria-disabled={isFirst}
              data-move={`${sow.code}:-1`}
              aria-label={`Move ${sow.code} up`}
            >
              <ChevronIcon dir="up" />
            </Button>
            <Button
              variant="icon"
              onClick={() => {
                if (!isLast) onMove(sow.code, 1);
              }}
              aria-disabled={isLast}
              data-move={`${sow.code}:1`}
              aria-label={`Move ${sow.code} down`}
            >
              <ChevronIcon dir="down" />
            </Button>
          </span>
        </td>
        <td className="dtab__act">
          {/* The same glyph as panel 01's, for the same reason: a worded
              control in a column headed "Remove" is a caption with a cursor. */}
          <Button
            variant="icon"
            className="dtab__x"
            onClick={() => onRequestRemove(sow.code)}
            disabled={blockedReason !== undefined}
            title={blockedReason}
            aria-label={
              blockedReason
                ? `Remove ${sow.code} — unavailable, ${blockedReason}`
                : `Remove ${sow.code} from the registry`
            }
          >
            <TrashIcon />
          </Button>
        </td>
      </tr>
      <tr className="dtab__more">
        <td />
        <td colSpan={5} className="dtab__wide">
          <div className="dwo">
            <label className="dwo__f dwo__f--owner">
              <span className="dwo__l">Owner</span>
              <input
                className="ui-field ui-field--sm ui-field--block dtab__name"
                placeholder="Not stated"
                autoComplete="off"
                maxLength={SOW_OWNER_MAX_LENGTH}
                {...owner.inputProps}
                aria-label={`Owner of ${sow.code}`}
              />
            </label>
            <label className="dwo__f">
              <span className="dwo__l">Start</span>
              <input
                type="date"
                className="ui-field ui-field--sm ui-field--block dtab__name num"
                autoComplete="off"
                {...start.inputProps}
                aria-label={`Start of the ${sow.code} term`}
                aria-invalid={termError !== null || undefined}
                aria-describedby={termError ? errorId : undefined}
              />
            </label>
            <label className="dwo__f">
              <span className="dwo__l">End</span>
              <input
                type="date"
                className="ui-field ui-field--sm ui-field--block dtab__name num"
                autoComplete="off"
                min={sow.startDate}
                {...end.inputProps}
                aria-label={`End of the ${sow.code} term`}
                aria-invalid={termError !== null || undefined}
                aria-describedby={termError ? errorId : undefined}
              />
            </label>
          </div>
          {termError && (
            <p id={errorId} className="dwo__err">
              {termError}
            </p>
          )}
        </td>
      </tr>
    </>
  );
}

export function SowRegistryPanel({ model }: { model: DataModel }) {
  const reorderSows = useStore((s) => s.reorderSows);
  const addSow = useStore((s) => s.addSow);
  const removeSow = useStore((s) => s.removeSow);
  const toast = useToast();

  const [newCode, setNewCode] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [pendingRemove, setPendingRemove] = useState<string | null>(null);

  const pending = model.sows.find((s) => s.code === pendingRemove);
  const trimmedCode = newCode.trim();
  const duplicate = model.sows.some((s) => s.code === trimmedCode);
  // The duplicate message waits for the reader to leave the box or try to add,
  // rather than alerting on every keystroke on the way to a longer code.
  const [showDuplicate, setShowDuplicate] = useState(false);

  // After a move the clicked button is put back under the reader's finger:
  // reordering moves the row in the DOM, and a moved node can drop focus.
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    if (refocus.current === null) return;
    const want = refocus.current;
    refocus.current = null;
    for (const el of document.querySelectorAll<HTMLElement>('[data-move]')) {
      if (el.dataset.move === want) {
        el.focus();
        return;
      }
    }
  });

  const handleMove = (code: string, dir: -1 | 1) => {
    const codes = model.sows.map((s) => s.code);
    const index = codes.indexOf(code);
    const target = index + dir;
    if (target < 0 || target >= codes.length) return;
    [codes[index], codes[target]] = [codes[target], codes[index]];
    reorderSows(codes);
    refocus.current = `${code}:${dir}`;
    announce(`Moved ${code} to position ${target + 1} of ${codes.length}`);
  };

  const handleAdd = () => {
    if (trimmedCode.length === 0) return;
    if (duplicate) {
      setShowDuplicate(true);
      return;
    }
    const label = newLabel.trim();
    if (addSow(trimmedCode, label.length > 0 ? label : undefined) === null) return;
    setNewCode('');
    setNewLabel('');
  };

  // THE STORE'S REFUSAL IS STILL HANDLED, though the control that reaches it is
  // disabled whenever the refusal would fire: another window can contract a
  // project to this code between the render and the press.
  const confirmRemove = () => {
    if (pendingRemove) {
      const result = removeSow(pendingRemove);
      if (!result.ok && result.references) {
        toast.show(
          `${pendingRemove} is still used by ${describeSowReferences(result.references)}, so it was not removed.`,
          'error',
        );
      }
    }
    setPendingRemove(null);
  };

  return (
    <Panel
      id="wo"
      description={
        <>
          A Work Order contracts a project for one quarter at a time, and the contract roll-up sums
          whatever points at it. The code comes from the signed paperwork; the label is the name the
          cockpit shows on every screen and in every export.
        </>
      }
      footnote={model.sowFootnote}
    >
      <table className="dtab dtab--wo num">
        <caption className="dsr">Work Order registry</caption>
        <thead>
          <tr>
            <th scope="col" className="dtab__code">
              Code
            </th>
            <th scope="col" className="dtab__wide">
              Label shown in the cockpit
            </th>
            <th scope="col">Projects</th>
            <th scope="col">Quarters</th>
            <th scope="col" className="dtab__act">
              Order
            </th>
            <th scope="col" className="dtab__act">
              Remove
            </th>
          </tr>
        </thead>
        <tbody>
          {model.sows.map((sow, i) => (
            <SowRow
              key={sow.code}
              sow={sow}
              isFirst={i === 0}
              isLast={i === model.sows.length - 1}
              onMove={handleMove}
              onRequestRemove={setPendingRemove}
            />
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td className="dtab__code">
              {model.sowCount} {model.sowCount === 1 ? 'Work Order' : 'Work Orders'}
            </td>
            <td className="dtab__wide" />
            <td className="num">{model.contractedProjects}</td>
            <td className="num">{model.sows.reduce((s, r) => s + r.assignments, 0)}</td>
            <td className="dtab__act" />
            <td className="dtab__act" />
          </tr>
        </tfoot>
      </table>

      <div className="dadd">
        <div className="dadd__f dadd__f--code">
          <Field
            label="New code"
            help="From the paperwork. It cannot be changed later."
            error={
              showDuplicate && duplicate ? `${trimmedCode} is already in the registry.` : undefined
            }
            placeholder="WO03"
            block
            value={newCode}
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              setNewCode(e.target.value);
              setShowDuplicate(false);
            }}
            onBlur={() => setShowDuplicate(true)}
          />
        </div>
        <div className="dadd__f">
          <Field
            label="Label"
            help="Optional. Projects keep their code either way."
            placeholder="What the cockpit calls it"
            block
            value={newLabel}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setNewLabel(e.target.value)}
            onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
              // Enter that commits an IME composition is not "add".
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) handleAdd();
            }}
          />
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={handleAdd}
          aria-disabled={trimmedCode === '' || duplicate}
        >
          Add Work Order
        </Button>
      </div>

      <ConfirmDialog
        open={pendingRemove !== null}
        title="Remove this Work Order from the registry"
        // ONLY A CODE NO PROJECT NAMES GETS HERE (the control is disabled
        // otherwise), so the old money sentence -- "projects keep the code as
        // plain text, but its value leaves the contract total" -- described a
        // removal that can no longer happen. What is left to lose is the
        // record itself, and a manual contract value is the part with money in
        // it: rollUpSows sums `overrideValue` whether or not anything points at
        // the code.
        message={
          pending
            ? `No project names ${pending.code}, so removing it orphans nothing. Its label, owner, term and any manual contract value go with it; add the code again to start over.`
            : ''
        }
        confirmLabel="Remove"
        danger
        onConfirm={confirmRemove}
        onCancel={() => setPendingRemove(null)}
      />
    </Panel>
  );
}

export default SowRegistryPanel;
