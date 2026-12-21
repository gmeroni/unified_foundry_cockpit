// The front door's two promises: the doors go where the gate will let them, and
// a hostile `returnTo` never reaches an href.
//
// CALLED, NOT ROUTED, as app/access-refused.test.tsx does for the refusal
// pages: an async Server Component is a function returning an element, and
// `searchParams` is the Promise the App Router would hand it.
//
// NO MOCK OF THE GUARD, AND THAT IS THE ASSERTION. The page is public and reads
// nothing but its query string; if it ever reached for a session or the store,
// this file would fail on the missing database before any expectation ran.

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import SignInPage from './page';

async function renderWith(query: Record<string, string | string[] | undefined>) {
  render(await SignInPage({ searchParams: Promise.resolve(query) }));
}

function door(name: RegExp): string {
  return screen.getByRole('link', { name }).getAttribute('href') ?? '';
}

describe('/sign-in', () => {
  it('opens on the claim, as the only heading at the top level', async () => {
    await renderWith({});
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'One passkey. No password.',
    );
  });

  it('has two doors: the login screen and the sign-up screen, both home by default', async () => {
    await renderWith({});
    expect(door(/sign in with your passkey/i)).toBe('/auth/login?returnTo=%2F');
    expect(door(/create your account/i)).toBe('/auth/login?screen_hint=signup&returnTo=%2F');
  });

  it('carries a same-origin returnTo through both doors', async () => {
    await renderWith({ returnTo: '/contract?q=1' });
    expect(door(/sign in with your passkey/i)).toBe('/auth/login?returnTo=%2Fcontract%3Fq%3D1');
    expect(door(/create your account/i)).toBe(
      '/auth/login?screen_hint=signup&returnTo=%2Fcontract%3Fq%3D1',
    );
  });

  it.each([
    ['//evil.example'],
    ['/\\evil.example'],
    ['https://evil.example/'],
    ['javascript:alert(1)'],
    ['/auth/logout'],
    ['/sign-in?returnTo=/contract'],
  ])('reduces a hostile returnTo (%s) to home', async (raw) => {
    await renderWith({ returnTo: raw });
    expect(door(/sign in with your passkey/i)).toBe('/auth/login?returnTo=%2F');
  });

  it('takes the first of a repeated returnTo, which is the one the gate wrote', async () => {
    await renderWith({ returnTo: ['/roadmap', '//evil.example'] });
    expect(door(/sign in with your passkey/i)).toBe('/auth/login?returnTo=%2Froadmap');
  });

  it('renders the doors as plain anchors, never as client-side links', async () => {
    // A `next/link` would prefetch `/auth/login` and start a login transaction
    // for every visitor who merely sees the page. In a unit render a Link is
    // still an <a>, so the check is the absence of Next's client navigation
    // marker rather than the tag name.
    await renderWith({});
    for (const name of [/sign in with your passkey/i, /create your account/i]) {
      const link = screen.getByRole('link', { name });
      expect(link.tagName).toBe('A');
      expect(link).not.toHaveAttribute('data-prefetch');
    }
  });

  it('tells a new person the three things that will happen, in order', async () => {
    await renderWith({});
    const steps = screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(steps).toHaveLength(3);
    expect(steps[0]).toMatch(/work email/i);
    expect(steps[1]).toMatch(/passkey/i);
    expect(steps[2]).toMatch(/awaiting approval/i);
  });
});
