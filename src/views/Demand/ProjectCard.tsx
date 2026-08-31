// ProjectCard — one project's compact editable header (ProjectAttributeBar),
// an Estimate/Actual/Variance/Effort stat strip (Estimate split by quarter,
// each quarter tagged contracted vs pipeline), and its T4 role x month
// estimate grid (ProjectEstimateGrid), collapsible via a header chevron, with
// a guarded remove action.

import { useMemo, useState } from 'react';
import type { FundingSource, Project } from '../../domain/types';
import { orderedQuarters } from '../../engine/index';
import { formatDate, formatMD, formatMoney, formatMoneyK } from '../../lib/format';
import { useCost, useData } from '../../state/hooks';
import { useStore } from '../../state/store';
import { Button, CalendarIcon, ConfirmDialog, CopyIcon, MoneyInput, NoteIcon, TrashIcon } from '../../components/ui';
import { ProjectAttributeBar, DESCOPED_CARD_CLASS, isDescopedProject } from './ProjectAttributeBar';
import { ProjectEstimateGrid } from './ProjectEstimateGrid';
import { FundingSplitBreakdown } from './FundingSplitBreakdown';
import { DuplicateProjectDialog } from './DuplicateProjectDialog';
import { ProjectDescriptionDialog } from './ProjectDescriptionDialog';
import { proratedEstimateByQuarter } from './estimateSplit';

export interface ProjectCardProps {
  project: Project;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /** Whether this project is picked for the on-the-fly team merge. */
  mergeSelected?: boolean;
  /** Toggle this project in/out of the merge selection (collapsed cards only). */
  onToggleMerge?: () => void;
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

export function ProjectCard({
  project,
  collapsed,
  onToggleCollapsed,
  mergeSelected = false,
  onToggleMerge,
}: ProjectCardProps) {
  const cost = useCost();
  const data = useData();
  const updateProject = useStore((s) => s.updateProject);
  const removeProject = useStore((s) => s.removeProject);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const [descriptionOpen, setDescriptionOpen] = useState(false);

  // WO code -> "code — label" for the collapsed status-chip tooltip.
  const woTitle = useMemo(() => {
    const byCode = new Map(data.sows.map((s) => [s.code, s.label]));
    return (code: string) => {
      const label = byCode.get(code);
      return label ? `${code} — ${label}` : code;
    };
  }, [data.sows]);

  const actual = cost.projectCost.get(project.id) ?? 0;
  // Collapsed card's funding chips: the project's Actual apportioned by the
  // secondary %. (The expanded FundingSplitBreakdown below splits the
  // Estimate instead — see estimateSplit.ts.)
  const splitSecShare = project.fundingSplit ? project.fundingSplit.secondaryPct / 100 : 0;
  const splitPrimaryAmount = actual * (1 - splitSecShare);
  const splitSecondaryAmount = actual * splitSecShare;
  const actualByQuarter = cost.projectCostByQuarter.get(project.id);
  // The Estimate/Actual breakdowns follow THIS project's own spanned quarters.
  const quarterKeys = useMemo(() => orderedQuarters(project.estimateMonths), [project.estimateMonths]);
  const projectMD = cost.projectMD.get(project.id) ?? 0;
  const hasEstimate = project.clientEstimate != null;
  const variance = hasEstimate ? (project.clientEstimate as number) - actual : 0;

  const estimateByQuarter = useMemo(
    () => proratedEstimateByQuarter(project.clientEstimate, quarterKeys, actualByQuarter, actual),
    [project.clientEstimate, quarterKeys, actualByQuarter, actual],
  );

  const hasDescription = project.description.trim().length > 0;
  const descoped = isDescopedProject(project);
  const className = [
    'card',
    'project-card',
    collapsed ? 'project-card--collapsed' : '',
    collapsed && mergeSelected ? 'project-card--merge-selected' : '',
    descoped ? DESCOPED_CARD_CLASS : '',
  ]
    .filter(Boolean)
    .join(' ');

  const showMergeToggle = collapsed && onToggleMerge != null;

  const actualTitle = descoped
    ? 'Descoped — excluded from demand and cost.'
    : 'Contracted quarters bill the tiered baseline/flex blend; pipeline quarters bill standalone flex.';

  const estimateTitle = descoped
    ? 'Descoped — excluded from demand and cost.'
    : 'Client Estimate (€), shared with client. Per-quarter split below is prorated by each quarter’s share of computed Actual cost, since the Estimate itself is one manual total.';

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
            <span className="pc-sum__value num" title={estimateTitle}>
              {hasEstimate ? formatMoney(project.clientEstimate as number) : '—'}
            </span>
            <span className="pc-sum__funding">
              <span className={`chip chip--${FUND_MOD[project.fundingSource]}`}>
                <span className="chip__dot" aria-hidden="true" />
                {project.fundingSource}
                {project.fundingSplit && (
                  <span className="chip__amt num">{formatMoneyK(splitPrimaryAmount)}</span>
                )}
              </span>
              {project.fundingSplit && (
                <span className={`chip chip--${FUND_MOD[project.fundingSplit.secondarySource]}`}>
                  <span className="chip__dot" aria-hidden="true" />
                  {project.fundingSplit.secondarySource}
                  <span className="chip__amt num">{formatMoneyK(splitSecondaryAmount)}</span>
                </span>
              )}
            </span>
            <span className="pc-sum__status">
              {quarterKeys.map((quarterKey) => {
                const wo = project.woByQuarter[quarterKey];
                const contracted = typeof wo === 'string' && wo.length > 0;
                const qEstimate = estimateByQuarter.get(quarterKey);
                const woLabel = contracted ? woTitle(wo) : 'Pipeline — not yet on a Work Order';
                return (
                  <span
                    key={quarterKey}
                    className={`chip chip--${contracted ? 'contracted' : 'pipeline'}`}
                    title={qEstimate != null ? `${woLabel} · Estimate ${formatMoney(qEstimate)} (prorated)` : woLabel}
                  >
                    {quarterKey} · {contracted ? wo : 'Pipeline'}
                    {qEstimate != null && (
                      <span className="chip__amt num">{formatMoneyK(qEstimate)}</span>
                    )}
                  </span>
                );
              })}
              {descoped && <span className="chip chip--descoped">Descoped</span>}
            </span>
            {showMergeToggle && (
              <button
                type="button"
                className="pc-merge"
                aria-pressed={mergeSelected}
                aria-label={
                  mergeSelected
                    ? `Remove ${project.name} from combined team`
                    : `Add ${project.name} to combined team`
                }
                title={mergeSelected ? 'In combined team — click to remove' : 'Add to combined team'}
                onClick={onToggleMerge}
              >
                <span className="pc-merge__glyph" aria-hidden="true">
                  {mergeSelected ? '✓' : '+'}
                </span>
              </button>
            )}
          </>
        ) : (
          <ProjectAttributeBar
            project={project}
            actions={
              <>
                <span
                  className="pc-icon-info"
                  title={`Created ${formatDate(project.createdAt)}`}
                  aria-label={`Created ${formatDate(project.createdAt)}`}
                >
                  <CalendarIcon size={15} />
                </span>
                <Button
                  variant="icon"
                  size="sm"
                  className={hasDescription ? 'pc-icon-note pc-icon-note--set' : 'pc-icon-note'}
                  title={hasDescription ? project.description : 'Add a description'}
                  aria-label={hasDescription ? 'Edit project description' : 'Add project description'}
                  onClick={() => setDescriptionOpen(true)}
                >
                  <NoteIcon filled={hasDescription} />
                </Button>
                <Button
                  variant="icon"
                  size="sm"
                  title="Duplicate project"
                  aria-label="Duplicate project"
                  onClick={() => setDuplicateOpen(true)}
                >
                  <CopyIcon />
                </Button>
                <Button
                  variant="icon"
                  size="sm"
                  className="pc-icon-danger"
                  title="Remove project"
                  aria-label="Remove project"
                  onClick={() => setConfirmOpen(true)}
                >
                  <TrashIcon />
                </Button>
              </>
            }
          />
        )}
      </div>

      {!collapsed && (
        <>
          <div className="stat-strip">
            <div className="stat-strip__item stat-strip__item--wide">
              <span className="stat-strip__label">Estimate</span>
              <span className="stat-strip__value">
                <MoneyInput
                  value={project.clientEstimate}
                  onCommit={(clientEstimate) => updateProject(project.id, { clientEstimate })}
                  clearable
                  placeholder="—"
                  ariaLabel="Client estimate (€)"
                  className="stat-strip__estimate-input num"
                />
              </span>
              <span className="stat-strip__breakdown num">
                {quarterKeys.map((quarterKey, i) => {
                  const wo = project.woByQuarter[quarterKey];
                  const contracted = typeof wo === 'string' && wo.length > 0;
                  return (
                    <span key={quarterKey} className="stat-strip__breakdown-item">
                      {i > 0 && <span aria-hidden="true"> · </span>}
                      <span className="stat-strip__breakdown-quarter">{quarterKey}</span>{' '}
                      {hasEstimate ? formatMoneyK(estimateByQuarter.get(quarterKey) ?? 0) : '—'}{' '}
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
              <span className="stat-strip__label">Actual</span>
              <span className="stat-strip__value num" title={actualTitle}>
                {formatMoney(actual)}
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

            {project.fundingSplit && (
              <div className="stat-strip__item stat-strip__item--split">
                <FundingSplitBreakdown project={project} />
              </div>
            )}
          </div>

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

      <DuplicateProjectDialog
        project={project}
        open={duplicateOpen}
        onClose={() => setDuplicateOpen(false)}
      />

      <ProjectDescriptionDialog
        project={project}
        open={descriptionOpen}
        onClose={() => setDescriptionOpen(false)}
      />
    </section>
  );
}

export default ProjectCard;
