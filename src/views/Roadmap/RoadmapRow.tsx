'use client';

// One row of the field: a project, or an initiative's projects merged.
//
// ---------------------------------------------------------------------------
// THE NAME LIVES IN A GUTTER, AND A ROW IS ONE BAR
// ---------------------------------------------------------------------------
//
// The previous version packed bars into shared lanes and set each name above its
// own 8px rule, clipped to the bar's width. It read as a diagram you had to
// decode: 23 bars over ~8 lanes, a name that ended in an ellipsis whenever its
// bar was short, a readout that vanished under 200px, and the full name in a
// `title` tooltip — which is to say, in the one place a keyboard and a phone
// never reach.
//
// Now the row is the unit. The name, funding code and readout sit in a sticky
// gutter at a fixed measure, WRAPPING instead of truncating, so what a reader
// can read does not depend on how long a project runs; and the bar is only the
// bar. That is why this file's track can be 14px and not 8: it no longer has to
// share its row with a line of text.
//
// THE GUTTER IS ALSO WHERE A PATTERN GETS ITS WORD. DESIGN.md's rule is that
// colour is never the only channel, and a hatch is a channel a reader has to
// know. The readout under the name says "2 signed · 1 unsigned · 1 not priced"
// in words, per row, so no state on this page is carried by pattern alone. A
// descoped or archived row says so in the same place as well as striking itself.
//
// TWO SIBLINGS UNDER ONE `display: contents` WRAPPER, NOT ONE BOX. The gutter
// cell and the bar occupy different grid columns of the same row, so they are
// two grid items; the wrapper exists so they share one accessible group, one
// tooltip and one `:hover` — hovering the bar underlines the name, which is what
// `.rm-bar:hover .rm-bar__label` did when the two were one element.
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
// THE HIT ZONE IS THE FULL HEIGHT OF THE ROW, over the bar's own columns: a
// reader aims at the stretch of time, not at a 14px rule. The name is NOT a
// link — a merged row's name stands for several projects and has no single
// destination, and a second tab stop per row beside the bar's own would double
// the keyboard cost of 23 rows to open the same card.
//
// There is no branch for `kind: 'project'`: one member spanning the whole bar
// produces one full-width hit zone, which is the old behaviour through the new
// code path. That is what `members` being non-empty buys.
//
// THE FULL NAME NEVER DEPENDS ON THE BAR'S WIDTH. It is in the gutter in full;
// `title` repeats it with every member for a mouse, and each hit zone's
// `aria-label` carries its own project's range, money, Work Orders and state for
// everything else.

import Link from 'next/link';
import { monthLabel } from '@/engine';
import { FUND_MOD } from '@/domain/funding';
import { formatMoneyK } from '@/lib/format';
import { labelTone, type RoadmapMember, type RoadmapRow as Row } from './roadmapModel';
import { FUND_CODE, rowReadout } from './roadmapRead';

export interface RoadmapRowProps {
  row: Row;
  /** The grid row this bar occupies. The view owns the row map; see rowMap. */
  gridRow: number;
  /** The grid column the bar starts in — after the gutter; see rowMap.col. */
  startColumn: number;
  /** This row's place in {@link pageOrder}, 0-based. */
  order: number;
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

export function RoadmapRow({
  row,
  gridRow,
  startColumn,
  order,
  woTitle,
  onNavigate,
}: RoadmapRowProps) {
  const initiative = row.kind === 'initiative';
  // Every member named, so the whole truth is one hover away even though the
  // row carries one name and (deliberately) no summed €.
  const detail = row.members.map(describe).join('\n');
  const readout = rowReadout(row);
  // No cap when members disagree: a funding colour is a commercial claim,
  // and painting the anchor's on a mixed initiative would assert it of
  // projects that are funded from somewhere else.
  const fund = row.mixedFunding
    ? {}
    : { ['--fund' as string]: `var(--c-fund-${FUND_MOD[row.fundingSource]})` };

  return (
    <div
      className={`rm-row rm-row--${row.state}`}
      role="group"
      aria-label={initiative ? `${row.name}, ${row.members.length} projects` : row.name}
      title={`${detail}${woTitle ? `\n${woTitle}` : ''}`}
      data-rm="row"
      data-row={order}
    >
      {/* THE TONE CLASS SURVIVES and still asks the right question: what is at
          the head of this row? A row whose head is priced and signed is a live
          claim and takes the body ink; a row whose head is bare, descoped or
          archived takes the muted one. BOTH ARE FULL-CONTRAST INK — the muted
          step measures well over 7:1 — so this is a register, never a fade. */}
      <div
        className={`rm-name rm-name--${labelTone(row)}`}
        style={{ gridRow, gridColumn: 1, ...fund }}
        data-rm="label"
      >
        {/* DESIGN.md's "colour is never the only channel" table gives funding
            source the code `CO GR VA DA` as its second channel, and the colour
            is reinforcement. Its own column, so the codes line up down the
            gutter and a reader can scan for one. Not drawn at all on a mixed
            initiative: a funding colour is a commercial claim, and the
            anchor's would be asserted of members funded elsewhere. */}
        <span className="rm-fund" title={row.mixedFunding ? undefined : row.fundingSource}>
          {row.mixedFunding ? null : FUND_CODE[FUND_MOD[row.fundingSource]]}
        </span>
        <span className="rm-name__body">
          <span className="rm-name__text">{row.name}</span>
          <span className="rm-name__meta">
            {initiative ? `${row.members.length} projects · ` : ''}
            {readout}
          </span>
        </span>
      </div>

      <div
        className={`rm-bar rm-bar--${row.state}`}
        style={{ gridRow, gridColumn: `${startColumn} / span ${row.span}`, ...fund }}
        data-project={initiative ? undefined : row.projectId}
        data-kind={row.kind}
        data-members={row.members.length}
        data-state={row.state}
        data-mixed-state={row.mixedState || undefined}
        data-mixed-funding={row.mixedFunding || undefined}
        data-stem={row.stem}
        data-row={order}
        data-rm="bar"
      >
        <span className="rm-bar__track" data-rm="track">
          {row.segments.map((segment) => (
            // Keyed on the COLUMN and not the quarter: a merged bar can cover a
            // quarter, pause, and cover it again, which is three segments all
            // carrying the same quarterKey.
            <i
              key={segment.startIndex}
              className={`rm-seg rm-seg--${segment.kind}`}
              style={{ flexGrow: segment.span }}
              data-quarter={segment.quarterKey}
              data-kind={segment.kind}
              data-rm="seg"
              {...(segment.wo ? { 'data-wo': segment.wo } : {})}
              {...(segment.wos.length > 1 ? { 'data-wos': segment.wos.join(' ') } : {})}
            />
          ))}
        </span>

        {row.members.map((member) => (
          <Link
            key={member.projectId}
            href={`/demand#project-card-${member.projectId}`}
            onClick={() => onNavigate(member.targetQuarter)}
            // `focus-ring-inset` AND NOT `focus-ring`, because the field is a
            // clipped surface: `.rm-grid` is a bordered card with a radius,
            // which costs it `overflow: clip`, and a ring at `outline-offset:
            // 2px` on the first or last column is drawn outside the card and
            // therefore drawn nowhere. The inset recipe exists for exactly this.
            className="rm-bar__hit focus-ring-inset"
            style={{
              left: `${((member.startIndex - row.startIndex) / row.span) * 100}%`,
              width: `${(member.span / row.span) * 100}%`,
            }}
            aria-label={`${describe(member)} Open on Project Estimates.`}
            title={describe(member)}
            data-project={member.projectId}
            data-rm="hit"
          />
        ))}
      </div>
    </div>
  );
}

export default RoadmapRow;
