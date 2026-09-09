// Sign in once, and hand the cookie to every other spec.
//
// A SETUP PROJECT, which is Playwright's own shape for this: playwright.config.ts
// declares it as a project with `testMatch`, and the `chromium` project
// `dependencies` on it and takes `storageState` from the file it writes. So the
// login happens exactly once per run rather than eighteen times -- which matters
// more than it usually does, because `server/auth/login.ts` deliberately holds
// every response for a full second (`LOGIN_MIN_RESPONSE_MS`), so eighteen logins
// would be eighteen seconds of doing nothing.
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

// THE PASSWORD IS AN OPTION, NOT THE CONSTANT, and that is the one line the
// deployed-preview run needed here. `signInPassword` defaults to e2e/auth.ts's
// committed disposable password, so the local run is unchanged; the preview
// config replaces it with the deployment's real one, read from an environment
// variable. Reading it as an option rather than from `process.env` here keeps
// "which target is this" a property of the config that was run -- e2e/options.ts
// has the argument in full. `test as setup` still comes from a module that does
// NOT carry the store fixtures, which is the other reason this file is separate.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { expect } from '@playwright/test';
import { LOGIN_URL, STORAGE_STATE } from './auth';
import { landmark } from './fixtures';
import { test as setup } from './options';
import { SESSION_COOKIE } from '../server/auth/session.ts';

setup('sign in and store the session', async ({ page, context, signInPassword }) => {
  // Starting at `/` rather than at `/login`, so this also pins that the gate
  // redirects an unauthenticated browser rather than serving it the cockpit.
  await page.goto('/');
  await expect(page).toHaveURL(new RegExp(`${LOGIN_URL}$`));

  // The form is server-rendered HTML with no `use client` anywhere below it, so
  // there is nothing to hydrate and nothing to wait for. Selecting on the label
  // rather than on an id keeps this honest about being the user's path.
  await page.getByLabel('Password').fill(signInPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();

  // A successful sign-in lands on the cockpit, and its landmark is what proves
  // the session was accepted for a page that READS THE STORE -- not merely that
  // the redirect happened.
  await expect(landmark(page, 'cockpit')).toBeVisible();

  // Asserted rather than assumed: `storageState` writes whatever the context
  // has, so an empty jar would write a valid-looking file and every spec after
  // this would fail at its landmark with no clue why.
  //
  // `SESSION_COOKIE` rather than the literal `'__Host-ufrm_session'`, which is
  // what this used to spell: server/auth/session.ts is already the source of
  // truth and e2e/auth.ts already imports it, so a rename that broke the gate
  // should break this assertion rather than pass it.
  const cookies = await context.cookies();
  expect(
    cookies.map((c) => c.name),
    'the session cookie the gate issued',
  ).toContain(SESSION_COOKIE);

  // COOKIES ONLY, WRITTEN BY HAND, and not `context.storageState({ path })`.
  //
  // `storageState` also captures `origins[].localStorage`, and this app autosaves
  // the WHOLE SNAPSHOT there -- `initAutosave` in src/state/persistence.ts writes
  // `JSON.stringify(state.data)` to `ufrm:autosave` on every store notification,
  // about 124 KB of it. The line above has just loaded the cockpit, which reads
  // the store. So against the deployed preview the obvious spelling of this line
  // writes the client's projects and people into `test-results/.auth/state.json`
  // and leaves them there for the rest of the job -- while every description of
  // that file, here and in .github/workflows/ci.yml, called it "a session
  // cookie". Whether the visit actually triggers a notification is not the point:
  // nothing in this suite reads `origins`, so there is no version of this worth
  // finding out about later.
  //
  // The cookie is what the `chromium` project's `storageState` needs and what
  // `storedSessionCookie()` in e2e/auth.ts reads. Dropping the rest also makes
  // every spec start with an empty localStorage, which is a stronger starting
  // point for e2e/estimate-edit.spec.ts's claim that a second browser can only
  // have learnt the new value from /api/state.
  const state = await context.storageState();
  mkdirSync(dirname(STORAGE_STATE), { recursive: true });
  writeFileSync(STORAGE_STATE, JSON.stringify({ cookies: state.cookies, origins: [] }), 'utf8');
});
