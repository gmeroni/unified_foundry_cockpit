// Band — the soft seam between a hero and the instrument below it: the claim
// on the left, the figures that make it checkable on the right.
//
// Extracted from features/team/gap/QuarterRead.tsx. The reasoning is that
// component's, carried rather than summarised.
//
// PRODUCT LANGUAGE, THE MOMENT A FIGURE APPEARS. The claim and the prose on
// the left are still marketing voice — they are persuading. Whatever the view
// puts in `figures` is a table, and every rule about tables applies to it:
// tabular figures, a keyline, no tint that is not semantic. That is why the
// right column is a slot and not a shape this component invents: it has no
// business deciding what a view's table looks like.
//
// THE BAND'S OWN GROUND IS THE PAGE, DELIBERATELY. stripi.css recesses this
// band to --canvas-soft; in this palette --c-surface-2 and --c-bg are the same
// value (tokens.css says so in as many words — the page took the band ground
// when a white-on-white card turned out to export as no card at all), so a
// fill here is a NO-OP and the hairlines above and below are what separate it.
// Drawn as hairlines rather than as a fill that does nothing.
//
// EVERY COLUMN SHOULD FOOT, AND THE CAPTION SHOULD SAY SO. That is not
// enforceable from here, so it is written down instead: a reader who can check
// one arithmetic claim on a screen stops auditing the rest of it. Put the
// sentence in the card you pass as `figures`, under the table.
//
// WHY `headingId` IS REQUIRED AND NOT GENERATED. A <section> with no
// accessible name is not a landmark, so the band would vanish from a screen
// reader's region list — and the obvious fix, useId(), is a hook, which would
// make this component unusable from a Server Component for the sake of saving
// a caller six characters.

import type { ReactNode } from 'react';

export interface BandProps {
  /** The claim. One sentence, computed from the data, not a section label. */
  claim: ReactNode;
  /** The paragraph that makes the claim defensible. */
  note?: ReactNode;
  /**
   * The right column — in practice `<div className="card">` holding a table
   * and its footing caption. Omit it and the band is a claim at full measure.
   */
  figures?: ReactNode;
  /**
   * A full-width slot above the two columns. Both the capacity and the
   * contract mockups put a Banner here: a fact about the whole screen does not
   * belong in a column that is half of an argument.
   */
  lead?: ReactNode;
  /** Extra left-column content under the note — a tag row, a legend, a key. */
  children?: ReactNode;
  /** The id given to the claim, so the section is a named landmark. */
  headingId: string;
  /** Hairlines above and below. Default true; this is the argument band. */
  soft?: boolean;
  /**
   * Match the page's left edge to the nav's. Default true — see `.page-inset`
   * in page.css and DESIGN.md's `wordmark.left === h1.left`. Turn it off only
   * for a band that is not a direct child of the page container.
   */
  inset?: boolean;
  /** Extra classes on the <section>, for a view-local variation. */
  className?: string;
}

export function Band({
  claim,
  note,
  figures,
  lead,
  children,
  headingId,
  soft = true,
  inset = true,
  className,
}: BandProps) {
  const classes = [
    'band',
    soft ? 'band--soft' : null,
    inset ? 'page-inset' : null,
    className ?? null,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <section className={classes} aria-labelledby={headingId}>
      {lead != null ? <div className="band__lead">{lead}</div> : null}
      <div className="band__cols">
        <div>
          <h2 className="band__h" id={headingId}>
            {claim}
          </h2>
          {note != null ? <p className="band__d">{note}</p> : null}
          {children != null ? <div className="band__extra">{children}</div> : null}
        </div>
        {figures != null ? <div>{figures}</div> : null}
      </div>
    </section>
  );
}

export default Band;
