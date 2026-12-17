'use client';

// The selected group's stat strip: one inline row of figures, the project's
// stat-strip pattern (DESIGN.md "Patterns this build repeats"). A count that
// meets man-days goes in brackets on the same baseline, quieter than the figure,
// never in a second row: "14.2 MD/week (9 wk left)".
//
// Six figures, in the order a reader asks: what is done, what is left, what room
// is left in the quote, whether the plan's curve says we are late today, what
// pace the plan needs against the pace the team is delivering. The derivations
// are statStrip() in burnModel.ts.

import type { ReactNode } from 'react';
import { formatMD, formatSignedMD } from '@/lib/format';
import { statStrip, type StatStrip } from './burnModel';
import type { PlanGroupRow } from './plansModel';

export interface BurnStripProps {
  row: PlanGroupRow;
  asOf: string;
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

/** Behind / ahead as words the figure carries on its own, not by colour alone. */
function behindTile(s: StatStrip) {
  if (s.behindMD === null) {
    return <Tile label="Behind plan today" value="—" sub="no dated plan to compare with" />;
  }
  const abs = Math.abs(s.behindMD);
  if (abs < 0.05)
    return (
      <Tile label="Behind plan today" value="On plan" sub="burned matches the planned curve" />
    );
  return s.behindMD > 0 ? (
    <Tile
      label="Behind plan today"
      tone="deficit"
      value={formatMD(abs)}
      sub="behind the planned curve"
    />
  ) : (
    <Tile
      label="Ahead of plan today"
      tone="surplus"
      value={formatMD(abs)}
      sub="ahead of the planned curve"
    />
  );
}

function needTile(s: StatStrip) {
  const { need } = s;
  if (need.state === 'done')
    return <Tile label="Plan needs" value="Nothing" sub="the backlog is burned" />;
  if (need.state === 'no-plan')
    return <Tile label="Plan needs" value="—" sub="no plan end to pace against" />;
  if (need.state === 'past')
    return <Tile label="Plan needs" value="—" sub="the plan's end has passed" />;
  return (
    <Tile
      label="Plan needs"
      value={`${formatMD(need.perWeek ?? 0)}/week`}
      brackets={`${need.weeks} wk left`}
    />
  );
}

export function BurnStrip({ row, asOf }: BurnStripProps) {
  const s = statStrip(row, asOf);
  const headroomTone = s.headroomMD === null ? undefined : s.headroomMD < 0 ? 'deficit' : 'surplus';
  return (
    <div className="pb-strip" role="group" aria-label={`Figures for ${row.label}`}>
      <Tile
        label="Burned"
        value={formatMD(s.burnedMD)}
        sub={s.inFlightMD > 0 ? `+ ${formatMD(s.inFlightMD)} in flight` : 'nothing in flight'}
      />
      <Tile
        label="Remaining"
        value={formatMD(s.remainingMD)}
        sub={`of ${formatMD(row.totals.effort.backlogMD)} backlog`}
      />
      <Tile
        label="Headroom"
        tone={headroomTone}
        value={s.headroomMD === null ? '—' : formatSignedMD(s.headroomMD)}
        sub={
          row.totals.quotedMD === null
            ? 'no quotation'
            : `against ${formatMD(row.totals.quotedMD)} quoted`
        }
      />
      {behindTile(s)}
      {needTile(s)}
      <Tile
        label="Delivering"
        value={s.deliveringPerWeek === null ? '—' : `${formatMD(s.deliveringPerWeek)}/week`}
        sub={s.basis}
      />
    </div>
  );
}
