// ProjectAttributeBar — inline-editable project header controls: name,
// funding source, a per-quarter Work Order assignment (one compact Select per
// quarter the estimate horizon spans — value present = CONTRACTED to that WO,
// empty = Pipeline), and the Descoped toggle. Each attribute is a SINGLE
// control (no select+chip duplication): the funding and per-quarter WO
// selects carry their own tone via a colored left border.

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { FundingSource, Project } from '../../domain/types';
import { FUNDING_SOURCES } from '../../domain/period';
import { orderedQuarters } from '../../engine/index';
import { Select, Toggle } from '../../components/ui';
import { useData } from '../../state/hooks';
import { useStore } from '../../state/store';

export interface ProjectAttributeBarProps {
  project: Project;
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

export function ProjectAttributeBar({ project }: ProjectAttributeBarProps) {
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

  const fundingOptions = FUNDING_SOURCES.map((f) => ({ value: f, label: f }));

  const woOptions = useMemo(
    () => [
      { value: '', label: 'Pipeline' },
      ...data.sows.map((s) => ({ value: s.code, label: s.label ?? s.code })),
    ],
    [data.sows],
  );

  const quarters = useMemo(() => orderedQuarters(data.estimateMonths), [data.estimateMonths]);

  return (
    <div className="attr-bar">
      <input
        className="attr-bar__name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={commitName}
        aria-label="Project name"
      />

      <div className="attr-select" style={toneStyle(FUND_TOKEN[project.fundingSource])}>
        <Select
          size="sm"
          value={project.fundingSource}
          onChange={(v) => updateProject(project.id, { fundingSource: v as FundingSource })}
          options={fundingOptions}
          ariaLabel="Funding source"
        />
      </div>

      <div className="attr-quarters" role="group" aria-label="Work order by quarter">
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

      <Toggle
        checked={project.descoped}
        onChange={(descoped) => updateProject(project.id, { descoped })}
        label="Descoped"
      />
    </div>
  );
}

export default ProjectAttributeBar;
