// The top nav: its links, its theme control, and what it no longer carries.
//
// THE QUARTER PICKER IS NOT HERE. It rendered in the first cluster on two routes
// and not on the other four, so every link after it moved when you changed
// page. It lives in Team and Project Estimates now (QuarterScope.tsx, whose own
// test pins the announcement), and the bar is the same on every route.

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { AppShell } from './AppShell';
import { SelectedQuarterProvider } from '@/state/quarter';

// The path is mutable so a test can prove the bar does not depend on it.
let mockPath = '/demand';
vi.mock('next/navigation', () => ({ usePathname: () => mockPath }));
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

describe('AppShell', () => {
  it('has no quarter picker, on any route', () => {
    // The nav must be identical everywhere: a control present on two routes of
    // six is what moved every following link by 132px.
    for (const path of ['/', '/demand', '/plans', '/roadmap', '/contract', '/data']) {
      mockPath = path;
      renderShell();
      expect(screen.queryByRole('button', { name: /^Quarter:/ })).not.toBeInTheDocument();
      cleanup();
    }
  });

  it('renders the same links and landmark whichever route is active', () => {
    const shape = (path: string) => {
      mockPath = path;
      renderShell();
      const out = [...screen.getByRole('navigation').querySelectorAll('a, button')].map((e) =>
        e.textContent?.trim(),
      );
      cleanup();
      return out;
    };
    expect(shape('/demand')).toEqual(shape('/plans'));
    expect(shape('/')).toEqual(shape('/data'));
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

  it('offers a Timelines link only when told, inside the tools cluster and not a second nav', () => {
    render(
      <SelectedQuarterProvider>
        <AppShell>{null}</AppShell>
      </SelectedQuarterProvider>,
    );
    expect(screen.queryByRole('link', { name: 'Timelines' })).not.toBeInTheDocument();

    cleanup();

    render(
      <SelectedQuarterProvider>
        <AppShell canSeeTimelines>{null}</AppShell>
      </SelectedQuarterProvider>,
    );
    expect(screen.getByRole('link', { name: 'Timelines' })).toHaveAttribute('href', '/timelines');
    // One navigation landmark, whatever the links offered.
    expect(screen.getAllByRole('navigation')).toHaveLength(1);
    // And not an Admin link just because Timelines is offered.
    expect(screen.queryByRole('link', { name: /administration/i })).not.toBeInTheDocument();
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
