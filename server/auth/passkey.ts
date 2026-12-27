// WAS THIS LOGIN A PASSKEY? The one question that makes a single public layer
// defensible, answered from the ID token's `amr` claim.
//
// WHY THIS FILE EXISTS AT ALL, given the tenant is supposed to have no password
// connection. Because "the tenant is configured correctly" is a claim about a
// dashboard, and this deployment holds 23 client projects and 15 named people on
// a public URL. A tenant setting can be changed by anyone with the Auth0
// dashboard, in one click, with no diff, no review and no deploy. This check is
// the half of the rule that lives in git: if a password connection is ever
// re-enabled, a password login still cannot reach the cockpit, and the refusal
// says so in the server log. It is a tenant-drift alarm as much as a gate.
//
// AND IT IS NOT A SUBSTITUTE FOR THE TENANT CONFIGURATION. A check here refuses
// a password login AFTER Auth0 has accepted it, so the account is still
// password-guessable and still shows up in Auth0's logs as a success. The tenant
// having no password connection is what stops that; this stops it reaching the
// data. Both, because they fail differently -- the same argument
// server/auth/gate.ts and this app's second check make one layer up.
//
// -------------------------------------------------------------------------
// THE VALUES, AND WHERE THEY COME FROM
// -------------------------------------------------------------------------
//
// `amr` is RFC 8176 "Authentication Method Reference Values", and the subset
// Auth0 emits is tabulated in the `auth0` skill's feature-mfa reference, which
// marks it protocol-level:
//
//     pwd    password                          otp    TOTP authenticator app
//     mfa    multi-factor completed            sms    SMS code
//     hwk    hardware key (WebAuthn security   email  email code
//            key)                              fed    federated (social /
//     swk    software key                             enterprise)
//     pop    proof of possession
//
// A passkey is WebAuthn. A platform passkey (Touch ID, Windows Hello, iCloud
// Keychain, a password manager) is a SOFTWARE-secured key -- `swk`. A roaming
// authenticator (a YubiKey) is a HARDWARE-secured key -- `hwk`. Either satisfies
// the requirement, because either is possession of a device plus user
// verification, and both are phishing-resistant by construction: the credential
// is scoped to the origin by the browser, so there is no phishable secret.
//
// -------------------------------------------------------------------------
// EXERCISED BOTH WAYS, AND `app_user` WAS THE EVIDENCE ALL ALONG
// -------------------------------------------------------------------------
//
// This section used to say that no real `amr` had ever been observed, that no
// passkey user existed to log in as, and that the list below was a guess.
// THE FIRST TWO WERE ALREADY FALSE WHEN THEY WERE WRITTEN, and the thing that
// disproves them is a table this repo reads on every request.
//
// THE PROOF MECHANISM, so it can be re-derived rather than trusted.
// `currentAccess` in server/auth/access.ts calls `isPasskeyAuthentication`
// and returns `wrong-method` BEFORE it reaches `ensureAppUser`. A refused
// session therefore never touches the database at all. So every
// `app_user.last_seen_at` stamp is a request that passed THIS function --
// the column is an admit log, and it was never read as one.
//
//   * ADMITTED, and not for the first time. `npm run role list` on
//     2026-10-06 shows an `auth0|…` account with
//     `last_seen 2026-10-02T15:38:58Z` -- an account that is not the one used
//     for any of this work, stamped three weeks after `d7297ed` shipped this
//     gate on 2026-09-10. The admit path has been working in a real
//     deployment that whole time.
//   * REFUSED. On 2026-10-02 an email/password login was accepted by Auth0
//     and rejected here; app/denied/page.tsx rendered. That is the
//     tenant-drift alarm at the top of this file firing for real, on a tenant
//     that did have a password connection enabled.
//
// WHICH TENANT THOSE ROWS BELONG TO CANNOT BE READ OFF THE DATA. They predate
// ./identity.ts: until 2026-12-27 rows were keyed by the bare `sub` on every
// deployment, though Preview and Production share the database and use
// different Auth0 tenants. Since then a non-production row's key carries its
// tenant, but those two rows are bare. Do not infer from them that a
// particular environment is configured; the only safe reading is that at
// least one tenant has passkeys enabled and the admit path works there.
//
// A second `auth0|…` account was admitted on
// 2026-10-02 and again on 2026-10-06 after passkeys were enabled on the
// staging connection. So the list below is no longer a guess about whether it
// admits a real passkey: it does.
//
// WHAT IS STILL UNREAD, because the distinction matters more than the
// reassurance. Nobody has read the literal `amr` ARRAY. The accepted login
// proves the tenant sent at least one value this list contains; it does not
// say which, and it says nothing about the other two. So `phr`, `swk` and
// `hwk` remain individually unconfirmed, and the comment under each is still
// sourced from documentation rather than from this tenant.
//
// Reading it needs no Management API: `describePasskeyRefusal` renders the
// actual `amr` into the SERVER log on every refusal. One deliberate
// password login against the deployment, then `vercel logs`, closes it.
//
// What still holds, unchanged:
//
//   * The direction of the failure is safe. An `amr` this function does not
//     recognise is refused, so a wrong value locks everyone OUT, never in.
//   * It is a one-line fix when it happens, and the log line says which line.
//   * Do not "fix" it by widening this to "any non-empty amr". That is the same
//     as deleting the file: `["pwd"]` is a non-empty amr -- and we now know
//     from the first bullet above that `["pwd"]` is a session this deployment
//     really does receive.

/**
 * `amr` values that mean "the user proved possession of a WebAuthn credential".
 *
 * `phr` IS THE ONE AUTH0 DOCUMENTS, and it leads for that reason. Auth0's own
 * passkey write-up says: "For passkey-based logins, `"performed_amr": ["phr"]`
 * is included" -- phishing-resistant. `swk` and `hwk` are the RFC 8176 software
 * and hardware key values this file originally guessed at; they are kept because
 * an extra accepted value costs nothing and a missing one locks everyone out,
 * and because the RFC values are what a non-Auth0 IdP would emit.
 *
 * STILL NOT VERIFIED AGAINST A LIVE PASSKEY LOGIN. The first production sign-in
 * on 2026-09-10 was a PASSWORD sign-up (`sub` began `auth0|`, tenant still had
 * the database connection's password method on) and carried NO `amr` at all, so
 * it proved the refusal path works and nothing about this list. Auth0's ID-token
 * reference does not document `amr` in either direction, and the sentence above
 * describes a log event's `details.prompts`, which is not the same object as the
 * ID token claim. Read the next refusal's log line before trusting this.
 *
 * `pop` is NOT here, and that is deliberate rather than an oversight. RFC 8176
 * defines it as proof-of-possession of a key, which WebAuthn satisfies -- but so
 * does a bearer-token binding and a client certificate, neither of which is a
 * passkey and neither of which involves a user. It is too broad to be the thing
 * that admits somebody to client contract values. If a real Auth0 passkey login
 * turns out to emit `pop` and nothing else, adding it is a deliberate change to
 * this constant with the log line as evidence -- not a widening done in advance
 * against a value nobody has seen.
 */
export const PASSKEY_AMR: readonly string[] = [
  // What an Auth0 Action reports in `event.authentication.methods[].name`.
  // Auth0 does not document the enum, so all four WebAuthn spellings it is
  // known to use are listed rather than one guessed at. Every one of them means
  // "a WebAuthn credential was presented" and nothing else does -- a password is
  // `pwd`/`password`, a social login is `federated`, neither of which is here.
  'passkey',
  'webauthn',
  'webauthn-roaming',
  'webauthn-platform',
  // RFC 8176 / OIDC `amr`, for an IdP that sends the standard claim.
  'phr',
  'swk',
  'hwk',
];

/**
 * `amr` values that mean a password was typed, whatever else happened.
 *
 * ONE ENTRY, AND IT REFUSES EVEN ALONGSIDE A PASSKEY. `["pwd", "swk", "mfa"]` --
 * a password with a passkey as the second factor -- is a STRONGER login than a
 * passkey alone, and this refuses it anyway. That is a policy choice and not a
 * security judgement, so it is worth being explicit about: this deployment's
 * rule is that no password exists, and a login that used one is evidence the
 * tenant has drifted from that. Refusing is how the drift becomes visible on the
 * first sign-in instead of on the next review. The cost of being wrong is one
 * person being told to use their passkey.
 */
export const REFUSED_AMR: readonly string[] = ['pwd', 'password'];

/**
 * The shape `amr` arrives in, which is "whatever was in the token".
 *
 * `unknown` and not `string[]`, because this value comes off a decoded JWT and
 * the SDK types the user object's index signature as `any`. Every narrowing this
 * function needs is done below, on the value it was actually given -- a cast at
 * the call site would move the guess somewhere nothing tests it.
 */
export type AmrClaim = unknown;

/**
 * The claim an Auth0 post-login Action writes the authentication methods into.
 *
 * WHY THIS EXISTS AT ALL: Auth0 DOES NOT PUT `amr` IN THE ID TOKEN. Measured in
 * production on 2026-09-10, twice -- a password login and then a passkey login
 * on the same account -- and both refused with the same line:
 *
 *   the token carried no usable amr claim (undefined)
 *
 * So the original design read a claim that is never sent, and no value added to
 * PASSKEY_AMR could have fixed it. Auth0's `performed_amr: ["phr"]` is a field
 * on a LOG EVENT, not on the token, and its ID-token reference does not document
 * `amr` in either direction.
 *
 * The supported route is an Action, which puts `event.authentication.methods`
 * into a namespaced claim we choose (`infra/auth0/post-login-action.js` is the
 * source, committed so the thing running in the tenant is reviewable). That
 * makes the evidence EXPLICIT rather than hoped for: if the claim is missing,
 * the Action is not installed, and the refusal log says which.
 *
 * The namespace must not be an auth0.com domain -- Auth0 silently drops those.
 */
export const AUTHN_METHODS_CLAIM = 'https://cockpit.unified-foundry/authn_methods';

/**
 * The evidence to judge, preferring the Action's claim over `amr`.
 *
 * BOTH, AND IN THAT ORDER. The Action's claim is what this deployment actually
 * gets; `amr` stays as the fallback so the module still behaves correctly in
 * front of an IdP that does send it, and so every existing test keeps meaning
 * what it meant. Neither is trusted more than the other -- the same accept and
 * refuse lists judge whichever one is present.
 */
export function passkeyEvidence(user: Readonly<Record<string, unknown>>): AmrClaim {
  const fromAction = user[AUTHN_METHODS_CLAIM];
  return fromAction === undefined ? user['amr'] : fromAction;
}

/**
 * Did this login use a passkey, and only a passkey?
 *
 * FALSE FOR EVERY ANOMALY, and the list is long on purpose: `undefined` (the
 * claim is absent -- the common case if the SDK was not asked to keep it), a
 * string rather than an array, an empty array, an array with a non-string in it,
 * an array with no possession factor, an array containing `pwd`. One boolean,
 * and the caller cannot tell them apart.
 *
 * PURE, AND TAKES ONLY THE CLAIM. The same property `isPublicPath` has in
 * ./gate.ts and for the same reason: the answer cannot vary with the
 * environment, the request or the time, so a test can enumerate the whole input
 * space rather than sample it.
 */
export function isPasskeyAuthentication(amr: AmrClaim): boolean {
  const methods = amrMethods(amr);
  if (methods === null) return false;
  if (methods.some((method) => REFUSED_AMR.includes(method))) return false;
  return methods.some((method) => PASSKEY_AMR.includes(method));
}

/**
 * Is the evidence simply NOT THERE -- absent, `null`, or an empty list?
 *
 * ABSENT IS NOT WRONG, and server/auth/gate.ts treats them differently. A
 * session naming the wrong method (`pwd`, `federated`) used it, and logging in
 * again would mint the same session, so it goes to /denied. A session naming
 * NO method is what Auth0 mints right after a passkey SIGN-UP: that transaction
 * registered a credential rather than authenticating with one, and Auth0 does
 * not report it the way it reports a passkey log-in. One interactive log-in
 * fixes it, so that is where the gate sends it -- once.
 *
 * FALSE FOR ANYTHING MALFORMED, like `amrMethods`: a string, an object, an array
 * holding a non-string. Those are not "nothing reported", they are a token this
 * code does not understand, and they stay refused.
 *
 * It decides nothing about admission. `isPasskeyAuthentication` is false for
 * every input this is true for, and only that function admits.
 */
export function hasNoPasskeyEvidence(evidence: AmrClaim): boolean {
  return (
    evidence === undefined ||
    evidence === null ||
    (Array.isArray(evidence) && evidence.length === 0)
  );
}

/**
 * The claim as a list of methods, or `null` if it is not one.
 *
 * SEPARATE FROM THE DECISION so the log line below and the decision above cannot
 * disagree about what the claim said. An earlier shape of this had the narrowing
 * inline and the log line re-deriving it with `JSON.stringify`, which printed
 * `"swk"` for a string claim that the decision had already rejected as not an
 * array -- a log that contradicts the refusal it explains.
 *
 * EVERY element must be a string. An array like `['swk', 42]` is refused rather
 * than filtered, because a token whose `amr` is not a list of strings is not a
 * token this code understands, and "understand the half I recognise" is how a
 * parser becomes an attack surface.
 */
function amrMethods(amr: AmrClaim): readonly string[] | null {
  if (!Array.isArray(amr)) return null;
  if (amr.length === 0) return null;
  if (!amr.every((method) => typeof method === 'string')) return null;
  return amr as readonly string[];
}

/**
 * One line for the SERVER LOG saying why a session was refused, naming the
 * actual `amr`.
 *
 * FOR THE LOG AND NOTHING ELSE. It interpolates a value from the token, so it is
 * exactly the kind of string db/reference.ts exists to keep out of a response
 * body -- the caller pairs it with a `failureReference()` and sends the client
 * the same fixed sentence it would get for any other refusal. There is no
 * response-shaped variant of this function on purpose: one that existed would
 * eventually be called.
 *
 * IT IS ALSO THE REMEDY for the one thing this module could not verify. If Auth0
 * turns out to emit an `amr` for passkeys that `PASSKEY_AMR` does not list, this
 * line is what says so, in full, on the first sign-in.
 */
export function describePasskeyRefusal(amr: AmrClaim): string {
  const methods = amrMethods(amr);
  if (methods === null) {
    return `the token carried no usable amr claim (${typeof amr}); a passkey login is required`;
  }
  const refused = methods.filter((method) => REFUSED_AMR.includes(method));
  if (refused.length > 0) {
    return `amr [${methods.join(' ')}] includes a refused method [${refused.join(' ')}]; this deployment has no password login`;
  }
  return `amr [${methods.join(' ')}] carries none of [${PASSKEY_AMR.join(' ')}]; a passkey login is required`;
}
