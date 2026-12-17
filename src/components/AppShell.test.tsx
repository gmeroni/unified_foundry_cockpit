// Changing the quarter is a navigation that does not navigate.
//
// The picker sits in the top nav and re-scopes every number on the page. Focus
// does not move, the URL does not change, no heading changes, and the control
// the user is standing on still reports the same role — so to a screen reader
// the only evidence that the entire view was rewritten is a value inside a
// listbox, which is not reliably announced and says nothing about the page
// either way. This file pins the announcement that closes that gap, END TO END:
// a real click on a real option, read out of the real live region. Testing the
// announcer and the handler separately would have proved both halves worked
// while they were wired to nothing.

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { AppShell } from './AppShell';
import { SelectedQuarterProvider } from '@/state/quarter';

// The quarter picker is only interactive on the views the quarter drives, and
// '/demand' also gives the announcement a section name to check.
vi.mock('next/navigation', () => ({ usePathname: () => '/demand' }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

beforeAll(() => {
  // AppShell reads the OS colour preference at mount; jsdom has no matchMedia.
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: false }),
  });
});

function renderShell() {
  return render(
    <SelectedQuarterProvider>
      <AppShell>
        <p>content</p>
      </AppShell>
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

describe('AppShell quarter announcement', () => {
  it('says nothing before the user touches the picker', () => {
    // The live region has to exist from the start (assistive tech observes
    // existing nodes), so "nothing announced" is an empty region, not a missing
    // one — and an indicator that announces on mount would greet every page load
    // with a quarter the user did not pick.
    renderShell();
    expect(screen.getByRole('status')).toHaveTextContent('');
  });

  it('announces the new quarter AND which view it just rewrote', async () => {
    const user = userEvent.setup();
    renderShell();
    await pickAnotherQuarter(user);

    // 'Project Estimates' is the nav label for /demand. Naming the view is the
    // content of the announcement: "Q1 2027" alone tells a user their quarter
    // changed, not that the page under them was rebuilt.
    expect(screen.getByRole('status')).toHaveTextContent(
      /^Q[1-4] 20\d{2} selected\. Project Estimates updated\.$/,
    );
  });

  it('says the quarter out loud rather than reading out its storage key', async () => {
    // 'Q3.26' is a key that happens to be legible. A screen reader voices it as
    // a run of digits — "Q three point two six" — and a polite region is read
    // once, in passing, with no way to go back and look at it.
    const user = userEvent.setup();
    renderShell();
    const key = await pickAnotherQuarter(user);

    expect(key).toMatch(/^Q[1-4]\.\d{2}$/); // the picker still shows the key…
    expect(screen.getByRole('status').textContent).not.toContain(key); // …and it is not what is said
  });

  it('offers no Admin link by default, and one when the server says so', () => {
    // TWO ASSERTIONS AND THE FIRST IS THE IMPORTANT ONE. `isAdmin` defaults to
    // `false`, so a caller that forgets to thread it under-offers rather than
    // over-offers -- and every caller that predates the prop keeps behaving as
    // it did.
    //
    // It is a courtesy, not a boundary: `/admin` decides for itself, above its
    // own store read, so a reader who flips this gets a link to a page that
    // refuses them. That is why there is no test here claiming the absent
    // link protects anything.
    render(
      <SelectedQuarterProvider>
        <AppShell>{null}</AppShell>
      </SelectedQuarterProvider>,
    );
    expect(screen.queryByRole('link', { name: /administration/i })).not.toBeInTheDocument();

    cleanup();

    render(
      <SelectedQuarterProvider>
        <AppShell isAdmin>{null}</AppShell>
      </SelectedQuarterProvider>,
    );
    const link = screen.getByRole('link', { name: /administration/i });
    expect(link).toHaveAttribute('href', '/admin');
  });

  it('theme is three-state: System removes the stored choice and the attribute', async () => {
    const user = userEvent.setup();
    renderShell();
    const select = screen.getByRole('combobox', { name: 'Theme' });

    await user.selectOptions(select, 'dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('ufrm:theme')).toBe('dark');

    await user.selectOptions(select, 'system');
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(localStorage.getItem('ufrm:theme')).toBeNull();
    expect(select).toHaveValue('system');
  });

  it('offers a sign-out link to the logout route', () => {
    renderShell();
    expect(screen.getByRole('link', { name: 'Sign out' })).toHaveAttribute('href', '/auth/logout');
  });

  it('lists the sections in order: the two quarter views, then the portfolio ones', () => {
    // Team replaced the Cockpit and Team Capacity, so `/capacity` is not a link
    // any more (it redirects). Delivery plans leads the portfolio cluster.
    renderShell();
    const nav = screen.getByRole('navigation');
    const links = [...nav.querySelectorAll('a')]
      .map((a) => [a.textContent?.trim(), a.getAttribute('href')])
      .filter(([, href]) => href !== '/admin' && href !== '/auth/logout');
    expect(links).toEqual([
      ['Team', '/'],
      ['Project Estimates', '/demand'],
      ['Delivery plans', '/plans'],
      ['Roadmap', '/roadmap'],
      ['Contract & WOs', '/contract'],
      ['Data & Settings', '/data'],
    ]);
  });
});
