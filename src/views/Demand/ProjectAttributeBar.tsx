// ProjectAttributeBar — the expanded card's header: the editable project name
// plus its attributes inline on one row — Funding (source + optional split),
// Work Orders (one Select per spanned quarter — value = CONTRACTED to that WO,
// empty = Pipeline), the Descoped toggle (+ where a descoped estimate is
// credited), and a right-aligned actions slot. Funding-split and the per-quarter
// WO selects stack VERTICALLY (second row below the first). Each control is a
// SINGLE control (no select+chip duplication): funding and WO selects carry
// their own tone via a colored left border.

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import type { FundingSource, Project } from '../../domain/types';
import { FUNDING_SOURCES } from '../../domain/period';
import { orderedQuarters } from '../../engine/index';
import { Select, Toggle } from '../../components/ui';
import { useData } from '../../state/hooks';
import { useStore } from '../../state/store';

export interface ProjectAttributeBarProps {
  project: Project;
  /** Right-aligned actions for the top row (created date, Duplicate, Remove). */
  actions?: ReactNode;
}

/** Class ProjectCard applies to its own root when the project is Descoped. */
export const DESCOPED_CARD_CLASS = 'project-card--descoped';

export function isDescopedProject(project: Project): boolean {
  return project.descoped;
}

const FUND_TOKEN: Record<FundingSource, string> = {
  'EOS Core': 'var(--c-fund-core)',
  'EOS Growth': 'var(--c-fund-growth)',
  'EOS Value': 'var(--c-fund-value)',
  'D&A': 'var(--c-fund-da)',
};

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

  const [pctDraft, setPctDraft] = useState(() => (split ? String(split.secondaryPct) : '50'));
  useEffect(() => {
    if (split) setPctDraft(String(split.secondaryPct));
  }, [project.id, split]);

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
      setPctDraft('50');
    } else {
      setProjectFundingSplit(project.id, null);
    }
  };

  const commitPct = () => {
    if (!split) return;
    const parsed = parsePct(pctDraft);
    if (parsed === null) {
      setPctDraft(String(split.secondaryPct));
      return;
    }
    setPctDraft(String(parsed));
    if (parsed !== split.secondaryPct) {
      setProjectFundingSplit(project.id, { ...split, secondaryPct: parsed });
    }
  };

  const primaryPct = split ? 100 - split.secondaryPct : 100;

  return (
    <div className="attr-block funding-control" role="group" aria-label="Funding">
      <div className="attr-select" style={toneStyle(FUND_TOKEN[project.fundingSource])}>
        <Select
          size="sm"
          value={project.fundingSource}
          onChange={onPrimaryChange}
          options={fundingOptions}
          ariaLabel="Primary funding source"
        />
      </div>

      <Toggle checked={split !== null} onChange={onToggleSplit} label="Split" />

      {split && (
        <div className="funding-split">
          <span className="funding-split__pct num">{primaryPct}%</span>
          <span className="funding-split__arrow" aria-hidden="true">
            ·
          </span>
          <div className="attr-select" style={toneStyle(FUND_TOKEN[split.secondarySource])}>
            <Select
              size="sm"
              value={split.secondarySource}
              onChange={(v) =>
                setProjectFundingSplit(project.id, { ...split, secondarySource: v as FundingSource })
              }
              options={secondaryOptions}
              ariaLabel="Secondary funding source"
            />
          </div>
          <span className="funding-split__input-wrap">
            <input
              className="funding-split__input num"
              type="text"
              inputMode="decimal"
              value={pctDraft}
              aria-label={`Percent of cost to ${split.secondarySource}`}
              onChange={(e) => setPctDraft(e.target.value)}
              onBlur={commitPct}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitPct();
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setPctDraft(String(split.secondaryPct));
                  e.currentTarget.blur();
                }
              }}
            />
            <span className="funding-split__pct-sign" aria-hidden="true">
              %
            </span>
          </span>
        </div>
      )}
    </div>
  );
}

export function ProjectAttributeBar({ project, actions }: ProjectAttributeBarProps) {
  const data = useData();
  const updateProject = useStore((s) => s.updateProject);
  const setProjectQuarterWO = useStore((s) => s.setProjectQuarterWO);

  const [name, setName] = useState(project.name);
  useEffect(() => setName(project.name), [project.id, project.name]);

  const commitName = () => {
    const trimmed = name.trim();
    if (trimmed && trimmed !== project.name) {
      updateProject(project.id, { name: trimmed });
    } else {
      setName(project.name);
    }
  };

  // Options show the WO CODE only; the full label rides in a hover tooltip
  // (on the option and, once selected, on the control itself).
  const woOptions = useMemo(
    () => [
      { value: '', label: 'Pipeline', title: 'Not yet on a Work Order' },
      ...data.sows.map((s) => ({
        value: s.code,
        label: s.code,
        title: s.label ? `${s.code} — ${s.label}` : s.code,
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
        title: s.label ? `Credit against ${s.code} — ${s.label}` : `Credit against ${s.code}`,
      })),
    ],
    [data.sows],
  );

  // WO assignment spans exactly the quarters THIS project's horizon covers.
  const quarters = useMemo(() => orderedQuarters(project.estimateMonths), [project.estimateMonths]);

  return (
    <div className="attr-bar">
      <input
        className="attr-bar__name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={commitName}
        aria-label="Project name"
      />

      <FundingControl project={project} />

      <div className="attr-block attr-quarters" role="group" aria-label="Work order by quarter">
        {quarters.map((q) => {
          const wo = project.woByQuarter[q] ?? '';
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
                ariaLabel={`Work order for ${q}`}
              />
            </div>
          );
        })}
      </div>

      <div className="attr-block attr-scope" role="group" aria-label="Status">
        <Toggle
          checked={project.descoped}
          onChange={(descoped) => updateProject(project.id, { descoped })}
          label="Descoped"
        />

        {project.descoped && (
          <div className="attr-credit" role="group" aria-label="Where the descoped credit is accounted">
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
                ariaLabel="Credit descoped estimate against a Work Order"
              />
            </div>
          </div>
        )}
      </div>

      {actions && <div className="attr-bar__actions">{actions}</div>}
    </div>
  );
}

export default ProjectAttributeBar;
