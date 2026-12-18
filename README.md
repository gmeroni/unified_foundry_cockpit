# Unified Foundry — Resource & Contract Cockpit

A web app for a delivery lead to reconcile **staffing**, **project demand** and
**contract value** in one place, instead of across a spreadsheet tangle.

It answers two questions at a glance:

- **"Do I need more or fewer people in a given month?"** — cross-referencing the
  team you have staffed (weekly FTE) against what your projects demand (monthly
  FTE by skill).
- **"What is this portfolio worth, and how much of it is actually contracted?"**
  — computing each project's cost from its estimate, attributing it to a Work
  Order per quarter, and showing contracted against net pipeline.

## The six views

| View                              | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Team** (`/`)                    | One page, two views behind a switch. **Gap by skill**: the skill × month gap heatmap for the selected quarter, with the month read and the biggest shortfalls in the rail. **Weekly roster** (`/?view=roster`; `/capacity` redirects here): the quarter's own roster, weekly FTE per person per area, rolled up to supply by skill and month. Each quarter owns its roster — copy one forward rather than re-adding people.                                                                                                                                                                                                                              |
| **Project Estimates** (`/demand`) | A card per project: attributes, per-quarter WO assignment, and the editable role × month FTE grid with live €. A new project starts on the quarter you are looking at; an existing one can be **shifted** to a later start month with its monthly effort intact, or **archived** onto a shelf at the foot of the page. Plus demand by skill.                                                                                                                                                                                                                                                                                                             |
| **Roadmap** (`/roadmap`)          | Every project's horizon on one month axis, each bar cut at its quarter boundaries and coloured by whether that quarter is on a Work Order. Bars are PACKED: a lane is not a project, and two projects whose months do not overlap share a row, with parts of one initiative kept on the same lane and joined by a dotted run. Read-only, full-horizon: it is the one view the quarter picker does not scope. Shows where the contract stops.                                                                                                                                                                                                             |
| **Delivery plans** (`/plans`)     | DevOps effort read against the quotations. **Burn**: one row per project name (quoted vs. sized backlog, burned, in flight, headroom), a burn-up chart, the stories behind each figure, and an archive for names no longer worth watching. **Mapping**: project names joined to DevOps tags by lines; editors drag a tag onto a name (or use Connect…) to make a tag rule. Effort is story points, converted to man-days by the factor in Data & Settings. Editors import the DevOps extract (`.csv`); planning (plan export, Gantt, quotation-to-plan links) is parked behind `src/views/Plans/plansFeatures.ts`. See `data/README.md`, "Plan sources". |
| **Contract & WOs** (`/contract`)  | Portfolio total = contracted + net pipeline, per-WO official values, and the by-quarter/by-funding breakdowns.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Data & Settings** (`/data`)     | Skill profiles, rate card, WO registry, business-day overrides, import/export/reset.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

## The money model

- A **cell** (role × month) costs `FTE × business-days-in-month × rate`.
- Per quarter, projects are walked in list order and their AUTO man-days
  accumulate against a **baseline budget** (`rateConfig.baselineThresholdMD`).
  While the running total including a project stays inside the budget, that whole
  project bills at the **baseline rate**. The first project that would push it
  over — and every project after it that quarter — bills entirely at **flex**. It
  is a hard cutoff, and a project is baseline-or-flex as a whole; its man-days
  are never split.
- Flex rates depend on when the project was created. Before the cutoff
  (`RATE_CUTOFF_ISO`, 2026-08-31, in `src/domain/rates.ts`) a project bills the
  legacy `flexSimpleRate` / `flexPremiumRate`; on or after it, the FX-corrected
  `newFlexSimpleRate` / `newFlexPremiumRate`. A missing or empty `createdAt`
  sorts before the cutoff. Premium applies to skill profiles flagged
  `premiumFlex`.
- **No figure is quoted here on purpose.** The rate card is `rateConfig` — data,
  editable in Data & Settings, and different in the demo seed and in the
  deployment. The committed seed's card is deliberately invented (round hundreds;
  `db/seed.sql` says why), so a number from a screenshot is not a price list.
  `src/engine/cost.ts`'s header is the specification, and it records which parts
  of this model the live dataset actually exercises — most of it is dormant.
- A per-row **rate override** bills flat, outside the budget entirely: it neither
  consumes the baseline pool nor takes the baseline discount.
- A quarter PRESENT in a project's `woByQuarter` is **contracted** to that WO;
  absent means **pipeline**. A **descoped** project costs nothing but its client
  estimate is a negative adjustment — either a credit against a named WO, or a
  reduction of net pipeline.
- An **archived** project reaches no figure at all: no demand, no gap, no cost,
  no pipeline, no contracted value, and its months leave the global horizon.
  That is the difference from descoped, and it is the whole point of having
  both — descoped SUBTRACTS a project that was priced and cut, archived
  contributes nothing in either direction. Archived wins wherever both apply.
  It is reversible, and reversing it restores the project exactly.

`src/engine/cost.ts` is the authority on all of the above; the header comment
there is the specification.

## Where the data lives

**Postgres**, shaped by `db/schema.sql`. `DATABASE_URL` if it is set (Neon, in
production), otherwise an embedded [PGlite](https://pglite.dev) database — the
same Postgres compiled to WebAssembly, so tests, CI and offline dev need no
service and no account. Read [`data/README.md`](data/README.md) for the whole
chain: schema → store → the `/api/state` wire contract → `AppState` → engine →
views, plus how two open tabs stay out of each other's way.

Short version: the server serves the database over `/api/state`
(`app/api/state/route.ts`), so every browser on it shares one store, and writers
serialise on a transaction-scoped **advisory** lock rather than overwriting each
other — not on the `meta` row itself, which the write path deletes and
re-inserts. `lockRevision` in `db/snapshot.ts` explains why that distinction is
the difference between a 409 and a silently lost save. The wait for that lock is
bounded, so one stalled writer costs one request a retryable 503 instead of
queueing everybody behind it. There is no build any more that has no server —
that was the whole reason for the Next.js migration. `localStorage` is a
write-only mirror: every autosave writes it so a failed server write leaves the
work somewhere retrievable, and nothing reads it back, because a tab that quietly
continues on a private copy of shared data is worse than one that refuses to
open. `/data/` is gitignored — it holds
real client projects and real people's names, including the pre-Postgres
`data/cockpit.db` that `npm run push:live` exists to move.

## Boot

`app/(cockpit)/layout.tsx` reads the snapshot **on the server**, in the same
request, and hands it to a client `StateProvider` as initial state. The browser
therefore makes no `/api/state` call before its first render, and there is no
version of this app that renders the seed and then replaces it.

That read lives in a **route group** rather than in the root layout, and the
group is a boundary rather than a folder: the six views are inside it and the
refusal pages (`/denied`, `/no-access`) are not, so being told why you cannot
come in neither needs the database nor touches it. Without that boundary an
unreachable or empty store would take those pages down with it — which is
exactly the deployment where someone needs to sign in and read the remedy. The parentheses mean the group
contributes nothing to any URL.

Four outcomes, and the last two are the ones that matter:

| The store                     | What you see                                                         |
| ----------------------------- | -------------------------------------------------------------------- |
| holds a snapshot              | the app, already populated                                           |
| is empty (embedded PGlite)    | the app on its bundled seed; the first autosave creates the snapshot |
| is empty (a set DATABASE_URL) | a blocking error naming `npm run push:live`, and no app at all       |
| cannot be read                | a blocking error, and no app at all                                  |

The third row is the same argument as the fourth, one step earlier. A configured
database that happens to be empty used to fill itself with the eight-project
**demo** dataset, and eight projects with plausible euro figures look exactly
like a working deployment — so the deployment that had loaded no data was the one
that looked fine. `data/README.md` has the rule and why it keys on
`DATABASE_URL` rather than on `VERCEL_ENV`.

That rule is checked **twice** — once when the store opens, and again on every
boot read. The store is opened once per server process and kept, so a configured
database emptied _after_ a successful open (a Neon branch reset, a restore, a
`TRUNCATE`) would otherwise land in the second row and let the browser write its
own bundled seed into the real database. `bootSnapshot` in `server/state.ts` has
the chain, and `server/state.test.ts` reproduces it.

The version before this awaited a `GET /api/state` with a four-second timeout
before it called `render()` — no spinner, no skeleton, so a slow store was a
blank white page — and on any unexpected answer it switched to per-browser
`localStorage` and said nothing.

The interactive tree is deliberately **not** server-rendered
(`app/providers.tsx` explains why: the Zustand store is module scope, and a
module-scope store on a server is shared by every request the process is
handling). The snapshot still travels with the document, which is the part that
made the old boot slow.

## When a view throws

Boot failing is one thing. A view throwing **after** the app is up used to be
another: nothing sat above the views, so React unmounted the tree and the
browser showed its own blank page, with nothing written where a person would
look for it. Eight boundaries now cover it.

| Boundary                    | Catches                                                                                                  |
| --------------------------- | -------------------------------------------------------------------------------------------------------- |
| one per cockpit route (six) | a throw inside that view                                                                                 |
| `app/error.tsx`             | anything under the root layout with no closer one — the cockpit layout's own body, `/admin`, `not-found` |
| `app/global-error.tsx`      | the root layout itself                                                                                   |

All eight render `app/route-error.tsx`, which **never renders `error.message`** —
only a reference, either Next's `error.digest` (shape-checked before it is
printed) or a locally minted twin of `db/reference.ts`. That is the same line
`app/boot-gate.tsx` and `server/state.ts` already draw, for the same reason: a
render throw can carry a driver string, and the panel is reachable on a
deployment.

**Only the six say your work is safe**, and the distinction is load-bearing
rather than tonal. They are provably below `StateProvider`, so `reset()`
re-renders the view and nothing else — the store is untouched and autosave stays
armed. The other two sit above it and promise nothing about the store; the root
one also catches `/admin` and `not-found`, where nothing has booted and there is
no store to promise anything about. Getting that wrong reassures someone whose edit is gone.

`error.digest` is always `undefined` at the six, because `app/providers.tsx`
loads the tree with `ssr: false` and those views therefore never render on a
server. The reference they show is minted in the browser and exists nowhere else
— which is why the copy does not claim a server log explains it.

## The gate, and who may do what

**Auth0 owns identity. This app owns authorisation.** That split is the whole
design. Auth0 holds the users, the passkeys, the dashboard and the audit log;
an `app_user` table in the cockpit's own Postgres holds who may read and who
may write. The two meet at exactly one value — the Auth0 `sub` — and nothing
else crosses.

### Signing in

There is **no password**. The tenant has a **passkey-only** connection, and a
session that did not come from a passkey is refused even if Auth0 accepted it.

`server/auth/passkey.ts` judges that from a **namespaced claim an Auth0
post-login Action writes** — `https://cockpit.unified-foundry/authn_methods`,
source in `infra/auth0-post-login-action.js` — falling back to a standard `amr`
for an IdP that sends one. **Auth0 does not**, which was measured in production
twice on 2026-09-10; if the claim is missing, the Action is not installed, and
the refusal log line says so. It accepts any of `passkey`, `webauthn`,
`webauthn-roaming`, `webauthn-platform`, `phr` (the one Auth0 documents), `swk`
(a platform passkey — Touch ID, Windows Hello, iCloud Keychain, a password
manager) or `hwk` (a security key), and refuses anything carrying `pwd` or
`password`.

The gate (`server/auth/gate.ts`) and the per-page check (`server/auth/access.ts`)
judge **the same evidence**, through `passkeyEvidence`. Until 2026-12-16 the gate
read `amr` alone, so the first session after a passkey **sign-up** landed on
`/denied` while logging in again worked. A session that carries **no evidence at
all** (no claim, or an empty one) is now sent to log in **once more**. Every
log-in is interactive (`prompt: login`), so that round trip performs a real
passkey ceremony. A short-lived `__Host-ufrm_reauth` cookie makes it one retry,
not a loop: a second evidence-free session goes to `/denied`. A session that
names the **wrong** method (`pwd`, `federated`) still goes straight to
`/denied`, and API paths still get a 403. The refusal log line prints both raw
values, `amr=` and the claim.

Two layers, because they fail differently. The tenant having no password
connection is what stops an account being password-guessable at all; that is a
dashboard setting anyone with the dashboard can change in one click, with no
diff, no review and no deploy. The `amr` check is the half that lives in git,
and it is a tenant-drift alarm as much as a gate — the refusal names the actual
`amr` in the server log, so a tenant that has drifted is diagnosed from one
line.

**A lost credential is reset by an administrator in the Auth0 dashboard**, not
by a code path here. There is deliberately no recovery flow to attack. Passkeys
sync through iCloud Keychain, Google Password Manager and 1Password, so a dead
phone is usually not a lost passkey.

### Four states, and a new sign-up gets nothing

Registration is **open** — anyone Auth0 admits can create an account — and
production is a **public URL**. Those two facts are why the default role is not
`viewer`:

| state     | can                                     |
| --------- | --------------------------------------- |
| `pending` | **nothing.** No data, no API, no pages. |
| `viewer`  | read                                    |
| `editor`  | read + write                            |
| `admin`   | read + write + manage users             |

A first sign-in creates a `pending` row and lands on `/no-access`, which says
"awaiting approval" and shows the visitor their own Auth0 `sub` so they can
give it to an administrator. An admin promotes them from there.

`pending` is ranked below `viewer` in `db/roles.ts`, and `viewer` is the
weakest thing any surface in the app requires — so "pending grants nothing" is
one comparison rather than a list of exclusions. The `Requirement` type
**excludes** `pending`, so `requireAccess(access, 'pending')` — a guard that
would admit everybody while reading exactly like a guard — is a compile error.

**Revoking is a separate column, not a demotion.** A revoked row keeps its
role, survives every later sign-in (so signing out and back in is not a way
around it), and gives the check a second, independent reason to refuse. A
stranger has to beat both.

### The first administrator

Everyone defaults to `pending`, so somebody has to be an admin before anybody
can be promoted. **Not "the first user wins"** — on a public URL with open
registration that is a race an attacker can win by registering before the
intended owner.

Set **`COCKPIT_BOOTSTRAP_SUB`** to the Auth0 `sub` that should be an
administrator. It is checked **at row creation only**, which is what stops it
re-promoting an admin somebody deliberately demoted, or un-revoking anybody.

| if it is…                                          | then…                                                                               |
| -------------------------------------------------- | ----------------------------------------------------------------------------------- |
| unset                                              | everybody is `pending`. Nobody can approve anybody. A locked door, not an open one. |
| mistyped, or a `sub` that never signs in           | exactly the same as unset. It grants admin to nobody.                               |
| set **after** the intended admin already signed in | nothing happens — their row already exists.                                         |

All three have the same symptom and the same remedy:

```bash
npm run role list                                        # who exists, and how many admins
npm run role set -- --sub "auth0|…" --role admin         # the break-glass path
```

`npm run role` needs `DATABASE_URL` and a terminal, which is a higher bar than
an environment variable — and unlike the variable it can act on a row that
already exists. It does **not** bypass the last-admin guard.

### The admin panel

`/admin`, admin-only, enforced server-side. Lists every user with **role,
registration date and last seen**, and offers **change role**, **revoke** and
**delete**.

- **`last_seen_at` is written by the same upsert that reads the role**, so
  "last used the cockpit" costs no extra round trip and no Auth0 API call. It
  is more useful than Auth0's last-login, which records signing in rather than
  using the thing.
- **Revoke bites on the next REQUEST, not the next login.** Nothing caches a
  role, so a live session loses access immediately. The obvious implementation
  — deciding at session issue — would leave a revoked colleague working for the
  eight hours a session lasts.
- **An admin cannot remove the last administrator.** Demote, revoke and delete
  all refuse with a `409` when it would leave nobody able to administer the
  deployment, and a **revoked admin does not count** as one. The check runs
  inside the same transaction as the change, over `SELECT … FOR UPDATE` on the
  admin rows, so two admins demoting each other at the same moment cannot both
  pass it.

**Delete needs the Auth0 Management API, and this deployment cannot reach it
yet.** Deleting only the local row is a demotion wearing the word "delete" —
the account still authenticates, and the next sign-in recreates it as a fresh
`pending` user that the panel shows as a new sign-up. So delete calls Auth0
first and fails the whole operation if it cannot. Measured against the real
tenant:

```
403 access_denied — Client "…" is not authorized to access resource server
"https://<tenant>/api/v2/". You need to create a "client-grant" associated
to this API.
```

The client the Vercel integration provisioned is a regular web application with
no Management API grant, and this app deliberately does **not** fall back to
using it — the credential that signs users in should not also be able to delete
them. Until a machine-to-machine application exists and
`AUTH0_MANAGEMENT_CLIENT_ID` / `AUTH0_MANAGEMENT_CLIENT_SECRET` are set,
**delete answers `503` and changes nothing, and Revoke is the operation to
use**: it survives a re-login and takes effect on the next request.

### Where it is enforced

Every path goes through `proxy.ts` → `server/auth/gate.ts`, which decides
authentication (is this a passkey-authenticated human?) with no I/O beyond
decrypting a cookie. **No `config.matcher`**, deliberately: a matcher is a list
of paths that are _not_ gated, so every matcher is one regexp typo from
exempting a prefix silently. Without one the proxy runs on everything, and the
allowlist is `isPublicPath` — a pure function of the path, with a test per
entry _and_ a test per near-miss.

Exactly six things answer without a session: `/auth/login`, `/auth/callback`,
`/auth/logout` (the login round trip cannot complete otherwise), `/denied`,
`/robots.txt`, and the `/_next/static/` prefix. `/no-access` is **not** on that
list, and the difference is the reason there are two refusal pages: a `/denied`
visitor holds a session the gate itself refuses, so a gated page could never be
shown to them, while a `/no-access` visitor holds a session the gate accepts
and only the role refuses.

`/auth/login` is public and is **not simply handed over**. The SDK forwards
every query parameter except `returnTo` straight into Auth0's `/authorize`, so
without a filter the login endpoint is an open proxy for authorization
parameters — `screen_hint=signup`, `connection=…`, `prompt=none` — from anyone
on the internet. This app sends none of them, so the allowed set is exactly
`returnTo`.

**Authorisation is decided separately, where the data is** (`server/auth/access.ts`),
and on **every** surface that carries client data:

| surface                      | requires |
| ---------------------------- | -------- |
| `GET`/`HEAD /api/state`      | `viewer` |
| `PUT`/`POST /api/state`      | `editor` |
| `GET /api/plans`             | `viewer` |
| `POST /api/plans`            | `editor` |
| the six cockpit pages        | `viewer` |
| `/admin`, `/api/admin/users` | `admin`  |

A viewer gets **`403` on `PUT /api/state`**, not a hidden button. The button is
hidden too, but if the two ever disagree the endpoint is the one that decides.

The six pages check **individually as well as through their shared layout**.
Whether Next re-executes a shared layout for a client-side navigation between
two of its own children is a framework scheduling detail, and a check that is
only correct while that detail holds is not a boundary — those pages render the
same ~124 KB of client data into their RSC payload that the endpoint returns as
a body. Both checks read one request-scoped decision, so the pair costs one
query rather than six.

**It fails closed.** Without `AUTH0_SECRET` (or with one under 32 characters),
without `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`, `AUTH0_CLIENT_SECRET` or
`APP_BASE_URL`, the app refuses **every** request _and_ every login. That is
not the SDK's default — `new Auth0Client({})` logs a warning and carries on —
so `readAuth0Config` is what makes the refusal happen. There is no bypass and
no development mode that skips it. The reason goes to the **server log** against
a reference; the browser is told only "not signed in", identically for every
cause, because a page that distinguished "no session" from "not approved" from
"this deployment is misconfigured" would tell an outsider which deployments are
worth attacking.

**`APP_BASE_URL` is required rather than inferred.** The SDK will resolve a base
URL from the incoming request, and that is a header the caller controls — the
callback URL, the post-logout URL and the `returnTo` validation are all built
from it. Auth0's allowed-callback list is what actually stops a forged `Host`
delivering a code somewhere else, and "a second system's allowlist stops this"
is not a property to rely on in the file that builds the URL.

**`npm run check:gate`, after `npm run build`**, is the one check the other
suites cannot make. `proxy.ts` is a file **convention** — Next finds it by name,
nothing imports it, so nothing can call it — and `next dev` and `next build`
resolve it through different code paths. Everything else exercises the gate
under dev. This starts `next start` against the built output and asks the
questions whose answers change if the proxy is not invoked.

**A Content-Security-Policy** is set per request with a fresh nonce.
`app/theme-script.tsx` — the inline script that sets `data-theme` before first
paint — reads that nonce from `app/layout.tsx`, which reads it from the `x-nonce`
header the gate sets. Next nonces its own scripts by parsing the CSP off the same
request. Blocked, the theme script degrades to `tokens.css`'s
`prefers-color-scheme` block rather than breaking, and that is not a reason to
rely on it. The Auth0 origin is in no directive, and that is correct rather than
an omission: Universal Login is a full-page navigation, and a CSP governs what a
document may _load_. `X-Robots-Tag: noindex`, `nosniff`, `no-referrer` and a
`robots.txt` disallow are on every response the gate produces, including the
redirect an unauthenticated crawler receives — and `no-referrer` is newly
load-bearing, because a path in this app names a client engagement and the
redirect to Auth0 is the one request that leaves for a third party.

## Develop

```bash
npm install
cp .env.example .env.local   # then fill in AUTH0_*, APP_BASE_URL, COCKPIT_BOOTSTRAP_SUB
npm run dev            # Next dev server + the /api/state database API
npm test               # Vitest: engine math, state, the storage layer, the oracle
npm run test:e2e       # Playwright: the six routes, in a real browser
npm run test:e2e:preview  # the read-only @preview subset, against a DEPLOYED preview
npm run typecheck      # tsc over all three projects (strict, noEmit)
npm run lint           # eslint
npm run format         # prettier --write .
npm run build          # typecheck + next build -> .next/
npm run check:gate     # after a build: is the PRODUCTION build actually gated?
npm run check:seed     # BEFORE A PUBLIC DEPLOY: is the demo seed safe to serve?
npm start              # serve the production build
```

`npm run dev` serves on `config.devPort` in package.json — the same field
`start-cockpit.cmd` reads, so the launcher and the server cannot disagree. `PORT`
overrides it.

**Three tsconfigs, on purpose.** `tsconfig.json` is the one Next reads and the
permissive one: `app/` holds a layout that awaits a database read next to a shell
that renders JSX, so it needs the DOM lib and `@types/node` together. The
strictness lives in the other two, and `npm run typecheck` runs all three:
`tsconfig.browser.json` re-checks `src/` with **no** node types, so `Buffer`,
`require` and `node:fs` are still compile errors in a component;
`tsconfig.node.json` checks `db/`, `server/`, `e2e/` and the configs with **no**
DOM lib, so `document` is still a compile error in the store. They are three
plain `tsc -p` passes rather than project references, because `tsc --build`
requires each file to belong to exactly one project and `src/` deliberately
belongs to two.

Node **24** — pinned, not a floor. `engines`, `.nvmrc` and CI all say 24, and
Vercel builds and runs on 24.x, so the suite tests the runtime that ships.

The floor underneath is 22.5, and it is load-bearing: `node:sqlite` reads the
pre-Postgres store (`db/sqliteSource.ts` and the two scripts that move it) and
does not exist before then. But a floor is the wrong shape for `engines` here.
`>=22.5` is open-ended, so Vercel moves this app onto each new major as it lands
— silently, on a codebase whose money math is float-sensitive and whose `db/`
modules run under Node's type stripping, which changes between majors. An
explicit major means an upgrade is a commit somebody reviewed.

Generated artefacts are committed, so the browser build never needs the database:

```bash
npm run gen:types      # db/schema.sql -> db/rows.generated.ts, src/domain/generated.ts
npm run gen:seed       # db/seed.sql   -> src/state/seed.generated.json
npm run gen:check      # CI: fail if either is stale
npm run role           # local-only: list users, or set a role when there is no admin
npm run docs:mirror    # local-only: a READABLE copy of Next's own documentation
npm run report:projects  # projects / WOs / rates, read from the pre-Postgres store
npm run oracle:live    # local-only before/after report over the live dataset
npm run check:fidelity # local-only: does the live store survive SQLite -> Postgres?
npm run push:live      # local-only: DRY RUN unless --confirm. Moves the real dataset.
```

`oracle:live` is the refactor safety net: run it before a change and after, and
diff. `check:fidelity` is the storage counterpart — the oracle proves the engine
unchanged, this proves the live rows round-trip, floats bit for bit. Both are
deliberately outside `npm test` and CI, because the files they read do not exist
in a fresh checkout.

### Reading Next's own documentation

`AGENTS.md` sends you to `node_modules/next/dist/docs/` for anything about Next
16, and it is right to: this version renamed `middleware.ts` to `proxy.ts`, and
`forbidden()` is still experimental. Both differ from most training data, and
both are load-bearing here.

**You will not be able to read it there.** The default agent permission set
denies `node_modules/**` and `dist/**`, and a deny cannot carry an exception —
rules resolve deny → ask → allow, first match wins, and specificity does not
enter into it, so an allow rule for just the docs subtree does nothing. Two
things that look like the fix are worse than doing nothing: extglob negation
(`!(next)`) matches no path at all, so carving the deny **removes** it instead of
narrowing it, and a deny lifted mid-session does not come back until the session
restarts. Both verified on 2026-09-10.

So take the copy instead — same markdown, at a path no deny pattern matches:

```bash
npm run docs:mirror              # -> vendor-docs/next/ (gitignored)
npm run docs:mirror -- --check   # fail if an existing mirror is stale
```

`postinstall` re-runs it with `--refresh`, which updates a mirror that is already
there and does nothing when one is not — so this machine stays current when
`npm install` moves `next`, while CI and the Vercel build pay nothing. A fresh
worktree has no mirror until you ask for one.

One file needs more than PGlite can give it. `db/concurrency.test.ts` proves that
two writers serialise, and PGlite has a single connection — it cannot hold two
transactions at once, so it cannot produce the race at all. Those tests **skip**
unless `TEST_DATABASE_URL` points at a real Postgres, and say so loudly rather
than passing:

```bash
# CI does this with a postgres:17 service container. Locally, a DISPOSABLE one:
TEST_DATABASE_URL=postgres://user:pass@host:5432/db npm test
```

**That database gets rewritten from the top, repeatedly** — the tests manufacture
write conflicts, so destroying the contents is the point. Like the e2e suite, it
refuses to start unless the store holds the committed seed's project ids, so a
real URL pasted in by mistake fails on the first read rather than the first
write. Never point it at the live store; `npm run push:live` is the only thing
that should ever see that URL.

Add `TEST_DATABASE_WS_PROXY=host:port/v1` when that Postgres is **not** Neon:
`@neondatabase/serverless` speaks only WebSocket, so a plain server needs a
[wsproxy](https://github.com/neondatabase/wsproxy) in front of it. Set
`TEST_CONCURRENCY_ROUNDS` higher to soak the race.

`test:e2e` starts its own dev server on its own port with `DATABASE_URL` and
`COCKPIT_PGDATA` blanked, so its store is an in-memory database seeded from
`db/seed.sql` that lives and dies with the run. It therefore runs in CI unchanged
and cannot reach a real one — and it checks the store's project ids before its
first write and refuses to run against anything but the seed. `e2e/routes.ts`
holds every URL the suite uses, view paths and `/api/state` alike; the Next.js
migration edited that one function and not a single spec.

It also configures the **real gate** for that server, from the invented tenant
coordinates committed in `e2e/auth.ts` — `tenant.e2e.invalid`, an RFC 2606
reserved name, so the suite cannot reach a real Auth0 by accident.

There is no form to sign in through: there is no password any more. So
`e2e/auth.setup.ts` **mints** its four session cookies with
`generateSessionCookie` from `@auth0/nextjs-auth0/testing`, using the same
`AUTH0_SECRET` the disposable dev server was given. That is a caller holding a
valid credential, not a bypass — the gate still decrypts the JWE and still
refuses a non-passkey `amr`, which `server/auth/gate.test.ts` proves by minting
`amr: ['pwd']` from the same helper and watching it be turned away. There is no
test-mode bypass and there must not be one: the gate is the thing under test,
and a bypass is exactly the kind of code that survives into a deployment.

A separate `chromium-unauthenticated` project runs `e2e/gate.spec.ts` with an
explicitly empty cookie jar, which is what stops the other fifty-odd specs
from passing identically with the gate switched off.

### The same suite against a deployed preview

Everything above runs against `next dev` and an in-memory database. `npm run
test:e2e:preview` points a **read-only subset** at a deployed Vercel preview —
a production build, on Vercel's runtime, talking to Neon, behind the production
CSP. It needs two environment variables and refuses to start without them
(there used to be a third — see below):

| Variable                          | What it is                                                        |
| --------------------------------- | ----------------------------------------------------------------- |
| `COCKPIT_PREVIEW_URL`             | the deployment's bare https origin                                |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | Vercel → Deployment Protection → Protection Bypass for Automation |

Without the bypass secret every request — including `/api/state` and the static
chunks — gets a 302 to `vercel.com/sso-api`, so the run would test that Vercel
redirects rather than that the app works.

**The third variable is gone, and the signed-in half of this run went with
it.** It used to be `COCKPIT_PREVIEW_PASSWORD`, the plaintext behind the shared
hash. There is no password now, and none of the three ways to replace it is
acceptable: minting a cookie needs the deployment's `AUTH0_SECRET`, which
forges sessions rather than holding one; registering a passkey per CI run
creates a real pending user in the client tenant on every run; and pasting a
live cookie into CI is a bearer token to client contract values with an
eight-hour life. So the deployed-preview run now verifies the GATE and not the
signed-in behaviour, `e2e/coverage-floor.ts` prints that gap on every run, and
the CI summary says "signed-in behaviour NOT verified" rather than
"verified".

**The store behind a preview is real client data**, so only tests tagged
`@preview` run: `e2e/gate.spec.ts` entire (signed out), `e2e/smoke.spec.ts`
entire, and one format test from `e2e/money.spec.ts`. The specs that edit an
estimate and force a 409 are local-only, and the money **pins** are seed figures
that would be wrong by construction against the real dataset — and would print
the client's totals into a CI log. Four layers enforce that; `e2e/tags.ts` and
`playwright.preview.config.ts` carry the argument, and `e2e/preview.ts` explains
how the two credentials are kept out of every artefact the run can produce.

In CI this is the `e2e-preview` job. It needs a `COCKPIT_PREVIEW_URL` repository
**variable** and the two **secrets**; with none set it writes "NOT VERIFIED" to
the run summary rather than passing quietly, and with a URL but no secrets it
fails. Note that a fixed URL means the job tests **whatever is deployed there
now**, not this commit — `workflow_dispatch` takes a URL for the honest version:
deploy by hand, then run it against that deployment.

## Stylesheets

All 35 sheets are `@import`ed by **`app/globals.css`**, in one explicit order,
and nothing else imports CSS. Before Phase 2 the order was implicit — four base
sheets from the pre-migration `src/main.tsx` (deleted with Vite) and twenty-nine
co-located `import './X.css'` lines —
so the cascade was a side effect of the module graph. Next chunks CSS per route
and warns that import order can differ between dev and a build, which makes an
implicit cascade a cascade that holds in one of them. Move a line in that file
and you move a rule; that is the point.

Before reorganising, prove the reorganisation lossless:

```bash
npm run build
npm run css:parity -- --save data/css-baseline.css   # capture today's build
#   ... reorganise, rebuild ...
npm run css:parity -- data/css-baseline.css          # compare against the new one
```

It normalises each sheet to a multiset of `(at-rule context, selector, sorted
declarations)` and separately checks declaration order and cascade order. Read the
header of `scripts/css-parity.mjs` for what it does **not** catch. Baselines live
under `data/`, which is gitignored — they are build output, not source.

**If your baseline predates the Next.js migration**, it was compiled by postcss
and the candidate by Lightning CSS, and the harness will report hundreds of
findings for a stylesheet whose source did not change by a byte — different
canonical declaration order, different prefix set, `@media (width <= 860px)`
where postcss wrote `max-width`. Serialise both sides with the same compiler
first:

```bash
npm i --no-save lightningcss   # not a dependency; a normaliser for this one job
node scripts/css-normalise.mjs data/css-baseline.css data/a.css
node scripts/css-normalise.mjs --built data/b.css
npm run css:parity -- data/a.css data/b.css
```

The helper takes a file or `--built` (whichever stylesheet the last build left)
and writes the Lightning-serialised copy. No shell globbing, no `/tmp` — this
repo is driven from Windows as often as not.

And know what that costs, because it is how a real regression nearly shipped:
the shared normaliser also hides anything it does to **both** sides. Lightning
treats a prefixed and an unprefixed property as one and keeps the last authored,
so seven rules that said `backdrop-filter` then `-webkit-backdrop-filter` lost
the standard property and the frost vanished in Firefox. The normalised run said
nothing; the noisy one had it, buried. Read the noisy run for property **sets**
and the normalised run for **order**.

## Architecture

- **`proxy.ts`** — the gate, three lines over `server/auth/gate.ts`. Next 16
  renamed the `middleware` file convention to `proxy`; it exports **no**
  `matcher`, deliberately, because a matcher is a list of paths that are _not_
  gated.
- **`app/`** — the Next.js App Router: the document and the pre-paint theme
  script (`layout.tsx`), the `(cockpit)` route group that holds the boot
  sequence (`boot-gate.tsx`, `providers.tsx`, `app-tree.tsx`) and the six route
  segments, the two refusal pages, the admin panel, the single stylesheet
  entry, `/api/state`, `/api/plans` and `/api/admin/users`. The route group is the boundary
  between "needs a store" and "must not need one".
- **`server/`** — the process-wide `StateStore`, the boot snapshot read, and
  `auth/`: the Auth0 client and its fail-closed configuration check, the
  passkey `amr` rule, the gate's decision, the role decision every data-bearing
  surface re-derives, and the Management API call a delete depends on.
  Server-only.
- **`db/`** — the schema of record, forward-only SQL migrations, the two
  Postgres drivers behind one interface, the snapshot ⇄ rows mapping, the parsed
  wire schema every `PUT` body must satisfy _before_ the database sees it
  (`wire.ts`), and the `/api/state` handler (a `Request` in, a `Response` out —
  Node globals, so the contract does not depend on the framework in front of it,
  and it knows nothing about cookies). Node-only; every module runs under plain
  `node file.ts`, which `db/portability.test.ts` enforces.
- **`src/domain/`** — types, period/role constants, and the enums generated from
  the database schema. The floor of the dependency graph.
- **`src/engine/`** — the pure calculation core: `time`, `capacity`, `demand`,
  `gap`, `cost`, `rollup`. No React, raw floats, rounding is the view's problem.
  `cost.ts`'s header is the money model's specification (AGENTS.md says so).
- **`src/plans/`** — the two import parsers (plan export HTML, DevOps CSV):
  file text in, a whitelisted payload out, typed refusals. The matching and
  burn arithmetic over them is `src/engine/devopsMatch.ts` and `burn.ts`.
- **`src/derive/`** — derivations shared by more than one view
  (`contractOfficial`, `estimateSplit`, `project`). Display-only; never feeds the
  engine.
- **`src/state/`** — one Zustand store assembled from per-domain slices, plus
  selector hooks, validation, the JSON import migration chain and persistence.
- **`src/components/`** — the app shell, the keyboard-navigable `DataGrid`,
  editable cells and UI primitives.
- **`src/views/`** — the six surfaces, each a thin layer over the store and the
  engine, with co-located per-component CSS. Each `index.tsx` carries
  `'use client'`: that is the boundary, and everything below it follows.

ESLint enforces the layering: a view may not import from another view, and
neither `engine/` nor `domain/` may depend upward.

### Two rules that are data, not code

**Every quarter owns its roster.** `AppState.resourceQuarters` holds one row per
person per quarter, so `data.resources` is everyone the engagement has ever had
and the Capacity view is about who is on the team _this_ quarter. Reading the
global list on that page is what once made Headcount identical in every quarter
and made a person added while viewing Q4 appear in Q3 as well;
`src/views/Capacity/index.tsx`'s header names the one deliberate exception.
`CopyRosterControl` carries a team forward rather than re-adding people, because
`addResource` always mints a new id and would fork someone into two.

**Areas are data, not code.** `Area` is an open string
(`src/domain/types.ts`), and `AREAS` in `src/domain/period.ts` is a display
**order**, not an allowlist. `src/views/Capacity/areaSections.ts` is the single
rule: the roster decides which sections exist — the names `AREAS` knows in its
order, then anything else alphabetically — and the Add form
(`areaOptions`) offers every area the engagement actually uses before any
`AREAS` name nobody is on yet.

Both halves of that were bugs, one after the other, and they are the reason the
rule is written down. As a _filter_, `AREAS.filter(...)` matched nothing the
moment the constant was renamed, and the page rendered zero grids under a
Headcount tile still reading 15 — every weekly cell in the database and not one
of them reachable. Fixing only the read side then left a dropdown offering two
areas nobody was on, so the team on screen could not be added to.
