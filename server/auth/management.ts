// Deleting an Auth0 user, which is the half of "delete" that is not ours.
//
// WHY THIS FILE EXISTS. Removing the `app_user` row alone is not a deletion. On
// the next sign-in `ensureAppUser` inserts a fresh row, the person is back as
// `pending`, and an admin who pressed "delete" has performed a DEMOTION under
// another name -- with the account still able to authenticate against the
// tenant. Real deletion is two systems, in this order: Auth0 first, then us.
//
// AUTH0 FIRST, AND THE ORDER IS THE DESIGN. The two failure modes are not
// symmetric:
//
//   * Auth0 deleted, our row left behind -> a stale row in the panel naming an
//     identity that can no longer sign in. Visible, and usually one click to
//     fix -- with one exception a code review caught: if that row is the last
//     unrevoked admin, the click re-hits the same 409 and recovery is
//     `npm run role`. See `handleAdminDelete` in ./admin-api.ts.
//   * Our row deleted, Auth0 left behind -> the account still authenticates,
//     `ensureAppUser` recreates the row on the next sign-in, and the panel
//     shows a NEW pending user. Invisible, and it looks like a fresh sign-up.
//
// So the irreversible outward-facing call goes first and the whole operation
// fails if it does not succeed. `handleAdminDelete` in ./admin-api.ts refuses
// to touch the row unless this module answers `ok`.
//
// -------------------------------------------------------------------------
// WHAT IS NOT VERIFIED, MEASURED RATHER THAN GUESSED
// -------------------------------------------------------------------------
//
// AS OF 2026-09-10 THIS DEPLOYMENT CANNOT REACH THE MANAGEMENT API. The client
// the Vercel native integration provisioned is a regular web application with
// no `client-grant` for the tenant's Management API. A client-credentials
// request for the `https://<domain>/api/v2/` audience answers, verbatim:
//
//     403 access_denied
//     Client "2vyx…" is not authorized to access resource server
//     "https://icfg-….us.auth0.com/api/v2/". You need to create a
//     "client-grant" associated to this API.
//
// That is a tenant configuration change, made in the Auth0 dashboard or with
// the `auth0` CLI by somebody holding the tenant, and it is not something this
// repository can do for itself. Until it is made:
//
//   * `readManagementConfig` answers `not-configured` when no dedicated M2M
//     credentials are present, and the delete endpoint answers 503 naming the
//     remedy. It does NOT delete our row.
//   * The panel's DELETE therefore fails loudly rather than performing the
//     silent demotion described above. REVOKE is the operation that always
//     works, and it is the one an admin should reach for: it survives a
//     re-login, it bites on the next request, and it needs no second system.
//
// 2026-12-21: THE GRANT EXISTS, FOR PRODUCTION ONLY. A dedicated
// machine-to-machine client holds `delete:users` on the Management API and
// nothing else, and its credentials are Vercel Production variables;
// infra/auth0/README.md says what it is and why. Its client-credentials request
// answers 200. Preview deployments still answer `not-configured`, on purpose.
//
// This module is written, typed and tested against a stubbed transport so that
// it works the moment the grant exists. It has never made a successful call
// against the real tenant, and ./management.test.ts cannot make one either.
// Do not let a green test file be read as "delete removes the Auth0 user".
//
// -------------------------------------------------------------------------
// NO `instanceof`, ANYWHERE
// -------------------------------------------------------------------------
//
// The repository rule, and this file is squarely inside it: Next compiles
// server code into two module graphs, so a class declared here has two
// identities and `e instanceof ManagementError` is false half the time. That
// cost a 409 once. There is no error class here at all -- every outcome is a
// value in the union below, and the caller switches on a string.
//
// THE HEADING OVERSTATES IT, and a code review was right to say so: there are
// two `e instanceof Error` below, narrowing a caught value before reading
// `.message`. That is safe for the opposite reason to the rule -- `Error` is a
// realm intrinsic, not a class this repository declares, so it has one
// identity across both module graphs. The rule is about OUR classes. Written
// down because the next reader will grep for `instanceof`, find two, and
// otherwise have to work out for themselves why they are fine.

import { auth0SubOf } from './identity.ts';

/** Exactly the environment this module reads. Narrow, so a test can supply it. */
export interface ManagementEnv {
  readonly AUTH0_DOMAIN?: string | undefined;
  readonly AUTH0_MANAGEMENT_CLIENT_ID?: string | undefined;
  readonly AUTH0_MANAGEMENT_CLIENT_SECRET?: string | undefined;
  /** Which row keys are this tenant's: see ./identity.ts. */
  readonly VERCEL_ENV?: string | undefined;
}

export interface ManagementConfig {
  readonly domain: string;
  readonly clientId: string;
  readonly clientSecret: string;
}

export type ManagementConfigResult =
  | { readonly ok: true; readonly config: ManagementConfig }
  | { readonly ok: false; readonly problem: string };

/**
 * The Management credentials, or the sentence saying which is missing.
 *
 * A SEPARATE CLIENT FROM THE APPLICATION'S, DELIBERATELY, AND NOT A FALLBACK TO
 * IT. The tempting three lines are "use `AUTH0_CLIENT_ID` when the management
 * pair is absent" -- and they would be wrong twice. First, the login client is
 * a regular web application; granting it the Management API would give the
 * credential that signs users in the power to delete them, which is the whole
 * argument for a separate machine-to-machine client. Second, a fallback makes
 * the failure mode "403 from Auth0 at delete time" instead of "not configured,
 * here is the remedy", and the first of those is diagnosed by reading a log.
 *
 * `AUTH0_DOMAIN` is shared with ./auth0.ts on purpose: two names for one tenant
 * is how a deployment ends up deleting users from the wrong one.
 */
export function readManagementConfig(
  env: ManagementEnv = processManagementEnv(),
): ManagementConfigResult {
  const domain = env.AUTH0_DOMAIN;
  if (domain === undefined || domain === '')
    return { ok: false, problem: 'AUTH0_DOMAIN is not set' };

  const clientId = env.AUTH0_MANAGEMENT_CLIENT_ID;
  if (clientId === undefined || clientId === '') {
    return { ok: false, problem: 'AUTH0_MANAGEMENT_CLIENT_ID is not set' };
  }

  const clientSecret = env.AUTH0_MANAGEMENT_CLIENT_SECRET;
  if (clientSecret === undefined || clientSecret === '') {
    return { ok: false, problem: 'AUTH0_MANAGEMENT_CLIENT_SECRET is not set' };
  }

  return { ok: true, config: { domain, clientId, clientSecret } };
}

/** `process.env`, narrowed, through STATIC property access -- see ./auth0.ts for why. */
export function processManagementEnv(): ManagementEnv {
  return {
    AUTH0_DOMAIN: process.env.AUTH0_DOMAIN,
    AUTH0_MANAGEMENT_CLIENT_ID: process.env.AUTH0_MANAGEMENT_CLIENT_ID,
    AUTH0_MANAGEMENT_CLIENT_SECRET: process.env.AUTH0_MANAGEMENT_CLIENT_SECRET,
    VERCEL_ENV: process.env.VERCEL_ENV,
  };
}

/**
 * What happened, as a value.
 *
 * `already-absent` IS A SUCCESS, and that is a decision rather than an
 * accident. A 404 from the Management API means the tenant does not have that
 * user -- which is the state the caller asked for. Treating it as a failure
 * would make a half-finished delete impossible to finish: the second attempt
 * would refuse, and the `app_user` row would be stranded forever.
 *
 * `detail` IS FOR THE SERVER LOG. Every string in it can name the tenant, the
 * client id or an Auth0 error description, so no caller may put it in a
 * response body. The route answers the same fixed sentence every other refusal
 * in this app answers.
 */
export type ManagementResult =
  | { readonly ok: true; readonly outcome: 'deleted' | 'already-absent' }
  | {
      readonly ok: false;
      /** No M2M credentials. The state this deployment is in today. */
      readonly reason: 'not-configured';
      readonly detail: string;
    }
  | {
      readonly ok: false;
      /** Credentials present, tenant refused them -- typically the missing client-grant. */
      readonly reason: 'unauthorised';
      readonly detail: string;
    }
  | {
      readonly ok: false;
      /** The tenant could not be reached, or answered something unusable. */
      readonly reason: 'unreachable';
      readonly detail: string;
    }
  | {
      readonly ok: false;
      /** The row is another tenant's identity (./identity.ts); this tenant must not be asked. */
      readonly reason: 'other-tenant';
      readonly detail: string;
    };

/** The transport, injected so a test can drive every branch without a tenant. */
export type Fetcher = (input: string, init: RequestInit) => Promise<Response>;

/**
 * Seconds of slack on a token's lifetime.
 *
 * A token that expires between the check and the request is a 401 that looks
 * like a missing grant. Sixty seconds is longer than any single delete.
 */
const TOKEN_SKEW_SECONDS = 60;

interface CachedToken {
  readonly token: string;
  readonly expiresAtMs: number;
  readonly key: string;
}

interface TokenHolder {
  __ufrmAuth0Management?: CachedToken;
}

/**
 * PINNED TO globalThis, like ./auth0.ts's client, and for the same reason: Next
 * re-evaluates modules on hot update and compiles server code twice, so a
 * module-scope `let` is not one variable. Keyed by domain+client so a
 * configuration change cannot be served a token minted for the old tenant.
 */
const holder = globalThis as unknown as TokenHolder;

/**
 * The token cache key: domain and client, separated by something neither can
 * contain.
 *
 * `\0` AS AN ESCAPE, NOT AS A LITERAL BYTE. This line held a real 0x00 --
 * typed as one, invisible in an editor, at byte 8369 of this file. A code
 * review found it, and the consequence is worse than the ugliness: ripgrep and
 * grep classify a file containing a NUL as BINARY and print "Binary file ...
 * matches" WITHOUT the matching lines, so a repository-wide content search
 * silently skips it. On a file that holds the Management API credentials and
 * the delete path, being invisible to search is a review hazard rather than a
 * cosmetic one -- and git's own binary heuristic only inspects the first 8000
 * bytes, so ~370 more bytes of comment above this point would have dropped the
 * whole file out of every diff too.
 *
 * The separator is still `\0` because that is the correct choice: a hostname
 * is letters, digits, dots and hyphens (./auth0.ts's `isBareHostname` enforces
 * it) and an Auth0 client id is alphanumeric, so neither can contain a NUL and
 * no pair of configurations can collide by concatenation. Written as an escape,
 * it says so.
 */
function cacheKey(config: ManagementConfig): string {
  return `${config.domain}\0${config.clientId}`;
}

/**
 * A Management API access token, from the cache when one is still good.
 *
 * The token is never returned to a caller outside this module and never
 * logged. `detail` on the failure branches carries Auth0's `error` and
 * `error_description`, which name the missing grant -- that is the sentence an
 * operator needs and the one a client must never see.
 */
async function managementToken(
  config: ManagementConfig,
  fetcher: Fetcher,
  nowMs: number,
): Promise<{ ok: true; token: string } | Extract<ManagementResult, { ok: false }>> {
  const key = cacheKey(config);
  const held = holder.__ufrmAuth0Management;
  if (held !== undefined && held.key === key && held.expiresAtMs > nowMs) {
    return { ok: true, token: held.token };
  }

  let response: Response;
  try {
    response = await fetcher(`https://${config.domain}/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'client_credentials',
        client_id: config.clientId,
        client_secret: config.clientSecret,
        audience: `https://${config.domain}/api/v2/`,
      }),
    });
  } catch (e) {
    return {
      ok: false,
      reason: 'unreachable',
      detail: `token request threw: ${e instanceof Error ? e.message : String(e)}`,
    };
  }

  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const described = describeAuth0Error(body);
    // 401 and 403 are both "the tenant will not give this client a token", and
    // the missing client-grant is a 403. They get the same reason because the
    // remedy is the same.
    const reason =
      response.status === 401 || response.status === 403 ? 'unauthorised' : 'unreachable';
    return { ok: false, reason, detail: `token request ${response.status}: ${described}` };
  }

  const token = readString(body, 'access_token');
  if (token === null) {
    return { ok: false, reason: 'unreachable', detail: 'token response carried no access_token' };
  }
  const expiresIn = readNumber(body, 'expires_in') ?? 0;
  holder.__ufrmAuth0Management = {
    token,
    key,
    expiresAtMs: nowMs + Math.max(0, expiresIn - TOKEN_SKEW_SECONDS) * 1000,
  };
  return { ok: true, token };
}

/** Options, so a test can inject a transport and a clock without touching globals. */
export interface DeleteOptions {
  readonly env?: ManagementEnv;
  readonly fetcher?: Fetcher;
  readonly nowMs?: number;
}

/**
 * Delete one Auth0 user by its `app_user` key, or say precisely why not.
 *
 * THE KEY IS NOT ALWAYS THE `sub`. Outside production a row is keyed
 * `<AUTH0_DOMAIN>|<sub>` (./identity.ts), so the prefix is stripped before the
 * call -- and a row whose key is NOT this tenant's (a bare production `sub`
 * seen from a preview, or another tenant's prefix) is refused before any
 * request: this tenant's Management API would at best 404 and at worst delete
 * an unrelated user who happens to hold the same id.
 *
 * THE `sub` IS PATH-ENCODED. Auth0 subs contain `|` (`auth0|abc`,
 * `google-oauth2|123`), which is not a legal path character; `oidc|…` and
 * `email|…` exist too. `encodeURIComponent` is what turns the identifier into
 * one path segment, and it is also what stops a `sub` containing `/` or `..`
 * from re-targeting the request at a different Management API endpoint. The
 * value arrives from a session or from an admin's form, so it is not
 * self-evidently safe.
 */
export async function deleteAuth0User(
  key: string,
  options: DeleteOptions = {},
): Promise<ManagementResult> {
  const configResult = readManagementConfig(options.env ?? processManagementEnv());
  if (!configResult.ok) {
    return {
      ok: false,
      reason: 'not-configured',
      detail: `${configResult.problem}; the Auth0 user was NOT deleted and neither was the app_user row`,
    };
  }
  const config = configResult.config;
  const sub = auth0SubOf(key, config.domain, options.env ?? processManagementEnv());
  if (sub === null) {
    return {
      ok: false,
      reason: 'other-tenant',
      detail: `the app_user row is not an identity of ${config.domain}`,
    };
  }
  const fetcher = options.fetcher ?? ((input, init) => fetch(input, init));
  const nowMs = options.nowMs ?? Date.now();

  const token = await managementToken(config, fetcher, nowMs);
  if (!token.ok) return token;

  let response: Response;
  try {
    response = await fetcher(`https://${config.domain}/api/v2/users/${encodeURIComponent(sub)}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${token.token}` },
    });
  } catch (e) {
    return {
      ok: false,
      reason: 'unreachable',
      detail: `delete request threw: ${e instanceof Error ? e.message : String(e)}`,
    };
  }

  // 204 is the documented success. 200 is accepted because "the user is gone"
  // is the postcondition being asserted, not a particular status line.
  if (response.status === 204 || response.status === 200) {
    return { ok: true, outcome: 'deleted' };
  }
  // See `ManagementResult`: the tenant not having the user IS the goal state.
  if (response.status === 404) return { ok: true, outcome: 'already-absent' };

  const body: unknown = await response.json().catch(() => null);
  const reason =
    response.status === 401 || response.status === 403 ? 'unauthorised' : 'unreachable';
  return {
    ok: false,
    reason,
    detail: `delete ${response.status}: ${describeAuth0Error(body)}`,
  };
}

/**
 * What an admin should DO about a failure, in one sentence, for the SERVER LOG.
 *
 * Not for a response body. It names the environment variables and the tenant
 * configuration, which is operator information; the client gets the same fixed
 * refusal every other surface answers with.
 */
export function describeManagementFailure(
  result: Extract<ManagementResult, { ok: false }>,
): string {
  switch (result.reason) {
    // "Nothing was deleted, in either system" IS THE SENTENCE THAT MATTERS,
    // and it is on every branch rather than on two of three. A draft had it on
    // `unauthorised` and `unreachable` only, with `not-configured` relying on
    // the caller having appended something similar to `detail` -- so the
    // reassurance was a property of one call site rather than of this
    // function. ./management.test.ts asserts it for every reason, which is
    // what found that.
    case 'not-configured':
      return (
        `${result.detail}. Nothing was deleted, in either system. Create a machine-to-machine ` +
        `application in the Auth0 dashboard, grant it delete:users on the Management API, and ` +
        `set AUTH0_MANAGEMENT_CLIENT_ID and AUTH0_MANAGEMENT_CLIENT_SECRET. Until then, use ` +
        `Revoke: it survives a re-login and bites on the next request.`
      );
    case 'unauthorised':
      return (
        `${result.detail}. Nothing was deleted, in either system. The credentials exist but the ` +
        `tenant refused them -- most likely a missing client-grant for ` +
        `https://<AUTH0_DOMAIN>/api/v2/ or a missing delete:users scope.`
      );
    case 'unreachable':
      return `${result.detail}. Nothing was deleted, in either system.`;
    case 'other-tenant':
      return (
        `${result.detail}. Nothing was deleted, in either system. Delete it from a deployment ` +
        `that signs in with that tenant, or revoke it here.`
      );
  }
}

/** Auth0's `{ error, error_description }`, flattened for a log line. Never for a body. */
function describeAuth0Error(body: unknown): string {
  const error = readString(body, 'error') ?? readString(body, 'errorCode');
  const description = readString(body, 'error_description') ?? readString(body, 'message');
  if (error === null && description === null) return 'no error body';
  return [error, description].filter((part) => part !== null).join(': ');
}

function readString(body: unknown, key: string): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : null;
}

function readNumber(body: unknown, key: string): number | null {
  if (typeof body !== 'object' || body === null) return null;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
