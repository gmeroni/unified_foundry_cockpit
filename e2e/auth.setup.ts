// Sign in once, and hand the cookie to every other spec.
//
// A SETUP PROJECT, which is Playwright's own shape for this: playwright.config.ts
// declares it as a project with `testMatch`, and the `chromium` project
// `dependencies` on it and takes `storageState` from the file it writes. So the
// login happens exactly once per run rather than sixteen times -- which matters
// more than it usually does, because `server/auth/login.ts` deliberately holds
// every response for a full second (`LOGIN_MIN_RESPONSE_MS`), so sixteen logins
// would be sixteen seconds of doing nothing.
//
// IT SIGNS IN THROUGH THE FORM, not through an API call, and that is the whole
// value of doing it here at all. `page.fill` + `click` sends the same request a
// browser sends: `Content-Type: application/x-www-form-urlencoded`, a real
// `Sec-Fetch-Site: same-origin` header (which is what `isSameOrigin` checks),
// and a redirect the browser follows and stores the `__Host-` cookie from.
// Playwright's `request` context sends none of those, so an API login would
// prove the endpoint works for something that is not the client.
//
// IT ALSO PROVES THE COOKIE IS ACCEPTED OVER PLAIN HTTP ON LOOPBACK, which is
// the one thing about the `__Host-` prefix that could not be settled by reading:
// the prefix requires `Secure`, and a `Secure` cookie is only stored from a
// "potentially trustworthy" origin. 127.0.0.1 is one. If that ever stops being
// true in Chromium, THIS file is what fails, immediately and by name, rather
// than every spec failing at its landmark.

import { expect, test as setup } from '@playwright/test';
import { E2E_PASSWORD, LOGIN_URL, STORAGE_STATE } from './auth';
import { landmark } from './fixtures';

setup('sign in and store the session', async ({ page, context }) => {
  // Starting at `/` rather than at `/login`, so this also pins that the gate
  // redirects an unauthenticated browser rather than serving it the cockpit.
  await page.goto('/');
  await expect(page).toHaveURL(new RegExp(`${LOGIN_URL}$`));

  // The form is server-rendered HTML with no `use client` anywhere below it, so
  // there is nothing to hydrate and nothing to wait for. Selecting on the label
  // rather than on an id keeps this honest about being the user's path.
  await page.getByLabel('Password').fill(E2E_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();

  // A successful sign-in lands on the cockpit, and its landmark is what proves
  // the session was accepted for a page that READS THE STORE -- not merely that
  // the redirect happened.
  await expect(landmark(page, 'cockpit')).toBeVisible();

  // Asserted rather than assumed: `storageState` writes whatever the context
  // has, so an empty jar would write a valid-looking file and every spec after
  // this would fail at its landmark with no clue why.
  const cookies = await context.cookies();
  expect(
    cookies.map((c) => c.name),
    'the session cookie the gate issued',
  ).toContain('__Host-ufrm_session');

  await context.storageState({ path: STORAGE_STATE });
});
