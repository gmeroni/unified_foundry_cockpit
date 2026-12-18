// The module page guard: the four-way switch on modulePageOutcome.
//
// THE REAL DECISION FUNCTIONS RUN; only the store and the redirect are faked.
// The store is a stub whose `query` answers the grant read, so moduleLevelOf and
// modulePageOutcome are exercised as shipped. \`redirect\` THROWS, as Next's does,
// so a branch that forgot to stop would render children and fail here.

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { Access } from '../server/auth/access.ts';
import type { AppUser, Role } from '../db/roles.ts';

const grant = vi.hoisted(() => ({ level: 'none' as string | null, reads: 0 }));
const guard = vi.hoisted(() => ({
  cockpitPageAccess: vi.fn(),
  openStore: vi.fn(() =>
    Promise.resolve({
      db: {
        query: () => {
          grant.reads += 1;
          return Promise.resolve(grant.level === null ? [] : [{ level: grant.level }]);
        },
      },
    }),
  ),
}));
vi.mock('../server/auth/guard.ts', () => guard);
const pageAccess = vi.hoisted(() => ({ timelinesPageAccess: vi.fn() }));
vi.mock('../server/auth/module-guard.ts', () => pageAccess);
vi.mock('next/navigation', () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`redirect:${to}`);
  }),
}));

import { GuardedModule } from './guarded';

function appUser(role: Role): AppUser {
  return {
    sub: 'auth0|000000000000000000000007',
    email: null,
    role,
    createdAt: 'x',
    updatedAt: 'x',
    updatedBy: null,
    lastSeenAt: null,
    revokedAt: null,
  };
}

async function show(ui: Promise<ReactNode>): Promise<void> {
  render(<>{await ui}</>);
}

beforeEach(() => {
  grant.level = 'none';
  grant.reads = 0;
  pageAccess.timelinesPageAccess.mockReset();
});

const CHILD = <p>plan content</p>;

describe('GuardedModule', () => {
  it('renders children for a viewer holding read, and checks the Timelines page access', async () => {
    pageAccess.timelinesPageAccess.mockResolvedValue({
      status: 'signed-in',
      user: appUser('viewer'),
    } satisfies Access);
    grant.level = 'read';
    await show(GuardedModule({ module: 'timelines', level: 'read', children: CHILD }));
    expect(screen.getByText('plan content')).toBeInTheDocument();
    expect(guard.cockpitPageAccess).not.toHaveBeenCalled();
  });

  it('renders children for a PENDING user holding a grant', async () => {
    pageAccess.timelinesPageAccess.mockResolvedValue({
      status: 'signed-in',
      user: appUser('pending'),
    } satisfies Access);
    grant.level = 'write';
    await show(GuardedModule({ module: 'timelines', level: 'write', children: CHILD }));
    expect(screen.getByText('plan content')).toBeInTheDocument();
  });

  it('renders children for an admin without reading the grant table', async () => {
    pageAccess.timelinesPageAccess.mockResolvedValue({
      status: 'signed-in',
      user: appUser('admin'),
    } satisfies Access);
    await show(GuardedModule({ module: 'timelines', level: 'write', children: CHILD }));
    expect(screen.getByText('plan content')).toBeInTheDocument();
    expect(grant.reads).toBe(0);
  });

  it('refuses read where write is needed, in place, with the module copy', async () => {
    pageAccess.timelinesPageAccess.mockResolvedValue({
      status: 'signed-in',
      user: appUser('viewer'),
    } satisfies Access);
    grant.level = 'read';
    await show(GuardedModule({ module: 'timelines', level: 'write', children: CHILD }));
    expect(screen.queryByText('plan content')).toBeNull();
    expect(document.body.textContent).toContain('Ask an admin to grant it.');
    expect(screen.getByRole('link', { name: /back to the cockpit/i })).toBeInTheDocument();
  });

  it('refuses an editor with no grant, and offers the cockpit link', async () => {
    pageAccess.timelinesPageAccess.mockResolvedValue({
      status: 'signed-in',
      user: appUser('editor'),
    } satisfies Access);
    grant.level = null;
    await show(GuardedModule({ module: 'timelines', level: 'read', children: CHILD }));
    expect(screen.queryByText('plan content')).toBeNull();
    expect(screen.getByRole('link', { name: /back to the cockpit/i })).toBeInTheDocument();
  });

  it('sends pending without a grant to /no-access', async () => {
    pageAccess.timelinesPageAccess.mockResolvedValue({
      status: 'signed-in',
      user: appUser('pending'),
    } satisfies Access);
    await expect(
      GuardedModule({ module: 'timelines', level: 'read', children: CHILD }),
    ).rejects.toThrow('redirect:/no-access');
  });

  it.each([
    ['anonymous', { status: 'anonymous' } as Access, 'redirect:/auth/login'],
    ['wrong-method', { status: 'wrong-method' } as Access, 'redirect:/denied'],
    ['revoked', { status: 'revoked', user: appUser('viewer') } as Access, 'redirect:/no-access'],
  ])('redirects %s, never reading the grant', async (_n, access, expected) => {
    grant.level = 'write';
    pageAccess.timelinesPageAccess.mockResolvedValue(access);
    await expect(
      GuardedModule({ module: 'timelines', level: 'read', children: CHILD }),
    ).rejects.toThrow(expected);
    expect(grant.reads).toBe(0);
  });

  it('renders the unavailable panel when the deployment cannot decide', async () => {
    pageAccess.timelinesPageAccess.mockResolvedValue({ status: 'unavailable' } satisfies Access);
    await show(GuardedModule({ module: 'timelines', level: 'read', children: CHILD }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText('plan content')).toBeNull();
  });

  it('uses an injected access instead of the Timelines page access', async () => {
    grant.level = 'read';
    await show(
      GuardedModule({
        module: 'timelines',
        level: 'read',
        children: CHILD,
        access: Promise.resolve({ status: 'signed-in', user: appUser('viewer') }),
      }),
    );
    expect(screen.getByText('plan content')).toBeInTheDocument();
    expect(pageAccess.timelinesPageAccess).not.toHaveBeenCalled();
  });
});
