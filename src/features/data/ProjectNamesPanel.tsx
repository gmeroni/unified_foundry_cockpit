// 05 · Project names — the masterdata a project's name is measured against.
//
// A REGISTER, BUILT LIKE SKILL PROFILES: the name is a value you can type in,
// the count beside it is how many projects carry it, and removal goes through a
// ConfirmDialog that says how many projects it turns off-list. No reorder: the
// list's order is the order names were added, and no screen reads it as a rank.
//
// RENAMING CASCADES, AND SAYS SO. Renaming "Upload Hub" renames every project
// called "Upload Hub" with it (src/state/slices/projectNames.ts) -- otherwise a
// typo fix would turn all of them off-list in one keystroke -- and a toast
// reports how many moved, because a rename that silently reached three cards on
// another screen is a surprise however correct it is.
//
// REFUSED BEFORE THE PRESS, NOT AFTER. An empty name, or one the list already
// holds ignoring case, is said under the field when you leave it, from the
// model's `standardNameKeys`; the store refuses the same thing again on the press, for
// the race with another window, and that refusal is shown the same way.
//
// "OFF THE LIST" IS NOT AN ERROR LIST. An off-list name is allowed -- the list
// suggests and flags, it never refuses -- so the block is written as a worklist:
// each name, how many projects carry it, the standard name it probably meant,
// and the one action this page can take on it, which is making it standard.
// Renaming the projects instead is the estimates screen's job.
//
// NOTHING IS DERIVED HERE. Every count, sentence and disabled reason comes from
// `buildDataModel` (dataModel.ts), which reads src/derive/projectNames.ts.

import { useId, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { useStore } from '@/state/store';
import { useCommittedDraft } from '@/lib/useCommittedDraft';
import { Button, ConfirmDialog, EmptyState, Field, TrashIcon, useToast } from '@/components/ui';
import { normaliseProjectName, projectNameKey } from '@/derive/projectNames';
import { countWord, plural } from '@/lib/words';
import { Panel } from './Panel';
import type { DataModel, OffListRowModel, ProjectNameRowModel } from './dataModel';

/** Why `draft` cannot be stored, or null. `selfName` is the entry being renamed, if any. */
function nameProblem(
  draft: string,
  keys: ReadonlyMap<string, string>,
  selfName?: string,
): string | null {
  const name = normaliseProjectName(draft);
  if (name === '') return 'A standard name cannot be empty.';
  const taken = keys.get(projectNameKey(name));
  if (taken === undefined) return null;
  if (selfName !== undefined && projectNameKey(selfName) === projectNameKey(name)) return null;
  return taken === name
    ? `“${name}” is already on the list.`
    : `“${taken}” is already on the list. Names on it must differ by more than case.`;
}

interface NameRowProps {
  row: ProjectNameRowModel;
  keys: ReadonlyMap<string, string>;
  onRequestRemove: (id: string) => void;
}

function NameRow({ row, keys, onRequestRemove }: NameRowProps) {
  const renameProjectName = useStore((s) => s.renameProjectName);
  const toast = useToast();
  const errorId = `${useId()}-err`;
  const [error, setError] = useState<string | null>(null);

  const { inputProps } = useCommittedDraft<string>({
    value: row.name,
    toDraft: (v) => v,
    parse: (d) => {
      const problem = nameProblem(d, keys, row.name);
      setError(problem === null ? null : `${problem} Nothing was saved.`);
      return problem === null ? normaliseProjectName(d) : null;
    },
    invalidMessage: (d) => `${nameProblem(d, keys, row.name) ?? 'Not saved.'} Nothing was saved.`,
    onCommit: (next) => {
      const result = renameProjectName(row.id, next);
      if (!result.ok) {
        setError(`${result.message} Nothing was saved.`);
        return;
      }
      const moved = result.renamed;
      toast.show(
        moved === 0
          ? `Renamed to “${next}”. No project was called “${row.name}”, so no project changed.`
          : `Renamed to “${next}”, and ${countWord(moved)} ${plural(moved, 'project')} with it.`,
        'success',
      );
    },
  });

  return (
    <tr>
      <td className="dtab__n num">{String(row.position).padStart(2, '0')}</td>
      <td className="dtab__wide">
        <input
          className="ui-field ui-field--sm ui-field--block dtab__name"
          autoComplete="off"
          {...inputProps}
          aria-label={`Standard project name ${row.name}`}
          aria-invalid={error !== null || undefined}
          aria-describedby={error ? errorId : undefined}
        />
        {error && (
          <p id={errorId} className="dwo__err">
            {error}
          </p>
        )}
      </td>
      <td className="num">
        {row.projects}
        {row.archivedNote && <span className="dpn__arch">{row.archivedNote}</span>}
      </td>
      <td className="dtab__act">
        <Button
          variant="icon"
          className="dtab__x"
          onClick={() => onRequestRemove(row.id)}
          aria-label={`Remove ${row.name} from the standard names`}
        >
          <TrashIcon />
        </Button>
      </td>
    </tr>
  );
}

function OffListRow({ row, onAdd }: { row: OffListRowModel; onAdd: (name: string) => void }) {
  const noteId = `${useId()}-why`;
  return (
    <li className="dpn__off">
      <div className="dpn__offname">
        <span className="dpn__offn">{row.name}</span>
        {row.suggestion && (
          <span className="dpn__sugg">
            standard: <b>{row.suggestion}</b>
          </span>
        )}
        {row.blockedReason && (
          <span className="dnote dnote--off dpn__why" id={noteId}>
            {row.blockedReason}
          </span>
        )}
      </div>
      <span className="dpn__offc num">
        {row.projects} {plural(row.projects, 'project')}
        {row.archivedNote && <span className="dpn__arch">{row.archivedNote}</span>}
      </span>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          if (row.addable) onAdd(row.name);
        }}
        aria-disabled={!row.addable}
        aria-describedby={row.blockedReason ? noteId : undefined}
        aria-label={`Add “${row.name}” as a standard name`}
      >
        Add as standard
      </Button>
    </li>
  );
}

export function ProjectNamesPanel({ model }: { model: DataModel }) {
  const addProjectName = useStore((s) => s.addProjectName);
  const addProjectNames = useStore((s) => s.addProjectNames);
  const removeProjectName = useStore((s) => s.removeProjectName);
  const toast = useToast();
  const [newName, setNewName] = useState('');
  const [showProblem, setShowProblem] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [pendingRemove, setPendingRemove] = useState<string | null>(null);
  const pending = model.projectNames.find((n) => n.id === pendingRemove);
  const offHeadingId = useId();

  const problem = newName.trim() === '' ? null : nameProblem(newName, model.standardNameKeys);
  const fieldError = refusal ?? (showProblem ? problem : null);

  const handleAdd = () => {
    if (newName.trim() === '' || problem !== null) {
      setShowProblem(true);
      return; // aria-disabled, so a press can land here
    }
    const result = addProjectName(newName);
    if (!result.ok) {
      setRefusal(result.message);
      return;
    }
    setNewName('');
    setShowProblem(false);
    setRefusal(null);
  };

  const addOne = (name: string) => {
    const result = addProjectName(name);
    if (!result.ok) toast.show(result.message, 'error');
  };

  const addAll = () => {
    if (model.addableNames.length === 0) return;
    const result = addProjectNames(model.addableNames);
    const n = result.added.length;
    toast.show(
      result.refused === 0
        ? `Added ${countWord(n)} standard ${plural(n, 'name')}.`
        : `Added ${countWord(n)} standard ${plural(n, 'name')}; ${countWord(result.refused)} ${plural(result.refused, 'was', 'were')} already on the list.`,
      n > 0 ? 'success' : 'info',
    );
  };

  const confirmRemove = () => {
    if (pendingRemove) removeProjectName(pendingRemove);
    setPendingRemove(null);
  };

  const count = model.projectNames.length;
  const addable = model.addableNames.length;

  return (
    <Panel
      id="names"
      description={
        <>
          The names a project is supposed to be called by — one per piece of work, with no quarter
          or tranche in it. The estimates screen suggests them as you type a project&rsquo;s name
          and marks a project whose name is not here. Nothing is refused: an off-list name saves
          like any other.
        </>
      }
      footnote={model.projectNamesFootnote}
    >
      {count === 0 ? (
        <EmptyState
          title="No standard names yet"
          hint="Add the names below, or take the ones projects already carry from the list under the field."
        />
      ) : (
        <table className="dtab dtab--pn num">
          <caption className="dsr">Standard project names, in the order they were added</caption>
          <thead>
            <tr>
              <th scope="col" className="dtab__n">
                #
              </th>
              <th scope="col" className="dtab__wide">
                Standard name
              </th>
              <th scope="col">Projects</th>
              <th scope="col" className="dtab__act">
                Remove
              </th>
            </tr>
          </thead>
          <tbody>
            {model.projectNames.map((row) => (
              <NameRow
                key={row.id}
                row={row}
                keys={model.standardNameKeys}
                onRequestRemove={setPendingRemove}
              />
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td />
              <td className="dtab__wide">
                {count} {plural(count, 'name')}
              </td>
              <td className="num">{model.projectNames.reduce((s, r) => s + r.projects, 0)}</td>
              <td className="dtab__act" />
            </tr>
          </tfoot>
        </table>
      )}

      <div className="dadd">
        <div className="dadd__f">
          <Field
            label="Add a name"
            help="Spaces are tidied as you add it; capitals are kept exactly as typed."
            error={fieldError ?? undefined}
            placeholder="Standard project name"
            block
            autoComplete="off"
            value={newName}
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              setNewName(e.target.value);
              setRefusal(null);
              // Said on leaving the box or pressing Add, not per keystroke, as
              // the Work Order registry does: typing "Upload Hub Archive" passes
              // through "Upload Hub" on the way, and a refusal that flashes
              // mid-word is noise. The button is aria-disabled meanwhile.
              setShowProblem(false);
            }}
            onBlur={() => setShowProblem(true)}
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
          aria-disabled={newName.trim() === '' || problem !== null}
        >
          Add name
        </Button>
      </div>

      {model.offList.length > 0 && (
        <section className="dpn__offs" aria-labelledby={offHeadingId}>
          <div className="dpn__offh">
            <div>
              <h4 className="dpn__offt" id={offHeadingId}>
                {model.hasNameList ? 'Off the list' : 'Names in use'}
              </h4>
              <p className="dpn__offl">{model.offListLead}</p>
            </div>
            <Button variant="secondary" size="sm" onClick={addAll} aria-disabled={addable === 0}>
              Add all {addable}
            </Button>
          </div>
          <ul className="dpn__offlist">
            {model.offList.map((row) => (
              <OffListRow key={row.name} row={row} onAdd={addOne} />
            ))}
          </ul>
        </section>
      )}

      <ConfirmDialog
        open={pendingRemove !== null}
        title="Remove this standard name"
        message={pending ? pending.removeMessage : ''}
        confirmLabel="Remove"
        danger
        onConfirm={confirmRemove}
        onCancel={() => setPendingRemove(null)}
      />
    </Panel>
  );
}

export default ProjectNamesPanel;
