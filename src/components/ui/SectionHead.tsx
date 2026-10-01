// SectionHead — the label above an instrument, and the caption below it.
//
// Three elements and eleven lines of CSS, extracted because every screen in
// this direction has at least one and because a view agent who has to invent
// one invents it at a different size. It is the PRODUCT language: 600 weight,
// --fs-lg, small and solid. The hero's h1 is 300 and large. DESIGN.md's type
// section is explicit that those are a TITLE and a LABEL rather than two sizes
// of one voice — 300 at 14–20px in a dense grid is not editorial, it is faint.
//
// THE CAPTION IS A SEPARATE EXPORT AND GOES BELOW THE INSTRUMENT, not in the
// head, because it is what a reader checks AFTER looking. The Cockpit's reads
// "Cover is grey wherever the quarter gap is inside tolerance, however low the
// percentage looks — 0% of 0.3 FTE is not a decision." That sentence is
// useless above the grid and load-bearing under it.

import type { ReactNode } from 'react';

export interface SectionHeadProps {
  /** Sentence case. DESIGN.md rule 7. */
  title: ReactNode;
  /** One line of scope or method, directly under the title. */
  note?: ReactNode;
  /** Rendered as an <h2> by default; pass 'h3' under another heading. */
  as?: 'h2' | 'h3';
  /** Set when something needs to point at this heading by id. */
  id?: string;
}

export function SectionHead({ title, note, as: Tag = 'h2', id }: SectionHeadProps) {
  return (
    <div className="sect">
      <Tag className="sect__t" id={id}>
        {title}
      </Tag>
      {note != null ? <p className="sect__d">{note}</p> : null}
    </div>
  );
}

export interface SectionCaptionProps {
  children: ReactNode;
}

/** The footing note under an instrument. Capped at 92ch by the sheet. */
export function SectionCaption({ children }: SectionCaptionProps) {
  return <p className="sect__cap">{children}</p>;
}

export default SectionHead;
