// The page-grant guards' switches: where each person is sent, and what they see
// when they stay.
//
// THE DECISIONS ARE server/auth/page-access.ts's AND ARE TESTED THERE. What this
// file pins is the part only the components own: that the Timelines surface
// refuses in place (it is one page, and a silent hop to Team would leave the
// person not knowing why), that the cockpit surface sends a Planning-only person
// to Project Planning, and that the admin guard reads grants rather than the role
// column -- every person granted pages one by one still has role `pending`.
//
// The access and grants are mocked at the module boundary the components read
// them through (the request-scoped caches), and `redirect` throws, as Next's does,
// so a test that expects a redirect fails if the component carries on rendering.

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { Access } from '../server/auth/access.ts';
import type { AppUser, Role } from '../db/roles.ts';
import { ALL_EDIT, NO_GRANTS, type PageGrants } from '../src/domain/pages.ts';

const state = vi.hoisted(() => ({
  access: { status: 'anonymous' } as Access,
  grants: null as PageGrants | null,
}));
const read = () => Promise.resolve(state.access);
const grants = () =>
  state.grants === null ? Promise.reject(new Error('store gone')) : Promise.resolve(state.grants);

vi.mock('../server/auth/guard.ts', () => ({
  cockpitPageAccess: () => read(),
  adminPageAccess: () => read(),
}));
vi.mock('../server/auth/module-guard.ts', () => ({ timelinesPageAccess: () => read() }));
vi.mock('../server/auth/page-guard.ts', () => ({
  cockpitPageGrants: () => grants(),
  timelinesPageGrants: () => grants(),
  adminPageGrants: () => grants(),
}));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`redirect:${to}`);
  }),
}));

import { GuardedAdmin, GuardedSurface } from './guarded-page';
import { adminDecision } from './admin/admin-decision';
import { NO_ACCESS_PATH } from '../server/auth/auth0.ts';

function signedIn(role: Role): Access {
  const user: AppUser = {
    sub: 'auth0|000000000000000000000011',
    email: null,
    role,
    createdAt: 'x',
    updatedAt: 'x',
    updatedBy: null,
    lastSeenAt: null,
    revokedAt: null,
  };
  return { status: 'signed-in', user };
}

const only = (levels: Partial<PageGrants>): PageGrants => ({ ...NO_GRANTS, ...levels });
const CHILD = <p>surface content</p>;

async function show(ui: Promise<ReactNode>): Promise<void> {
  render(<>{await ui}</>);
}

beforeEach(() => {
  state.access = { status: 'anonymous' };
  state.grants = NO_GRANTS;
});

describe('GuardedSurface', () => {
  const opensPlanning = (g: PageGrants) => g.project_planning !== 'none';

  it('renders the surface when the grants allow it', async () => {
    state.access = signedIn('pending');
    state.grants = only({ project_planning: 'view' });
    await show(GuardedSurface({ surface: 'timelines', allows: opensPlanning, children: CHILD }));
    expect(screen.getByText('surface content')).toBeInTheDocument();
  });

  it('with refuseAs, refuses in place a person who can open other pages, linking them', async () => {
    state.access = signedIn('pending');
    state.grants = only({ team: 'edit' });
    await show(
      GuardedSurface({
        surface: 'timelines',
        allows: opensPlanning,
        refuseAs: 'project_planning',
        children: CHILD,
      }),
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      "Project Planning isn't granted to you",
    );
    expect(screen.getByRole('link', { name: 'Team' })).toHaveAttribute('href', '/');
    expect(screen.queryByText('surface content')).toBeNull();
  });

  it('without refuseAs, sends a person to the first page they can open', async () => {
    state.access = signedIn('pending');
    state.grants = only({ project_planning: 'view' });
    await expect(
      GuardedSurface({ surface: 'cockpit', allows: () => false, children: CHILD }),
    ).rejects.toThrow('redirect:/timelines');
  });

  it('sends a person who can open nothing to /no-access, refuseAs or not', async () => {
    state.access = signedIn('pending');
    state.grants = NO_GRANTS;
    await expect(
      GuardedSurface({
        surface: 'timelines',
        allows: opensPlanning,
        refuseAs: 'project_planning',
        children: CHILD,
      }),
    ).rejects.toThrow(`redirect:${NO_ACCESS_PATH}`);
  });

  it('answers unavailable, not a crash, when the grants cannot be read', async () => {
    state.access = signedIn('pending');
    state.grants = null;
    await show(GuardedSurface({ surface: 'cockpit', allows: () => true, children: CHILD }));
    expect(screen.queryByText('surface content')).toBeNull();
  });
});

describe('the admin guard', () => {
  it('lets an admin in', async () => {
    state.access = signedIn('admin');
    state.grants = ALL_EDIT;
    await show(GuardedAdmin({ children: CHILD }));
    expect(screen.getByText('surface content')).toBeInTheDocument();
    expect(await adminDecision()).toEqual({ kind: 'allow', sub: 'auth0|000000000000000000000011' });
  });

  it('refuses in place a person granted pages, though their role reads pending', async () => {
    state.access = signedIn('pending');
    state.grants = only({ delivery_monitor: 'view' });
    await show(GuardedAdmin({ children: CHILD }));
    expect(screen.queryByText('surface content')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
  });

  it('sends a person with no page to /no-access', async () => {
    state.access = signedIn('pending');
    state.grants = NO_GRANTS;
    await expect(GuardedAdmin({ children: CHILD })).rejects.toThrow(`redirect:${NO_ACCESS_PATH}`);
  });
});
