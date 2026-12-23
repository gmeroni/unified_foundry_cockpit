// The furniture this screen repeats five times, and the two things it draws
// that the shared primitives deliberately do not model.
//
// A READ-ONLY VALUE AND A DISABLED CONTROL ARE DIFFERENT OBJECTS, and Carbon
// conflates them. A read-only value is a fact you may copy; a disabled control
// is one you may not use YET. So `ReadValue` loses its box entirely and keeps
// FULL ink, and a disabled control (`.ui-field:disabled`, `.ui-btn:disabled`)
// keeps its box and loses its ink. Drawing a fact as a greyed input promises
// "you may edit this later", which is false — components/ui/Field.tsx says the
// same thing in as many words and refuses to ship a `readonly` state for it.
//
// A DISABLED CONTROL IS WCAG-EXEMPT, SO NO GATE WILL EVER LOOK AT ONE. 1.4.3
// exempts an inactive component outright and design/contrast.mjs skips
// `[disabled]`. This screen has the largest concentration of them in the app,
// so every one of them is paired with a `ControlNote` that says in words what
// would switch it back on — because a control whose only state is "grey" has
// told the reader nothing, and the grey is the one pixel nothing measures.
//
// THE PANEL IS NUMBERED AND THE NUMBER IS AN ANCHOR. Its id is the `#id` a link
// opens it by (panelState.tsx), and the number and title come from the `PANELS`
// array in dataModel.ts, so the order cannot drift from the list.
//
// EVERY PANEL ON THIS PAGE COLLAPSES, and the header is the disclosure: a <button
// aria-expanded aria-controls> inside the <h3> (the accessible accordion
// pattern), a one-line summary beside it that says what the panel holds while it
// is shut, and a chevron that turns. Open state, its memory and the links that
// open a panel live in panelState.tsx; the summaries are computed in
// dataModel.ts. The description, the body and the footnote all sit inside the
// Collapse, so a closed panel is one row.
//
// OPEN, A WIDE PANEL IS TWO REGIONS. `.dpanel__in` puts the description and the
// footnote in a left column and the controls in a right one from 1400 (data.css),
// and the header's number-and-title sits over the left column and its summary
// over the right, so six closed panels read as a two-column list. The DOM order
// stays description, controls, footnote — the order a screen reader and the
// stacked layout read them in; only the grid places the footnote under the
// description.
//
// ONE PANEL IS HOSTED ELSEWHERE, and the type says so. The DevOps conversion is
// built from this furniture but renders on Delivery Monitor's settings page
// (/plans/settings), where there is no list to be numbered in. A panel whose id is
// not in PANELS must bring its own `title` (an unknown id without one is a compile
// error) and draws no number. Its heading is an <h2>, not an <h3>: on that page
// it sits straight under the h1, with no band claim between them.

import type { ReactNode } from 'react';
import { Collapse, ChevronIcon } from '@/components/ui';
import { PANELS, type PanelId } from './dataModel';
import { usePanels } from './panelContext';

/** A panel of this page, titled and numbered by PANELS, or one hosted on another page. */
type PanelHead = { id: PanelId; title?: never } | { id: string; title: string };

export type PanelProps = PanelHead & {
  /** What the panel is for, in product voice. Two or three sentences. */
  description: ReactNode;
  /** The closing note. Computed in dataModel.ts, never written here. */
  footnote?: ReactNode;
  children: ReactNode;
};

export function Panel({ id, title, description, footnote, children }: PanelProps) {
  const meta = PANELS.find((p) => p.id === id);
  const panels = usePanels();
  const headingId = `panel-${id}-h`;
  const bodyId = `panel-${id}-b`;
  const summaryId = `panel-${id}-s`;
  const Heading = meta ? 'h3' : 'h2';
  const name = title ?? meta?.title;

  const body = (
    <>
      <p className="dpanel__d">{description}</p>
      <div className="dpanel__b">{children}</div>
      {footnote != null ? <p className="dpanel__f">{footnote}</p> : null}
    </>
  );

  // Hosted elsewhere, or mounted alone: open, no toggle (see panelState.tsx).
  if (!meta || !panels) {
    return (
      <section className="card dpanel" id={id} aria-labelledby={headingId}>
        <div className="dpanel__h">
          {meta ? (
            <span className="dpanel__n num" aria-hidden="true">
              {meta.n}
            </span>
          ) : null}
          <div>
            <Heading className="dpanel__t" id={headingId}>
              {name}
            </Heading>
          </div>
        </div>
        {body}
      </section>
    );
  }

  const open = panels.isOpen(id);
  return (
    <section
      className={`card dpanel dpanel--collapsible${open ? ' is-open' : ''}`}
      id={id}
      aria-labelledby={headingId}
    >
      <div className="dpanel__h">
        <div className="dpanel__id">
          <span className="dpanel__n num" aria-hidden="true">
            {meta.n}
          </span>
          {/* THE HEADING CONTAINS THE BUTTON, and the button holds only the title:
              the heading's name stays exactly "Work Order registry" open or
              closed (the e2e landmark), and the summary is read as the button's
              description rather than glued into its name. The button's ::after
              stretches over the whole header, so the row is the target. */}
          <Heading className="dpanel__t" id={headingId}>
            <button
              type="button"
              className="dpanel__tg"
              aria-expanded={open}
              aria-controls={bodyId}
              aria-describedby={summaryId}
              onClick={() => panels.toggle(id as PanelId)}
            >
              {name}
            </button>
          </Heading>
        </div>
        <span className="dpanel__s" id={summaryId}>
          {panels.summaries[id as PanelId]}
        </span>
        <span className="dpanel__c" aria-hidden="true">
          <ChevronIcon dir="down" size={16} />
        </span>
      </div>
      <Collapse open={open} id={bodyId} className="dpanel__wrap">
        <div className="dpanel__in">{body}</div>
      </Collapse>
    </section>
  );
}

export interface ReadValueProps {
  label: ReactNode;
  /** The fact. Full ink, no box — see the header. */
  children: ReactNode;
  /** A line under it, same register as a field's help text. */
  help?: ReactNode;
  /** Set the value in the mono tabular face. */
  numeric?: boolean;
  /** Fill the column. */
  block?: boolean;
}

/**
 * A value that is not a control.
 *
 * NO `aria-readonly`, NO `tabindex`, NO INPUT. There is nothing here to
 * operate, so it is prose with a label — which is also what makes it reachable
 * as text rather than skipped as an unlabelled form field. The hairline under
 * it is the only thing it borrows from a field, and it is what keeps a row of
 * values and a row of fields on one baseline grid.
 */
export function ReadValue({ label, children, help, numeric, block }: ReadValueProps) {
  return (
    <div className={`dro${block ? ' dro--block' : ''}`}>
      <span className="dro__k">{label}</span>
      <span className={`dro__v${numeric ? ' num' : ''}`}>{children}</span>
      {help != null ? <span className="dro__h">{help}</span> : null}
    </div>
  );
}

export interface ControlNoteProps {
  /** True when the control this annotates is inert. */
  off?: boolean;
  /** So the control can point `aria-describedby` at it. */
  id?: string;
  children: ReactNode;
}

/**
 * The sentence under a control that is switched off.
 *
 * IT IS NOT A CHIP. The mockup annotates each forced state with a `.tag--quiet`
 * pill ("disabled", "read-only", "focus, forced"), which is right for a board
 * demonstrating seven states at once and wrong for an application: a pill
 * saying "disabled" beside a grey button is the same information twice, in the
 * least useful words. What a reader needs is the REASON, and the reason is
 * different for every one of them.
 */
export function ControlNote({ off, id, children }: ControlNoteProps) {
  return (
    <p className={`dnote${off ? ' dnote--off' : ''}`} id={id}>
      {children}
    </p>
  );
}

export default Panel;
