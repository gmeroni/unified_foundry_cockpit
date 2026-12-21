// The four refusal surfaces, and the sentences each one is forbidden to say.
//
// WHY THEY ARE ALL IN ONE FILE. They are one decision seen from four angles:
// server/auth/access.ts's `pageOutcome` sorts every refused request into
// exactly these, and the property that matters is not what any one of them
// renders but that no two of them say the same thing. `AccessRefused` must not
// mention approval, because its reader has already been approved.
// `/no-access` must show a `sub` on one branch and not on the other. `/denied`
// must show nothing at all, to nobody in particular. Split across four files,
// nothing holds the set together and the day somebody makes the refusal copy
// "consistent" is the day it starts lying.
//
// THE PAGES ARE CALLED, NOT RENDERED THROUGH A ROUTER. An async Server
// Component is a function that returns an element; awaiting it and handing the
// result to `render` exercises exactly the code the App Router would, minus a
// router this project does not need in order to answer "does the pending
// branch print the identifier".
//
// `../server/auth/guard.ts` IS MOCKED RATHER THAN STUBBED WITH A DATABASE. The
// decision it wraps is unit-tested where it lives (server/auth/access.test.ts,
// against a real PGlite instance); what these pages own is the four-way switch
// on its answer, and driving that from a real store would mean booting Postgres
// to test a paragraph. The mock is also what lets `/denied` assert the thing it
// most needs to: that it never calls it.

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { Access } from '../server/auth/access.ts';
import type { AppUser, Requirement, Role } from '../db/roles.ts';
import { ALL_EDIT, NO_GRANTS, type PageGrants } from '../src/domain/pages.ts';

const guard = vi.hoisted(() => ({ cockpitPageAccess: vi.fn(), openStore: vi.fn() }));
vi.mock('../server/auth/guard.ts', () => guard);

// The page grants a signed-in visitor holds, which /no-access reads. The real
// read is tested against a database in db/migration0012.test.ts.
const pageGuard = vi.hoisted(() => ({ cockpitPageGrants: vi.fn() }));
vi.mock('../server/auth/page-guard.ts', () => pageGuard);

// It THROWS, because `redirect()` does -- that is how Next implements it, and
// it is the only reason `return null` in the page below is unreachable. A
// `vi.fn()` that merely records would let the page carry on and render an
// approval screen to a browser the real thing would have sent away, so the
// test would pass on code that leaks.
const navigation = vi.hoisted(() => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`redirect:${to}`);
  }),
}));
vi.mock('next/navigation', () => navigation);

import { AccessRefused, AccessRefusedModule, AccessUnavailable } from './access-refused';
import NoAccessPage from './no-access/page';
import DeniedPage from './denied/page';

/** An invented `sub` in Auth0's own shape. Nothing here corresponds to a real identity. */
const SUB = 'auth0|000000000000000000000009';

function appUser(role: Role, revokedAt: string | null = null): AppUser {
  return {
    sub: SUB,
    email: null,
    role,
    createdAt: '2026-01-02T03:04:05.000Z',
    updatedAt: '2026-01-02T03:04:05.000Z',
    updatedBy: null,
    lastSeenAt: '2026-02-03T04:05:06.000Z',
    revokedAt,
  };
}

/** Render an async Server Component's output. The fragment is so a `null` return still types. */
async function renderPage(page: () => Promise<ReactNode>): Promise<string> {
  const ui = await page();
  const { container } = render(<>{ui}</>);
  return container.textContent ?? '';
}

describe('AccessRefused', () => {
  const REQUIREMENTS: Requirement[] = ['viewer', 'editor', 'admin'];

  it.each(REQUIREMENTS)('never mentions approval or pending, for required=%s', (required) => {
    // THE LOAD-BEARING TEST IN THIS FILE. Its reader has been approved -- an
    // admin looked at their row and gave them a role -- so "awaiting approval"
    // would be false, and it would send them to ask for something they already
    // have. The two words are checked rather than the sentence, because the
    // sentence is the thing somebody will rewrite.
    const { container } = render(<AccessRefused required={required} />);
    const text = (container.textContent ?? '').toLowerCase();
    expect(text).not.toContain('approval');
    expect(text).not.toContain('pending');
  });

  it('names the role the page wants, so the refusal has a shape', () => {
    render(<AccessRefused required="admin" />);
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(document.body.textContent ?? '').toContain('admin');
  });

  it('offers the way back, and it goes to the cockpit rather than nowhere', () => {
    render(<AccessRefused required="editor" />);
    expect(screen.getByRole('link', { name: /back to the cockpit/i })).toHaveAttribute('href', '/');
  });

  it('says nothing about anybody else', () => {
    // A viewer refused the admin panel must not learn who IS an administrator.
    // There is no data in this component to leak today; the assertion is here
    // so that the day somebody adds "ask Someone Named" as a courtesy, it
    // fails.
    const { container } = render(<AccessRefused required="admin" />);
    const text = container.textContent ?? '';
    expect(text).not.toContain('@');
    expect(text).not.toContain('auth0|');
  });
});

describe('AccessRefusedModule', () => {
  it('says the sentence, and names no role, approval or person', () => {
    const { container } = render(<AccessRefusedModule module="timelines" canReadCockpit />);
    const text = container.textContent ?? '';
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Project Planning needs an access grant',
    );
    expect(text).toContain('You don’t have access to Project Planning. Ask an admin to grant it.');
    const lower = text.toLowerCase();
    for (const tell of ['approval', 'pending', 'auth0|', '@']) expect(lower).not.toContain(tell);
  });

  it('links back to the cockpit only when the role can read it', () => {
    const { unmount } = render(<AccessRefusedModule module="timelines" canReadCockpit />);
    expect(screen.getByRole('link', { name: /back to the cockpit/i })).toHaveAttribute('href', '/');
    unmount();
    render(<AccessRefusedModule module="timelines" canReadCockpit={false} />);
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('AccessUnavailable', () => {
  it('carries no reference number, because the one that exists is not in scope here', () => {
    // server/auth/access.ts minted a reference and logged it against the real
    // cause; `pageOutcome` deliberately hands this component nothing. Any
    // digit on this panel would therefore be a number the server log has never
    // heard of. Checking for digits is the cheap way to pin that, and it fails
    // for exactly the edit that would break it.
    const { container } = render(<AccessUnavailable />);
    expect(container.textContent ?? '').not.toMatch(/\d/);
  });

  it('does not say which system failed', () => {
    const { container } = render(<AccessUnavailable />);
    const text = (container.textContent ?? '').toLowerCase();
    for (const tell of ['auth0', 'database', 'postgres', 'neon', 'store', 'secret', 'tenant']) {
      expect(text).not.toContain(tell);
    }
  });

  it('is an alert, because it is a failure rather than an answer', () => {
    render(<AccessUnavailable />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
});

describe('/no-access', () => {
  beforeEach(() => {
    pageGuard.cockpitPageGrants.mockReset();
    pageGuard.cockpitPageGrants.mockResolvedValue(NO_GRANTS);
    navigation.redirect.mockClear();
  });

  const grants = (pages: Partial<PageGrants>): PageGrants => ({ ...NO_GRANTS, ...pages });

  it.each<[string, Role]>([
    ['a pending visitor', 'pending'],
    // The loop this page used to cause: the cockpit layout sends a person with
    // no openable page here, and the old page bounced every non-`pending` role
    // straight back to `/`. An account migrated from the old `viewer` role
    // whose pages an admin then set to None is exactly that person.
    ['a former viewer whose pages are all None', 'viewer'],
    ['a former editor whose pages are all None', 'editor'],
  ])('shows %s the approval copy and their identifier, and never redirects', async (_n, role) => {
    guard.cockpitPageAccess.mockResolvedValue({
      status: 'signed-in',
      user: appUser(role),
    } satisfies Access);
    const text = await renderPage(NoAccessPage);
    expect(text).toContain(SUB);
    expect(text.toLowerCase()).toContain('approval');
    expect(navigation.redirect).not.toHaveBeenCalled();
  });

  it.each<[string, Role, PageGrants, string]>([
    ['a Project Planning reader', 'pending', grants({ project_planning: 'view' }), '/timelines'],
    ['a Delivery Monitor reader', 'pending', grants({ delivery_monitor: 'view' }), '/plans'],
    ['a Team reader', 'viewer', grants({ team: 'view' }), '/'],
    ['an admin', 'admin', ALL_EDIT, '/'],
  ])(
    'sends %s to the first page they can open rather than rendering',
    async (_n, role, held, to) => {
      // Not waiting for anything, so both of the page's sentences are false
      // for them. The same first page the layouts redirect to, so the two can
      // never send a browser back and forth.
      guard.cockpitPageAccess.mockResolvedValue({
        status: 'signed-in',
        user: appUser(role),
      } satisfies Access);
      pageGuard.cockpitPageGrants.mockResolvedValue(held);
      await expect(NoAccessPage()).rejects.toThrow(`redirect:${to}`);
    },
  );

  it('says unavailable, not "awaiting approval", when the grants cannot be read', async () => {
    // A person with pages told they have none would go and ask an admin about
    // a store that blinked.
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      guard.cockpitPageAccess.mockResolvedValue({
        status: 'signed-in',
        user: appUser('pending'),
      } satisfies Access);
      pageGuard.cockpitPageGrants.mockRejectedValue(new Error('store gone'));
      const text = await renderPage(NoAccessPage);
      expect(text).not.toContain(SUB);
      expect(text.toLowerCase()).not.toContain('approval');
      expect(screen.getByRole('alert')).toBeInTheDocument();
    } finally {
      quiet.mockRestore();
    }
  });

  it('never reads the grants of a revoked visitor', async () => {
    guard.cockpitPageAccess.mockResolvedValue({
      status: 'revoked',
      user: appUser('viewer', '2026-03-04T05:06:07.000Z'),
    } satisfies Access);
    await renderPage(NoAccessPage);
    expect(pageGuard.cockpitPageGrants).not.toHaveBeenCalled();
  });

  it('shows a pending visitor their own identifier, which is the point of the page', async () => {
    // This is how the first administrator finds the value COCKPIT_BOOTSTRAP_SUB
    // needs, and how everybody after them tells an admin which row is theirs.
    // Deleting it does not break a layout; it breaks the bootstrap.
    guard.cockpitPageAccess.mockResolvedValue({
      status: 'signed-in',
      user: appUser('pending'),
    } satisfies Access);
    const text = await renderPage(NoAccessPage);
    expect(text).toContain(SUB);
    expect(text.toLowerCase()).toContain('approval');
  });

  it('shows a revoked visitor no identifier and no reason', async () => {
    // Neither would help them -- there is nothing for them to do with either --
    // and a reason is a sentence an administrator wrote about a person, which
    // is not this page's to publish.
    guard.cockpitPageAccess.mockResolvedValue({
      status: 'revoked',
      user: appUser('viewer', '2026-03-04T05:06:07.000Z'),
    } satisfies Access);
    const text = await renderPage(NoAccessPage);
    expect(text).not.toContain(SUB);
    expect(text.toLowerCase()).toContain('revoked');
    expect(text.toLowerCase()).not.toContain('approval');
  });

  it('offers a way out of the session on both branches', async () => {
    // A pending user's only other destination is `/`, which redirects them
    // straight back here. Without this link the page is a room with no door.
    for (const access of [
      { status: 'signed-in', user: appUser('pending') },
      { status: 'revoked', user: appUser('viewer', '2026-03-04T05:06:07.000Z') },
    ] satisfies Access[]) {
      guard.cockpitPageAccess.mockResolvedValue(access);
      const ui = await NoAccessPage();
      const { unmount } = render(<>{ui}</>);
      expect(screen.getByRole('link', { name: /sign out/i })).toHaveAttribute(
        'href',
        '/auth/logout',
      );
      unmount();
    }
  });

  // Every status that is not a signed-in or revoked session. A signed-in one
  // with pages is sent to the first of them, above.
  const BOUNCED: [string, Access][] = [
    ['anonymous', { status: 'anonymous' }],
    ['wrong-method', { status: 'wrong-method' }],
    ['unavailable', { status: 'unavailable' }],
  ];

  it.each(BOUNCED)('redirects %s to / rather than rendering', async (_name, access) => {
    // Rendering "awaiting approval" to a browser with no session would tell the
    // internet that this deployment has an approval queue, which is the whole
    // reason server/auth/auth0.ts keeps this path OUT of the public allowlist.
    guard.cockpitPageAccess.mockResolvedValue(access);
    await expect(NoAccessPage()).rejects.toThrow('redirect:/');
    expect(pageGuard.cockpitPageGrants).not.toHaveBeenCalled();
  });
});

describe('/denied', () => {
  it('reads no session at all, which is what being in the public allowlist requires', () => {
    // The strongest assertion in this file, because it is about what the page
    // does NOT do. `/denied` answers browsers holding a session the gate
    // refuses outright, so it is public -- and a public page that reached for
    // an access decision would either refuse its own audience or leak the
    // difference between "you signed in wrongly" and "you did not sign in".
    guard.cockpitPageAccess.mockClear();
    render(<DeniedPage />);
    expect(guard.cockpitPageAccess).not.toHaveBeenCalled();
  });

  it('names the requirement and not the method that was used', () => {
    const { container } = render(<DeniedPage />);
    const text = (container.textContent ?? '').toLowerCase();
    expect(text).toContain('passkey');
    // `describePasskeyRefusal` writes the "which factor" sentence for the
    // server log. On the page it would confirm to whoever is holding the
    // browser which credential the account actually has.
    for (const tell of ['password', 'sms', 'otp', 'mfa', 'google', 'auth0|']) {
      expect(text).not.toContain(tell);
    }
  });

  it('tells an account with no passkey how to get one, still without naming its factor', () => {
    // Progressive enrollment on the tenant offers a passkey after any other
    // sign-in; the page has to say so, or the only way out is an admin. The
    // "names the requirement" case above already holds it to never saying
    // which factor that other sign-in was.
    const { container } = render(<DeniedPage />);
    const text = (container.textContent ?? '').toLowerCase();
    expect(text).toContain('create a passkey');
    expect(text).toContain('sign in with your passkey');
  });

  it('offers exactly one control, and it breaks the loop rather than re-entering it', () => {
    // Every other destination sends the browser back through Auth0, which
    // still holds its own session, which mints the same refused session again.
    render(<DeniedPage />);
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/auth/logout');
  });
});
