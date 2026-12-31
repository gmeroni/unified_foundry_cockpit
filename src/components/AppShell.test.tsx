// The top bar as the cockpit pages carry it: the workspace switcher, each
// workspace's links, the icon tools, and what it no longer carries.
//
// THE QUARTER PICKER IS NOT HERE. It rendered on two routes and not on the
// others, so every link after it moved when you changed page. It lives in Team
// and Quotations now (QuarterScope.tsx), and the bar is the same on every
// route OF A WORKSPACE.

import { FINANCIALS_PAGES, NO_GRANTS, type PageGrants } from '@/domain/pages';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { AppShell } from './AppShell';
import { ToastProvider } from './ui';
import { SelectedQuarterProvider } from '@/state/quarter';

// The path is mutable so a test can prove the bar does not depend on it.
let mockPath = '/demand';
const push = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => mockPath,
  useRouter: () => ({ push }),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

let osDark = false;
beforeAll(() => {
  // jsdom has no matchMedia; the theme button asks it what the OS prefers.
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: osDark }),
  });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  push.mockReset();
  osDark = false;
});

/**
 * What the old cockpit viewer became under migration 0012 -- view on every
 * Financials page and on Delivery Monitor -- plus the Project Planning level the
 * old prop named: read is view, write is edit on it and on Planning settings.
 */
function renderShell({
  planningLevel = 'none',
  isAdmin = false,
}: { planningLevel?: 'none' | 'read' | 'write'; isAdmin?: boolean } = {}) {
  const pages: Record<string, string> = { ...NO_GRANTS };
  for (const page of [...FINANCIALS_PAGES, 'delivery_monitor']) pages[page] = 'view';
  if (planningLevel !== 'none')
    pages['project_planning'] = planningLevel === 'write' ? 'edit' : 'view';
  if (planningLevel === 'write') pages['planning_settings'] = 'edit';
  // ToastProvider: the shell's Undo/Redo announces through toasts, and the app
  // always mounts the shell inside one (app/app-tree.tsx).
  return render(
    <ToastProvider>
      <SelectedQuarterProvider>
        <AppShell pages={pages as PageGrants} isAdmin={isAdmin}>
          <p>content</p>
        </AppShell>
      </SelectedQuarterProvider>
    </ToastProvider>,
  );
}

const navLinks = () =>
  [...screen.getByRole('navigation').querySelectorAll('a')].map((a) => [
    a.textContent?.trim(),
    a.getAttribute('href'),
  ]);

describe('AppShell', () => {
  it('has no quarter picker, on any route', () => {
    for (const path of ['/', '/demand', '/plans', '/roadmap', '/contract', '/data']) {
      mockPath = path;
      renderShell();
      expect(screen.queryByRole('button', { name: /^Quarter:/ })).not.toBeInTheDocument();
      cleanup();
    }
  });

  it('lists the Financials links in order on a Financials page', () => {
    mockPath = '/demand';
    renderShell();
    expect(screen.getByRole('navigation', { name: 'Financials' })).toBeInTheDocument();
    expect(navLinks()).toEqual([
      ['Team', '/'],
      ['Quotations', '/demand'],
      ['Roadmap', '/roadmap'],
      ['Contracting', '/contract'],
      ['Settings', '/data'],
    ]);
  });

  it('renders the same links on every page of a workspace', () => {
    const shape = (path: string) => {
      mockPath = path;
      renderShell({ planningLevel: 'write' });
      const out = navLinks();
      cleanup();
      return out;
    };
    expect(shape('/')).toEqual(shape('/data'));
    expect(shape('/demand')).toEqual(shape('/contract'));
    expect(shape('/plans')).toEqual(shape('/plans/settings'));
  });

  it('shows the Planning links on Delivery Monitor, following the Project Planning level', () => {
    mockPath = '/plans';
    renderShell();
    // No Project Planning grant: Delivery Monitor and its settings only.
    expect(navLinks()).toEqual([
      ['Delivery Monitor', '/plans'],
      ['Settings', '/plans/settings'],
    ]);
    cleanup();

    renderShell({ planningLevel: 'read' });
    expect(navLinks()).toEqual([
      ['Delivery Monitor', '/plans'],
      ['Project Planning', '/timelines'],
      ['Settings', '/plans/settings'],
    ]);
    cleanup();

    // A writer's Settings opens Project Planning's (people, budget groups).
    renderShell({ planningLevel: 'write' });
    expect(navLinks()).toEqual([
      ['Delivery Monitor', '/plans'],
      ['Project Planning', '/timelines'],
      ['Settings', '/timelines/settings'],
    ]);
  });

  it('marks the current page, and Delivery Monitor is not current on its settings', () => {
    mockPath = '/plans/settings';
    renderShell();
    expect(screen.getByRole('link', { name: 'Delivery Monitor' })).not.toHaveAttribute(
      'aria-current',
    );
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page');
  });

  it('switches workspace from the menu after the wordmark, landing on the page left there', async () => {
    const user = userEvent.setup();
    localStorage.setItem('ufrm:workspace:planning:last', '/timelines/board-1');
    mockPath = '/roadmap';
    renderShell({ planningLevel: 'read' });

    await user.click(screen.getByRole('button', { name: 'Workspace: Financials' }));
    const planning = screen.getByRole('menuitemcheckbox', { name: 'Planning' });
    expect(planning).toHaveAttribute('aria-checked', 'false');
    await user.click(planning);
    expect(push).toHaveBeenCalledWith('/timelines/board-1');
  });

  it('keeps one navigation landmark, whatever the switcher offers', () => {
    renderShell({ planningLevel: 'write', isAdmin: true });
    expect(screen.getAllByRole('navigation')).toHaveLength(1);
  });

  it('offers no Administration link by default, and one when the server says so', () => {
    // The default under-offers: a caller that forgets the prop shows no link.
    // It is a courtesy, not a boundary -- /admin decides for itself.
    renderShell();
    expect(screen.queryByRole('link', { name: /administration/i })).not.toBeInTheDocument();
    cleanup();

    renderShell({ isAdmin: true });
    expect(screen.getByRole('link', { name: /administration/i })).toHaveAttribute('href', '/admin');
  });

  it('theme is one button with three states underneath', async () => {
    const user = userEvent.setup();
    renderShell();
    // Fresh browser, light OS: nothing stored, the button offers dark.
    expect(localStorage.getItem('ufrm:theme')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('ufrm:theme')).toBe('dark');

    // Back to light, which is what the OS asks for: the choice is removed, so
    // the page follows the system again rather than pinning a copy of it.
    await user.click(screen.getByRole('button', { name: 'Switch to light theme' }));
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(localStorage.getItem('ufrm:theme')).toBeNull();
  });

  it('on a dark OS, the first press stores light', async () => {
    osDark = true;
    const user = userEvent.setup();
    renderShell();
    await user.click(screen.getByRole('button', { name: 'Switch to light theme' }));
    expect(localStorage.getItem('ufrm:theme')).toBe('light');
  });

  it('offers a sign-out link to the logout route', () => {
    renderShell();
    expect(screen.getByRole('link', { name: 'Sign out' })).toHaveAttribute('href', '/auth/logout');
  });
});
