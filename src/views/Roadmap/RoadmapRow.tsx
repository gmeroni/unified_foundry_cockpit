'use client';

// One project: a single bar on a shared lane, carrying its own label.
//
// NO LABEL GUTTER, and that reverses an earlier call deliberately. A gutter is
// right when a row is one project — you can scan the left edge for a name. Once
// lanes are PACKED, several projects share a row and there is nothing for one
// label to name, so the label has to travel with the bar. Losing the 260px
// gutter is what pays for it: the axis gets the full width, and a three-month
// bar goes from ~165px to ~207px, which is where a truncated name starts being
// worth reading.
//
// THE FULL NAME NEVER DEPENDS ON THE BAR'S WIDTH. The visible text is clipped
// by CSS; `title` carries the whole thing for a mouse and `aria-label` carries
// it, plus the range, money, Work Orders and state, for everything else. At two
// months or narrower the label is dropped rather than ellipsised to nothing —
// "G…" is not a label, it is a smudge.
//
// The click sets the selected quarter on the way out. Without that the deep
// link is dead for exactly the projects a roadmap makes you want to click:
// Project Estimates only renders a full ProjectCard — the element carrying
// `id="project-card-…"` — for projects with effort in the selected quarter.

import Link from 'next/link';
import { monthLabel } from '@/engine';
import { FUND_MOD } from '@/domain/funding';
import { formatMoneyK } from '@/lib/format';
import { HEADER_ROWS, labelTone, type RoadmapRow as Row } from './roadmapModel';

/** Below this many months a bar shows colour only, and says its name on hover. */
const MIN_LABEL_SPAN = 3;

export interface RoadmapRowProps {
  row: Row;
  /** Full Work Order labels for the title, e.g. 'WO07 — Q4.26'. */
  woTitle: string;
  onNavigate: (quarterKey: string) => void;
}

export function RoadmapRow({ row, woTitle, onNavigate }: RoadmapRowProps) {
  const range = `${monthLabel(row.firstMonth)} – ${monthLabel(row.lastMonth)}`;
  const money = row.clientEstimate === null ? '—' : formatMoneyK(row.clientEstimate);
  const wos = row.wos.length === 0 ? 'No Work Order' : row.wos.join(' · ');
  const state =
    row.state === 'archived' ? ' · Archived' : row.state === 'descoped' ? ' · Descoped' : '';
  const detail = `${row.name}. ${range}. ${money}. ${wos}${state}.`;

  return (
    <Link
      href={`/demand#project-card-${row.projectId}`}
      onClick={() => onNavigate(row.targetQuarter)}
      className={
        `rm-bar focus-ring rm-bar--${row.state}` +
        // An outlined bar, because a hatched right edge is still a DATE and it
        // dissolves into the column rules behind it without one.
        (row.segments.some((seg) => seg.kind === 'unpriced') ? ' rm-bar--has-unpriced' : '')
      }
      style={{
        gridRow: row.lane + HEADER_ROWS + 1,
        gridColumn: `${row.startIndex + 1} / span ${row.span}`,
        ['--fund' as string]: `var(--c-fund-${FUND_MOD[row.fundingSource]})`,
      }}
      title={`${detail}${woTitle ? `\n${woTitle}` : ''}`}
      aria-label={`${detail} Open on Project Estimates.`}
      data-project={row.projectId}
      data-state={row.state}
      data-stem={row.stem}
      data-lane={row.lane}
    >
      {row.segments.map((segment) => (
        <span
          key={segment.quarterKey}
          className={`rm-bar__seg rm-bar__seg--${segment.kind}`}
          style={{ flexGrow: segment.span }}
          data-quarter={segment.quarterKey}
          data-kind={segment.kind}
          {...(segment.wo ? { 'data-wo': segment.wo } : {})}
        />
      ))}
      {row.span >= MIN_LABEL_SPAN && (
        <span className={`rm-bar__label rm-bar__label--${labelTone(row)}`}>{row.name}</span>
      )}
    </Link>
  );
}

export default RoadmapRow;
