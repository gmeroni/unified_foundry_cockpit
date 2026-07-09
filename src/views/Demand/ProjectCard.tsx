// ProjectCard — one project's compact editable header (ProjectAttributeBar),
// an Actual/Estimate/Variance/Effort stat strip (Actual split by quarter,
// each quarter tagged contracted vs pipeline), and its T4 role x month
// estimate grid (ProjectEstimateGrid), collapsible via a header chevron, with
// a guarded remove action.

import { useEffect, useMemo, useState } from 'react';
import type { FundingSource, Project } from '../../domain/types';
import { orderedQuarters } from '../../engine/index';
import { formatDate, formatMD, formatMoney, formatMoneyK } from '../../lib/format';
import { useCost, useData } from '../../state/hooks';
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

/** Funding source -> shared chip-tone modifier. */
const FUND_MOD: Record<FundingSource, 'core' | 'growth' | 'value' | 'da'> = {
  'EOS Core': 'core',
  'EOS Growth': 'growth',
  'EOS Value': 'value',
  'D&A': 'da',
};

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
  const data = useData();
  const updateProject = useStore((s) => s.updateProject);
  const removeProject = useStore((s) => s.removeProject);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // WO code -> "code — label" for the collapsed status-chip tooltip.
  const woTitle = useMemo(() => {
    const byCode = new Map(data.sows.map((s) => [s.code, s.label]));
    return (code: string) => {
      const label = byCode.get(code);
      return label ? `${code} — ${label}` : code;
    };
  }, [data.sows]);

  const actual = cost.projectCost.get(project.id) ?? 0;
  const actualByQuarter = cost.projectCostByQuarter.get(project.id);
  // The Actual breakdown follows THIS project's own spanned quarters.
  const quarterKeys = useMemo(() => orderedQuarters(project.estimateMonths), [project.estimateMonths]);
  const projectMD = cost.projectMD.get(project.id) ?? 0;
  const hasEstimate = project.clientEstimate != null;
  const variance = hasEstimate ? (project.clientEstimate as number) - actual : 0;

  const descoped = isDescopedProject(project);
  const className = [
    'card',
    'project-card',
    collapsed ? 'project-card--collapsed' : '',
    descoped ? DESCOPED_CARD_CLASS : '',
  ]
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

        {collapsed ? (
          <>
            <span className="pc-sum__name" title={project.name}>
              {project.name}
            </span>
            <span className="pc-sum__value num" title={actualTitle}>
              {formatMoney(actual)}
            </span>
            <span className="pc-sum__funding">
              <span className={`chip chip--${FUND_MOD[project.fundingSource]}`}>
                <span className="chip__dot" aria-hidden="true" />
                {project.fundingSource}
              </span>
              {project.fundingSplit && (
                <span className={`chip chip--${FUND_MOD[project.fundingSplit.secondarySource]}`}>
                  <span className="chip__dot" aria-hidden="true" />
                  {project.fundingSplit.secondarySource} {project.fundingSplit.secondaryPct}%
                </span>
              )}
            </span>
            <span className="pc-sum__status">
              {quarterKeys.map((quarterKey) => {
                const wo = project.woByQuarter[quarterKey];
                const contracted = typeof wo === 'string' && wo.length > 0;
                return (
                  <span
                    key={quarterKey}
                    className={`chip chip--${contracted ? 'contracted' : 'pipeline'}`}
                    title={contracted ? woTitle(wo) : 'Pipeline — not yet on a Work Order'}
                  >
                    {quarterKey} · {contracted ? wo : 'Pipeline'}
                  </span>
                );
              })}
              {descoped && <span className="chip chip--descoped">Descoped</span>}
            </span>
          </>
        ) : (
          <>
            <ProjectAttributeBar project={project} />
            {descoped && <span className="chip chip--descoped">Descoped</span>}
            <span className="project-card__created" title={`Created ${formatDate(project.createdAt)}`}>
              Created {formatDate(project.createdAt)}
            </span>
            <Button variant="danger-ghost" size="sm" onClick={() => setConfirmOpen(true)}>
              Remove
            </Button>
          </>
        )}
      </div>

      {!collapsed && (
        <>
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
                        className={`chip stat-strip__wo-chip chip--${contracted ? 'contracted' : 'pipeline'}`}
                      >
                        {contracted ? wo : 'pipeline'}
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
                  (hasEstimate
                    ? ` stat-strip__value--${variance >= 0 ? 'surplus' : 'deficit'}`
                    : ' stat-strip__value--muted')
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

          <div id={bodyId} className="project-card__grid-wrap">
            <div className="project-card__grid-inner">
              <ProjectEstimateGrid project={project} />
            </div>
          </div>
        </>
      )}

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
