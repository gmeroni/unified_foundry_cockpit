// THE REAL AUTH0 ROUND TRIP, with a passkey Chromium invents.
//
// WHY THIS FILE HAS TO EXIST, and it is not "for completeness". Everything else
// in this suite mints its own session cookie, which means everything else takes
// on trust the one claim `server/auth/passkey.ts` says out loud it cannot make:
//
//     "I have NOT observed a real `amr` from this tenant. [...] Until a real
//      login has been read, treat the comment above as sourced and the
//      behaviour below as tested, but the MATCH between them and Auth0's live
//      output as open."
//
// `PASSKEY_AMR = ['swk', 'hwk']` is a GUESS about what Auth0 emits. The guess
// fails safe -- an unrecognised `amr` locks everybody out rather than in -- so
// the cost of it being wrong is a deployment nobody can use, discovered by the
// first person who tries to sign in. This file is the only thing that can find
// that out before they do, and it is the only test in the repository whose
// subject is a system this repository does not contain.
//
// ---------------------------------------------------------------------------
// TWO KINDS OF TEST IN HERE, AND THEY GATE DIFFERENTLY
// ---------------------------------------------------------------------------
//
//   1. THE CAPABILITY CHECK runs on every local run, needs no tenant, and asks
//      one question: can this Chromium host a virtual WebAuthn authenticator
//      over CDP at all? It is a spike that was promoted to a permanent test,
//      because the answer is a property of the browser the runner downloaded
//      and it can change under a Playwright upgrade. If it ever stops being
//      true, the round trip below is unimplementable and this is the line that
//      says so.
//   2. THE ROUND TRIP needs a real tenant, and skips without one.
//
// A SKIP IS NOT A PASS, and this suite has been bitten by that exact confusion
// before -- e2e/coverage-floor.ts exists because a green tick meaning "nothing
// ran" is worse than a red build. Three things make this one loud:
//
//   * the skip message NAMES the missing variables, so the reason is in the run
//     output rather than in this comment;
//   * `playwright.config.ts` declares the round trip in the coverage reporter's
//     `unavailable` list, which prints "NOT VERIFIED BY THIS RUN" on stderr at
//     the start AND the end of every run that lacks a tenant;
//   * the capability check is floored at 1, so a run in which even THAT
//     disappeared fails outright.
//
// ---------------------------------------------------------------------------
// WHAT HAS ACTUALLY BEEN RUN, AS OF THE DAY THIS WAS WRITTEN
// ---------------------------------------------------------------------------
//
// THE CAPABILITY CHECK: yes. Its output is recorded in the commit that added
// this file.
//
// THE ROUND TRIP: NO. It has never executed against any tenant, because none is
// reachable from here -- there are no `COCKPIT_E2E_AUTH0_*` variables set and
// the deployment's own Auth0 client has no Management API grant to create one
// with. So the sign-up steps below are written against Auth0's New Universal
// Login as documented and are UNVERIFIED: the selectors are the most likely
// ones and the flow is the most likely flow, and the first person to run this
// with a tenant should expect to adjust them. That is a very different
// statement from "this test passes", and it is written here rather than in a
// report so that whoever runs it next reads it first.
//
// The ASSERTION, though, does not depend on any of that, and it is the reason
// to keep the file even unverified: a browser that completes a passkey sign-up
// against this app must land on `/no-access` (a pending self-registration) and
// NOT on `/denied`. `/denied` is where `server/auth/gate.ts` sends a session
// whose `amr` it does not recognise. So the one thing this test can say is
// exactly the one thing nothing else can.

import { expect, test } from '@playwright/test';
import { missingRealAuthVars, realAuth0Env, REAL_AUTH_VARS } from './auth';
import { DENIED_PATH, NO_ACCESS_PATH } from './routes';

/**
 * A platform authenticator with user verification already satisfied.
 *
 * EVERY FIELD IS LOAD-BEARING and the defaults are wrong for a passkey:
 *
 *   * `protocol: 'ctap2'` -- `u2f` cannot do resident keys or user
 *     verification, which are the two things that make a credential a PASSKEY
 *     rather than a second factor.
 *   * `transport: 'internal'` -- a platform authenticator (Touch ID, Windows
 *     Hello). That is what produces `swk` in `amr`; a roaming key produces
 *     `hwk`. `PASSKEY_AMR` accepts both, and `internal` is the one nearly
 *     everybody actually uses.
 *   * `hasResidentKey` -- a discoverable credential, which is what lets a
 *     sign-in start without the site naming the account first.
 *   * `hasUserVerification` + `isUserVerified` -- the authenticator CAN verify a
 *     user, and is treated as having already done so. Without the second, every
 *     ceremony returns an error the page reports as "cancelled".
 *   * `automaticPresenceSimulation` -- nobody is going to touch the sensor.
 */
const PLATFORM_PASSKEY = {
  protocol: 'ctap2',
  transport: 'internal',
  hasResidentKey: true,
  hasUserVerification: true,
  isUserVerified: true,
  automaticPresenceSimulation: true,
} as const;

/** `CDPSession.send` is typed as returning a bare object, so every reply is narrowed here. */
interface AddedAuthenticator {
  readonly authenticatorId?: unknown;
}

interface CredentialList {
  readonly credentials?: unknown;
}

/**
 * The id, checked to be a non-empty string, as a `string`.
 *
 * A FUNCTION RATHER THAN A CAST AT EACH SITE, because `expect` is not a type
 * guard: `expect(typeof x).toBe('string')` narrows nothing for `tsc`, and the
 * three later `cdp.send` calls take a `string`. Doing the check and the
 * narrowing in one place means there is no site where the cast could outlive
 * the assertion that justifies it.
 */
function authenticatorIdOf(added: AddedAuthenticator): string {
  const id = added.authenticatorId;
  if (typeof id !== 'string' || id === '') {
    throw new Error(
      `WebAuthn.addVirtualAuthenticator returned no id (${typeof id}). Chromium cannot host a ` +
        `virtual authenticator in this build, so the Auth0 round trip is unimplementable here.`,
    );
  }
  return id;
}

test('Chromium can host a virtual WebAuthn authenticator over CDP', async ({
  page,
  browserName,
}) => {
  // CHROMIUM ONLY, AND STATED RATHER THAN ASSUMED: `newCDPSession` throws on
  // Firefox and WebKit. Both configs run Chromium, so this is a guard against a
  // future project rather than a live condition.
  test.skip(browserName !== 'chromium', 'the virtual authenticator is a CDP feature');

  // A REAL PAGE ON A TRUSTWORTHY ORIGIN, not `about:blank`. WebAuthn is only
  // available in a secure context, and 127.0.0.1 is one; `/denied` is the app's
  // only page that renders with no session, no store read and no tenant
  // contact, which makes it the cheapest honest place to stand.
  await page.goto(DENIED_PATH);

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const added = (await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: PLATFORM_PASSKEY,
  })) as AddedAuthenticator;

  const authenticatorId = authenticatorIdOf(added);

  // A SECOND CALL AGAINST THE ID, because an id is only evidence that the first
  // call returned something shaped right. `getCredentials` fails outright for an
  // authenticator the browser does not hold, so an empty list from it is proof
  // the authenticator exists and is addressable -- which is the capability the
  // round trip below needs.
  const listed = (await cdp.send('WebAuthn.getCredentials', {
    authenticatorId,
  })) as CredentialList;
  expect(Array.isArray(listed.credentials)).toBe(true);
  expect(listed.credentials).toEqual([]);

  // PRINTED, because this file's whole value is evidence about a browser
  // capability and a number in a green tick is not evidence. One line per run.
  console.log(
    `[webauthn] addVirtualAuthenticator -> id=${authenticatorId}, ` +
      `getCredentials -> ${JSON.stringify(listed.credentials)}`,
  );

  await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId });
  await cdp.send('WebAuthn.disable');
  await cdp.detach();
});

test.describe('the Auth0 round trip', () => {
  const missing = missingRealAuthVars();

  // NAMES, NEVER VALUES. Every one of these is a tenant coordinate and one is a
  // client secret; the message says which are absent and nothing about the ones
  // that are present. Same rule as e2e/preview.ts's `assertPresent`.
  test.skip(
    missing.length > 0,
    `no Auth0 tenant to drive. Set ${REAL_AUTH_VARS.join(', ')} (missing: ${missing.join(', ')}). ` +
      `THIS SKIP MEANS THE PASSKEY amr HAS NOT BEEN OBSERVED — server/auth/passkey.ts's ` +
      `PASSKEY_AMR is still a guess, and no green run in this repository has ever checked it.`,
  );

  // Universal Login, a WebAuthn ceremony and a callback across the public
  // internet. The suite's 90 seconds is for a cold Next route, not for this.
  test.setTimeout(180_000);

  test('a passkey sign-up is accepted by the gate and lands on the approval page', async ({
    page,
    context,
  }) => {
    const target = realAuth0Env();
    // Narrowing, not a second check: the describe-level skip above has already
    // decided. `expect` rather than `if` so a future edit that removed the skip
    // fails here instead of dereferencing null.
    expect(target).not.toBeNull();
    const email = target?.email ?? '';

    const cdp = await context.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    const added = (await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: PLATFORM_PASSKEY,
    })) as AddedAuthenticator;
    const authenticatorId = authenticatorIdOf(added);

    try {
      // Start where a person starts: a gated page. The gate answers 303 to
      // `/auth/login`, the SDK redirects to Universal Login, and the browser
      // leaves this origin. Nothing here names the tenant -- it is whatever
      // COCKPIT_E2E_AUTH0_DOMAIN says, and it must never be printed.
      await page.goto('/');

      // UNVERIFIED FROM HERE TO THE CALLBACK. See the header: these selectors
      // are Auth0's New Universal Login as documented, driven by role and
      // accessible name so that they survive a theme change, and they have
      // never been run against a live screen. Adjust them, do not delete the
      // assertions below them.
      await page.getByLabel(/email/i).fill(email);
      await page.getByRole('button', { name: /continue/i }).click();

      // The passkey ceremony itself has no UI to drive: the virtual
      // authenticator answers `navigator.credentials.create` on its own, which
      // is what `automaticPresenceSimulation` and `isUserVerified` are for. If
      // the tenant instead offers a choice of methods, a click lands here.
      await page
        .getByRole('button', { name: /passkey|continue/i })
        .first()
        .click({ trial: false })
        .catch(() => undefined);

      // Back on this app's origin, whatever route the SDK chose.
      await page.waitForURL((url) => url.origin === (target?.env.APP_BASE_URL ?? ''), {
        timeout: 120_000,
      });

      // ------------------------------------------------------------------
      // THE ASSERTION THE WHOLE FILE IS FOR.
      //
      // `/denied` is where server/auth/gate.ts sends a session whose `amr` it
      // does not recognise, and landing there means `PASSKEY_AMR` does not
      // match what this tenant emits for a passkey -- the one thing
      // server/auth/passkey.ts says has never been observed. The server log
      // will carry `describePasskeyRefusal`, which names the actual value, and
      // that value is the one-line fix.
      //
      // `/no-access` means the opposite and is the PASS: the gate accepted the
      // login method, `ensureAppUser` created a row, and only the role refused
      // it -- which is exactly what an open self-registration is supposed to
      // get.
      // ------------------------------------------------------------------
      await expect(
        page,
        `the gate refused this login's amr. server/auth/passkey.ts's PASSKEY_AMR does not match ` +
          `what this tenant emits; the server log's describePasskeyRefusal line names the value.`,
      ).not.toHaveURL(new RegExp(`${DENIED_PATH}$`));

      await expect(page).toHaveURL(new RegExp(`${NO_ACCESS_PATH}$`));
      await expect(
        page.getByRole('heading', { name: 'You are signed in, and not yet let in' }),
      ).toBeVisible();

      // A credential really was created, rather than the tenant having let the
      // account in some other way. Without this, a tenant with a password
      // fallback would make the test above pass while proving nothing about
      // passkeys.
      const listed = (await cdp.send('WebAuthn.getCredentials', {
        authenticatorId,
      })) as CredentialList;
      expect(
        (listed.credentials as unknown[]).length,
        'no WebAuthn credential was created, so this sign-in was not a passkey',
      ).toBeGreaterThan(0);
    } finally {
      await cdp.send('WebAuthn.removeVirtualAuthenticator', {
        authenticatorId,
      });
      await cdp.send('WebAuthn.disable');
      await cdp.detach();
    }
  });
});
