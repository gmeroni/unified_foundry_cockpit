// Which `app_user` row an Auth0 session is, and which Auth0 user a row is.
//
// -------------------------------------------------------------------------
// A `sub` IS UNIQUE WITHIN ONE TENANT, AND THIS DATABASE SERVES TWO
// -------------------------------------------------------------------------
//
// Production and Preview use DIFFERENT Auth0 tenants against the SAME
// database. A `sub` names a person inside the tenant that minted it and says
// nothing about which tenant that was, and a tenant's administrators choose
// the `user_id` of the users they create. So keyed by the bare `sub`, whoever
// administers the preview tenant could create a user whose `sub` equals a
// production admin's, sign in on a preview deployment, and be handed that
// admin's row -- with writes to the production dataset, because the preview
// runs against it.
//
// THE FIX WITHOUT A MIGRATION: outside production the row key carries the
// tenant. A preview session for `auth0|abc` on tenant `dev-x.eu.auth0.com`
// is the row `dev-x.eu.auth0.com|auth0|abc`. Production keeps the bare `sub`,
// so every existing production row, grant and audit stamp is unchanged.
//
// WHY THE TWO KEY SPACES CANNOT MEET. An Auth0 `sub` is
// `<connection type>|<id>` (`auth0|…`, `google-oauth2|…`, `samlp|<name>|…`),
// and nothing before its first `|` contains a dot. A namespaced key always
// starts with a hostname, which always does. So no production `sub` can equal
// a namespaced key, and a namespaced key can only be minted by a session from
// the tenant it names.
//
// -------------------------------------------------------------------------
// WHAT DECIDES "PRODUCTION", AND WHICH WAY IT FAILS
// -------------------------------------------------------------------------
//
// `VERCEL_ENV`. Identities are namespaced when it is SET and is not
// `production`: Vercel's `preview` and `development`. When it is absent --
// local runs, the e2e server, CI, or a Vercel project with "Automatically
// expose System Environment Variables" unticked -- keys stay bare.
//
// That direction is chosen, and its cost is stated. db/store.ts refuses
// `VERCEL_ENV` as a safety discriminator because it can go missing; here the
// question is which side may break when it does. Namespacing whenever it is
// not `production` would lock every production user out (all rows `pending`)
// the day the variable went missing. Namespacing only when it says preview
// means a missing variable takes Preview back to the bare-`sub` exposure this
// file exists to close, and Production is never touched. The complete fix is
// separate: a Preview database of its own, and an `AUTH0_SECRET` per
// environment so a cookie minted on one cannot be replayed on the other.
//
// CONSEQUENCE FOR PREVIEW ADMINS: their old bare-`sub` rows no longer match.
// The first preview sign-in creates a `pending` row under the namespaced key,
// which `/no-access` displays; an admin grants it with
// `npm run role set <namespaced key> admin` (or the admin panel).
// `COCKPIT_BOOTSTRAP_SUB` on a namespaced deployment must be the namespaced
// key too, since it is compared against the key, not the `sub`.

/** Exactly the environment this module reads. Narrow, so a test supplies it. */
export interface IdentityEnv {
  readonly VERCEL_ENV?: string | undefined;
}

/** `process.env`, narrowed, through static property access (see ./auth0.ts). */
export function processIdentityEnv(): IdentityEnv {
  return { VERCEL_ENV: process.env.VERCEL_ENV };
}

/** True on a Vercel deployment that says it is not production. See the header. */
export function namespacesIdentities(env: IdentityEnv): boolean {
  const vercelEnv = env.VERCEL_ENV;
  return vercelEnv !== undefined && vercelEnv !== '' && vercelEnv !== 'production';
}

/** The separator Auth0 itself uses inside a `sub`, so a key reads like one. */
const SEPARATOR = '|';

/**
 * The `app_user` key for a session's `sub` minted by the tenant at `domain`.
 *
 * `domain` is the configured `AUTH0_DOMAIN`: the tenant this deployment sends
 * every login to, and therefore the tenant that issued any session it accepts
 * through its own login. ./auth0.ts checks it is a bare hostname.
 */
export function identityKey(sub: string, domain: string, env: IdentityEnv): string {
  return namespacesIdentities(env) ? `${domain}${SEPARATOR}${sub}` : sub;
}

/**
 * The Auth0 `sub` behind a row key, for a Management API call to the tenant at
 * `domain`; `null` when the row belongs to another tenant.
 *
 * On a namespaced deployment a bare key is a PRODUCTION identity, and a key
 * prefixed with another hostname is another tenant's: deleting either through
 * this tenant's Management API would at best 404 and at worst remove an
 * unrelated user who happens to hold the same id. So both answer `null`.
 */
export function auth0SubOf(key: string, domain: string, env: IdentityEnv): string | null {
  if (!namespacesIdentities(env)) return key;
  const prefix = `${domain}${SEPARATOR}`;
  if (!key.startsWith(prefix)) return null;
  const sub = key.slice(prefix.length);
  return sub === '' ? null : sub;
}
