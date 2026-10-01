'use client';

// The catalogue's two pieces of furniture: the invention mark and the specimen
// frame.
//
// A FILE OF THEIR OWN BECAUSE `react-refresh/only-export-components` REFUSES A
// MODULE THAT EXPORTS BOTH. ./blocks.tsx exports the enumeration and a type
// and no components; this exports two components and nothing else. The split
// is the linter's, and the linter is right: Fast Refresh cannot tell which
// half of a mixed module to re-run, and a page that is half-reloaded is worse
// than one that is not reloaded at all.

import type { ReactNode } from 'react';

/**
 * THE MARK. Rendered, not commented.
 *
 * Deliberately NOT a `.ui-banner--caution` and deliberately not red: an
 * invention is not a warning, and spending a semantic ink on "we made this up"
 * is exactly the devaluation the one-hue rule exists to prevent. A keyline, an
 * uppercase label and body ink.
 *
 * THE PREFIX IS NOT EXPORTED, and ./catalogue.test.tsx does not match on it.
 * It matches on `.statecat__invention` and on the invention's own NAME, which
 * is the part that has to be on screen; "An invention · " is decoration, and a
 * test that pinned it would fail on a wording change that broke nothing.
 */
const INVENTION_PREFIX = 'An invention · ';

export function Invention({ what, children }: { what: string; children: ReactNode }) {
  return (
    <p className="statecat__invention">
      <b>
        {INVENTION_PREFIX}
        {what}
      </b>
      {children}
    </p>
  );
}

/** A specimen is not the product, so it is boxed and said to be a specimen. */
export function Specimen({
  caption,
  soft,
  children,
}: {
  caption: string;
  soft?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="statecat__dm">
      <div className={`statecat__dmb${soft === true ? ' statecat__dmb--soft' : ''}`}>{children}</div>
      <p className="statecat__dmc">{caption}</p>
    </div>
  );
}
