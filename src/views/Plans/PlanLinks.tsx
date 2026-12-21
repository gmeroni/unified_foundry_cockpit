'use client';

// The Links view: pair quotations with plans. Three regions inside `.layout`,
// the matching report in its rail (the `report` slot; from 1400px it sits
// beside them, below that it stacks under).
//
//   left    the plans, each a drop target and a selectable button
//   middle  the selected plan's quotations, each with its own Unlink
//   right   the quotation tray: search, "Unlinked only" / "All", draggable items
//
// DRAGGING HAS A KEYBOARD PATH. Every tray item carries a "Link to <plan>"
// button for the selected plan, so nothing here needs a pointer. A drop only
// ADDS a link (`onLink`); another plan's link to the same quotation is never
// touched, because links are many-to-many.
//
// A VIEWER GETS THE SAME LISTS WITH NONE OF THE CONTROLS: no `draggable`
// attribute, no handlers, no Link or Unlink buttons. `canEdit` is a hint; the
// store's autosave and PUT /api/state refuse a viewer's write regardless.
//
// THE SELECTION LIVES IN THE SHELL (index.tsx), so the Timeline view shows the
// plan you chose here. SELECTED IS MORE THAN A COLOUR: aria-current, a heavier
// name, a thicker keyline and a check mark.
//
// NO EUROS and no per-quotation man-days: this view is handed the projects, not
// the cost, and the group's quote is the only figure a plan can defend.

/* eslint-disable jsx-a11y/no-redundant-roles --
   list-style: none drops list semantics in Safari; role="list" restores them. */

import { useState, type DragEvent } from 'react';
import { Banner, Button, CloseIcon, GripIcon, SearchField } from '@/components/ui';
import { announce } from '@/components/announce';
import type { PlanLink } from '@/domain/plan';
import type { ID } from '@/domain/types';
import type { QuotedProject } from '@/domain/monitor';
import { formatDate, formatMD } from '@/lib/format';
import type { ReactNode } from 'react';
import { alsoLinkedTo, linkedProjects, planRows, trayItems, type TrayFilter } from './linksModel';

/** This board's own drag payload, so a drop target can tell a quotation from stray text. */
const DRAG_TYPE = 'application/x-cockpit-project';
import type { PlansModel } from './plansModel';

export interface PlanLinksProps {
  model: PlansModel;
  /** Every project in the store, archived included; the tray filters. */
  projects: QuotedProject[];
  planLinks: PlanLink[];
  /** A hint: false hides dragging and the link controls. */
  canEdit: boolean;
  selectedPlanId: string | null;
  onSelectPlan: (planId: string) => void;
  onLink: (projectId: ID, planId: string) => void;
  onUnlink: (projectId: ID, planId: string) => void;
  /** The matching report, rendered in the view's rail. */
  report: ReactNode;
}

const FILTERS: { value: TrayFilter; label: string }[] = [
  { value: 'unlinked', label: 'Unlinked only' },
  { value: 'all', label: 'All' },
];

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Indigo on the selected plan card, which is interactive; ink in the tray's
// "On <plan>" label, which is not (DESIGN.md: indigo means interactive only).
function CheckIcon({ className = 'pl-plan__check' }: { className?: string }) {
  return (
    <svg
      className={className}
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M3.5 8.5l3 3 6-7"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PlanLinks({
  model,
  projects,
  planLinks,
  canEdit,
  selectedPlanId,
  onSelectPlan,
  onLink,
  onUnlink,
  report,
}: PlanLinksProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<TrayFilter>('unlinked');
  const [dragId, setDragId] = useState<ID | null>(null);
  const [overPlan, setOverPlan] = useState<string | null>(null);

  const plans = model.plans;
  const selected = plans.find((p) => p.id === selectedPlanId) ?? null;
  // No useMemo: the React Compiler memoizes these, and a hand-written one is
  // skipped by it as soon as a dependency is derived from another.
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const rows = planRows(plans, projects, planLinks);
  const linked = selected ? linkedProjects(selected.id, projects, planLinks) : [];
  const tray = trayItems({
    projects,
    planLinks,
    plans,
    selectedPlanId: selected?.id ?? null,
    filter,
    query,
  });
  const group = selected
    ? model.groups.find((g) => g.plans.some((p) => p.id === selected.id))
    : undefined;
  const also = selected ? alsoLinkedTo(selected.id, linked, planLinks, plans) : [];
  const staleProjects = model.staleLinks.flatMap((l) => {
    const project = projectById.get(l.projectId);
    return project ? [{ link: l, project }] : [];
  });

  const link = (projectId: ID, planId: string) => {
    if (!canEdit) return;
    const project = projectById.get(projectId);
    const plan = plans.find((p) => p.id === planId);
    if (!project || project.archived || !plan) return;
    if (planLinks.some((l) => l.projectId === projectId && l.planId === planId)) {
      announce(`${project.name} is already linked to ${plan.name}.`);
      return;
    }
    onLink(projectId, planId);
    announce(`Linked ${project.name} to ${plan.name}.`);
  };

  const unlink = (projectId: ID, planId: string, planName: string) => {
    if (!canEdit) return;
    const project = projectById.get(projectId);
    onUnlink(projectId, planId);
    announce(`Unlinked ${project?.name ?? 'quotation'} from ${planName}.`);
  };

  const endDrag = () => {
    setDragId(null);
    setOverPlan(null);
  };

  const dragOverPlan = (planId: string) => (e: DragEvent<HTMLElement>) => {
    // THE EVENT SAYS WHAT IS DRAGGED, not `dragId`. State set in dragstart is
    // only visible after a re-render, and a quick drag can reach its target and
    // drop before one: refusing the dragover then refuses the drop. The types
    // list is readable during dragover (the data is not).
    if (dragId === null && !e.dataTransfer?.types.includes(DRAG_TYPE)) return;
    e.preventDefault(); // what makes the element a drop target
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    if (overPlan !== planId) setOverPlan(planId);
  };

  const dropOnPlan = (planId: string) => (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    const id = e.dataTransfer?.getData(DRAG_TYPE) || dragId;
    endDrag();
    if (id) link(id, planId);
  };

  return (
    <div className="layout page-inset pl-layout">
      <div className="pl">
        {staleProjects.length > 0 ? (
          <Banner
            type="caution"
            title={`${plural(staleProjects.length, 'link points', 'links point')} at a plan that is no longer in the export.`}
            detail={`Linked: ${staleProjects.map((s) => s.project.name).join(', ')}. Unlink and link again to the plan's new name.`}
            action={
              canEdit ? (
                <div className="pl-stale__acts">
                  {staleProjects.map(({ link: l, project }) => (
                    <Button
                      key={`${l.projectId}:${l.planId}`}
                      variant="secondary"
                      size="sm"
                      onClick={() => unlink(l.projectId, l.planId, 'a plan that left the export')}
                    >
                      Unlink {project.name}
                    </Button>
                  ))}
                </div>
              ) : undefined
            }
          />
        ) : null}

        <div className="pl-cols">
          {/* ---- left: plans ---- */}
          <section className="pl-col" aria-labelledby="pl-plans-h">
            <header className="pl-h">
              <h3 className="pl-h__t" id="pl-plans-h">
                Plans
              </h3>
              <span className="pl-h__c num">{rows.length}</span>
            </header>
            {rows.length === 0 ? (
              <p className="pl-empty-line">
                No plan export yet. Import one to link quotations to plans.
              </p>
            ) : (
              <ul className="pl-list" role="list">
                {rows.map((row) => {
                  const isSel = row.id === selected?.id;
                  const isOver = overPlan === row.id;
                  return (
                    <li key={row.id}>
                      <button
                        type="button"
                        className={`pl-plan${isSel ? ' is-selected' : ''}${isOver ? ' is-drop' : ''}${row.quotations === 0 ? ' is-bare' : ''}`}
                        aria-current={isSel ? 'true' : undefined}
                        onClick={() => onSelectPlan(row.id)}
                        onDragOver={canEdit ? dragOverPlan(row.id) : undefined}
                        onDragLeave={canEdit ? () => setOverPlan(null) : undefined}
                        onDrop={canEdit ? dropOnPlan(row.id) : undefined}
                      >
                        <span className="pl-plan__n">
                          {row.name}
                          {isOver ? <span className="pl-plan__drop">Drop to link</span> : null}
                          {row.quotations === 0 && !isOver ? (
                            <span className="chip chip--quiet">Not linked</span>
                          ) : null}
                        </span>
                        <span className="pl-plan__s num">
                          {[
                            row.quotations > 0 ? plural(row.quotations, 'quotation') : null,
                            plural(row.tasks, 'task'),
                            row.end ? `ends ${formatDate(`${row.end}T12:00:00`)}` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                        {isSel ? <CheckIcon /> : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* ---- middle: the selected plan's quotations ---- */}
          <section className="pl-col" aria-labelledby="pl-linked-h">
            <header className="pl-h">
              <h3 className="pl-h__t" id="pl-linked-h">
                {selected ? selected.name : 'Linked quotations'}
              </h3>
              <span className="pl-h__c num">{selected ? `${linked.length} linked` : ''}</span>
            </header>
            {selected === null ? (
              <p className="pl-empty-line">Select a plan to see its quotations.</p>
            ) : (
              <>
                {linked.length === 0 ? (
                  <p className="pl-empty-line">No quotation is linked to {selected.name} yet.</p>
                ) : (
                  <ul
                    className="pl-chips"
                    role="list"
                    aria-label={`Quotations linked to ${selected.name}`}
                  >
                    {linked.map((p) => (
                      <li className="pl-chip" key={p.id}>
                        <span className="pl-chip__n">{p.name}</span>
                        {p.archived ? <span className="chip chip--quiet">Archived</span> : null}
                        {canEdit ? (
                          <button
                            type="button"
                            className="pl-chip__x"
                            aria-label={`Unlink ${p.name} from ${selected.name}`}
                            onClick={() => unlink(p.id, selected.id, selected.name)}
                          >
                            <CloseIcon size={14} />
                          </button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
                {canEdit ? (
                  <div
                    className={`pl-here${overPlan === selected.id ? ' is-drop' : ''}`}
                    onDragOver={dragOverPlan(selected.id)}
                    onDragLeave={() => setOverPlan(null)}
                    onDrop={dropOnPlan(selected.id)}
                  >
                    Drop a quotation here to link it to {selected.name}.
                  </div>
                ) : null}
                {group?.quoted ? (
                  <dl className="pl-props num">
                    <div>
                      <dt>Delivery group</dt>
                      <dd>{group.label}</dd>
                    </div>
                    <div>
                      <dt>Quoted</dt>
                      <dd>
                        {group.totals.quotedMD === null ? '—' : formatMD(group.totals.quotedMD)}
                      </dd>
                    </div>
                    {also.length > 0 ? (
                      <div>
                        <dt>Also linked to</dt>
                        <dd>{also.join(', ')}</dd>
                      </div>
                    ) : null}
                    <div>
                      <dt>DevOps backlog</dt>
                      <dd>
                        {model.devopsImport === null
                          ? 'no DevOps extract yet'
                          : `${formatMD(group.totals.effort.backlogMD)} · ${group.totals.effort.sized} of ${plural(group.totals.effort.stories, 'story', 'stories')} sized`}
                      </dd>
                    </div>
                  </dl>
                ) : null}
              </>
            )}
          </section>

          {/* ---- right: the quotation tray ---- */}
          <section className="pl-col" aria-labelledby="pl-tray-h">
            <header className="pl-h">
              <h3 className="pl-h__t" id="pl-tray-h">
                Quotations
              </h3>
              <span className="pl-h__c num">
                {tray.unlinked} of {tray.total} unlinked
              </span>
            </header>
            <div className="pl-tools">
              <SearchField
                aria-label="Search quotations"
                placeholder="Search quotations"
                size="sm"
                block
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="seg-switch" role="group" aria-label="Show quotations">
                {FILTERS.map((f) => (
                  <button
                    key={f.value}
                    type="button"
                    className={`seg-switch__opt${filter === f.value ? ' is-active' : ''}`}
                    aria-pressed={filter === f.value}
                    onClick={() => setFilter(f.value)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {tray.items.length === 0 ? (
              <p className="pl-empty-line">
                {tray.total === 0
                  ? 'No quotations yet.'
                  : query.trim() !== ''
                    ? `No quotation matches "${query.trim()}".`
                    : 'Every quotation is linked. Choose All to add one to another plan.'}
              </p>
            ) : (
              <div
                className="pl-trayscroll"
                role="region"
                aria-label="Quotations to link, scrolls"
                // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scroll region must be focusable so a keyboard user can scroll it
                tabIndex={0}
              >
                <ul className="pl-list pl-list--tray" role="list">
                  {tray.items.map((item) => {
                    const dragging = dragId === item.project.id;
                    return (
                      <li key={item.project.id}>
                        <div
                          className={`pl-tchip${dragging ? ' is-drag' : ''}${item.linked ? ' is-linked' : ''}`}
                          draggable={canEdit ? true : undefined}
                          onDragStart={
                            canEdit
                              ? (e) => {
                                  setDragId(item.project.id);
                                  // Firefox starts no drag without data; the id is the honest payload.
                                  e.dataTransfer?.setData('text/plain', item.project.id);
                                  e.dataTransfer?.setData(DRAG_TYPE, item.project.id);
                                  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
                                }
                              : undefined
                          }
                          onDragEnd={canEdit ? endDrag : undefined}
                        >
                          {canEdit ? (
                            <span className="pl-tchip__grip">
                              <GripIcon size={14} />
                            </span>
                          ) : null}
                          <span className="pl-tchip__n">{item.project.name}</span>
                          <span className="pl-tchip__row">
                            <span className="pl-tchip__s">
                              {item.linked
                                ? item.planNames.length > 0
                                  ? `Linked to ${item.planNames.join(', ')}`
                                  : 'Linked to a plan that left the export'
                                : 'Not linked'}
                            </span>
                            {canEdit && selected ? (
                              item.onSelected ? (
                                // Already on the selected plan: say so in words. A disabled
                                // "Link to" button read as an action, its state a faint tint.
                                <span className="pl-tchip__here">
                                  <CheckIcon className="pl-tchip__check" /> On {selected.name}
                                </span>
                              ) : (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => link(item.project.id, selected.id)}
                                >
                                  Link to {selected.name}
                                </Button>
                              )
                            ) : null}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            <p className="pl-foot">
              Showing {tray.items.length} of {tray.total}.
              {filter === 'unlinked' && tray.unlinked < tray.total
                ? ' Choose All to add a linked quotation to another plan.'
                : ''}
            </p>
          </section>
        </div>
      </div>

      <aside>{report}</aside>
    </div>
  );
}
