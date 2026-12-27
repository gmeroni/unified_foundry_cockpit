// The identities this suite runs as, the tenant coordinates the disposable
// server is given, and where the four cookie jars live.
//
// -------------------------------------------------------------------------
// THE COOKIES ARE REAL CREDENTIALS, NOT A TEST-MODE BYPASS
// -------------------------------------------------------------------------
//
// There is no password to type any more, so the obvious shape for this file --
// "sign in through the form" -- has nothing to sign in to: Auth0 owns identity,
// Universal Login is on another origin, and the only credential is a passkey
// that lives in an authenticator. So the suite MINTS its sessions instead, with
// `generateSessionCookie` from `@auth0/nextjs-auth0/testing`, using the same
// `AUTH0_SECRET` that playwright.config.ts hands the disposable dev server.
//
// THAT IS NOT A BYPASS, AND THE DIFFERENCE IS TESTABLE RATHER THAN RHETORICAL.
// A bypass is a branch in the shipped code that skips a check when it thinks it
// is being tested. There is none: grep `app/` and `server/` for `NODE_ENV`,
// `E2E`, `TEST` or `PLAYWRIGHT` and the gate has no such branch, because the
// gate is the thing under test. What this file holds is a caller that possesses
// a valid credential -- exactly what `e2e/auth.ts` held when the credential was
// a password. The app then does everything it would do for a cookie Auth0
// minted: `server/auth/gate.ts` decrypts the JWE with the configured secret,
// reads `amr` off the session, and REFUSES it if the login was not a passkey.
// `server/auth/gate.test.ts` mints `amr: ['pwd']` from the same helper and
// watches the gate turn it away, which is the proof that the acceptance below
// is a decision and not a hole.
//
// WHAT IT DOES NOT COVER, said once so nobody has to infer it: the Auth0 round
// trip itself. Nothing here proves that a real tenant issues an `amr` this app
// recognises -- `server/auth/passkey.ts` says at length that the match between
// `PASSKEY_AMR` and Auth0's live output has never been observed. That is
// e2e/real-auth.spec.ts's subject, and it needs a tenant.
//
// -------------------------------------------------------------------------
// THE TENANT COORDINATES ARE INVENTED, AND COMMITTED, FOR THE OLD REASON
// -------------------------------------------------------------------------
//
// The server these authenticate against is started by playwright.config.ts, on
// 127.0.0.1, on its own port, with `DATABASE_URL` and `COCKPIT_PGDATA` blanked
// -- an in-memory PGlite database seeded from db/seed.sql that lives and dies
// with the run. There is nothing behind these values but the eight-project demo
// dataset, exactly as there was nothing behind the committed password hash.
//
// `cockpit.e2e.test` and `tenant.e2e.invalid` are RESERVED NAMES (RFC 2606,
// RFC 6761) that resolve to nothing, so a test that accidentally reached for the
// tenant fails with a DNS error rather than talking to somebody. That property
// is load-bearing for e2e/gate.spec.ts, whose header records what the app
// actually does when discovery fails.

import { readFileSync } from 'node:fs';
// TYPE-ONLY, so this module still loads under bare `node` for
// `scripts/check-gate.mjs`: Node 24 strips `import type` outright, and a value
// import of `@playwright/test` from a script that only wants a cookie would drag
// the whole runner in.
import type { APIRequestContext } from '@playwright/test';
// `.ts` EXPLICITLY, unlike the extensionless imports the rest of e2e/ uses.
// Playwright's loader and `tsc` both resolve either; bare `node` resolves only
// this one, and `scripts/check-gate.mjs` imports this module under bare node to
// reach the values below. Same reason every file under db/ spells its extension
// out.
import { MIN_SECRET_LENGTH, SESSION_COOKIE, type Auth0Env } from '../server/auth/auth0.ts';
import { fixtureSessionCookie } from '../server/auth/fixture.ts';
import { E2E_AUTH0_SECRET } from '../server/auth/published-secrets.ts';
import type { Role } from '../db/roles.ts';
import type { PageId, PageLevel } from '../src/domain/pages.ts';

/**
 * The disposable server's port, and therefore its origin.
 *
 * HERE RATHER THAN IN playwright.config.ts, WHICH IS WHERE IT USED TO LIVE,
 * because `APP_BASE_URL` below has to be the same origin Playwright's `baseURL`
 * is. `server/auth/auth0.ts` builds the callback URL and validates `returnTo`
 * against `APP_BASE_URL`, so two constants that disagree would produce a server
 * that refuses its own redirects -- and the symptom would be a login loop, not
 * a message naming a port.
 *
 * Deliberately NOT package.json's `config.devPort` (5173). That port is shared
 * by start-cockpit.cmd and scripts/dev.mjs so the launcher and the server cannot
 * disagree; this is a second, disposable server and must not land on top of a
 * cockpit somebody is using.
 */
export const E2E_PORT = 5273;

/** The origin every part of the local run agrees on. */
export const E2E_ORIGIN = `http://127.0.0.1:${E2E_PORT}`;

/**
 * The cookie-encryption secret for the disposable server.
 *
 * 52 characters, comfortably over `MIN_SECRET_LENGTH`, and asserted against it
 * below rather than counted by eye. Fixed rather than random for the reason the
 * signing secret it replaces was: re-running one spec against a server that is
 * still up must not invalidate the jars the setup project wrote.
 *
 * Defined in server/auth/published-secrets.ts: it is public, so
 * `readAuth0Config` accepts it only for a loopback origin like `E2E_ORIGIN`.
 */
export { E2E_AUTH0_SECRET };

// A CHECK AND NOT A COMMENT. `readAuth0Config` refuses a secret under 32
// characters and the refusal is a 401 on every path, which from a spec looks
// exactly like "the cookie was wrong" -- eighteen specs failing at a landmark
// with no clue why. Costing one comparison at import time to name the real cause
// is the trade e2e/auth.setup.ts makes everywhere else.
if (E2E_AUTH0_SECRET.length < MIN_SECRET_LENGTH) {
  throw new Error(
    `E2E_AUTH0_SECRET is ${E2E_AUTH0_SECRET.length} characters and server/auth/auth0.ts ` +
      `requires at least ${MIN_SECRET_LENGTH}. A short one makes the disposable server refuse ` +
      `every request, which reads from a spec as a bad cookie.`,
  );
}

/**
 * The Auth0 environment the disposable server is given. Complete and valid, so
 * `readAuth0Config` returns `ok` and the gate's fail-closed branch is not the
 * one under test here.
 *
 * `APP_BASE_URL` IS `E2E_ORIGIN` AND MUST STAY SO. `readAuth0Config` requires an
 * absolute http(s) ORIGIN with no path, which is why there is no trailing slash
 * to add and no `/` to strip.
 */
export const E2E_AUTH0_ENV: Auth0Env = {
  AUTH0_DOMAIN: 'tenant.e2e.invalid',
  AUTH0_CLIENT_ID: 'e2e-disposable-client-id',
  AUTH0_CLIENT_SECRET: 'e2e-disposable-client-secret',
  AUTH0_SECRET: E2E_AUTH0_SECRET,
  APP_BASE_URL: E2E_ORIGIN,
};

/**
 * The variables that point the run at a REAL Auth0 tenant, for
 * e2e/real-auth.spec.ts.
 *
 * PREFIXED `COCKPIT_E2E_` RATHER THAN REUSING `AUTH0_*`, and that is the whole
 * point of the prefix: `AUTH0_DOMAIN` and friends are what a DEPLOYMENT reads,
 * so a developer with a working `.env.local` would otherwise have the e2e run
 * silently adopt the production tenant and start creating `pending` users in it
 * on every `npm run test:e2e`. A separate prefix makes pointing the suite at a
 * tenant a deliberate act with its own names.
 *
 * ALL FIVE OR NONE. A partial set is a misconfiguration, not a degraded mode --
 * three of the five would give a server that fails discovery in a way that looks
 * like a broken tenant. `realAuth0Env` below returns `null` unless every one is
 * present and non-blank, and e2e/real-auth.spec.ts prints the missing names.
 */
export const REAL_AUTH_VARS = [
  'COCKPIT_E2E_AUTH0_DOMAIN',
  'COCKPIT_E2E_AUTH0_CLIENT_ID',
  'COCKPIT_E2E_AUTH0_CLIENT_SECRET',
  'COCKPIT_E2E_AUTH0_SECRET',
  'COCKPIT_E2E_AUTH0_EMAIL',
] as const;

/** A real tenant to drive, or `null`. The email is the account the spike registers. */
export interface RealAuth0Target {
  readonly env: Auth0Env;
  /** The address the virtual authenticator registers a passkey for. Disposable, on the tenant. */
  readonly email: string;
}

/**
 * The real tenant, if this run was given one, or `null`.
 *
 * READ THROUGH STATIC PROPERTY ACCESS for the reason `processAuth0Env` in
 * server/auth/auth0.ts is: a dynamic `process.env[name]` lookup is the shape
 * that silently reads `undefined` under a bundler that inlines. Here nothing
 * inlines -- this is a Node program -- but the two functions are read side by
 * side and a reader should not have to work out why they differ.
 *
 * THE SECRET IS THE TENANT'S, NOT `E2E_AUTH0_SECRET`. It is what the server will
 * encrypt sessions with, so the seeded jars have to be minted with the same
 * value or every seeded spec in the same run would fail -- which is exactly what
 * `e2eAuth0Env()` below exists to keep true.
 */
export function realAuth0Env(): RealAuth0Target | null {
  const domain = process.env.COCKPIT_E2E_AUTH0_DOMAIN;
  const clientId = process.env.COCKPIT_E2E_AUTH0_CLIENT_ID;
  const clientSecret = process.env.COCKPIT_E2E_AUTH0_CLIENT_SECRET;
  const secret = process.env.COCKPIT_E2E_AUTH0_SECRET;
  const email = process.env.COCKPIT_E2E_AUTH0_EMAIL;
  const values = [domain, clientId, clientSecret, secret, email];
  if (values.some((value) => value === undefined || value.trim() === '')) return null;
  return {
    env: {
      AUTH0_DOMAIN: domain,
      AUTH0_CLIENT_ID: clientId,
      AUTH0_CLIENT_SECRET: clientSecret,
      AUTH0_SECRET: secret,
      APP_BASE_URL: E2E_ORIGIN,
    },
    email: (email as string).trim(),
  };
}

/** Which `REAL_AUTH_VARS` are unset or blank. For the skip message; never a value. */
export function missingRealAuthVars(): string[] {
  return REAL_AUTH_VARS.filter((name) => (process.env[name] ?? '').trim() === '');
}

/**
 * The environment this run's disposable server is ACTUALLY given.
 *
 * ONE SERVER, TWO MODES, because `next dev` allows one server per project
 * directory and the seeded specs and the real round trip therefore cannot each
 * have their own. The real tenant wins when it is supplied; the seeded specs are
 * unaffected either way, because they never touch the tenant -- they only need
 * the cookie they mint to decrypt, and `sessionSecret()` below is what keeps
 * those two in step.
 */
export function e2eAuth0Env(): Auth0Env {
  return realAuth0Env()?.env ?? E2E_AUTH0_ENV;
}

/** The secret the seeded cookies must be minted with: whichever one the server got. */
export function sessionSecret(): string {
  return e2eAuth0Env().AUTH0_SECRET ?? E2E_AUTH0_SECRET;
}

/**
 * The four identities, one per role.
 *
 * READABLE RATHER THAN SHAPED LIKE A REAL `sub`. Auth0 mints
 * `auth0|68b3f0c1e4b0a2d5c9f81234`, and imitating that here would buy nothing
 * this app can tell the difference about -- `app_user.sub` is `text PRIMARY KEY`
 * and db/adminWire.ts only checks that it is non-empty and under 512 characters.
 * What it would cost is every failure message in e2e/authz.spec.ts becoming a
 * hex string a reader has to look up. `auth0|` is kept because the connection
 * prefix is the one part of the shape anything might ever reason about.
 *
 * STABLE ACROSS RUNS, so a `COCKPIT_BOOTSTRAP_SUB` written into
 * playwright.config.ts's `webServer.env` names a value this file also knows. The
 * store is fresh every run, so there is nothing to collide with.
 */
export const E2E_SUBS: Readonly<Record<Role, string>> = {
  pending: 'auth0|e2e-pending',
  viewer: 'auth0|e2e-viewer',
  editor: 'auth0|e2e-editor',
  admin: 'auth0|e2e-admin',
};

/** The four, in the order the setup project seeds them: admin first, because it promotes the rest. */
export const SEEDED_ROLES = ['admin', 'viewer', 'editor', 'pending'] as const;

/**
 * The role the ordinary `chromium` project runs as: `editor`.
 *
 * THE WEAKEST ROLE THAT CAN DO WHAT THOSE SPECS DO, deliberately. `pristineStore`
 * in e2e/fixtures.ts PUTs the seed back before every test and
 * e2e/estimate-edit.spec.ts types into a cell, so `viewer` would fail; `admin`
 * would work and would mean the whole suite ran with a privilege it never
 * exercises, so a regression that quietly required `admin` for an ordinary write
 * would pass. e2e/authz.spec.ts is where the other three roles are used.
 */
export const DEFAULT_SPEC_ROLE: Role = 'editor';

/**
 * Where each role's browser state is written and read.
 *
 * FOUR FILES, NOT ONE, and the reason is what Playwright can vary per test.
 * `storageState` is a `use` option taking a PATH, so a spec switches identity
 * with `test.use({ storageState: STORAGE_STATE.viewer })` on a describe block --
 * which is the only way to give the built-in `page` fixture a different jar
 * without declaring a project per role. The API half of the same spec cannot use
 * a jar at all (see `storedSessionCookie`), so it takes a header instead; the two
 * halves therefore read the same four files by different routes.
 *
 * NOT UNDER `test-results/`, AND THAT COST A DEBUGGING SESSION. It was, on the
 * reasoning that Playwright clears its `outputDir` at the start of every run,
 * so the setup project would always write fresh jars and no stale cookie could
 * make a later run pass for the wrong reason. The property is real; the
 * location was still wrong, and the run said so:
 *
 *     ok  4 [chromium] money.spec.ts cockpit renders exactly the money ... (2.5s)
 *     ...
 *     x   8 [chromium] money.spec.ts data renders exactly the money ... (7ms)
 *         Error: ENOENT ... test-results\.auth\editor.json
 *
 * The setup project passed and asserted it had written all four. Tests then
 * consumed them for half a minute, and the directory disappeared MID-RUN, at a
 * different test each time it was run.
 *
 * The exact culprit was not identified -- `test-results/` is unreadable in this
 * working copy (a permission deny rule), so it could not be watched -- and the
 * fix does not depend on which it was. `test-results/` is the RUNNER'S scratch
 * directory: Playwright creates and prunes paths inside it per test, and on
 * this machine the repository also sits inside a synced OneDrive folder, which
 * is a second process with opinions about a directory churning that fast.
 * Either way the mistake is the same one: these jars are test INPUT, produced
 * once by the setup project and read by every project after it, and putting an
 * input in the output directory makes its lifetime somebody else's decision.
 *
 * So they live in their own gitignored directory, and `e2e/preview-artefacts.ts`
 * still deletes it at the end of a deployed-preview run -- which is where the
 * "no stale cookie" property actually belongs, as a deliberate act rather than
 * as a side effect of where the file happened to sit.
 */
export const AUTH_STATE_DIR = '.playwright-auth';

export const STORAGE_STATE: Readonly<Record<Role, string>> = {
  pending: `${AUTH_STATE_DIR}/pending.json`,
  viewer: `${AUTH_STATE_DIR}/viewer.json`,
  editor: `${AUTH_STATE_DIR}/editor.json`,
  admin: `${AUTH_STATE_DIR}/admin.json`,
};

/**
 * The pages each seeded identity holds, granted by e2e/auth.setup.ts through
 * PATCH /api/admin/users, one `{sub, page, level}` per page.
 *
 * THE ROLE NAMES STAY AS THE IDENTITIES' NAMES. Every cockpit spec iterates
 * `E2E_SUBS` by role and asserts what a "viewer" or an "editor" sees; those are
 * now people holding these page grants rather than a role column, and the grants
 * are chosen to be exactly what migration 0012 gives a viewer and an editor, so
 * the specs keep asserting the same thing. `pending` holds nothing. `admin` is
 * the bootstrap admin, who holds everything without a row.
 */
export type PersonaPages = Readonly<Partial<Record<PageId, PageLevel>>>;

export const ROLE_PAGES: Readonly<Record<Exclude<Role, 'admin'>, PersonaPages>> = {
  pending: {},
  viewer: {
    team: 'view',
    estimates: 'view',
    roadmap: 'view',
    contracting: 'view',
    financials_settings: 'view',
    delivery_monitor: 'view',
  },
  editor: {
    team: 'edit',
    estimates: 'edit',
    roadmap: 'view',
    contracting: 'edit',
    financials_settings: 'edit',
    delivery_monitor: 'edit',
  },
};

/**
 * More identities, each defined by the pages it holds rather than by a role.
 *
 * NOT IN `E2E_SUBS`, deliberately. That record is `Record<Role, string>` and
 * every cockpit authz, money and smoke spec iterates it; these exist for the
 * corners those specs know nothing of.
 *
 *   tlWriterViewer   the viewer's pages, plus edit on Project Planning and on
 *                    Planning settings -- "read everything else, write the plans".
 *   tlReaderPending  view on Project Planning and nothing else -- a Planning-only
 *                    person, who never receives the Financials figures.
 *   monitorOnly      view on Delivery Monitor and nothing else -- receives the
 *                    figures (Monitor still boots from them) but opens one page.
 *   estimatesEditor  view on Team, edit on Quotations -- the person whose
 *                    save of a Team change the server must refuse.
 *
 * e2e/auth.setup.ts creates each through the app's own API, exactly as it does
 * the four roles.
 */
export type ModulePersona =
  | 'tlWriterViewer'
  | 'tlReaderPending'
  | 'monitorOnly'
  | 'estimatesEditor';

export interface ModulePersonaSpec {
  readonly sub: string;
  readonly pages: PersonaPages;
}

export const E2E_MODULE_PERSONAS: Readonly<Record<ModulePersona, ModulePersonaSpec>> = {
  tlWriterViewer: {
    sub: 'auth0|e2e-tl-writer',
    pages: { ...ROLE_PAGES.viewer, project_planning: 'edit', planning_settings: 'edit' },
  },
  tlReaderPending: { sub: 'auth0|e2e-tl-reader', pages: { project_planning: 'view' } },
  monitorOnly: { sub: 'auth0|e2e-monitor-only', pages: { delivery_monitor: 'view' } },
  estimatesEditor: {
    sub: 'auth0|e2e-estimates-editor',
    pages: { team: 'view', estimates: 'edit' },
  },
};

export const MODULE_PERSONAS = [
  'tlWriterViewer',
  'tlReaderPending',
  'monitorOnly',
  'estimatesEditor',
] as const;

export const PERSONA_STORAGE_STATE: Readonly<Record<ModulePersona, string>> = {
  tlWriterViewer: `${AUTH_STATE_DIR}/tl-writer.json`,
  tlReaderPending: `${AUTH_STATE_DIR}/tl-reader.json`,
  monitorOnly: `${AUTH_STATE_DIR}/monitor-only.json`,
  estimatesEditor: `${AUTH_STATE_DIR}/estimates-editor.json`,
};

/** As `seededSessionCookie`, for a module persona. */
export function personaSessionCookie(persona: ModulePersona): Promise<string> {
  return fixtureSessionCookie(['swk'], E2E_MODULE_PERSONAS[persona].sub, sessionSecret());
}

/** As `storedSessionCookie`, for a module persona's jar. */
export function personaStoredCookie(persona: ModulePersona): string {
  return cookieFromJar(PERSONA_STORAGE_STATE[persona], persona);
}

/** As `sessionRequest`, for a module persona. */
export function personaSessionRequest(
  playwright: RequestFactory,
  baseURL: string,
  persona: ModulePersona,
): Promise<APIRequestContext> {
  return playwright.request.newContext({
    baseURL,
    extraHTTPHeaders: { cookie: personaStoredCookie(persona) },
  });
}

/**
 * A real, correctly-encrypted session cookie VALUE for one of the four
 * identities.
 *
 * `amr: ['swk']` -- a platform passkey, which is what a Windows Hello or Touch ID
 * login emits and what `PASSKEY_AMR` in server/auth/passkey.ts accepts. Passed
 * explicitly rather than defaulted inside `fixtureSessionCookie`, because the
 * value is the entire reason the gate lets these sessions through and burying it
 * would make the suite look like it had a bypass after all.
 */
export function seededSessionCookie(role: Role): Promise<string> {
  return fixtureSessionCookie(['swk'], E2E_SUBS[role], sessionSecret());
}

/**
 * The session cookie as a `Cookie:` header value, read out of a stored jar.
 *
 * WHY THE SUITE HAS TO SPELL THE HEADER OUT, which took a run to find out and is
 * unchanged by the move to Auth0. `storageState` reaches Playwright's `request`
 * fixture, and the cookie in it is correct -- but the cookie is `Secure` (the
 * `__Host-` prefix requires it, and server/auth/auth0.ts FORCES it rather than
 * sniffing the protocol) and this server is plain http on 127.0.0.1. Chromium
 * treats loopback as a potentially trustworthy origin and both stores AND sends
 * it, which is why every `page` interaction works. Playwright's
 * `APIRequestContext` is not a browser: it enforces `Secure` strictly, with no
 * loopback exception, so it holds the cookie and sends nothing. Every spec that
 * reached /api/state through `request` then got a 401.
 *
 * THE FIX IS NOT TO DROP `Secure`. That would mean the suite exercises a
 * different cookie from the one production sets, on the axis that matters most,
 * to work around a limitation of the HTTP client rather than a defect in the
 * app. Setting the header explicitly is also the honest model of what this
 * fixture IS -- a non-browser consumer, which manages its own cookies.
 *
 * READ FROM THE JAR rather than re-minted, even though this module could mint
 * one in a line. The jar is what the BROWSER is using, so reading it is what
 * makes the API half and the page half of a test provably the same session --
 * which is the entire claim of the revoke-mid-session case in e2e/authz.spec.ts.
 * A freshly minted cookie would be a second session with the same `sub`, and the
 * test would still pass while proving something weaker.
 */
/**
 * Just enough of Playwright's `playwright` fixture to build a request context.
 *
 * STRUCTURAL, AND NOT THE FIXTURE'S OWN TYPE, because `@playwright/test` does
 * not export a name for it -- the fixture is declared as `typeof import('..')`,
 * which is not something a signature can spell. Naming the two members this
 * function actually uses is more honest than importing a wider type anyway: it
 * says at the signature that nothing here launches a browser.
 */
export interface RequestFactory {
  readonly request: {
    newContext(options: {
      baseURL?: string;
      extraHTTPHeaders?: Record<string, string>;
    }): Promise<APIRequestContext>;
  };
}

/**
 * An API client carrying one identity's session.
 *
 * THE ONE PLACE THE HEADER IS ATTACHED, because getting it wrong is silent: a
 * context built without it gets a 401 that reads exactly like a role refusal,
 * and e2e/authz.spec.ts's whole subject is telling 401 from 403 apart. Both the
 * setup project and the authz spec build four of these, and they must build them
 * identically or the spec is testing its own helper.
 *
 * NO `extraHTTPHeaders` SPREAD, unlike e2e/fixtures.ts's `request` fixture. That
 * one has to preserve the Vercel bypass header the preview config sets; this
 * one is only ever used against the disposable local server, which has no front
 * door to get past. Spreading an inherited value here would need the fixture's
 * `extraHTTPHeaders` in scope, which a plain function does not have.
 */
export function sessionRequest(
  playwright: RequestFactory,
  baseURL: string,
  role: Role,
): Promise<APIRequestContext> {
  return playwright.request.newContext({
    baseURL,
    extraHTTPHeaders: { cookie: storedSessionCookie(role) },
  });
}

export function storedSessionCookie(role: Role = DEFAULT_SPEC_ROLE): string {
  return cookieFromJar(STORAGE_STATE[role], role);
}

function cookieFromJar(path: string, who: string): string {
  // THE MISSING-FILE CASE IS CAUGHT SEPARATELY, and it is not hypothetical: a
  // run on this working copy lost `.auth/editor.json` BETWEEN two tests, after
  // the setup project had written it and one spec had already read it. The
  // repository sits under a OneDrive-synced path and a `next build` had just
  // churned thousands of files under it, which is the likeliest explanation and
  // is not one this module can do anything about.
  //
  // What it CAN do is not report that as a bare `ENOENT` from `readFileSync`
  // three frames down a fixture, which is what it did: the message named a path
  // and nothing else, and the same line appeared under forty tests. Naming the
  // two causes, in order of likelihood, is the difference between "the suite is
  // broken" and "run it again".
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (e) {
    throw new Error(
      `${path} is not there. Either the setup project did not run — every project but ` +
        `\`setup\` itself \`dependencies\` on it, so check that first — or something removed ` +
        `it mid-run, which a file watcher or a sync client under this directory can do. ` +
        `(${e instanceof Error ? e.message : String(e)})`,
    );
  }

  const state = JSON.parse(text) as {
    cookies?: { name: string; value: string }[];
  };
  const cookie = state.cookies?.find((c) => c.name === SESSION_COOKIE);
  if (cookie === undefined) {
    // Loud, and by name: the alternative is eighteen specs failing at a landmark
    // with a 401 three frames down the stack, which is what happened.
    throw new Error(
      `${path} holds no ${SESSION_COOKIE}. The setup project did not write the ${who} jar.`,
    );
  }
  return `${cookie.name}=${cookie.value}`;
}
