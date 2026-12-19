// The Timelines top bar: links per role, one navigation landmark, the current-page
// marks, theme and sign out.

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TimelinesShell } from './TimelinesShell';

let mockPath = '/timelines';
vi.mock('next/navigation', () => ({ usePathname: () => mockPath }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: false }),
  });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

function renderShell(canWrite: boolean, canReadCockpit: boolean) {
  return render(
    <TimelinesShell canWrite={canWrite} canReadCockpit={canReadCockpit}>
      <h1>Boards</h1>
    </TimelinesShell>,
  );
}

describe('TimelinesShell', () => {
  it('has exactly one navigation landmark, named Timelines', () => {
    renderShell(true, true);
    expect(screen.getAllByRole('navigation')).toHaveLength(1);
    expect(screen.getByRole('navigation', { name: 'Timelines' })).toBeInTheDocument();
  });

  it('a writer with cockpit access sees Boards, People and Cockpit', () => {
    renderShell(true, true);
    const nav = screen.getByRole('navigation');
    expect(nav.querySelector('a[href="/timelines"]')).toHaveTextContent('Boards');
    expect(nav.querySelector('a[href="/timelines/people"]')).toHaveTextContent('People');
    expect(screen.getByRole('link', { name: 'Cockpit' })).toHaveAttribute('href', '/');
  });

  it('a reader without cockpit access sees Boards only', () => {
    renderShell(false, false);
    expect(screen.getByRole('link', { name: 'Boards' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'People' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Cockpit' })).not.toBeInTheDocument();
  });

  it('a reader with cockpit access gets Cockpit but not People', () => {
    renderShell(false, true);
    expect(screen.queryByRole('link', { name: 'People' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cockpit' })).toBeInTheDocument();
  });

  it('marks Boards as the current page on /timelines and as a location on a board', () => {
    mockPath = '/timelines';
    renderShell(true, true);
    expect(screen.getByRole('link', { name: 'Boards' })).toHaveAttribute('aria-current', 'page');
    cleanup();
    mockPath = '/timelines/b1';
    renderShell(true, true);
    expect(screen.getByRole('link', { name: 'Boards' })).toHaveAttribute(
      'aria-current',
      'location',
    );
    cleanup();
    mockPath = '/timelines/b1/activity';
    renderShell(true, true);
    expect(screen.getByRole('link', { name: 'Boards' })).toHaveAttribute(
      'aria-current',
      'location',
    );
    cleanup();
    mockPath = '/timelines/people';
    renderShell(true, true);
    expect(screen.getByRole('link', { name: 'Boards' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'People' })).toHaveAttribute('aria-current', 'page');
  });

  it('renders the page in main and offers a skip link', () => {
    mockPath = '/timelines';
    renderShell(true, true);
    expect(screen.getByRole('main')).toContainElement(
      screen.getByRole('heading', { name: 'Boards' }),
    );
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#main');
  });

  it('stores the theme under the cockpit\u2019s key', async () => {
    mockPath = '/timelines';
    renderShell(true, true);
    await userEvent.selectOptions(screen.getByLabelText('Theme'), 'dark');
    expect(localStorage.getItem('ufrm:theme')).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('signs out through the SDK route', () => {
    renderShell(true, true);
    expect(screen.getByRole('link', { name: 'Sign out' })).toHaveAttribute('href', '/auth/logout');
  });
});
