# The Auth0 tenant, as reviewable files

Tenant state is configuration nobody reviews unless it is written down. These
files are the copy of what the production tenant is meant to hold, so a change
to it has a diff, and a tenant that drifted can be put back with the commands
at the end. `post-login-action.js` beside it is the same idea for the Action.

What lives here:

| File                        | What it sets                                                                      |
| --------------------------- | --------------------------------------------------------------------------------- |
| `theme.json`                | The Universal Login theme: cockpit colours, pill buttons, keyline card, no shadow |
| `custom-text/<prompt>.json` | English text for the login, sign-up, password and passkey screens                 |
| `post-login-action.js`      | The post-login Action: writes the claim the app admits a session on               |
| this file                   | The connection, applications and Action settings, and why                         |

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
   `post-login-action.js`, trigger `post-login` `v3`, runtime `node22`.
2. `POST /api/v2/actions/actions/{id}/deploy`.
3. `PATCH /api/v2/actions/triggers/post-login/bindings` with
   `{"bindings":[{"ref":{"type":"action_id","value":"<id>"}}]}`.

Check it with `GET /api/v2/actions/triggers/post-login/bindings`: one binding,
with a deployed version.

## The admin panel's delete client (`Cockpit admin panel (delete users)`)

Deleting a person from the admin panel removes them from Auth0 first and from
`app_user` second, and `server/auth/management.ts` explains why the order is
the design. The Auth0 half needs a Management API token, and this application
is the only thing that can get one.

| What           | Value                                                             |
| -------------- | ----------------------------------------------------------------- |
| Type           | Machine to Machine (`non_interactive`), `client_credentials` only |
| Client id      | `5KEW…`, in Vercel as `AUTH0_MANAGEMENT_CLIENT_ID`                |
| Client secret  | In Vercel as `AUTH0_MANAGEMENT_CLIENT_SECRET`, type Secret        |
| Client grant   | `cgr_R3gx…`, audience `https://<tenant>/api/v2/`                  |
| Scopes         | `delete:users`, and nothing else                                  |
| Vercel targets | Production only                                                   |

**Its own application, not `client-erin-island`.** The login client is a
regular web application whose secret signs people in. Granting it the
Management API would let the credential that admits users also delete them.
`readManagementConfig` refuses to fall back to it for the same reason.

**`delete:users` and nothing else, because the code makes one call.**
`deleteAuth0User` sends `DELETE /api/v2/users/{id}`, and that is the only
Management API request in the repository. It does not need `read:users`: it
never looks a user up first, and a 404 counts as "already gone", which is the
state it was asked for. Whoever adds a Management API call adds its scope to
this grant and to this table in the same pull request, and not before.

**What the secret can do if it leaks:** delete any user in the tenant,
admins included. It cannot read profiles, create users, change connections,
mint a login or grant itself more. That is destructive but not an escalation,
and the people it removes can sign up again and be re-approved. Rotate it with
`POST /api/v2/clients/{id}/rotate-secret`, set the new value on Vercel, and
redeploy.

**Production only, on purpose.** This secret deletes users from the production
tenant wherever it runs, and a preview deployment runs code nobody has merged
(on schema branches, against the production database too). Without it, Delete
on a preview answers 503 and Revoke still works.

**The secret is never on disk.** It was created and piped into
`vercel env add AUTH0_MANAGEMENT_CLIENT_SECRET --environment production
--sensitive` in one process. Vercel will not show a Secret again, so a lost
value is a rotation, not a lookup.

**Measured 2026-12-21:** a client-credentials request with these credentials
for `https://<tenant>/api/v2/` answers 200 with `scope` `delete:users`, `gty`
`client-credentials` and a 24-hour token. The app caches that token per warm
instance until a minute before it expires, so Delete mints at most one per
cold start. The panel's Delete has not yet run against the tenant: an
environment change reaches only deployments made after it, and production is
promoted by hand.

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
