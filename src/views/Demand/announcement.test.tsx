// The Demand filter rewrites the page, and used to do it in silence.
//
// Changing the dropdown replaces the entire list of project cards while focus
// stays on the <select>. A sighted user watches the page redraw; a screen-reader
// user is told the option they picked and nothing about the several thousand
// pixels of content that just changed underneath them. The count beside the
// control is the answer — it is already the thing a sighted user glances at —
// and this file pins that it reaches the live region.
//
// THE HARD HALF IS THE SECOND TEST. Announcing on a filter change is easy;
// announcing ONLY on a filter change is not, because the same count moves on its
// own every time a project is added or an estimate crosses the quarter boundary.
// An announcer that fires on the count would interrupt a screen-reader user
// mid-sentence while they type into a grid.

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Announcer } from '@/components/Announcer';
import { SelectedQuarterProvider } from '@/state/quarter';
import { Demand } from './index';

// jsdom does no layout, so it ships no scrollIntoView. "Add project" scrolls the
// new card into view, and without this the third test fails inside an effect
// that has nothing to do with what it is asserting.
const noScroll = () => {};
beforeAll(() => {
  Element.prototype.scrollIntoView = noScroll;
});
afterAll(() => {
  delete (Element.prototype as unknown as Record<string, unknown>).scrollIntoView;
});

function renderDemand() {
  return render(
    <SelectedQuarterProvider>
      <Announcer />
      <Demand />
    </SelectedQuarterProvider>,
  );
}

describe('Demand filter announcement', () => {
  it('announces the new filter and how much of the list survived it', async () => {
    const user = userEvent.setup();
    renderDemand();
    const region = screen.getByRole('status');
    expect(region).toHaveTextContent('');

    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter projects' }), 'descoped');

    // The filter's own label, then the count — payload first, because a polite
    // region is read in passing and the leading words are the ones that survive.
    expect(region).toHaveTextContent(/^Descoped\. Showing \d+ of \d+ projects?\.$/);
  });

  it('says the same numbers the sighted user is looking at', async () => {
    // PARITY, which is the actual requirement. The header renders "2 of 8" next
    // to the dropdown, and the announcement has to be that and not a second,
    // separately-derived count that can drift from it — a filtered count is easy
    // to compute twice and get subtly different, because the quarter scope
    // narrows the numerator and not the denominator.
    const user = userEvent.setup();
    renderDemand();

    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter projects' }), 'descoped');
    const onScreen = screen.getByText(/^\d+ of \d+$/).textContent ?? '';

    expect(onScreen).toMatch(/^\d+ of \d+$/);
    expect(screen.getByRole('status')).toHaveTextContent(`Showing ${onScreen} project`);
  });

  it('stays SILENT when the count moves on its own', async () => {
    // "Add project" changes the number of cards without changing the filter —
    // it calls setFilter(FILTER_ALL) and the filter is already 'all', so this is
    // exactly the case an effect keyed on the count would get wrong. Editing an
    // estimate does the same thing dozens of times a minute.
    const user = userEvent.setup();
    renderDemand();
    const region = screen.getByRole('status');

    const before = screen.getByText(/^\d+ of \d+$/).textContent;
    await user.click(screen.getByRole('button', { name: 'Add project' }));

    // The count really did move…
    expect(screen.getByText(/^\d+ of \d+$/).textContent).not.toBe(before);
    // …and nothing was said about it.
    expect(region).toHaveTextContent('');
  });
});
