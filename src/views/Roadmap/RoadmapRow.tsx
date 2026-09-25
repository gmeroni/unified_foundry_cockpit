'use client';

// One project: the sticky gutter cell and the bar beside it.
//
// BOTH items place themselves on both grid axes. The row emits two children
// rather than one per column, so anything auto-placed would slide up beside a
// bar whose columns do not overlap — see roadmap.css's header.
//
// The click is a real <Link>, so it is middle-clickable, but it also sets the
// selected quarter on the way out. Without that the deep link is dead for
// exactly the projects a roadmap makes you want to click: Project Estimates
// only renders a full ProjectCard — the element carrying `id="project-card-…"`
// — for projects with effort in the selected quarter.

import Link from 'next/link';
import { monthLabel } from '@/engine';
import { FUND_MOD } from '@/domain/funding';
import { formatMoneyK } from '@/lib/format';
import { HEADER_ROWS, type RoadmapRow as Row } from './roadmapModel';

export interface RoadmapRowProps {
  row: Row;
  /** 0-based position among the rows; the grid row is this plus the headers. */
  index: number;
  /** Full Work Order labels for the title, e.g. 'WO07 — Q4.26'. */
  woTitle: string;
  onNavigate: (quarterKey: string) => void;
}

export function RoadmapRow({ row, index, woTitle, onNavigate }: RoadmapRowProps) {
  const gridRow = index + HEADER_ROWS + 1;
  const range = `${monthLabel(row.firstMonth)} – ${monthLabel(row.lastMonth)}`;
  const money = row.clientEstimate === null ? '—' : formatMoneyK(row.clientEstimate);
  const wos = row.wos.length === 0 ? 'No Work Order' : row.wos.join(' · ');
  const state =
    row.state === 'archived' ? ' · Archived' : row.state === 'descoped' ? ' · Descoped' : '';

  return (
    <>
      <div
        className={`rm-gutter rm-row--${row.state}`}
        style={{
          gridRow,
          gridColumn: 1,
          ['--fund' as string]: `var(--c-fund-${FUND_MOD[row.fundingSource]})`,
        }}
      >
        <span className="rm-gutter__rail" aria-hidden="true" />
        <div className="rm-gutter__body">
          <div className="rm-gutter__name" title={row.name}>
            {row.name}
          </div>
          <div className="rm-gutter__meta" title={woTitle}>
            {range} · {money} · {wos}
          </div>
        </div>
      </div>

      <Link
        href={`/demand#project-card-${row.projectId}`}
        onClick={() => onNavigate(row.targetQuarter)}
        className={`rm-bar focus-ring rm-row--${row.state}`}
        style={{ gridRow, gridColumn: `${row.startIndex + 2} / span ${row.span}` }}
        aria-label={`${row.name}. ${range}. ${money}. ${wos}${state}. Open on Project Estimates.`}
        data-project={row.projectId}
        data-state={row.state}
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
      </Link>
    </>
  );
}

export default RoadmapRow;
