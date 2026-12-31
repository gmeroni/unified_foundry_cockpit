'use client';

// Project Planning's settings page, /timelines/settings (it was /timelines/people,
// design §3.4): the people directory owners and co-owners are picked from,
// grouped by area, with where each person is used, plus areas and (for admins)
// the workspace settings and budget groups.
//
// THE H1 NAMES THE PAGE, "Planning settings", and the people count moved under
// the section's own heading. The page is one of two Planning settings pages
// (the other is Delivery Monitor's, /plans/settings), and the `tabs` slot under
// the h1 is how the route puts the row that joins them on top. It is a slot and
// not an import because a view may not reach into another view; the route
// composes them (app/(timelines)/timelines/settings/page.tsx).
//
// EVERY CHANGE IS A WORKSPACE-STORE COMMAND (createPerson, updatePerson,
// deletePerson, createArea, ...). The page builds no ops.
//
// DELETE GOES THROUGH THE REASSIGN DIALOG, which says where the person is used
// (counted from the portfolio feed) and where those references will go. The
// store refuses a reassign target equal to the deleted person; so does the
// dialog, before asking. Deleting an area keeps its people ("No area").
//
// WORK EMAILS ARE A VIEW ONLY AN EDITOR GETS. They feed the Azure DevOps
// export's Assigned To. The "Work emails" switch, and the request behind it,
// exist only with Planning settings edit (usePersonEmails); a reader has no
// switch and their browser never asks. They are not part of the workspace
// store, because the store's people reach every Project Planning viewer.
//
// A VIEW, NOT A TENTH COLUMN. The editor's table already fills a 1280 laptop's
// card (1207px of 1160px minimum); a 240px email column pushed "Delete…" out of
// sight there. The emails view swaps the detail columns for Name, Work email
// and Used in, so both views fit at 1280, and the addresses stay off screen
// until someone asks for them -- which matters when this page is shared in a
// call.
//
// READERS get text, not inputs: the route guard keeps them away, but a page
// reached at level `read` must still render without any edit control.
//
// LAYOUT. The name cell's flex row lives in a div inside the th (a flex th stops being a
// table cell and its bottom hairline ends short); each settings field is wrapped in a block
// so Field's label/input/help siblings stack instead of becoming grid cells.
//
// DEVIATIONS FROM THE DESIGN SKETCH, each smaller than the sketch: Area is a
// column with a Select (not an expanded row editor), and Colour is a Select with
// a swatch (not a swatch popover), because both are one native control that
// already has a keyboard and a name.

import { useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { TlAccess, TlPerson } from '@/domain/timelines';
import {
  Banner,
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  SearchField,
  SegSwitch,
  Select,
  Toggle,
} from '@/components/ui';
import { ITERATION_PATTERN_TOKENS } from '@/features/timelines/engine';
import { useWorkspace, useWorkspaceApi } from '@/features/timelines/state';
import { useJsonResource } from '../activity/useJsonResource';
import { usePersonEmails } from './usePersonEmails';
import { PersonPicker } from '../ui/PersonPicker';
import { Avatar } from '../ui/Avatar';
import { personColor } from '../ui/avatarUtil';
import {
  COLOUR_NAMES,
  deleteBody,
  groupPeople,
  peopleHeading,
  usageCounts,
  usageOf,
  usageText,
} from './peopleModel';
import type { UsageBoard, UsageRow } from './peopleModel';

interface PortfolioLite {
  boards: UsageBoard[];
  rows: UsageRow[];
}

function TextCell({
  value,
  label,
  onCommit,
  readOnly,
  required = false,
  placeholder,
  type = 'text',
}: {
  value: string;
  label: string;
  onCommit(v: string): boolean | void;
  readOnly: boolean;
  required?: boolean;
  placeholder?: string;
  type?: 'text' | 'email';
}) {
  if (readOnly) return <span>{value || <span className="tl-muted">—</span>}</span>;
  return (
    <input
      key={value}
      className="tl-cell-input"
      type={type}
      defaultValue={value}
      aria-label={label}
      autoComplete="off"
      spellCheck={false}
      placeholder={placeholder}
      required={required}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          e.currentTarget.value = value;
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        const next = e.currentTarget.value.trim();
        if (next === value) return;
        if (onCommit(next) === false) e.currentTarget.value = value;
      }}
    />
  );
}

type NameDialog =
  | { kind: 'area-add' }
  | { kind: 'area-rename'; id: string; name: string }
  | { kind: 'person-add' };

export function PeoplePage({ tabs }: { tabs?: ReactNode } = {}) {
  const api = useWorkspaceApi();
  const people = useWorkspace((s) => s.people);
  const areas = useWorkspace((s) => s.areas);
  const budgetGroups = useWorkspace((s) => s.budgetGroups);
  const settings = useWorkspace((s) => s.settings);
  const status = useWorkspace((s) => s.status);
  const access = useJsonResource<TlAccess>('/api/timelines/access');
  const portfolio = useJsonResource<PortfolioLite>('/api/timelines/portfolio');

  // Planning settings edit, not Project Planning edit: editing plans does not
  // include editing the team list every board draws from.
  const canEdit = access.data?.settings === true;
  const admin = access.data?.admin === true;
  const [view, setView] = useState<'details' | 'emails'>('details');
  const emailView = canEdit && view === 'emails';
  const emails = usePersonEmails(emailView);

  const [query, setQuery] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [dialog, setDialog] = useState<NameDialog | null>(null);
  const [dialogName, setDialogName] = useState('');
  const [dialogArea, setDialogArea] = useState('');
  const [deleting, setDeleting] = useState<TlPerson | null>(null);
  const [reassign, setReassign] = useState<string | null>(null);
  const [areaDelete, setAreaDelete] = useState<{ id: string; name: string; n: number } | null>(
    null,
  );

  const usage = useMemo(
    () => usageCounts(portfolio.data?.rows ?? [], portfolio.data?.boards ?? []),
    [portfolio.data],
  );
  const groups = useMemo(() => groupPeople(people.values(), areas, query), [people, areas, query]);
  const areaOptions = useMemo(
    () => [{ value: '', label: 'No area' }, ...areas.map((a) => ({ value: a.id, label: a.name }))],
    [areas],
  );
  const total = people.size;
  const addRef = useRef<HTMLButtonElement>(null);

  const run = (r: { ok: true } | { ok: false; reason: string }): boolean => {
    setMessage(r.ok ? null : r.reason);
    return r.ok;
  };
  const update = (
    id: string,
    fields: Parameters<ReturnType<typeof api.getState>['updatePerson']>[1],
  ) => run(api.getState().updatePerson(id, fields));

  const openDialog = (d: NameDialog) => {
    setDialog(d);
    setDialogName(d.kind === 'area-rename' ? d.name : '');
    setDialogArea('');
  };
  const confirmDialog = () => {
    const name = dialogName.trim();
    if (name === '' || dialog === null) return;
    const s = api.getState();
    if (dialog.kind === 'area-add') s.createArea(name);
    else if (dialog.kind === 'area-rename') run(s.updateArea(dialog.id, { name }));
    else s.createPerson({ name, areaId: dialogArea === '' ? null : dialogArea });
    setDialog(null);
  };

  const startDelete = (p: TlPerson) => {
    setDeleting(p);
    setReassign(null);
  };
  const confirmDelete = () => {
    if (!deleting) return;
    if (reassign === deleting.id) return;
    run(api.getState().deletePerson(deleting.id, reassign));
    setDeleting(null);
  };

  if (status === 'error') {
    return (
      <div className="tl-people">
        <h1 className="tl-people__h1">Planning settings</h1>
        {tabs ? <div className="tl-people__tabs">{tabs}</div> : null}
        <Banner
          type="critical"
          title="People did not load. Owners show as names until they do."
          action={
            <Button variant="secondary" size="sm" onClick={() => void api.getState().load()}>
              Retry
            </Button>
          }
        />
      </div>
    );
  }

  const du = deleting ? usageOf(usage, deleting.id) : null;

  return (
    <div className="tl-people" aria-busy={status === 'loading'}>
      <h1 className="tl-people__h1">Planning settings</h1>
      {tabs ? <div className="tl-people__tabs">{tabs}</div> : null}

      <section aria-labelledby="tl-people-h">
        <h2 id="tl-people-h" className="tl-people__h2">
          People &amp; areas
        </h2>
        <p className="tl-people__count">
          {status === 'loading' ? 'Reading the people list…' : peopleHeading(total, areas.length)}
        </p>

        <div className="tl-people__bar">
          <div className="tl-people__find">
            <SearchField
              aria-label="Find a person"
              placeholder="Find a person…"
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              size="sm"
            />
            {canEdit ? (
              <SegSwitch
                label="People columns"
                options={[
                  { value: 'details', label: 'Details' },
                  { value: 'emails', label: 'Work emails' },
                ]}
                value={view}
                onChange={(v) => setView(v === 'emails' ? 'emails' : 'details')}
                panelId="tl-people-panel"
              />
            ) : null}
          </div>
          {canEdit ? (
            <div className="tl-people__actions">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => openDialog({ kind: 'area-add' })}
              >
                Add area
              </Button>
              <Button ref={addRef} size="sm" onClick={() => openDialog({ kind: 'person-add' })}>
                Add person
              </Button>
            </div>
          ) : null}
        </div>

        {emailView ? (
          <p className="tl-people__note tl-muted">
            Work emails fill Assigned To in the Azure DevOps export. Only Planning settings editors
            and admins see them.
            {emails.status === 'error' ? ` They did not load: ${emails.failure ?? ''}` : null}
          </p>
        ) : null}

        {message ? (
          <p className="tl-people__msg" role="alert">
            {message}
          </p>
        ) : null}

        {status === 'ready' && total === 0 ? (
          <EmptyState
            title="No people yet"
            hint="Owners and co-owners are picked from this list. Add the first person."
            action={
              canEdit ? (
                <Button onClick={() => openDialog({ kind: 'person-add' })}>Add person</Button>
              ) : undefined
            }
          />
        ) : (
          <div
            className="tl-people__scroll"
            id="tl-people-panel"
            role={canEdit ? 'tabpanel' : undefined}
          >
            <table
              aria-label="People"
              className={
                emailView ? 'tl-people__table tl-people__table--emails' : 'tl-people__table'
              }
            >
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  {emailView ? (
                    <>
                      <th scope="col">Work email</th>
                      <th scope="col">Used in</th>
                    </>
                  ) : null}
                  {emailView ? null : (
                    <>
                      <th scope="col">Full name</th>
                      <th scope="col">Role</th>
                      <th scope="col">Area</th>
                      <th scope="col">Kind</th>
                      <th scope="col">Colour</th>
                      <th scope="col">Active</th>
                      <th scope="col">Used in</th>
                      {canEdit ? (
                        <th scope="col">
                          <span className="tl-sr">Actions</span>
                        </th>
                      ) : null}
                    </>
                  )}
                </tr>
              </thead>
              {groups.map((g) => (
                <tbody key={g.area?.id ?? 'none'}>
                  <tr className="tl-people__area">
                    <th scope="rowgroup" colSpan={emailView ? 3 : canEdit ? 9 : 8}>
                      <span className="tl-people__areaname">
                        {g.area ? g.area.name : 'No area'}
                      </span>
                      <span className="tl-muted">
                        {' '}
                        · {g.people.length} {g.people.length === 1 ? 'person' : 'people'}
                      </span>
                      {canEdit && g.area ? (
                        <span className="tl-people__areabtns">
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Rename ${g.area.name}`}
                            onClick={() =>
                              g.area &&
                              openDialog({ kind: 'area-rename', id: g.area.id, name: g.area.name })
                            }
                          >
                            Rename
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Delete the area ${g.area.name}`}
                            onClick={() =>
                              g.area &&
                              setAreaDelete({
                                id: g.area.id,
                                name: g.area.name,
                                n: g.people.length,
                              })
                            }
                          >
                            Delete area…
                          </Button>
                        </span>
                      ) : null}
                    </th>
                  </tr>
                  {g.people.map((p) => (
                    <tr key={p.id} className={p.active ? '' : 'is-inactive'}>
                      <th scope="row" className="tl-people__name">
                        <div className="tl-people__namebox">
                          <Avatar person={p} size={24} />
                          <TextCell
                            value={p.name}
                            label={`Name of ${p.name}`}
                            readOnly={!canEdit}
                            required
                            onCommit={(v) => {
                              if (v === '') {
                                setMessage('Every person needs a name.');
                                return false;
                              }
                              return update(p.id, { name: v });
                            }}
                          />
                          {p.active ? null : <span className="chip chip--quiet">Inactive</span>}
                        </div>
                      </th>
                      {emailView ? (
                        <>
                          <td className="tl-people__email">
                            {emails.status === 'ready' ? (
                              <TextCell
                                type="email"
                                value={emails.emailOf(p.id)}
                                label={`Work email of ${p.name}`}
                                readOnly={false}
                                placeholder="name@company.com"
                                onCommit={(v) => {
                                  const refused = emails.commit(p.id, v, setMessage);
                                  setMessage(refused);
                                  return refused === null;
                                }}
                              />
                            ) : (
                              <span className="tl-muted">
                                {emails.status === 'error' ? 'Unavailable' : '…'}
                              </span>
                            )}
                          </td>
                          <td className="tl-people__used">
                            {portfolio.status === 'ready' ? usageText(usageOf(usage, p.id)) : '…'}
                          </td>
                        </>
                      ) : (
                        <>
                          <td>
                            <TextCell
                              value={p.fullName ?? ''}
                              label={`Full name of ${p.name}`}
                              readOnly={!canEdit}
                              onCommit={(v) => update(p.id, { fullName: v === '' ? null : v })}
                            />
                          </td>
                          <td>
                            <TextCell
                              value={p.role ?? ''}
                              label={`Role of ${p.name}`}
                              readOnly={!canEdit}
                              onCommit={(v) => update(p.id, { role: v === '' ? null : v })}
                            />
                          </td>
                          <td>
                            {canEdit ? (
                              <Select
                                size="sm"
                                ariaLabel={`Area of ${p.name}`}
                                value={p.areaId ?? ''}
                                options={areaOptions}
                                onChange={(v) => update(p.id, { areaId: v === '' ? null : v })}
                              />
                            ) : (
                              <span>{areas.find((a) => a.id === p.areaId)?.name ?? 'No area'}</span>
                            )}
                          </td>
                          <td>
                            {canEdit ? (
                              <Select
                                size="sm"
                                ariaLabel={`Kind of ${p.name}`}
                                value={p.kind}
                                options={[
                                  { value: 'member', label: 'Member' },
                                  { value: 'vendor', label: 'Vendor' },
                                ]}
                                onChange={(v) =>
                                  update(p.id, { kind: v === 'vendor' ? 'vendor' : 'member' })
                                }
                              />
                            ) : (
                              <span>{p.kind === 'vendor' ? 'Vendor' : 'Member'}</span>
                            )}
                          </td>
                          <td>
                            <span
                              className="tl-swatch"
                              style={{ '--tl-swatch': personColor(p.color) } as CSSProperties}
                              aria-hidden="true"
                            />
                            {canEdit ? (
                              <Select
                                size="sm"
                                ariaLabel={`Colour of ${p.name}`}
                                value={p.color ?? 'tl-group-8'}
                                options={COLOUR_NAMES.map((c) => ({
                                  value: c.token,
                                  label: c.label,
                                }))}
                                onChange={(v) => update(p.id, { color: v })}
                              />
                            ) : (
                              <span>
                                {COLOUR_NAMES.find((c) => c.token === p.color)?.label ?? 'Slate'}
                              </span>
                            )}
                          </td>
                          <td>
                            {canEdit ? (
                              <Toggle
                                checked={p.active}
                                onChange={(v) => update(p.id, { active: v })}
                                label={<span className="tl-sr">{`${p.name} is active`}</span>}
                              />
                            ) : (
                              <span>{p.active ? 'Active' : 'Inactive'}</span>
                            )}
                          </td>
                          <td className="tl-people__used">
                            {portfolio.status === 'ready' ? usageText(usageOf(usage, p.id)) : '…'}
                          </td>
                          {canEdit ? (
                            <td>
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label={`Delete ${p.name}`}
                                onClick={() => startDelete(p)}
                              >
                                Delete…
                              </Button>
                            </td>
                          ) : null}
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        )}
      </section>

      {admin ? (
        <section className="tl-people__settings" aria-labelledby="tl-ws-h">
          <h2 id="tl-ws-h" className="tl-people__h2">
            Workspace settings
          </h2>
          <div className="tl-people__form">
            <TextSetting
              label="Time zone"
              value={settings.timezone}
              onCommit={(v) => run(api.getState().updateSettings({ timezone: v }))}
              required
            />
            <TextSetting
              label="Azure DevOps base URL"
              value={settings.adoBaseUrl ?? ''}
              onCommit={(v) =>
                run(api.getState().updateSettings({ adoBaseUrl: v === '' ? null : v }))
              }
            />
            <TextSetting
              label="Azure DevOps iteration path pattern"
              value={settings.adoIterationPattern ?? ''}
              help={ITERATION_PATTERN_HELP}
              onCommit={(v) => {
                if (v !== '' && !ITERATION_PATTERN_TOKENS.every((t) => v.includes(t))) {
                  setMessage(ITERATION_PATTERN_REFUSAL);
                  return false;
                }
                return run(
                  api.getState().updateSettings({ adoIterationPattern: v === '' ? null : v }),
                );
              }}
            />
          </div>

          <h3 className="tl-people__h3">Budget groups</h3>
          <ul className="tl-people__budgets">
            {budgetGroups.map((b) => (
              <li key={b.id} className="tl-people__budget">
                <TextSetting
                  label="Name"
                  hideLabel
                  ariaLabel={`Name of budget group ${b.name}`}
                  value={b.name}
                  required
                  onCommit={(v) => run(api.getState().updateBudgetGroup(b.id, { name: v }))}
                />
                <TextSetting
                  label="Planned MD"
                  ariaLabel={`Planned MD of ${b.name}`}
                  value={b.plannedMdTenths === null ? '' : String(b.plannedMdTenths / 10)}
                  inputMode="decimal"
                  onCommit={(v) => {
                    if (v === '')
                      return run(api.getState().updateBudgetGroup(b.id, { plannedMdTenths: null }));
                    const n = Number(v.replace(',', '.'));
                    if (!Number.isFinite(n) || n < 0) {
                      setMessage('Planned MD is a number of man-days, 0 or more.');
                      return false;
                    }
                    return run(
                      api
                        .getState()
                        .updateBudgetGroup(b.id, { plannedMdTenths: Math.round(n * 10) }),
                    );
                  }}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Delete budget group ${b.name}`}
                  onClick={() => run(api.getState().deleteBudgetGroup(b.id))}
                >
                  Delete
                </Button>
              </li>
            ))}
          </ul>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => api.getState().createBudgetGroup('New budget group', null)}
          >
            Add budget group
          </Button>
        </section>
      ) : null}

      <Modal
        open={dialog !== null}
        onClose={() => setDialog(null)}
        title={
          dialog?.kind === 'area-add'
            ? 'Add area'
            : dialog?.kind === 'area-rename'
              ? 'Rename area'
              : 'Add person'
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button onClick={confirmDialog} disabled={dialogName.trim() === ''}>
              {dialog?.kind === 'area-rename' ? 'Rename' : 'Add'}
            </Button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            confirmDialog();
          }}
        >
          <Field
            label="Name"
            value={dialogName}
            onChange={(e) => setDialogName(e.target.value)}
            // eslint-disable-next-line jsx-a11y/no-autofocus -- a dialog whose one job is this field
            autoFocus
            block
          />
          {dialog?.kind === 'person-add' ? (
            <div className="tl-people__dlgrow">
              <span className="ui-field-label">Area</span>
              <Select
                ariaLabel="Area"
                value={dialogArea}
                options={areaOptions}
                onChange={setDialogArea}
              />
            </div>
          ) : null}
        </form>
      </Modal>

      <Modal
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={deleting ? `Delete ${deleting.name}?` : ''}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              {deleting ? `Keep ${deleting.name}` : 'Keep'}
            </Button>
            <Button
              variant="destructive"
              onClick={confirmDelete}
              disabled={deleting !== null && reassign === deleting.id}
            >
              Reassign and delete
            </Button>
          </>
        }
      >
        {deleting && du ? (
          <div className="tl-people__reassign">
            <p>{deleteBody(deleting.name, du)}</p>
            <PersonPicker value={reassign} onChange={setReassign} label="Reassign to" allowEmpty />
            <p className="tl-muted">
              {reassign === null
                ? 'Nobody: leave those fields empty.'
                : `Where ${people.get(reassign)?.name ?? 'they'} is already the owner, the co-owner field is cleared.`}
            </p>
            {reassign === deleting.id ? <p role="alert">Pick someone else to take over.</p> : null}
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={areaDelete !== null}
        title={areaDelete ? `Delete the area “${areaDelete.name}”?` : ''}
        message={areaDelete ? `Its ${areaDelete.n} people stay, with no area.` : ''}
        confirmLabel="Delete area"
        cancelLabel="Keep area"
        danger
        onConfirm={() => {
          if (areaDelete) run(api.getState().deleteArea(areaDelete.id));
          setAreaDelete(null);
        }}
        onCancel={() => setAreaDelete(null)}
      />
    </div>
  );
}

/** Where the Sprint column's Iteration Path comes from (src/features/timelines/engine/sprint.ts). */
const ITERATION_PATTERN_HELP =
  "Fills the Iteration Path from each row's start date. Use {yyyy} for the fiscal year, {pp} for the period (P05) and {sprint} for the sprint (P05.W1W2), for example Programme\\{yyyy}\\{pp}\\{sprint}. Leave it empty to show sprints without a path.";

const ITERATION_PATTERN_REFUSAL =
  'The iteration path pattern needs {pp} and {sprint}, or every row would get the same path.';

function TextSetting({
  label,
  value,
  onCommit,
  required = false,
  hideLabel = false,
  ariaLabel,
  inputMode,
  help,
}: {
  label: string;
  value: string;
  onCommit(v: string): boolean | void;
  required?: boolean;
  hideLabel?: boolean;
  ariaLabel?: string;
  inputMode?: 'decimal' | 'text';
  help?: string;
}) {
  return (
    <div className="tl-people__setting">
      <Field
        key={value}
        block
        label={hideLabel ? undefined : label}
        aria-label={ariaLabel ?? (hideLabel ? label : undefined)}
        defaultValue={value}
        required={required}
        inputMode={inputMode}
        help={help}
        size="sm"
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        onBlur={(e) => {
          const next = e.currentTarget.value.trim();
          if (next === value) return;
          if (required && next === '') {
            e.currentTarget.value = value;
            return;
          }
          if (onCommit(next) === false) e.currentTarget.value = value;
        }}
      />
    </div>
  );
}
