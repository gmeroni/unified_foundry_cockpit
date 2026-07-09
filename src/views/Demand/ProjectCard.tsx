// ProjectCard — one project's compact editable header (ProjectAttributeBar),
// an Actual/Estimate/Variance/Effort stat strip (Actual split by quarter,
// each quarter tagged contracted vs pipeline), and its T4 role x month
// estimate grid (ProjectEstimateGrid), collapsible via a header chevron, with
// a guarded remove action.

import { useEffect, useMemo, useState } from 'react';
import type { Project } from '../../domain/types';
import { orderedQuarters } from '../../engine/index';
import { formatMD, formatMoney, formatMoneyK } from '../../lib/format';
import { useCost } from '../../state/hooks';
import { useStore } from '../../state/store';
import { Button, ConfirmDialog } from '../../components/ui';
import { ProjectAttributeBar, DESCOPED_CARD_CLASS, isDescopedProject } from './ProjectAttributeBar';
import { ProjectEstimateGrid } from './ProjectEstimateGrid';
import { FundingSplitBreakdown } from './FundingSplitBreakdown';

export interface ProjectCardProps {
  project: Project;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

function signedMoney(n: number): string {
  return n >= 0 ? `+${formatMoney(n)}` : formatMoney(n);
}

/** Editable € input for the client-shared estimate: empty commits `null`. */
function ClientEstimateInput({
  project,
  onCommit,
}: {
  project: Project;
  onCommit: (next: number | null) => void;
}) {
  const toDraft = (v: number | null) => (v == null ? '' : String(v));
  const [draft, setDraft] = useState(() => toDraft(project.clientEstimate));
  useEffect(() => setDraft(toDraft(project.clientEstimate)), [project.id, project.clientEstimate]);

  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed === '') {
      setDraft('');
      if (project.clientEstimate !== null) onCommit(null);
      return;
    }
    const parsed = Number.parseFloat(trimmed);
    if (Number.isNaN(parsed) || parsed < 0) {
      setDraft(toDraft(project.clientEstimate));
      return;
    }
    setDraft(String(parsed));
    if (parsed !== project.clientEstimate) onCommit(parsed);
  };

  return (
    <span className="stat-strip__estimate">
      <span aria-hidden="true">€</span>
      <input
        className="stat-strip__estimate-input num"
        type="text"
        inputMode="decimal"
        value={draft}
        placeholder="—"
        aria-label="Client estimate (€)"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setDraft(toDraft(project.clientEstimate));
            e.currentTarget.blur();
          }
        }}
      />
    </span>
  );
}

export function ProjectCard({ project, collapsed, onToggleCollapsed }: ProjectCardProps) {
  const cost = useCost();
  const updateProject = useStore((s) => s.updateProject);
  const removeProject = useStore((s) => s.removeProject);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const actual = cost.projectCost.get(project.id) ?? 0;
  const actualByQuarter = cost.projectCostByQuarter.get(project.id);
  // The Actual breakdown follows THIS project's own spanned quarters.
  const quarterKeys = useMemo(() => orderedQuarters(project.estimateMonths), [project.estimateMonths]);
  const projectMD = cost.projectMD.get(project.id) ?? 0;
  const hasEstimate = project.clientEstimate != null;
  const variance = hasEstimate ? (project.clientEstimate as number) - actual : 0;

  const descoped = isDescopedProject(project);
  const className = ['card', 'project-card', descoped ? DESCOPED_CARD_CLASS : '']
    .filter(Boolean)
    .join(' ');

  const actualTitle = descoped
    ? 'Descoped — excluded from demand and cost.'
    : 'Contracted quarters bill the tiered baseline/flex blend; pipeline quarters bill standalone flex.';

  const bodyId = `project-card__body-${project.id}`;

  return (
    <section className={className} id={`project-card-${project.id}`}>
      <div className="project-card__header">
        <button
          type="button"
          className="project-card__collapse"
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          aria-label={collapsed ? `Expand ${project.name}` : `Collapse ${project.name}`}
          title={collapsed ? 'Expand' : 'Collapse'}
          onClick={onToggleCollapsed}
        >
          <span className="project-card__chevron" aria-hidden="true" />
        </button>

        <ProjectAttributeBar project={project} />

        <Button variant="ghost" size="sm" onClick={() => setConfirmOpen(true)}>
          Remove
        </Button>
      </div>

      <div className="stat-strip">
        <div className="stat-strip__item stat-strip__item--wide">
          <span className="stat-strip__label">Actual</span>
          <span className="stat-strip__value num" title={actualTitle}>
            {formatMoney(actual)}
          </span>
          <span className="stat-strip__breakdown num">
            {quarterKeys.map((quarterKey, i) => {
              const wo = project.woByQuarter[quarterKey];
              const contracted = typeof wo === 'string' && wo.length > 0;
              return (
                <span key={quarterKey} className="stat-strip__breakdown-item">
                  {i > 0 && <span aria-hidden="true"> · </span>}
                  <span className="stat-strip__breakdown-quarter">{quarterKey}</span>{' '}
                  {formatMoneyK(actualByQuarter?.get(quarterKey) ?? 0)}{' '}
                  <span
                    className={
                      'stat-strip__wo-tag' +
                      (contracted
                        ? ' stat-strip__wo-tag--contracted'
                        : ' stat-strip__wo-tag--pipeline')
                    }
                  >
                    ({contracted ? wo : 'pipeline'})
                  </span>
                </span>
              );
            })}
          </span>
        </div>

        <div className="stat-strip__item">
          <span className="stat-strip__label">Estimate</span>
          <span className="stat-strip__value">
            <ClientEstimateInput
              project={project}
              onCommit={(clientEstimate) => updateProject(project.id, { clientEstimate })}
            />
          </span>
        </div>

        <div className="stat-strip__item">
          <span className="stat-strip__label">Variance</span>
          <span
            className={
              'stat-strip__value num' +
              (hasEstimate ? ` stat-strip__value--${variance >= 0 ? 'surplus' : 'deficit'}` : ' stat-strip__value--muted')
            }
          >
            {hasEstimate ? signedMoney(variance) : '—'}
          </span>
        </div>

        <div className="stat-strip__item">
          <span className="stat-strip__label">Effort</span>
          <span className="stat-strip__value num">{formatMD(projectMD)}</span>
        </div>
      </div>

      {project.fundingSplit && <FundingSplitBreakdown project={project} />}

      <div
        id={bodyId}
        className={'project-card__grid-wrap' + (collapsed ? ' project-card__grid-wrap--collapsed' : '')}
      >
        <div className="project-card__grid-inner" inert={collapsed || undefined}>
          <ProjectEstimateGrid project={project} />
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Remove project"
        message={`Remove "${project.name}" and all its estimate rows? This cannot be undone.`}
        confirmLabel="Remove"
        danger
        onConfirm={() => {
          removeProject(project.id);
          setConfirmOpen(false);
        }}
        onCancel={() => setConfirmOpen(false)}
      />
    </section>
  );
}

export default ProjectCard;
