// Changing the quarter is a navigation that does not navigate.
//
// The picker re-scopes every number on its page. Focus does not move, the URL
// does not change, no heading changes, and the control the user is standing on
// still reports the same role — so to a screen reader the only evidence that
// the entire view was rewritten is a value inside a listbox, which is not
// reliably announced and says nothing about the page either way. This file pins
// the announcement that closes that gap, END TO END: a real click on a real
// option, read out of the real live region. Testing the announcer and the
// handler separately would have proved both halves worked while they were wired
// to nothing. It moved here from AppShell.test.tsx when the picker left the nav.

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Announcer } from './Announcer';
import { QuarterScope } from './QuarterScope';
import { PageHero } from './ui';
import { SelectedQuarterProvider } from '@/state/quarter';

function renderScope() {
  return render(
    <SelectedQuarterProvider>
      <Announcer />
      <QuarterScope section="Quotations">
        {(scope, scopeKey) => (
          <PageHero scope={scope} scopeKey={scopeKey} eyebrow="8 projects" headline="A claim" />
        )}
      </QuarterScope>
    </SelectedQuarterProvider>,
  );
}

/** Open the picker and choose the first quarter that is not already selected. */
async function pickAnotherQuarter(user: ReturnType<typeof userEvent.setup>): Promise<string> {
  await user.click(screen.getByRole('button', { name: /^Quarter:/ }));
  const options = screen.getAllByRole('option');
  const target = options.find((o) => o.getAttribute('aria-selected') !== 'true');
  if (!target) throw new Error('the seed offers only one quarter; this test needs two');
  const key = target.textContent ?? '';
  await user.click(target);
  return key;
}

describe('QuarterScope announcement', () => {
  it('announces a step button the same way as the grid', async () => {
    const user = userEvent.setup();
    renderScope();
    // The dock twin is inert while the hero is in view, so there is one of each.
    await user.click(screen.getByRole('button', { name: /^Next quarter, / }));
    expect(screen.getByRole('status')).toHaveTextContent(
      /^Q[1-4] 20\d{2} selected\. Quotations updated\.$/,
    );
  });

  it('says nothing before the user touches the picker', () => {
    // The live region has to exist from the start (assistive tech observes
    // existing nodes), so "nothing announced" is an empty region, not a missing
    // one — and an indicator that announces on mount would greet every page load
    // with a quarter the user did not pick.
    renderScope();
    expect(screen.getByRole('status')).toHaveTextContent('');
  });

  it('announces the new quarter AND which view it just rewrote', async () => {
    const user = userEvent.setup();
    renderScope();
    await pickAnotherQuarter(user);

    // 'Quotations' is the nav label for /demand. Naming the view is the
    // content of the announcement: "Q1 2027" alone tells a user their quarter
    // changed, not that the page under them was rebuilt.
    expect(screen.getByRole('status')).toHaveTextContent(
      /^Q[1-4] 20\d{2} selected\. Quotations updated\.$/,
    );
  });

  it('says the quarter out loud rather than reading out its storage key', async () => {
    // 'Q3.26' is a key that happens to be legible. A screen reader voices it as
    // a run of digits — "Q three point two six" — and a polite region is read
    // once, in passing, with no way to go back and look at it.
    const user = userEvent.setup();
    renderScope();
    const key = await pickAnotherQuarter(user);

    expect(key).toMatch(/^Q[1-4]\.\d{2}$/); // the picker still shows the key…
    expect(screen.getByRole('status').textContent).not.toContain(key); // …and it is not what is said
  });

  it("keeps the picker's accessible name", () => {
    renderScope();
    expect(screen.getByRole('button', { name: /^Quarter:/ })).toBeInTheDocument();
  });
});

describe('QuarterScope morph and dock', () => {
  it('leaves the first paint still and animates only after a change', async () => {
    // `.ui-enter` plays on mount, so the figures/headline carry it only once the
    // user has changed quarter; arriving on a page must not animate.
    const user = userEvent.setup();
    renderScope();
    const h1 = () => screen.getByRole('heading', { level: 1 });
    expect(h1()).not.toHaveClass('ui-enter');
    await user.click(screen.getByRole('button', { name: /^Next quarter, / }));
    expect(h1()).toHaveClass('ui-enter');
  });

  it('puts the switch first in the eyebrow row and keeps the dock out of reach', () => {
    const { container } = renderScope();
    const row = container.querySelector('.hero__eyebrow');
    expect(row?.firstElementChild).toHaveClass('scope');
    expect(row).toHaveTextContent('8 projects');
    // Not docked (no IntersectionObserver in jsdom, and the hero is in view):
    // the twin is out of the tab order and the accessibility tree.
    const dock = container.querySelector('.scope-dock');
    expect(dock).toHaveAttribute('aria-hidden', 'true');
    expect(dock).toHaveAttribute('inert');
    expect(screen.getAllByRole('button', { name: /^Quarter: / })).toHaveLength(1);
  });

  it('renders a bare row when there is no hero', () => {
    render(
      <SelectedQuarterProvider>
        <QuarterScope section="Team" />
      </SelectedQuarterProvider>,
    );
    expect(screen.getByRole('button', { name: /^Quarter: Q\d 20\d{2}$/ })).toBeInTheDocument();
  });
});
