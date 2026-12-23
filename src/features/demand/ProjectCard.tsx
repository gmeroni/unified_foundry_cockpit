// ProjectCard — one project's compact editable header (ProjectAttributeBar),
// a stat strip, and its T4 role x month estimate grid (ProjectEstimateGrid),
// collapsible via a header chevron.
//
// THE STAT STRIP IS ONE ROW, AND EVERY € CARRIES ITS MAN-DAYS IN BRACKETS:
// Estimate €90,000 (113.7 MD) · Actual €125,374 (158.4 MD) · Variance -€35,374
// (-44.7 MD) · ADR €791. The Estimate is the hero, split by quarter (each with
// its own MD) and tagged with each quarter's Work Order code (or `pipeline`).
// The ADR — average daily rate, Actual € ÷ planned MD — replaced the Effort tile,
// whose figure now sits beside Actual, and it is the rate the Estimate is read
// back into days at (`projectEffortSplit`). A two-row € / MD ledger was built
// first and rejected: it doubled the strip's height for one extra unit.
//
// THE COLLAPSED ROW CARRIES NO PER-QUARTER MONEY. It says which Work Order the
// project is on (the WO column, right after the name: the distinct codes in
// quarter order, or Pipeline), the quarters it spans as plain labels in
// contracted / pipeline styling, the funding source(s) as codes, and the total
// estimate. What each quarter is worth, against which WO, is the expanded stat
// strip's Estimate breakdown — one place for the money, and a collapsed row
// that stays a row you scan rather than a second table.
//
// OPENING AND CLOSING IS ONE MOVEMENT. The body (stat strip + estimate grid) is a
// <Collapse> whose wrapper carries `bodyId`, so the toggle's aria-controls
// resolves in both states. The two header variants cannot tween (one is the
// --pc-cols grid, the other the attribute bar), so the new one fades in over
// --dur-2 (`.pc-swap`, ProjectCard.css) while the body moves; the chevron cell
// holds still. A bulk Expand/Collapse snaps instead (ProjectList's `.pc-bulk`).

// ACCESSIBILITY OF THE CARD. The project name is an h4 (visible when collapsed,
// visually hidden beside the name input when expanded). The disclosure button
// keeps ONE label ("Details for {name}") and says its state with aria-expanded;
// the merge toggle keeps one label and says its state with aria-pressed. Neither
// swaps its label as well. Per-card controls carry the project name. The MD and
// ADR definitions are visually hidden text referenced by aria-describedby, not
// `title` alone.
//
// TWO ACTIONS ARE VISIBLE AND THE REST ARE IN A MENU, which is a hierarchy the
// header row did not have: six equally loud icon buttons meant none of them read
// as the one you wanted. The description now sits beside the NAME, because that
// is what it describes, and Duplicate stays out because it is the one thing
// people reach for repeatedly. Shift, Archive and Remove — plus the created
// date, as text — moved behind the kebab.
//
// Remove is still guarded by the same ConfirmDialog; only the thing you click to
// reach it changed.
//
// THE MOVE CONTROLS LEAD THE ROW, IN ONE CELL WITH THE CHEVRON. A grip to drag
// and an up/down pair for the keyboard, present only when the list passes
// `reorder` (the archived shelf does not: it is out of the plan, and its order
// is not worth a control). They share the chevron's grid cell rather than
// taking a track of their own because `--pc-cols` is one declaration for every
// collapsed card on the page, shelf included, and an eighth track (the row has
// seven since the WO column) that the shelf leaves empty would shift its every
// column by one. The grip is aria-hidden: it is a pointer affordance, and the
// two buttons beside it are the same action for everyone else. ProjectList.tsx
// owns the drag state.

import { Fragment, useMemo, useState, type DragEvent } from 'react';
import type { Project } from '@/domain/types';
import {
  formatDate,
  formatMD,
  formatMoney,
  formatMoneyK,
  formatSignedMD,
  formatSignedMoney,
} from '@/lib/format';
import { useCost, useData } from '@/state/hooks';
import { useStore } from '@/state/store';
import {
  ArchiveIcon,
  Button,
  ChevronIcon,
  Collapse,
  ConfirmDialog,
  CopyIcon,
  GripIcon,
  Menu,
  MoneyInput,
  NoteIcon,
  ShiftIcon,
  TrashIcon,
  type MenuItem,
} from '@/components/ui';
import { ProjectAttributeBar } from './ProjectAttributeBar';
import { OffListMark } from './OffListMark';
import { useOffListNote } from './offListNote';
import { ProjectEstimateGrid } from './ProjectEstimateGrid';
import { FundingSplitBreakdown } from './FundingSplitBreakdown';
import { DuplicateProjectDialog } from './DuplicateProjectDialog';
import { ShiftProjectDialog } from './ShiftProjectDialog';
import { ProjectDescriptionDialog } from './ProjectDescriptionDialog';
import type { DropEdge } from './manualOrder';
import { FUND_MOD } from '@/domain/funding';
import {
  isContractedIn,
  projectEffortSplit,
  projectEstimateSplit,
  woFor,
  woLabeller,
} from '@/derive/project';
import { projectWoSummary } from '@/features/demand/projectWo';

export interface ProjectCardProps {
  project: Project;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /** Whether this project is picked for the on-the-fly team merge. */
  mergeSelected?: boolean;
  /** Toggle this project in/out of the merge selection (collapsed cards only). */
  onToggleMerge?: () => void;
  /** The move controls and drop target. Omit for a list that cannot be reordered. */
  reorder?: CardReorder;
  /** Added to the list since the last render: plays `.ui-enter` once. */
  entering?: boolean;
}

/** Everything a card needs to be moved within its list; ProjectList builds it. */
export interface CardReorder {
  /** False on the first / last card of the list it is shown in. */
  canUp: boolean;
  canDown: boolean;
  onStep: (delta: -1 | 1) => void;
  onDragStart: (e: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  onDragOver: (e: DragEvent<HTMLElement>) => void;
  onDrop: (e: DragEvent<HTMLElement>) => void;
  /** This card is the one being dragged. */
  dragging: boolean;
  /** Where a drop on this card would land, while something is over it. */
  dropEdge: DropEdge | null;
}

const HINT_LEN = 180;

/** First ~180 characters of a description, on one line, for a native tooltip. */
function previewOf(description: string): string {
  const flat = description.trim().replace(/\s+/g, ' ');
  return flat.length <= HINT_LEN ? flat : `${flat.slice(0, HINT_LEN).trimEnd()}…`;
}

export function ProjectCard({
  project,
  collapsed,
  onToggleCollapsed,
  mergeSelected = false,
  onToggleMerge,
  reorder,
  entering = false,
}: ProjectCardProps) {
  const cost = useCost();
  const data = useData();
  const updateProject = useStore((s) => s.updateProject);
  const removeProject = useStore((s) => s.removeProject);
  const setProjectArchived = useStore((s) => s.setProjectArchived);
  const offListNote = useOffListNote(project.id);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const [descriptionOpen, setDescriptionOpen] = useState(false);
  const [shiftOpen, setShiftOpen] = useState(false);

  // WO code -> "code — label" for the collapsed status-chip tooltip.
  const woTitle = useMemo(() => woLabeller(data.sows), [data.sows]);

  const actual = cost.projectCost.get(project.id) ?? 0;
  // The Estimate/Actual breakdowns follow THIS project's own spanned quarters.
  const { quarters: quarterKeys, estimateByQuarter } = useMemo(
    () => projectEstimateSplit(project, cost),
    [project, cost],
  );
  // The collapsed row's WO column: which Work Order(s) the project is on, and
  // the one string that says so to a screen reader and a hover.
  const wo = useMemo(() => projectWoSummary(project, quarterKeys), [project, quarterKeys]);
  const woChipLabel =
    wo.codes.length === 0
      ? 'Pipeline — not yet on a Work Order'
      : `Work Order ${wo.codes.map(woTitle).join(', then ')}` +
        (wo.pipelineQuarters.length > 0
          ? `. Not yet on a Work Order: ${wo.pipelineQuarters.join(', ')}`
          : '');
  const hasEstimate = project.clientEstimate != null;
  const variance = hasEstimate ? (project.clientEstimate as number) - actual : 0;
  // The same Estimate, in man-days, beside the planned man-days.
  const baselineRate = data.rateConfig.baselineRate;
  const effort = useMemo(
    () => projectEffortSplit(project, cost, baselineRate),
    [project, cost, baselineRate],
  );
  // The sign colour comes off the figure as shown, so a float residue of -1e-13
  // on an exact match cannot paint "+0 MD" red.
  const varianceMDRounded = effort.varianceMD == null ? null : Number(effort.varianceMD.toFixed(1));

  const hasDescription = project.description.trim().length > 0;
  // A description can now run to a few paragraphs, and a native tooltip renders
  // that as an unreadable slab. Show the opening of it and let the popup carry
  // the rest -- that is what the button opens.
  const descriptionHint = hasDescription ? previewOf(project.description) : 'Add a description';
  const descoped = project.descoped;
  const archived = project.archived;
  // Derived during render (a prop change adjusted as state), so the swap's very
  // first frame already carries the class.
  const [prevCollapsed, setPrevCollapsed] = useState(collapsed);
  const [swapped, setSwapped] = useState(false);
  if (collapsed !== prevCollapsed) {
    setPrevCollapsed(collapsed);
    setSwapped(true);
  }
  const className = [
    'card',
    'project-card',
    collapsed ? 'project-card--collapsed' : '',
    collapsed && mergeSelected ? 'project-card--merge-selected' : '',
    descoped ? 'project-card--descoped' : '',
    archived ? 'project-card--archived' : '',
    reorder?.dragging ? 'project-card--dragging' : '',
    reorder?.dropEdge ? `project-card--drop-${reorder.dropEdge}` : '',
    entering ? 'ui-enter' : '',
    // From the first toggle on, never on page load: the header's variants fade
    // in when they swap (ProjectCard.css, `.pc-swap`).
    swapped ? 'pc-swap' : '',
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

  const estimateMDTitle =
    effort.rateBasis === 'baseline'
      ? 'The client Estimate in man-days, at the baseline rate: the grid has no priced effort yet.'
      : 'The client Estimate in man-days, at the ADR — each quarter at its own average €/day.';

  const adrTitle = descoped
    ? 'Descoped — bills nothing, so it has no daily rate.'
    : archived
      ? 'Archived — out of every figure, so it has no daily rate.'
      : effort.rateBasis === 'baseline'
        ? 'Average daily rate. No priced effort yet, so this is the baseline rate; the Estimate’s man-days are converted at it.'
        : 'Average daily rate: Actual € ÷ planned man-days. The Estimate’s man-days are converted at it, quarter by quarter.';

  const bodyId = `project-card__body-${project.id}`;

  // The kebab's contents. The long sentences below used to be hover-only `title`
  // attributes on icon buttons, which meant only a mouse user who hovered and
  // waited could ever read them; as menu hints they are simply text. That is the
  // substantive win here, not the tidier row.
  const menuItems = useMemo<MenuItem[]>(
    () => [
      {
        id: 'shift',
        label: 'Shift months',
        icon: <ShiftIcon />,
        hint: 'Move to a different start month, keeping the monthly effort',
        opensDialog: true,
        onSelect: () => setShiftOpen(true),
      },
      {
        kind: 'toggle',
        id: 'archive',
        label: archived ? 'Unarchive' : 'Archive',
        icon: <ArchiveIcon />,
        hint: archived
          ? 'Put it back into demand, cost and pipeline'
          : 'Keep the project, take it out of every figure',
        checked: archived,
        onSelect: () => setProjectArchived(project.id, !archived),
      },
      // Destructive last, behind a rule: the platform convention, and also the
      // mechanical safeguard — the row that destroys is the one furthest from
      // where the pointer enters.
      { kind: 'separator', id: 'sep-danger' },
      {
        id: 'remove',
        label: 'Remove project',
        icon: <TrashIcon />,
        tone: 'danger',
        opensDialog: true,
        onSelect: () => setConfirmOpen(true),
      },
    ],
    [archived, project.id, setProjectArchived],
  );

  return (
    <section
      className={className}
      id={`project-card-${project.id}`}
      onDragOver={reorder?.onDragOver}
      onDrop={reorder?.onDrop}
    >
      {/* The card's heading. Collapsed, the visible name IS the heading (below);
          expanded, the name is an input in the attribute bar, so a hidden
          heading carries it for the outline. h4: the page's h2 sections hold
          h3 groups, which hold these. */}
      {!collapsed && <h4 className="dm-sr">{project.name}</h4>}
      <div className="project-card__header">
        <span className="project-card__lead">
          {reorder && (
            <span className="pc-move">
              <span
                className="pc-move__grip"
                draggable
                onDragStart={reorder.onDragStart}
                onDragEnd={reorder.onDragEnd}
                title="Drag to reorder"
                aria-hidden="true"
              >
                <GripIcon />
              </span>
              <span className="pc-move__steps">
                <button
                  type="button"
                  className="pc-move__btn"
                  data-dir="up"
                  aria-label={`Move ${project.name} up`}
                  title="Move up"
                  disabled={!reorder.canUp}
                  onClick={() => reorder.onStep(-1)}
                >
                  <ChevronIcon dir="up" size={12} />
                </button>
                <button
                  type="button"
                  className="pc-move__btn"
                  data-dir="down"
                  aria-label={`Move ${project.name} down`}
                  title="Move down"
                  disabled={!reorder.canDown}
                  onClick={() => reorder.onStep(1)}
                >
                  <ChevronIcon dir="down" size={12} />
                </button>
              </span>
            </span>
          )}
          <button
            type="button"
            className="project-card__collapse"
            aria-expanded={!collapsed}
            aria-controls={bodyId}
            aria-label={`Details for ${project.name}`}
            title="Show or hide details"
            onClick={onToggleCollapsed}
          >
            <span className="project-card__chevron" aria-hidden="true" />
          </button>
        </span>

        {collapsed ? (
          <>
            {/* The name ellipses inside its own span so the off-list mark
                beside it is never the part that gets cut. */}
            <h4 className="pc-sum__name" title={project.name}>
              <span className="pc-sum__text">{project.name}</span>
              {offListNote && <OffListMark note={offListNote} />}
            </h4>
            <span className="pc-sum__wo">
              <span
                className={`chip pc-wo chip--${wo.codes.length > 0 ? 'contracted' : 'pipeline'}`}
                role="img"
                aria-label={woChipLabel}
                title={woChipLabel}
              >
                <span className="pc-wo__text">
                  {wo.codes.length > 0
                    ? wo.codes.map((code, i) => (
                        <Fragment key={code}>
                          {i > 0 && (
                            <span className="pc-wo__then" aria-hidden="true">
                              {' › '}
                            </span>
                          )}
                          {code}
                        </Fragment>
                      ))
                    : 'Pipeline'}
                </span>
              </span>
            </span>
            <span className="pc-sum__value num" title={estimateTitle}>
              {hasEstimate ? formatMoney(project.clientEstimate as number) : '—'}
            </span>
            <span className="pc-sum__funding">
              <span className={`chip chip--${FUND_MOD[project.fundingSource]}`}>
                <span className="chip__dot" aria-hidden="true" />
                {project.fundingSource}
              </span>
              {project.fundingSplit && (
                <span className={`chip chip--${FUND_MOD[project.fundingSplit.secondarySource]}`}>
                  <span className="chip__dot" aria-hidden="true" />
                  {project.fundingSplit.secondarySource}
                </span>
              )}
            </span>
            <span className="pc-sum__status">
              {quarterKeys.map((quarterKey) => {
                const contracted = isContractedIn(project, quarterKey);
                const quarterLabel = contracted
                  ? `${quarterKey} — ${woTitle(woFor(project, quarterKey) as string)}`
                  : `${quarterKey} — pipeline, not yet on a Work Order`;
                return (
                  <span
                    key={quarterKey}
                    className={`chip pc-quarter chip--${contracted ? 'contracted' : 'pipeline'}`}
                    role="img"
                    aria-label={quarterLabel}
                    title={quarterLabel}
                  >
                    {quarterKey}
                  </span>
                );
              })}
              {descoped && <span className="chip chip--descoped">Descoped</span>}
              {archived && <span className="chip chip--archived">Archived</span>}
            </span>
            {archived && (
              <Button
                variant="secondary"
                size="sm"
                className="pc-sum__unarchive"
                aria-label={`Unarchive ${project.name}`}
                title={`Put ${project.name} back into the plan`}
                onClick={() => setProjectArchived(project.id, false)}
              >
                Unarchive
              </Button>
            )}
            {showMergeToggle && (
              <button
                type="button"
                className="pc-merge"
                aria-pressed={mergeSelected}
                aria-label={`Include ${project.name} in combined team`}
                title="Include in combined team"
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
            titleAdornment={
              <Button
                variant="icon"
                size="sm"
                className={hasDescription ? 'pc-icon-note pc-icon-note--set' : 'pc-icon-note'}
                title={descriptionHint}
                aria-label={
                  hasDescription
                    ? `Edit description of ${project.name}`
                    : `Add description to ${project.name}`
                }
                aria-haspopup="dialog"
                onClick={() => setDescriptionOpen(true)}
              >
                <NoteIcon filled={hasDescription} />
              </Button>
            }
            actions={
              <>
                <Button
                  variant="icon"
                  size="sm"
                  title="Duplicate project"
                  aria-label={`Duplicate project ${project.name}`}
                  aria-haspopup="dialog"
                  onClick={() => setDuplicateOpen(true)}
                >
                  <CopyIcon />
                </Button>
                <Menu
                  label={`More actions for ${project.name}`}
                  items={menuItems}
                  // The created date, as a line of TEXT rather than a menu item.
                  // It was a <span> with a hover-only `title` and an aria-label
                  // on a generic role, which is to say it was invisible on touch
                  // and unreliable to a screen reader. A disabled menuitem would
                  // be worse: it is not a command, and a focus stop that does
                  // nothing is noise on every arrow pass.
                  footer={
                    <>
                      Created{' '}
                      <time dateTime={project.createdAt}>{formatDate(project.createdAt)}</time>
                    </>
                  }
                />
              </>
            }
          />
        )}
      </div>

      <Collapse open={!collapsed} id={bodyId}>
        <div className="project-card__body">
          <div className="stat-strip">
            <div className="stat-strip__item stat-strip__item--wide">
              <span className="stat-strip__label">Estimate</span>
              <span className="stat-strip__value">
                <MoneyInput
                  value={project.clientEstimate}
                  onCommit={(clientEstimate) => updateProject(project.id, { clientEstimate })}
                  clearable
                  placeholder="—"
                  ariaLabel={`Client estimate (€), ${project.name}`}
                  className="stat-strip__estimate-input num"
                />
                {effort.estimateMD != null && (
                  <span
                    className="stat-strip__md num"
                    title={estimateMDTitle}
                    aria-describedby={`${bodyId}-est-md`}
                  >
                    ({formatMD(effort.estimateMD)})
                  </span>
                )}
              </span>
              <span className="stat-strip__breakdown num">
                {quarterKeys.map((quarterKey, i) => {
                  const wo = woFor(project, quarterKey);
                  const contracted = wo !== null;
                  return (
                    <span key={quarterKey} className="stat-strip__breakdown-item">
                      {i > 0 && <span aria-hidden="true"> · </span>}
                      <span className="stat-strip__breakdown-quarter">{quarterKey}</span>{' '}
                      {hasEstimate ? formatMoneyK(estimateByQuarter.get(quarterKey) ?? 0) : '—'}{' '}
                      {effort.estimateMD != null && (
                        <>
                          <span className="stat-strip__breakdown-md">
                            ({formatMD(effort.estimateMDByQuarter.get(quarterKey) ?? 0)})
                          </span>{' '}
                        </>
                      )}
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

            {/* Definitions that used to live only in `title`; reached through
                aria-describedby, so keyboard and screen-reader users get them. */}
            {effort.estimateMD != null && (
              <span id={`${bodyId}-est-md`} className="dm-sr">
                {estimateMDTitle}
              </span>
            )}
            <span id={`${bodyId}-act-md`} className="dm-sr">
              Planned man-days: Σ FTE × business days across the estimate grid.
            </span>
            <span id={`${bodyId}-adr`} className="dm-sr">
              {adrTitle}
            </span>
            <div className="stat-strip__item">
              <span className="stat-strip__label">Actual</span>
              <span className="stat-strip__value num" title={actualTitle}>
                {formatMoney(actual)}{' '}
                <span
                  className="stat-strip__md"
                  title="Planned man-days: Σ FTE × business days across the estimate grid."
                  aria-describedby={`${bodyId}-act-md`}
                >
                  ({formatMD(effort.actualMD)})
                </span>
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
                {hasEstimate ? formatSignedMoney(variance) : '—'}
                {varianceMDRounded != null && (
                  <>
                    {' '}
                    <span className="stat-strip__md">({formatSignedMD(varianceMDRounded)})</span>
                  </>
                )}
              </span>
            </div>

            <div className="stat-strip__item">
              <span className="stat-strip__label">
                <abbr title="Average daily rate" aria-label="Average daily rate">
                  ADR
                </abbr>
              </span>
              <span
                className={
                  'stat-strip__value num' + (effort.rate == null ? ' stat-strip__value--muted' : '')
                }
                title={adrTitle}
                aria-describedby={`${bodyId}-adr`}
              >
                {effort.rate == null ? '—' : formatMoney(effort.rate)}
              </span>
              {effort.rateBasis === 'baseline' && (
                <span className="stat-strip__breakdown">baseline · no staffing yet</span>
              )}
            </div>

            {project.fundingSplit && (
              <div className="stat-strip__item stat-strip__item--split">
                <FundingSplitBreakdown project={project} />
              </div>
            )}
          </div>

          <div className="project-card__grid-wrap">
            <div className="project-card__grid-inner">
              <ProjectEstimateGrid project={project} />
            </div>
          </div>
        </div>
      </Collapse>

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

      {/* Mounted only while open, so each opening starts from fresh state
          instead of an effect reseeding it after the first paint. */}
      {duplicateOpen && (
        <DuplicateProjectDialog project={project} open onClose={() => setDuplicateOpen(false)} />
      )}

      {shiftOpen && (
        <ShiftProjectDialog project={project} open onClose={() => setShiftOpen(false)} />
      )}

      {descriptionOpen && (
        <ProjectDescriptionDialog
          project={project}
          open
          onClose={() => setDescriptionOpen(false)}
        />
      )}
    </section>
  );
}

export default ProjectCard;
