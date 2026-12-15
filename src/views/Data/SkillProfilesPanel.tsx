// 01 · Skill profiles — the order every grid in the cockpit uses.
//
// A REGISTER, NOT A GRID, so the table is left-heavy and only the counts are
// right-aligned. It replaces a list of `.data-row` cards, which had no column
// headings at all: "Premium flex" was a switch with a label repeated nine
// times, and the number of people behind a profile was not on the screen.
//
// THE MOVE AND ADD BUTTONS ARE aria-disabled, NOT disabled. A button that
// disables itself on the press that used it (the last move up, the first add)
// drops focus to <body>; aria-disabled keeps it, and the handler guards. After a
// move focus returns to the pressed button and the new position is announced.
//
// REMOVAL IS REFUSED BEFORE THE PRESS, NOT AFTER IT. The store already blocks
// removing a profile a resource or an estimate row still names, and returned
// the usage so the panel could raise a toast — which means the reader learns
// the rule by breaking it, and learns it again next time, because a toast
// fades. The guard is now a disabled button with the count beside it and the
// whole list in the footnote. `handleRemove` keeps the toast for the race it
// cannot see: another window can take the last estimate row away, or add one,
// between this render and the click.

import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { announce } from '@/components/announce';
import { useStore } from '@/state/store';
import { useCommittedDraft } from '@/lib/useCommittedDraft';
import {
  Button,
  ChevronIcon,
  ConfirmDialog,
  EmptyState,
  Field,
  Toggle,
  TrashIcon,
  useToast,
} from '@/components/ui';
import { Panel } from './Panel';
import type { DataModel, SkillRowModel } from './dataModel';

interface SkillRowProps {
  skill: SkillRowModel;
  isFirst: boolean;
  isLast: boolean;
  onMove: (id: string, dir: -1 | 1) => void;
  onRequestRemove: (id: string) => void;
}

function SkillRow({ skill, isFirst, isLast, onMove, onRequestRemove }: SkillRowProps) {
  const updateSkillProfile = useStore((s) => s.updateSkillProfile);
  const { inputProps } = useCommittedDraft<string>({
    value: skill.name,
    toDraft: (v) => v,
    parse: (d) => {
      const trimmed = d.trim();
      return trimmed.length > 0 ? trimmed : null;
    },
    invalidMessage: 'A skill needs a name. Nothing was saved.',
    onCommit: (next) => updateSkillProfile(skill.id, { name: next }),
  });

  const reason = skill.heldBy ? `in use by ${skill.heldBy}` : undefined;

  return (
    <tr>
      <td className="dtab__n num">{String(skill.position).padStart(2, '0')}</td>
      <td className="dtab__wide">
        <input
          className="ui-field ui-field--sm ui-field--block dtab__name"
          {...inputProps}
          aria-label={`Name of skill profile ${skill.name}`}
        />
      </td>
      <td className="dtab__mid">
        <Toggle
          checked={skill.premiumFlex}
          onChange={(next) => updateSkillProfile(skill.id, { premiumFlex: next })}
          label={<span className="dsr">Premium flex for {skill.name}</span>}
        />
      </td>
      <td className="num">{skill.people}</td>
      <td className="num">{skill.estimateRows}</td>
      <td className="dtab__act">
        <span className="dtab__btns">
          <Button
            variant="icon"
            onClick={() => {
              if (!isFirst) onMove(skill.id, -1);
            }}
            aria-disabled={isFirst}
            data-move={`${skill.id}:-1`}
            aria-label={`Move ${skill.name} up`}
          >
            <ChevronIcon dir="up" />
          </Button>
          <Button
            variant="icon"
            onClick={() => {
              if (!isLast) onMove(skill.id, 1);
            }}
            aria-disabled={isLast}
            data-move={`${skill.id}:1`}
            aria-label={`Move ${skill.name} down`}
          >
            <ChevronIcon dir="down" />
          </Button>
        </span>
      </td>
      <td className="dtab__act">
        <Button
          variant="icon"
          className="dtab__x"
          onClick={() => onRequestRemove(skill.id)}
          disabled={!skill.removable}
          title={reason}
          aria-label={
            reason ? `Remove ${skill.name} — unavailable, ${reason}` : `Remove ${skill.name}`
          }
        >
          <TrashIcon />
        </Button>
      </td>
    </tr>
  );
}

export function SkillProfilesPanel({ model }: { model: DataModel }) {
  const reorderSkillProfiles = useStore((s) => s.reorderSkillProfiles);
  const addSkillProfile = useStore((s) => s.addSkillProfile);
  const removeSkillProfile = useStore((s) => s.removeSkillProfile);
  const toast = useToast();
  const [newName, setNewName] = useState('');
  const [pendingRemove, setPendingRemove] = useState<string | null>(null);
  const pending = model.skills.find((s) => s.id === pendingRemove);

  // THE STORE'S REFUSAL IS STILL HANDLED, even though the control that reaches
  // it is disabled whenever the refusal would fire. Another window can add the
  // estimate row that locks this profile between the render and the press, and
  // a removal that silently does nothing is the worst of the three outcomes.
  const confirmRemove = () => {
    if (pendingRemove) {
      const result = removeSkillProfile(pendingRemove);
      if (!result.ok && result.usage) {
        toast.show(
          `${pending?.name ?? 'That profile'} is in use by ${result.usage.resources} people and ${result.usage.estimateRows} estimate rows, so it was not removed.`,
          'error',
        );
      }
    }
    setPendingRemove(null);
  };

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

  const handleMove = (id: string, dir: -1 | 1) => {
    const ids = model.skills.map((s) => s.id);
    const index = ids.indexOf(id);
    const target = index + dir;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    reorderSkillProfiles(ids);
    refocus.current = `${id}:${dir}`;
    announce(`Moved ${model.skills[index].name} to position ${target + 1} of ${ids.length}`);
  };

  const handleAdd = () => {
    const trimmed = newName.trim();
    if (trimmed.length === 0) return; // aria-disabled, so a press can land here
    addSkillProfile(trimmed);
    setNewName('');
  };

  return (
    <Panel
      id="skills"
      description={
        <>
          The order here is the order every grid in the cockpit uses. A premium-flex skill bills at
          the premium flex rate once a quarter crosses the baseline pool — until then the tier
          changes nothing.
        </>
      }
      footnote={model.skillFootnote}
    >
      {model.skillCount === 0 ? (
        <EmptyState
          title="No skill profiles yet"
          hint="Every grid in the cockpit groups by these. Add one below and the heatmap, the roster and the estimates all get a row."
        />
      ) : (
        <table className="dtab dtab--sk num">
          <caption className="dsr">Skill profiles, in grid order</caption>
          <thead>
            <tr>
              <th scope="col" className="dtab__n">
                #
              </th>
              <th scope="col" className="dtab__wide">
                Skill
              </th>
              <th scope="col" className="dtab__mid">
                Premium flex
              </th>
              <th scope="col">People</th>
              <th scope="col">Rows</th>
              <th scope="col" className="dtab__act">
                Order
              </th>
              <th scope="col" className="dtab__act">
                Remove
              </th>
            </tr>
          </thead>
          <tbody>
            {model.skills.map((skill, i) => (
              <SkillRow
                key={skill.id}
                skill={skill}
                isFirst={i === 0}
                isLast={i === model.skills.length - 1}
                onMove={handleMove}
                onRequestRemove={setPendingRemove}
              />
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td />
              <td className="dtab__wide">
                {model.skillCount} {model.skillCount === 1 ? 'skill' : 'skills'}
              </td>
              <td className="dtab__mid">{model.premiumFlexCount} premium flex</td>
              <td className="num">{model.peopleTotal}</td>
              <td className="num">{model.skills.reduce((s, r) => s + r.estimateRows, 0)}</td>
              <td className="dtab__act" />
              <td className="dtab__act" />
            </tr>
          </tfoot>
        </table>
      )}

      <div className="dadd">
        <div className="dadd__f">
          <Field
            label="Add a skill"
            help="New profiles land at the bottom of the order and bill simple flex until you say otherwise."
            placeholder="Skill name"
            block
            value={newName}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setNewName(e.target.value)}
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
          aria-disabled={newName.trim() === ''}
        >
          Add skill
        </Button>
      </div>

      <ConfirmDialog
        open={pendingRemove !== null}
        title="Remove this skill profile"
        message={
          pending
            ? `${pending.name} is named by nothing — no one on the roster and no estimate row — so removing it changes no figure. It leaves the order every grid in the cockpit uses, for everyone.`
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

export default SkillProfilesPanel;
