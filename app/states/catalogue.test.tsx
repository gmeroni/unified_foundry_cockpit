// The catalogue is a development-only route, so this file is the thing that
// looks at it on an ordinary day.
//
// WHY IT EXISTS AT ALL. `/states` answers 404 in a production build, which
// raises a fair objection: a surface nothing asserts on is a surface that is
// read once, by whoever built it, and then rots. The answer is not to delete
// the route -- it is the only place four of these states can be reached
// without taking a database down -- but to make the suite read it every run.
//
// IT ASSERTS AGAINST `CATALOGUE`, NOT AGAINST A LIST OF ITS OWN. The page maps
// over that export and so does this file, so a tenth state cannot ship with
// both green and the catalogue quietly one short. The expectations ARE the
// enumeration.
//
// WITH ONE DELIBERATE EXCEPTION, and it is the important assertion in the
// file: `STRIPE_HAS_NO` is hardcoded. That set is a fact about STRIPE'S
// published inventory, not about this repo, so reading it from ./catalogue.tsx
// would produce a test that agrees with whatever the page happens to say --
// which is exactly the failure the invention labels exist to prevent. If
// somebody deletes a label, the data-driven half stays green and this half
// does not.

import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOGUE } from './blocks';
import { StatesCatalogue } from './catalogue';

/**
 * Every invention mark on the page, as text.
 *
 * BY CLASS, WHICH IS LOWER-LEVEL THAN THIS FILE OTHERWISE GOES, and the
 * reason is that the mark has no role and must not acquire one: it is a
 * paragraph of prose, not an alert, and giving it `role="note"` to make it
 * queryable would be a test changing a product's accessibility tree for its
 * own convenience. `.statecat__invention` is the mark's identity in
 * app/states.css and the thing a reader sees is the box it draws.
 *
 * It deliberately does NOT match the "An invention · " prefix. That string is
 * decoration; the load-bearing part is the NAME of the thing that was
 * invented, which is what `CATALOGUE` carries and what a reader has to be
 * told.
 */
function marks(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('.statecat__invention')).map(
    (node) => node.textContent ?? '',
  );
}

/**
 * The four things this direction draws that the Stripe Apps inventory does not
 * contain. DESIGN.md's "Components" section is the source; the strings are the
 * `invention` values the page is required to carry.
 *
 * NOT READ FROM `CATALOGUE`. See the header.
 */
const STRIPE_HAS_NO = [
  'the success register',
  'the empty state',
  'the loading skeleton',
  'the destructive register',
] as const;

describe('the states catalogue', () => {
  // The two `RouteError` specimens are client-rendered throws with no digest,
  // so the component does the one thing it exists to do and writes the real
  // cause to this browser's console -- twice, per render, five times over.
  // Silenced rather than suppressed in the component: the logging is correct
  // and it is the only record a client throw ever gets.
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders every block in the enumeration, by number and by name', () => {
    render(<StatesCatalogue />);
    for (const block of CATALOGUE) {
      // The heading rather than the text, so a block whose title appears only
      // inside somebody else's prose does not count as drawn.
      expect(
        screen.getByRole('heading', { level: 2, name: block.title }),
        `block ${block.n} (${block.title}) is in CATALOGUE and not on the page`,
      ).toBeInTheDocument();
    }
  });

  it('marks every invention in the enumeration ON THE PAGE, not only in the data', () => {
    const { container } = render(<StatesCatalogue />);
    const invented = CATALOGUE.flatMap((block) =>
      block.invention === null ? [] : [{ title: block.title, what: block.invention }],
    );
    const rendered = marks(container);
    for (const { title, what } of invented) {
      expect(
        rendered.some((text) => text.includes(what)),
        `${title} declares the invention "${what}" and the page does not name it`,
      ).toBe(true);
    }
    // AND NO MORE THAN THOSE, which is the half that catches a mark copied
    // onto a block that did not invent anything -- a label that appears
    // everywhere means nothing, the same way a banner on every row does.
    expect(rendered).toHaveLength(invented.length);
  });

  it('labels the four things Stripe does not publish, and the page says how many', () => {
    const { container } = render(<StatesCatalogue />);
    const rendered = marks(container);
    for (const what of STRIPE_HAS_NO) {
      expect(
        rendered.some((text) => text.includes(what)),
        `"${what}" is not in the Stripe Apps inventory and this page does not say so`,
      ).toBe(true);
    }
    // The lede states a count. It is computed from CATALOGUE rather than
    // typed, and this is what stops the two drifting -- a sentence asserting a
    // number beside the list that contains it is a correctness surface, which
    // is a rule this repo learned on the Cockpit's generated prose.
    expect(
      screen.getByText(
        new RegExp(`${STRIPE_HAS_NO.length} of the ${CATALOGUE.length} blocks below`),
      ),
    ).toBeInTheDocument();
  });

  it('gives the refusal specimen no control at all, which is the one deliberate absence', () => {
    // "Not allowed is the only one with no action -- offering a button that
    // cannot work is worse than offering nothing." The banner is the specimen
    // of app/save-refusal.tsx, and the thing most likely to be "improved" by
    // somebody adding a Sign in link that cannot help a signed-in viewer.
    render(<StatesCatalogue />);
    const banner = screen.getByText(/Not allowed — your last edit was not saved/).closest('.ui-banner');
    expect(banner).not.toBeNull();
    expect(within(banner as HTMLElement).queryByRole('link')).toBeNull();
    expect(within(banner as HTMLElement).queryByRole('button')).toBeNull();
  });

  it('draws the real components rather than a picture of them', () => {
    // One string from each of the five real components the page mounts. If any
    // of them stops rendering -- a changed prop contract, a thrown hook -- this
    // fails here rather than on a route nobody opens.
    render(<StatesCatalogue />);
    // RouteError, twice, with the two copies that depend on `assureDataIsSafe`.
    expect(screen.getByText(/Team Capacity hit a bug/)).toBeInTheDocument();
    expect(screen.getAllByText(/autosave keeps running underneath it/).length).toBeGreaterThan(0);
    expect(screen.getByText(/This page hit a bug/)).toBeInTheDocument();
    // BootFailed, including the one remedy sentence this repo wrote.
    expect(screen.getByText(/The cockpit did not open/)).toBeInTheDocument();
    expect(screen.getByText(/npm run push:live/)).toBeInTheDocument();
    // BootPending's live region. The skeleton bars are aria-hidden, so the
    // words are the only thing a reader is given and the only thing to assert.
    //
    // BY ROLE AND NOT BY TEXT, because the specimen's own caption quotes the
    // same sentence -- a `getByText` here found two nodes and failed, which is
    // the catalogue being a page about itself. The `role="status"` is the one
    // that belongs to the component.
    // Matched on BOTH the text and the role, and it needs both: the specimen's
    // own caption quotes this sentence, and block 09's caution Banner is also
    // a `role="status"`. Either query alone finds two nodes and fails, which
    // is what a page about its own states does to a naive selector.
    expect(
      screen.getByText(/Loading the project store/, { selector: '[role="status"]' }),
    ).toBeInTheDocument();
    // AccessRefused and AccessUnavailable.
    expect(screen.getByText(/This one needs a different role/)).toBeInTheDocument();
    expect(screen.getByText(/This page could not be checked/)).toBeInTheDocument();
    // NotFound.
    expect(screen.getByText(/No such view/)).toBeInTheDocument();
    // EmptyState.
    expect(screen.getByText(/Every skill is inside tolerance/)).toBeInTheDocument();
  });
});
