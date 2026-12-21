# The Auth0 tenant, as reviewable files

Tenant state is configuration nobody reviews unless it is written down. These
files are the copy of what the production tenant is meant to hold, so a change
to it has a diff, and a tenant that drifted can be put back with the commands
at the end. `../auth0-post-login-action.js` is the same idea for the Action.

What lives here:

| File                        | What it sets                                                                      |
| --------------------------- | --------------------------------------------------------------------------------- |
| `theme.json`                | The Universal Login theme: cockpit colours, pill buttons, keyline card, no shadow |
| `custom-text/<prompt>.json` | English text for the login, sign-up, password and passkey screens                 |
| this file                   | The connection, application and Action settings, and why                          |

## Why the tenant only hides passwords

Auth0 does not let a database connection that offers passkeys switch passwords
off: `authentication_methods.password.enabled` must stay `true` (generally
available behaviour; only an Early Access feature lifts it, and it was not
requested). So the tenant takes away every password path it can, and the app
refuses whatever is left: `server/auth/passkey.ts` turns any session carrying
`pwd` away.

## The database connection (`Username-Password-Authentication`)

`PATCH /api/v2/connections/{id}` **replaces `options` whole**, so GET it first,
change these keys, and send the complete object back.

| Key                                               | Value      | Why                                                                                                                                                                 |
| ------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `authentication_methods.password.signup_behavior` | `block`    | A new account can only be made with a passkey. Measured 2026-12-21: sign-up goes email, then "Create your passkey", with no password field anywhere.                |
| `authentication_methods.password.api_behavior`    | `optional` | Auth0 refuses `block` unless this is `optional`. It lets the API create a user with no password, which takes nothing away.                                          |
| `disable_self_service_change_password`            | `true`     | No "Forgot password" link. A password reset is a way to mint a password for a passkey account.                                                                      |
| `passkey_options.challenge_ui`                    | `both`     | The passkey button and autofill both offer the passkey.                                                                                                             |
| `passkey_options.progressive_enrollment_enabled`  | `true`     | An account made before the block still signs in with its password at Auth0, and is offered a passkey straight after. That is the recovery path `/denied` describes. |
| `passkey_options.local_enrollment_enabled`        | `true`     | A person on a new device can add a passkey for it.                                                                                                                  |

## The application (`client-erin-island`)

`initiate_login_uri` is `https://unified-foundry-cockpit.vercel.app/sign-in`.
Anything that starts a login at Auth0 without the app (an expired transaction,
a bookmarked Auth0 page) sends the visitor to the app's front door, which
explains the passkey before Auth0 asks for anything.

## The post-login Action

The app admits a session only on the claim this Action writes. Without it every
sign-in fails closed: on 2026-12-21 the production tenant had **no Actions and
no bindings at all**. Installing it takes three calls, and the last one is the
one people forget: a deployed Action that is not in the Login flow does nothing.

1. `POST /api/v2/actions/actions` with the code from
   `../auth0-post-login-action.js`, trigger `post-login` `v3`, runtime `node22`.
2. `POST /api/v2/actions/actions/{id}/deploy`.
3. `PATCH /api/v2/actions/triggers/post-login/bindings` with
   `{"bindings":[{"ref":{"type":"action_id","value":"<id>"}}]}`.

Check it with `GET /api/v2/actions/triggers/post-login/bindings`: one binding,
with a deployed version.

## Re-applying

A Management API token comes from the dashboard: Applications > APIs > Auth0
Management API > API Explorer. It is valid for 24 hours and carries every
scope, so delete the API Explorer application when you are done.

```sh
D=icfg-flzc9xgfjx3q8amnnog1pav6.us.auth0.com
H="Authorization: Bearer $AUTH0_MGMT_TOKEN"

# Theme: POST creates it once; after that PATCH the id GET returns.
curl -s -H "$H" https://$D/api/v2/branding/themes/default
curl -s -X PATCH -H "$H" -H 'content-type: application/json' \
  --data @infra/auth0/theme.json https://$D/api/v2/branding/themes/<themeId>

# Text: one PUT per prompt. The file name is the prompt name.
for p in login-id signup-id passkeys login-password signup-password; do
  curl -s -X PUT -H "$H" -H 'content-type: application/json' \
    --data @infra/auth0/custom-text/$p.json \
    https://$D/api/v2/prompts/$p/custom-text/en
done
```

Theme limits Auth0 enforces: `button_border_radius` is at most 10 (the pill
shape comes from `buttons_style`), and every one of `borders`, `colors`,
`fonts`, `page_background` and `widget` must be present.

No `font_url`: serving IBM Plex to Auth0 would add a public, CORS-open path to
the gate. Auth0's default face is the stated trade.
