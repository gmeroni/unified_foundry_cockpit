// The top bar as the Project Planning pages carry it: the Planning workspace's
// links per grant, one navigation landmark, the current-page marks, theme and
// sign out. The bar itself is src/components/topnav; AppShell.test.tsx covers
// the switcher and the theme rule in depth.

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TimelinesShell } from './TimelinesShell';
import { FINANCIALS_PAGES, NO_GRANTS, type PageGrants } from '@/domain/pages';

let mockPath = '/timelines';
vi.mock('next/navigation', () => ({
  usePathname: () => mockPath,
  useRouter: () => ({ push: vi.fn() }),
}));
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

/**
 * The grants the old two booleans became under migration 0012: a Timelines
 * writer holds Project Planning and Planning settings edit; a cockpit reader
 * holds view on the Financials pages and Delivery Monitor.
 */
function pagesFor(canWrite: boolean, canReadCockpit: boolean): PageGrants {
  const pages: Record<string, string> = { ...NO_GRANTS };
  pages['project_planning'] = canWrite ? 'edit' : 'view';
  if (canWrite) pages['planning_settings'] = 'edit';
  if (canReadCockpit) {
    for (const p of [...FINANCIALS_PAGES, 'delivery_monitor']) pages[p] = 'view';
  }
  return pages as PageGrants;
}

function renderShell(canWrite: boolean, canReadCockpit: boolean, isAdmin = false) {
  return render(
    <TimelinesShell pages={pagesFor(canWrite, canReadCockpit)} isAdmin={isAdmin}>
      <h1>Boards</h1>
    </TimelinesShell>,
  );
}

const navLinks = () =>
  [...screen.getByRole('navigation').querySelectorAll('a')].map((a) => a.textContent?.trim());

describe('TimelinesShell', () => {
  it('has exactly one navigation landmark, named Planning', () => {
    renderShell(true, true);
    expect(screen.getAllByRole('navigation')).toHaveLength(1);
    expect(screen.getByRole('navigation', { name: 'Planning' })).toBeInTheDocument();
  });

  it('a writer with cockpit access sees Delivery Monitor, Project Planning and Settings', () => {
    renderShell(true, true);
    expect(navLinks()).toEqual(['Delivery Monitor', 'Project Planning', 'Settings']);
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      '/timelines/settings',
    );
    // Both workspaces are open to them, so the switcher is a menu.
    expect(screen.getByRole('button', { name: 'Workspace: Planning' })).toBeInTheDocument();
  });

  it('a reader without cockpit access sees Project Planning only, and no switcher menu', () => {
    renderShell(false, false);
    expect(navLinks()).toEqual(['Project Planning']);
    expect(screen.queryByRole('button', { name: /^Workspace:/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Team' })).not.toBeInTheDocument();
  });

  it('a reader with cockpit access gets Delivery Monitor settings, not the people', () => {
    renderShell(false, true);
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      '/plans/settings',
    );
  });

  it('marks Project Planning as the page on /timelines and as a location on a board', () => {
    mockPath = '/timelines';
    renderShell(true, true);
    expect(screen.getByRole('link', { name: 'Project Planning' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    cleanup();
    for (const path of ['/timelines/b1', '/timelines/b1/activity']) {
      mockPath = path;
      renderShell(true, true);
      expect(screen.getByRole('link', { name: 'Project Planning' })).toHaveAttribute(
        'aria-current',
        'location',
      );
      cleanup();
    }
    mockPath = '/timelines/settings';
    renderShell(true, true);
    expect(screen.getByRole('link', { name: 'Project Planning' })).not.toHaveAttribute(
      'aria-current',
    );
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page');
  });

  it('offers Administration to an admin only', () => {
    renderShell(true, true);
    expect(screen.queryByRole('link', { name: /administration/i })).not.toBeInTheDocument();
    cleanup();
    renderShell(true, true, true);
    expect(screen.getByRole('link', { name: /administration/i })).toHaveAttribute('href', '/admin');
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
    await userEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    expect(localStorage.getItem('ufrm:theme')).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('signs out through the SDK route', () => {
    renderShell(true, true);
    expect(screen.getByRole('link', { name: 'Sign out' })).toHaveAttribute('href', '/auth/logout');
  });
});
