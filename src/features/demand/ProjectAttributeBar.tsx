// ProjectAttributeBar — the expanded card's header: the editable project name
// plus its attributes inline on one row — Funding (source + optional split),
// Work Orders (one Select per spanned quarter — value = CONTRACTED to that WO,
// empty = Pipeline), the Descoped toggle (+ where a descoped estimate is
// credited), and a right-aligned actions slot. Funding-split and the per-quarter
// WO selects stack VERTICALLY (second row below the first). Each control is a
// SINGLE control (no select+chip duplication): funding and WO selects carry
// their own tone via a colored left border.

import { useMemo, type CSSProperties, type ReactNode } from 'react';
import type { FundingSource, Project } from '@/domain/types';
import { FUNDING_SOURCES } from '@/domain/period';

import { Select, Toggle } from '@/components/ui';
import { useData } from '@/state/hooks';
import { useStore } from '@/state/store';
import { useCommittedDraft } from '@/lib/useCommittedDraft';
import { projectQuarters, woFor, woLabel } from '@/derive/project';
import { formatPercentOf100 } from '@/lib/format';
import { fundingColorVar } from '@/domain/funding';
import { OffListMark } from './OffListMark';
import { PROJECT_NAME_LIST_ID, useOffListNote } from './offListNote';

export interface ProjectAttributeBarProps {
  project: Project;
  /** Right-aligned actions for the top row (Duplicate, and the kebab menu). */
  actions?: ReactNode;
  /**
   * Rendered immediately after the name input — the description control.
   *
   * A SECOND SLOT rather than more `actions`, because the description is about
   * the project's identity and nothing else in that row is. Sitting beside the
   * name is what makes "this project carries a note" readable at a glance;
   * sitting in a row of verbs made it one more thing to aim at.
   */
  titleAdornment?: ReactNode;
}

/** Per-quarter WO select tone: contracted (has a WO) vs pipeline (none). */
const CONTRACTED_TOKEN = 'var(--c-fund-core)';
const PIPELINE_TOKEN = 'var(--c-warn)';

type ToneStyle = CSSProperties & { '--chip-tone'?: string };

const toneStyle = (tone: string): ToneStyle => ({ '--chip-tone': tone });

/** First funding source that isn't `exclude` — the default secondary on split. */
function firstOtherSource(exclude: FundingSource): FundingSource {
  return FUNDING_SOURCES.find((s) => s !== exclude) ?? FUNDING_SOURCES[0];
}

/** Clamp a parsed % to [0, 100]; returns null for non-numeric input. */
function parsePct(raw: string): number | null {
  const n = Number.parseFloat(raw.trim());
  if (Number.isNaN(n)) return null;
  return Math.min(100, Math.max(0, n));
}

/**
 * Funding control: the primary source select, an opt-in "Split" toggle, and —
 * when split — a secondary source select plus a manual % that the secondary
 * source takes of the project's cost (primary takes the remainder).
 */
function FundingControl({ project }: { project: Project }) {
  const updateProject = useStore((s) => s.updateProject);
  const setProjectFundingSplit = useStore((s) => s.setProjectFundingSplit);
  const split = project.fundingSplit;

  const pctField = useCommittedDraft<number>({
    value: split?.secondaryPct ?? 50,
    toDraft: String,
    parse: parsePct,
    onCommit: (next) => {
      if (split) setProjectFundingSplit(project.id, { ...split, secondaryPct: next });
    },
  });

  const fundingOptions = FUNDING_SOURCES.map((f) => ({ value: f, label: f }));
  // Secondary can't be the primary source.
  const secondaryOptions = FUNDING_SOURCES.filter((f) => f !== project.fundingSource).map((f) => ({
    value: f,
    label: f,
  }));

  const onPrimaryChange = (value: string) => {
    const next = value as FundingSource;
    updateProject(project.id, { fundingSource: next });
    // If the split's secondary now collides with the new primary, move it.
    if (split && split.secondarySource === next) {
      setProjectFundingSplit(project.id, { ...split, secondarySource: firstOtherSource(next) });
    }
  };

  const onToggleSplit = (on: boolean) => {
    if (on) {
      setProjectFundingSplit(project.id, {
        secondarySource: firstOtherSource(project.fundingSource),
        secondaryPct: 50,
      });
    } else {
      setProjectFundingSplit(project.id, null);
    }
  };

  const primaryPct = split ? 100 - split.secondaryPct : 100;

  return (
    <div
      className="attr-block funding-control"
      role="group"
      aria-label={`Funding, ${project.name}`}
    >
      <div className="attr-select" style={toneStyle(fundingColorVar(project.fundingSource))}>
        <Select
          size="sm"
          value={project.fundingSource}
          onChange={onPrimaryChange}
          options={fundingOptions}
          ariaLabel={`Primary funding source, ${project.name}`}
        />
      </div>

      <Toggle checked={split !== null} onChange={onToggleSplit} label="Split" />

      {split && (
        <div className="attr-split">
          <span className="attr-split__pct num">{formatPercentOf100(primaryPct)}</span>
          <span className="attr-split__arrow" aria-hidden="true">
            ·
          </span>
          <div className="attr-select" style={toneStyle(fundingColorVar(split.secondarySource))}>
            <Select
              size="sm"
              value={split.secondarySource}
              onChange={(v) =>
                setProjectFundingSplit(project.id, {
                  ...split,
                  secondarySource: v as FundingSource,
                })
              }
              options={secondaryOptions}
              ariaLabel={`Secondary funding source, ${project.name}`}
            />
          </div>
          <span className="attr-split__input-wrap">
            <input
              className="attr-split__input num"
              type="text"
              inputMode="decimal"
              aria-label={`Percent of cost to ${split.secondarySource}, ${project.name}`}
              {...pctField.inputProps}
            />
            <span className="attr-split__pct-sign" aria-hidden="true">
              %
            </span>
          </span>
        </div>
      )}
    </div>
  );
}

export function ProjectAttributeBar({
  project,
  actions,
  titleAdornment,
}: ProjectAttributeBarProps) {
  const data = useData();
  const updateProject = useStore((s) => s.updateProject);
  const setProjectQuarterWO = useStore((s) => s.setProjectQuarterWO);
  const offListNote = useOffListNote(project.id);

  const nameField = useCommittedDraft<string>({
    value: project.name,
    toDraft: (v) => v,
    parse: (d) => {
      const trimmed = d.trim();
      return trimmed.length > 0 ? trimmed : null;
    },
    onCommit: (next) => updateProject(project.id, { name: next }),
  });

  // Options show the WO CODE only; the full label rides in a hover tooltip
  // (on the option and, once selected, on the control itself).
  const woOptions = useMemo(
    () => [
      { value: '', label: 'Pipeline', title: 'Not yet on a Work Order' },
      ...data.sows.map((s) => ({
        value: s.code,
        label: s.code,
        title: woLabel(s.code, s.label),
      })),
    ],
    [data.sows],
  );

  // Credit-WO options (descoped projects only): the estimate becomes a credit
  // against the chosen WO instead of a pipeline reduction. Empty = pipeline.
  const creditWoOptions = useMemo(
    () => [
      { value: '', label: 'Pipeline', title: 'Descoped estimate reduces net pipeline (default)' },
      ...data.sows.map((s) => ({
        value: s.code,
        label: s.code,
        title: `Credit against ${woLabel(s.code, s.label)}`,
      })),
    ],
    [data.sows],
  );

  // WO assignment spans exactly the quarters THIS project's horizon covers.
  const quarters = useMemo(() => projectQuarters(project), [project]);

  return (
    <div className="attr-bar">
      {/* The fields wrap; the actions do not, and sit OUTSIDE the wrapping box
          so an overflowing project pushes a field onto a second row instead of
          leaving the two icons alone on one. See ProjectAttributeBar.css. */}
      <div className="attr-bar__fields">
        {/* `.attr-bar__name` KEEPS ITS CLASS wherever this markup goes: Demand's
            index.tsx queries it directly to focus-and-select a freshly added
            project's name, and recipes.css and demand.css both name it. */}
        <div className="attr-bar__title">
          {/* As wide as the name: the hidden copy in `data-value` sizes the
              box and the input fills it. See ProjectAttributeBar.css. */}
          <span className="attr-bar__name-fit" data-value={nameField.draft}>
            {/* SUGGESTS THE STANDARD NAMES, refuses nothing: `list` points at
                the one <datalist> Demand's index.tsx renders, and the browser
                offers the matches as you type. `autoComplete="off"` keeps the
                browser's own form history out of that menu, so what it offers
                is the list and only the list. */}
            <input
              className="attr-bar__name"
              aria-label={`Project name, ${project.name}`}
              size={1}
              list={PROJECT_NAME_LIST_ID}
              autoComplete="off"
              {...nameField.inputProps}
            />
          </span>
          {offListNote && <OffListMark note={offListNote} />}
          {titleAdornment}
        </div>

        <FundingControl project={project} />

        <div
          className="attr-block attr-quarters"
          role="group"
          aria-label={`Work order by quarter, ${project.name}`}
        >
          {quarters.map((q) => {
            const wo = woFor(project, q) ?? '';
            const contracted = wo !== '';
            return (
              <div
                key={q}
                className="attr-quarter"
                style={toneStyle(contracted ? CONTRACTED_TOKEN : PIPELINE_TOKEN)}
              >
                <span className="attr-quarter__label">{q}</span>
                <Select
                  size="sm"
                  value={wo}
                  onChange={(v) => setProjectQuarterWO(project.id, q, v || null)}
                  options={woOptions}
                  ariaLabel={`Work order for ${q}, ${project.name}`}
                />
              </div>
            );
          })}
        </div>

        <div className="attr-block attr-scope" role="group" aria-label={`Status, ${project.name}`}>
          <Toggle
            checked={project.descoped}
            onChange={(descoped) => updateProject(project.id, { descoped })}
            label="Descoped"
          />

          {project.descoped && (
            <div
              className="attr-credit"
              role="group"
              aria-label={`Where the descoped credit is accounted, ${project.name}`}
            >
              <span className="attr-credit__label">Credit to</span>
              <div
                className="attr-select"
                style={toneStyle(project.creditWo ? CONTRACTED_TOKEN : PIPELINE_TOKEN)}
              >
                <Select
                  size="sm"
                  value={project.creditWo ?? ''}
                  onChange={(v) => updateProject(project.id, { creditWo: v || null })}
                  options={creditWoOptions}
                  ariaLabel={`Credit descoped estimate against a Work Order, ${project.name}`}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {actions && <div className="attr-bar__actions">{actions}</div>}
    </div>
  );
}

export default ProjectAttributeBar;
