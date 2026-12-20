// The Planning settings tabs: which of the two pages each grant offers, the
// current-page mark, and no bar at all when only one page is open to the person.

import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NavPermsContext } from '@/components/topnav/navPerms';
import type { NavPerms } from '@/components/topnav/workspaces';
import { SettingsTabs } from './SettingsTabs';

let mockPath = '/timelines/settings';
vi.mock('next/navigation', () => ({ usePathname: () => mockPath }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

afterEach(() => {
  cleanup();
  mockPath = '/timelines/settings';
});

function renderTabs(perms: NavPerms) {
  return render(
    <NavPermsContext.Provider value={perms}>
      <SettingsTabs />
    </NavPermsContext.Provider>,
  );
}

const both: NavPerms = { cockpit: true, planning: 'write', admin: false };

describe('SettingsTabs', () => {
  it('offers both pages, Project Planning first, as links in a named navigation', () => {
    renderTabs(both);
    const nav = screen.getByRole('navigation', { name: 'Planning settings' });
    const links = [...nav.querySelectorAll('a')].map((a) => [
      a.textContent,
      a.getAttribute('href'),
    ]);
    expect(links).toEqual([
      ['Project Planning', '/timelines/settings'],
      ['Delivery Monitor', '/plans/settings'],
    ]);
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('marks the page you are on, and only that one', () => {
    mockPath = '/plans/settings';
    renderTabs(both);
    expect(screen.getByRole('link', { name: 'Delivery Monitor' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Project Planning' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('renders no bar when only Delivery Monitor is open (cockpit, Project Planning read)', () => {
    const { container } = renderTabs({ cockpit: true, planning: 'read', admin: false });
    expect(container).toBeEmptyDOMElement();
  });

  it('renders no bar when only Project Planning is open (writer without the cockpit)', () => {
    const { container } = renderTabs({ cockpit: false, planning: 'write', admin: false });
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing outside a shell, where the context is the no-access default', () => {
    const { container } = render(<SettingsTabs />);
    expect(container).toBeEmptyDOMElement();
  });
});
