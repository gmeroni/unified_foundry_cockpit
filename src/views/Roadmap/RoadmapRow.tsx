'use client';

// One bar on one lane: either a project, or an initiative's projects merged.
//
// ---------------------------------------------------------------------------
// THE LABEL SITS ABOVE A THIN RULE, AND THAT IS THE ONE STRUCTURAL BET
// ---------------------------------------------------------------------------
//
// The previous version spent itself on in-bar label legibility: a tone picked
// from the segment the label started on, a four-direction halo carried across
// the boundaries it ran past, a container query that dropped the whole label
// under 92px because "G…" is a smudge rather than a name. Lifting the label
// OUT of the bar dissolves all of it at once — the label gets the bar's full
// span as a text measure, and the bar is then free to drop from 22px to 8px.
// The field got denser and more readable in the same move.
//
// WHAT THE LABEL IS BOUND TO IS THE SPACING, not the idea, and the first
// render of the mockup got this wrong: a label floating between two rules
// binds to neither. 5px under the label, 18px under the rule, and a hairline
// on top of each lane after the first — the label is more than three times
// closer to its own rule than to the one above it.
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
// THE HIT ZONE COVERS THE LABEL TOO, now that the label is a sibling of the
// track rather than an overlay on it. It is the full height of the row: a
// reader aims at the name, not at an 8px rule.
//
// There is no branch for `kind: 'project'`: one member spanning the whole bar
// produces one full-width hit zone, which is the old behaviour through the new
// code path. That is what `members` being non-empty buys.
//
// ---------------------------------------------------------------------------
// THE FULL NAME NEVER DEPENDS ON THE BAR'S WIDTH
// ---------------------------------------------------------------------------
//
// The visible text is clipped by CSS; `title` carries the whole thing plus
// every member for a mouse, and each hit zone's `aria-label` carries its own
// project's range, money, Work Orders and state for everything else.
//
// Dropping parts of the label on a narrow bar is CSS's job (container queries
// in roadmap.css) rather than a column count here. MIN_LABEL_SPAN was in
// COLUMNS, which measures the wrong thing in both directions: on a three-column
// axis a two-column bar is ~600px and showed nothing, while on a twenty-month
// axis a three-column bar is ~168px and showed a label.

import Link from 'next/link';
import { monthLabel } from '@/engine';
import { FUND_MOD } from '@/domain/funding';
import { formatMoneyK } from '@/lib/format';
import { labelTone, type RoadmapMember, type RoadmapRow as Row } from './roadmapModel';
import { FUND_CODE, rowReadout } from './roadmapRead';

export interface RoadmapRowProps {
  row: Row;
  /** The grid row this lane occupies. The view owns the row map; see index.tsx. */
  gridRow: number;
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

export function RoadmapRow({ row, gridRow, woTitle, onNavigate }: RoadmapRowProps) {
  const initiative = row.kind === 'initiative';
  // Every member named, so the whole truth is one hover away even though the
  // bar carries one label and (deliberately) no summed €.
  const detail = row.members.map(describe).join('\n');
  const readout = rowReadout(row);

  return (
    <div
      className={`rm-bar rm-bar--${row.state}`}
      style={{
        gridRow,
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
      data-rm="bar"
    >
      {/* THE TONE CLASS SURVIVES THE MOVE and it is no longer about a fill it
          sits on — see roadmap.css. `labelTone` reads the segment the bar
          STARTS on, which is still the right question: a bar whose head is
          priced and signed is a live claim and takes the body ink; a bar whose
          head is bare, descoped or archived is a quieter one. */}
      <span className={`rm-bar__label rm-bar__label--${labelTone(row)}`} data-rm="label">
        {/* DESIGN.md's "colour is never the only channel" table gives funding
            source the code `CO GR VA DA` as its second channel, and a 3px
            colour cap on an 8px rule — where the old leading-edge rail would
            have gone — is four pixels of hue nobody can name. The code goes
            in the label and the colour becomes reinforcement. Not drawn at
            all on a mixed initiative: a funding colour is a commercial claim,
            and the anchor's would be asserted of members funded elsewhere. */}
        {!row.mixedFunding && (
          <span className="rm-fund" title={row.fundingSource}>
            {FUND_CODE[FUND_MOD[row.fundingSource]]}
          </span>
        )}
        <span className="rm-bar__name">{row.name}</span>
        {initiative && <span className="rm-bar__count">{row.members.length} projects</span>}
        <span className="rm-bar__read num">{readout}</span>
      </span>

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
          // clipped surface now: `.rm-grid` is a bordered card with a radius,
          // which costs it `overflow: hidden`, and a ring at `outline-offset:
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
  );
}

export default RoadmapRow;
