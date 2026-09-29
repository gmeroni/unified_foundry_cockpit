'use client';

// One bar on one lane: either a project, or an initiative's projects merged.
//
// NO LABEL GUTTER, and that reverses an earlier call deliberately. A gutter is
// right when a row is one project — you can scan the left edge for a name. Once
// lanes are PACKED, several projects share a row and there is nothing for one
// label to name, so the label has to travel with the bar. Losing the 260px
// gutter is what pays for it: the axis gets the full width, and a three-month
// bar goes from ~165px to ~207px, which is where a truncated name starts being
// worth reading.
//
// ---------------------------------------------------------------------------
// N HIT ZONES, NOT ONE LINK, AND THAT IS THE WHOLE POINT OF MERGING
// ---------------------------------------------------------------------------
//
// A bar was an <a>. A merged bar cannot be: it stands for several projects, and
// Project Estimates opens ONE card. The rule this file has always kept is not
// "a bar is a link" — it is that a click must land on a card that EXISTS, which
// is why firstEstimatedQuarter is called on the way out.
//
// So each member gets its own absolutely-positioned anchor over its own stretch
// of the bar, carrying that member's href, quarter, name and money. Clicking the
// Q4.26 end of the merged Upload HUB bar opens Upload HUB - Q4.26, not the
// project that happens to start earliest — which is what "link to the anchor"
// would have done, in exactly the spot a roadmap makes you want to click.
//
// A `gap` stretch gets NO hit zone. There is no project under a pause, so there
// is nothing for a click to open.
//
// There is no branch for `kind: 'project'`: one member spanning the whole bar
// produces one full-width hit zone, which is the old behaviour through the new
// code path. That is what `members` being non-empty buys.
//
// ---------------------------------------------------------------------------
// THE LABEL
// ---------------------------------------------------------------------------
//
// The full name never depends on the bar's width. The visible text is clipped by
// CSS; `title` carries the whole thing plus every member for a mouse, and each
// hit zone's `aria-label` carries its own project's range, money, Work Orders
// and state for everything else.
//
// Dropping the label on a narrow bar is now CSS's job (a container query in
// roadmap.css) rather than a column count here. MIN_LABEL_SPAN was in COLUMNS,
// which measures the wrong thing in both directions: on a three-column axis a
// two-column bar is ~600px and showed nothing, while on a twenty-month axis a
// three-column bar is ~168px and showed a label.

import Link from 'next/link';
import { monthLabel } from '@/engine';
import { FUND_MOD } from '@/domain/funding';
import { formatMoneyK } from '@/lib/format';
import { HEADER_ROWS, labelTone, type RoadmapMember, type RoadmapRow as Row } from './roadmapModel';

export interface RoadmapRowProps {
  row: Row;
  /** Full Work Order labels for the title, e.g. 'WO07 — Q4.26'. */
  woTitle: string;
  onNavigate: (quarterKey: string) => void;
}

/** "Upload HUB - Q4.26. Oct 26 – Dec 26. €27k. WO08 · Descoped." */
function describe(member: RoadmapMember): string {
  const range = `${monthLabel(member.firstMonth)} – ${monthLabel(member.lastMonth)}`;
  const money = member.clientEstimate === null ? '—' : formatMoneyK(member.clientEstimate);
  const wos = member.wos.length === 0 ? 'No Work Order' : member.wos.join(' · ');
  const state =
    member.state === 'archived' ? ' · Archived' : member.state === 'descoped' ? ' · Descoped' : '';
  return `${member.name}. ${range}. ${money}. ${wos}${state}.`;
}

export function RoadmapRow({ row, woTitle, onNavigate }: RoadmapRowProps) {
  const initiative = row.kind === 'initiative';
  // Every member named, so the whole truth is one hover away even though the
  // bar carries one label and (deliberately) no summed €.
  const detail = row.members.map(describe).join('\n');

  return (
    <div
      className={
        `rm-bar rm-bar--${row.state}` +
        // An outlined bar, because a hatched right edge is still a DATE and it
        // dissolves into the column rules behind it without one.
        (row.segments.some((seg) => seg.kind === 'unpriced') ? ' rm-bar--has-unpriced' : '')
      }
      style={{
        gridRow: row.lane + HEADER_ROWS + 1,
        gridColumn: `${row.startIndex + 1} / span ${row.span}`,
        // No cap when members disagree: a funding colour is a commercial claim,
        // and painting the anchor's on a mixed initiative would assert it of
        // projects that are funded from somewhere else.
        ...(row.mixedFunding
          ? {}
          : { ['--fund' as string]: `var(--c-fund-${FUND_MOD[row.fundingSource]})` }),
      }}
      role="group"
      aria-label={initiative ? `${row.name}, ${row.members.length} projects` : undefined}
      title={`${detail}${woTitle ? `\n${woTitle}` : ''}`}
      data-project={initiative ? undefined : row.projectId}
      data-kind={row.kind}
      data-members={row.members.length}
      data-state={row.state}
      data-mixed-state={row.mixedState || undefined}
      data-mixed-funding={row.mixedFunding || undefined}
      data-stem={row.stem}
      data-lane={row.lane}
    >
      {row.segments.map((segment) => (
        // Keyed on the COLUMN and not the quarter: a merged bar can cover a
        // quarter, pause, and cover it again, which is three segments all
        // carrying the same quarterKey.
        <span
          key={segment.startIndex}
          className={`rm-bar__seg rm-bar__seg--${segment.kind}`}
          style={{ flexGrow: segment.span }}
          data-quarter={segment.quarterKey}
          data-kind={segment.kind}
          {...(segment.wo ? { 'data-wo': segment.wo } : {})}
          {...(segment.wos.length > 1 ? { 'data-wos': segment.wos.join(' ') } : {})}
        />
      ))}

      {row.members.map((member) => (
        <Link
          key={member.projectId}
          href={`/demand#project-card-${member.projectId}`}
          onClick={() => onNavigate(member.targetQuarter)}
          className="rm-bar__hit focus-ring"
          style={{
            left: `${((member.startIndex - row.startIndex) / row.span) * 100}%`,
            width: `${(member.span / row.span) * 100}%`,
          }}
          aria-label={`${describe(member)} Open on Project Estimates.`}
          title={describe(member)}
          data-project={member.projectId}
        />
      ))}

      <span className={`rm-bar__label rm-bar__label--${labelTone(row)}`}>
        <span className="rm-bar__label-text">{row.name}</span>
        {initiative && <span className="rm-bar__label-count">{row.members.length} projects</span>}
      </span>
    </div>
  );
}

export default RoadmapRow;
