// THE AUTH0 POST-LOGIN ACTION. Paste this into the tenant; keep this file as
// the reviewable copy of what is running there.
//
// Auth0 Dashboard > Actions > Library > Build Custom > "Add authentication
// methods to the token", trigger "Login / Post Login" > paste > Deploy > then
// drag it into the Login flow (Actions > Triggers > post-login) and Apply.
//
// -------------------------------------------------------------------------
// WHY THIS EXISTS
// -------------------------------------------------------------------------
//
// AUTH0 DOES NOT PUT `amr` IN THE ID TOKEN. Measured in production twice on
// 2026-09-10 -- a password login, then a passkey login on the same account --
// and both arrived at the app with no `amr` claim at all:
//
//   [auth] refusing auth0|… : the token carried no usable amr claim (undefined)
//
// So `server/auth/passkey.ts` was reading a claim that is never sent, and no
// amount of adding values to its accept list could have fixed it. Auth0's
// `performed_amr: ["phr"]` is a field on a LOG EVENT, not on the token, and
// Auth0's ID-token reference does not document `amr` in either direction.
//
// This Action closes that gap the supported way: it copies
// `event.authentication.methods` -- which Auth0 DOES populate -- into a claim
// this app names. The gate then judges an explicit value instead of hoping for
// an implicit one.
//
// -------------------------------------------------------------------------
// IT DECIDES NOTHING
// -------------------------------------------------------------------------
//
// It reports the method names and stops. The passkey/not-passkey decision stays
// in `server/auth/passkey.ts`, in the repository, under test, next to the
// comment explaining it -- not in a textarea in a dashboard that no review sees
// and no test covers. If this Action decided, the security policy would live
// somewhere it could be edited without a diff.
//
// The consequence worth stating: an absent claim is refused, not defaulted. If
// this Action is removed, disabled, or dropped from the flow, every sign-in
// fails CLOSED and the refusal log names the claim as undefined.

exports.onExecutePostLogin = async (event, api) => {
  // Must match AUTHN_METHODS_CLAIM in server/auth/passkey.ts exactly. Auth0
  // silently drops custom claims under an auth0.com namespace, so this is a
  // domain the tenant does not own -- which is what the spec asks for.
  const CLAIM = 'https://cockpit.unified-foundry/authn_methods';

  const methods = Array.isArray(event.authentication?.methods)
    ? event.authentication.methods.map((m) => m && m.name).filter((n) => typeof n === 'string')
    : [];

  // Set unconditionally, INCLUDING when the list is empty. An empty array and a
  // missing claim mean different things to the app: empty says "the Action ran
  // and Auth0 reported no methods", missing says "the Action is not installed".
  // Both are refused, and the log line distinguishes them, which is the
  // difference between debugging the tenant and debugging the code.
  api.idToken.setCustomClaim(CLAIM, methods);
};
