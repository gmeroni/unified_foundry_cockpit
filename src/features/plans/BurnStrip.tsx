'use client';

// The selected row's stat strip: one inline row of figures, the project's
// stat-strip pattern (DESIGN.md "Patterns this build repeats"). A count that
// meets man-days goes in brackets on the same baseline, quieter than the figure,
// never in a second row: "115.5 MD (77 SP)".
//
// Five figures, in the order a reader asks: what is done, what is left, what room
// is left in the quote, how fast the team is closing work, and how much of the
// backlog is sized (the caveat on every figure beside it). The derivations are
// statStrip() in burnModel.ts.
//
// STORY POINTS IN BRACKETS only when the factor is not 1: with 1 SP = 1 MD the
// bracket would repeat the figure. They are on Burned and Remaining, the two
// figures a reader checks against DevOps itself.

import type { ReactNode } from 'react';
import { formatMD, formatSignedMD } from '@/lib/format';
import { coverageLabel, formatSP, statStrip } from './burnModel';
import type { PlanGroupRow } from './plansModel';

export interface BurnStripProps {
  row: PlanGroupRow;
  /** Man-days per story point, as the model applied it. */
  mdPerSp: number;
}

function Tile({
  label,
  tone,
  value,
  brackets,
  sub,
}: {
  label: string;
  tone?: 'deficit' | 'surplus';
  value: ReactNode;
  brackets?: ReactNode;
  sub?: ReactNode;
}) {
  return (
    <div className="pb-stat">
      <span className="pb-stat__label">{label}</span>
      <span className={`pb-stat__value num${tone ? ` pb-stat__value--${tone}` : ''}`}>
        {value}
        {brackets ? <span className="pb-stat__md"> ({brackets})</span> : null}
      </span>
      {sub ? <span className="pb-stat__sub">{sub}</span> : null}
    </div>
  );
}

export function BurnStrip({ row, mdPerSp }: BurnStripProps) {
  const s = statStrip(row);
  const showSp = mdPerSp !== 1;
  const headroomTone = s.headroomMD === null ? undefined : s.headroomMD < 0 ? 'deficit' : 'surplus';
  return (
    <div className="pb-strip" role="group" aria-label={`Figures for ${row.label}`}>
      <Tile
        label="Burned"
        value={formatMD(s.burnedMD)}
        brackets={showSp ? formatSP(s.spBurned) : undefined}
        sub={s.inFlightMD > 0 ? `+ ${formatMD(s.inFlightMD)} in flight` : 'nothing in flight'}
      />
      <Tile
        label="Remaining"
        value={formatMD(s.remainingMD)}
        brackets={showSp ? formatSP(s.spRemaining) : undefined}
        sub={`of ${formatMD(s.backlogMD)} backlog`}
      />
      <Tile
        label="Headroom"
        tone={headroomTone}
        value={s.headroomMD === null ? '—' : formatSignedMD(s.headroomMD)}
        sub={
          s.quotedMD === null
            ? 'no quotation'
            : `against ${formatMD(s.quotedMD)} quoted${s.provisional ? ' · provisional' : ''}`
        }
      />
      <Tile
        label="Burn rate"
        value={s.ratePerWeek === null ? '—' : `${formatMD(s.ratePerWeek)}/week`}
        sub={s.basis}
      />
      <Tile
        label="Sized"
        value={coverageLabel(s.stories, s.sized)}
        sub={s.provisional ? 'stories carry an effort: under half' : 'stories carry an effort'}
      />
    </div>
  );
}
