# Backlog — autonomous evolution

Each item is self-contained: problem, acceptance test, affected files. Work one item per branch, TDD, keep the full suite + typecheck + lint green, and ship a `migrations.ts` bump (+ migration test) for any change to `AppState`.

## Deferred from v1 (explicitly cut to stay lean)

- **CSV / Excel export** — export the weekly grid, demand grid, and quarter financial summary. _Accept:_ a button produces a CSV whose totals match the on-screen totals. _Files:_ a new `src/lib/exportCsv.ts` + buttons in the relevant views.
- **What-if scenario compare** — duplicate a quarter's plan as a scenario and view side by side. _Accept:_ editing a scenario doesn't mutate the base; a diff view shows €/FTE deltas. _Files:_ `AppState` gains a `scenarios` slice (schema bump + migration); new `src/views/Scenarios/`.
- **Print / PDF one-pager** — print stylesheet for Quarter Financials + Cross-Reference. _Accept:_ `@media print` renders a clean one-page summary. _Files:_ `src/styles/print.css`, a Print action.
- **Per-project supply assignment** — split a resource's weekly % across projects so the cross-reference can say "Project X is short a Data Eng". _Accept:_ allocations carry an optional `projectId`; cross-reference can group by project. _Files:_ `Allocation` type (schema bump), Team Management grid, capacity engine.
- **Baseline/Flex split in the cross-reference** — show gap separately for Baseline vs Flex demand/supply. _Files:_ `capacity.ts` (new variant), Cross-Reference toggle.
- **Multi-engagement support** — manage more than one engagement file. _Files:_ persistence layer, a workspace switcher.
- **Undo / redo** — history stack over store mutations. _Files:_ `src/state/history.ts`.
- **Charts** — capacity trend and burn-vs-commitment over quarters. _Files:_ a small chart component (no heavy dep); Quarter Financials + Cross-Reference.

## Blocked on the Auth0 tenant, not on code (Phase 6, 2026-09-10)

Three things Phase 6 built or needs that **cannot be finished from this
repository**. Each is a tenant or platform setting; each has a measured reason
rather than a guess.

- **A Management API client-grant.** `DELETE` in the admin panel answers `503`
  and changes nothing, because the client the Vercel integration provisioned is
  a regular web application with no grant for `https://<AUTH0_DOMAIN>/api/v2/`.
  Measured: a client-credentials token request for that audience answers
  `403 access_denied — ... You need to create a "client-grant" associated to
this API.` _Fix:_ create a **machine-to-machine** application in the Auth0
  dashboard, authorise it for the Management API with `delete:users`, and set
  `AUTH0_MANAGEMENT_CLIENT_ID` / `AUTH0_MANAGEMENT_CLIENT_SECRET`.
  `server/auth/management.ts` is written and tested against a stubbed transport
  and works the moment the grant exists. _Do not_ make this the login client:
  the credential that signs users in must not also be able to delete them.
  _Accept:_ `deleteAuth0User` returns `{ ok: true, outcome: 'deleted' }`
  against the real tenant, and the row goes with it.

- **Passkey-only at the tenant.** The app refuses a session whose `amr` carries
  `pwd` (`server/auth/passkey.ts`), which is the half of the rule that lives in
  git. The other half — the tenant having **no password connection** — is a
  dashboard setting, and it is the half that stops an account being
  password-guessable in the first place. It could not be applied here for the
  same reason as above: no Management API grant, and the `auth0` CLI is not
  installed on this machine. _Accept:_ `auth0 apps show <client-id>` lists no
  `Username-Password-Authentication` connection, and a sign-in attempt offers
  only a passkey.

- **`amr` has never been observed from this tenant.** `PASSKEY_AMR = ['swk',
'hwk']` is sourced from RFC 8176 and the Auth0 skill's own table, not from a
  real ID token — because with no Management API grant no passkey user could be
  created to log in as. The direction of the failure is safe: an unrecognised
  `amr` locks everyone OUT, never in, and `describePasskeyRefusal` writes the
  actual value to the server log on the first refused sign-in. _Accept:_ one
  real passkey login reaches the cockpit; if it does not, the log line names
  the value to add. **Do not "fix" it by widening to any non-empty `amr`** —
  `["pwd"]` is a non-empty `amr`.

## Vercel settings this branch needs before it is deployed

Not code, and not something to do without deciding to. Listed so the deploy
step is a checklist rather than a debugging session.

- **Add `APP_BASE_URL`** to Production, Preview and Development. It is absent
  from all three today, and the app refuses **every** request without it —
  deliberately (`server/auth/auth0.ts` says why it is required rather than
  inferred from a request header).
- **Add `COCKPIT_BOOTSTRAP_SUB`** naming the Auth0 `sub` that should be the
  first administrator. Unset, every user is `pending` and nobody can approve
  anybody. The `sub` is visible to its owner on `/no-access` after their first
  sign-in, or via `npm run role list`.
- **Remove `AUTH_PASSWORD_HASH` and `AUTH_SECRET`** from all three
  environments. The code that read them is deleted, so they are a live
  credential with no consumer.

## The loop

1. Pick the top item. Branch.
2. Write the failing test (engine/state first, then view).
3. Implement minimally; `npm test && npm run typecheck && npm run lint` green.
4. For UI, screenshot via the preview MCP and check against the acceptance note.
5. Verify before claiming done; request a code review; commit; open a PR.
6. Surface to the user any ambiguous product decision — don't invent scope.
