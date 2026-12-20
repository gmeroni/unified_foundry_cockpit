// The sign-in page, from the outside, with no cookie at all.
//
// e2e/gate.spec.ts pins that a signed-out page request is REFUSED; this file pins
// where the refusal leads. `/sign-in` is the gate's public page (server/auth/
// gate.ts PUBLIC_PATHS) and its two links are the only way from a browser into
// `/auth/login`, so a wrong href here is a sign-in that silently lands the user
// on the wrong screen or the wrong page afterwards -- with every unit test green,
// because the hrefs are built on the server and only a render shows them.
//
// NO `./fixtures`, for the reason gate.spec.ts gives: those auto-fixtures reset
// the store over /api/state, which a signed-out test can neither do nor needs.
//
// AN EMPTY `storageState` IS SET HERE, AND NOT BY THE PROJECT. playwright.config.ts
// routes only gate.spec.ts to `chromium-unauthenticated`, so this file is also
// picked up by the signed-in `chromium` project; without the line below the
// editor's cookie would ride along and `/contract` would answer 200 instead of
// the refusal under test. The empty jar makes the file correct in either project.
//
// NOTHING HERE FOLLOWS THE LINKS. `/auth/login` hands over to the SDK, which on
// the disposable server's invented `.invalid` tenant answers its own 500 (the
// gate.spec.ts header measured it). The claim is the href, not where it goes.

import { expect, test } from '@playwright/test';
import { routeUrl, SIGN_IN_PATH } from './routes';
import { PREVIEW } from './tags';

test.use({ storageState: { cookies: [], origins: [] } });

/** Never follow a refusal. The subject is the response the gate itself wrote. */
const UNFOLLOWED = { maxRedirects: 0 } as const;

const SIGN_IN = 'Sign in with your passkey';
const CREATE = 'First time here? Create your account';

test(
  'a gated page is refused with a 303 to the sign-in page, remembering where it was going',
  { tag: PREVIEW },
  async ({ request }) => {
    const res = await request.get(routeUrl('contract'), UNFOLLOWED);

    expect(res.status()).toBe(303);
    // The pathname only, percent-encoded by `URLSearchParams`: `%2F`, not `/`.
    const location = new URL(res.headers()['location'] ?? '', 'http://x.invalid');
    expect(location.pathname).toBe(SIGN_IN_PATH);
    expect(res.headers()['location']).toContain(`${SIGN_IN_PATH}?returnTo=%2Fcontract`);
    expect(location.searchParams.get('returnTo')).toBe('/contract');
  },
);

test(
  '/sign-in renders without a session and offers both doors',
  { tag: PREVIEW },
  async ({ page }) => {
    const response = await page.goto(SIGN_IN_PATH);
    expect(response?.status()).toBe(200);
    expect(response?.headers()['content-type']).toContain('text/html');

    await expect(
      page.getByRole('heading', { level: 1, name: 'One passkey. No password.' }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: SIGN_IN })).toHaveAttribute(
      'href',
      '/auth/login?returnTo=%2F',
    );
    await expect(page.getByRole('link', { name: CREATE })).toHaveAttribute(
      'href',
      '/auth/login?screen_hint=signup&returnTo=%2F',
    );

    // A public page, and still not a place for the cockpit to leak into.
    await expect(page.getByRole('navigation')).toHaveCount(0);
  },
);

test(
  '/sign-in carries a safe returnTo through both doors and drops an unsafe one',
  { tag: PREVIEW },
  async ({ page }) => {
    await page.goto(`${SIGN_IN_PATH}?returnTo=/contract`);
    await expect(page.getByRole('link', { name: SIGN_IN })).toHaveAttribute(
      'href',
      '/auth/login?returnTo=%2Fcontract',
    );
    await expect(page.getByRole('link', { name: CREATE })).toHaveAttribute(
      'href',
      '/auth/login?screen_hint=signup&returnTo=%2Fcontract',
    );

    // A protocol-relative URL is an open redirect once it reaches a login flow.
    // The page falls back to `/` rather than refusing, so the doors still work.
    await page.goto(`${SIGN_IN_PATH}?returnTo=//evil.example`);
    for (const name of [SIGN_IN, CREATE]) {
      const href = await page.getByRole('link', { name }).getAttribute('href');
      expect(href, name).toContain('returnTo=%2F');
      expect(href, name).not.toContain('evil');
    }
    await expect(page.getByRole('link', { name: SIGN_IN })).toHaveAttribute(
      'href',
      '/auth/login?returnTo=%2F',
    );
  },
);

test(
  '/sign-in carries the gate headers a public document gets',
  { tag: PREVIEW },
  async ({ request }) => {
    const res = await request.get(SIGN_IN_PATH, UNFOLLOWED);
    expect(res.status()).toBe(200);
    const headers = res.headers();

    expect(headers['x-robots-tag']).toContain('noindex');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  },
);
