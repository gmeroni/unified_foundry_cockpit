// Shelving a project, and sliding one to a later start.
//
// Three behaviours the store tests cannot reach, because they are about what
// the PAGE does with the flags rather than what the store writes:
//
//   1. an archived project leaves the working list and lands on a shelf that
//      is closed by default, but is still reachable and still searchable;
//   2. the shelf offers the way back WITHOUT expanding the card, because the
//      cards in it render collapsed and a recovery action nobody finds is not
//      a recovery action;
//   3. the shift dialog NAMES the Work Order assignments that stop applying.
//      The shift deliberately leaves `woByQuarter` alone (contracting work
//      that starts later is a decision, not a consequence of a date) — so the
//      only thing standing between that choice and a euro quietly moving from
//      contracted to pipeline is this warning.

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SelectedQuarterProvider } from '@/state/quarter';
import { useStore } from '@/state/store';
import { Demand } from './index';

const s = () => useStore.getState();

// jsdom ships no layout and therefore no scrollIntoView; "Add project" calls it.
const noScroll = () => {};
beforeAll(() => {
  Element.prototype.scrollIntoView = noScroll;
});
afterAll(() => {
  delete (Element.prototype as unknown as Record<string, unknown>).scrollIntoView;
});

beforeEach(() => {
  s().resetToSeed();
});

function renderDemand() {
  return render(
    <SelectedQuarterProvider>
      <Demand />
    </SelectedQuarterProvider>,
  );
}

const shelf = () => document.querySelector<HTMLElement>('.dm-sect--archived');

/**
 * Open an expanded card's kebab. Shift, Archive and Remove live behind it.
 *
 * They were six equally loud icon buttons in the header; only the description
 * and Duplicate stayed out. The names below are the MENU's, so a query for the
 * old `'Archive project'` button now fails on the role as well as on visibility
 * — which is the point: it cannot be fixed by opening the menu alone.
 */
async function openCardMenu(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole('button', { name: `More actions for ${name}` }));
}

describe('the archived shelf', () => {
  it('is absent entirely until something is archived', () => {
    renderDemand();
    expect(shelf()).toBeNull();
  });

  it('takes the project off the working list and onto a shelf that starts closed', async () => {
    const user = userEvent.setup();
    const victim = s().data.projects[0]!;
    const liveCount = s().data.projects.length;

    s().setProjectArchived(victim.id, true);
    renderDemand();

    // Gone from the list above...
    expect(
      screen.queryByRole('button', { name: `Details for ${victim.name}`, expanded: false }),
    ).toBeNull();

    // ...and the denominator knows it: M counts what the page can show.
    expect(screen.getByText(`${liveCount - 1} of ${liveCount - 1}`)).toBeTruthy();

    // The shelf exists, says how many, and has not rendered the card yet.
    const region = shelf()!;
    expect(region).toBeTruthy();
    const disclosure = within(region).getByRole('button', { name: /archived/i });
    expect(disclosure.getAttribute('aria-expanded')).toBe('false');
    expect(within(region).queryByText(victim.name)).toBeNull();

    await user.click(disclosure);
    expect(disclosure.getAttribute('aria-expanded')).toBe('true');
    expect(within(region).getByText(victim.name)).toBeTruthy();
  });

  it('offers Unarchive on the collapsed card, and the project comes straight back', async () => {
    const user = userEvent.setup();
    const victim = s().data.projects[0]!;
    s().setProjectArchived(victim.id, true);
    renderDemand();

    await user.click(within(shelf()!).getByRole('button', { name: /archived/i }));
    // No expanding of the card first — the button is on the collapsed row.
    await user.click(screen.getByRole('button', { name: `Unarchive ${victim.name}` }));

    expect(s().data.projects.find((p) => p.id === victim.id)!.archived).toBe(false);
    expect(shelf()).toBeNull();
    expect(
      screen.getByRole('button', { name: `Details for ${victim.name}`, expanded: false }),
    ).toBeTruthy();
  });

  it('renders its cards COLLAPSED, however the project got there', async () => {
    // You reach the Archive button by expanding the card, so the project is
    // never in `collapsedIds` when it arrives -- sharing that set would land it
    // on the shelf fully open, grid and all.
    const user = userEvent.setup();
    const victim = s().data.projects[0]!;
    renderDemand();

    await user.click(
      screen.getByRole('button', { name: `Details for ${victim.name}`, expanded: false }),
    );
    await openCardMenu(user, victim.name);
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Archive' }));
    await user.click(within(shelf()!).getByRole('button', { name: /archived/i }));

    // Collapsed: the row offers Expand, and the estimate grid is not mounted.
    expect(
      within(shelf()!).getByRole('button', { name: `Details for ${victim.name}`, expanded: false }),
    ).toBeTruthy();
    // No kebab on a collapsed card, and therefore no way into the actions —
    // stronger than the old "the Archive button is absent", and the same claim.
    expect(
      within(shelf()!).queryByRole('button', { name: `More actions for ${victim.name}` }),
    ).toBeNull();
    expect(screen.queryByRole('menuitemcheckbox')).toBeNull();

    // ...and it still expands on demand, from its own state.
    await user.click(
      within(shelf()!).getByRole('button', { name: `Details for ${victim.name}`, expanded: false }),
    );
    expect(
      within(shelf()!).getByRole('button', { name: `Details for ${victim.name}`, expanded: true }),
    ).toBeTruthy();
  });

  it('is still found by search, which is what keeps shelved from meaning lost', async () => {
    const user = userEvent.setup();
    const victim = s().data.projects[0]!;
    s().setProjectArchived(victim.id, true);
    renderDemand();

    const search = screen.getByRole('searchbox', { name: /search projects/i });

    // waitFor rather than findBy on a captured node: the search box is
    // debounced (SEARCH_DEBOUNCE_MS), so every assertion here is about a state
    // the page reaches a moment LATER, and a reference taken before the
    // debounce settles is a reference to the previous render.
    await user.type(search, victim.name);
    await waitFor(() => expect(shelf()).not.toBeNull());
    await user.click(within(shelf()!).getByRole('button', { name: /archived/i }));
    expect(within(shelf()!).getByText(victim.name)).toBeTruthy();

    // A query that matches nothing empties the shelf rather than ignoring it.
    await user.clear(search);
    await user.type(search, 'zzzznomatch');
    await waitFor(() => expect(shelf()).toBeNull());
  });
});

describe('Add project', () => {
  it('starts the new project on the quarter the page is showing', async () => {
    const user = userEvent.setup();
    renderDemand();

    // Move off the seed quarter first, or the default and the selection agree
    // and the test proves nothing.
    await user.click(screen.getAllByRole('button', { name: 'Add project' })[0]!);

    const created = [...s().data.projects].sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    )[0]!;
    expect(created.estimateMonths).toEqual(['2026-07', '2026-08', '2026-09']); // Q3.26, selected
  });
});

describe('the shift dialog', () => {
  /** Open the shift dialog on a seeded project, returning its name. */
  async function openShift(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(screen.getByRole('button', { name: `Details for ${name}`, expanded: false }));
    await openCardMenu(user, name);
    await user.click(screen.getByRole('menuitem', { name: 'Shift months' }));
  }

  it('escapes the project card, which is a containing block for position:fixed', async () => {
    // `.project-card` carries `backdrop-filter`, and that makes it the
    // containing block for a fixed-position descendant -- so an in-card dialog
    // had `inset: 0` resolve to the CARD, not the viewport. Measured at a 720px
    // viewport before the portal: backdrop 198..866, and this dialog (the
    // tallest of the three the card mounts) put its confirm button at 790.
    // jsdom has no layout, so the geometry cannot be asserted here; the
    // structural fact that produced it can.
    const user = userEvent.setup();
    const target = s().data.projects[0]!;
    renderDemand();
    await openShift(user, target.name);

    const backdrop = document.querySelector('.ui-modal__backdrop')!;
    expect(backdrop.parentElement).toBe(document.body);
    expect(backdrop.closest('.project-card')).toBeNull();
  });

  it('previews the new range and moves the horizon and its cells together', async () => {
    const user = userEvent.setup();
    const target = s().data.projects.find(
      (p) => Object.keys(p.woByQuarter).length === 0 && p.estimateMonths.includes('2026-07'),
    )!;
    renderDemand();
    await openShift(user, target.name);

    // Sep 26 -> Jan 27 on a Jul–Sep project is +4.
    await user.selectOptions(screen.getByRole('combobox', { name: /new start month/i }), '2026-11');
    expect(screen.getByText('4 months later')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Shift' }));

    const after = s().data.projects.find((p) => p.id === target.id)!;
    expect(after.estimateMonths).toEqual(['2026-11', '2026-12', '2027-01']);
  });

  it('names the Work Order assignment that stops applying, and does not move it', async () => {
    const user = userEvent.setup();
    const contracted = s().data.projects.find((p) => p.woByQuarter['Q3.26'])!;
    const code = contracted.woByQuarter['Q3.26']!;
    renderDemand();
    await openShift(user, contracted.name);

    await user.selectOptions(screen.getByRole('combobox', { name: /new start month/i }), '2027-01');

    const note = screen.getByRole('note');
    expect(note.textContent).toContain('Q3.26');
    expect(note.textContent).toContain(code);
    expect(note.textContent).toMatch(/pipeline/i);

    await user.click(screen.getByRole('button', { name: 'Shift' }));

    // Left exactly as it was — the warning is the whole intervention.
    expect(s().data.projects.find((p) => p.id === contracted.id)!.woByQuarter).toEqual(
      contracted.woByQuarter,
    );
  });

  it('says nothing about Work Orders when a whole-quarter shift keeps them valid', async () => {
    const user = userEvent.setup();
    const contracted = s().data.projects.find((p) => p.woByQuarter['Q3.26'])!;
    renderDemand();
    await openShift(user, contracted.name);

    // The default selection is the current start: no shift, no warning.
    expect(screen.queryByRole('note')).toBeNull();
    expect(screen.getByRole('button', { name: 'Shift' })).toBeDisabled();
  });
});
