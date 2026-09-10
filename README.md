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

## The five views

| View                              | What it does                                                                                                                         |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Cockpit** (`/`)                 | Supply/demand KPI tiles, the skill × month gap heatmap, and the biggest deficits.                                                    |
| **Team Capacity** (`/capacity`)   | Weekly FTE per resource per area (4 weeks × 3 months), rolled up to supply by skill and month.                                       |
| **Project Estimates** (`/demand`) | A card per project: attributes, per-quarter WO assignment, and the editable role × month FTE grid with live €. Plus demand by skill. |
| **Contract & SOW** (`/contract`)  | Portfolio total = contracted + net pipeline, per-WO official values, and the by-quarter/by-funding breakdowns.                       |
| **Data & Settings** (`/data`)     | Skill profiles, rate card, SOW registry, business-day overrides, import/export/reset.                                                |

## The money model

- A **cell** (role × month) costs `FTE × business-days-in-month × rate`.
- Per quarter, projects are walked in list order and their AUTO man-days
  accumulate against a **baseline budget** (420 MD). While the running total
  including a project stays inside the budget, that whole project bills at the
  **baseline rate (€833/day)**. The first project that would push it over — and
  every project after it that quarter — bills entirely at **flex**. It is a hard
  cutoff, and a project is baseline-or-flex as a whole; its man-days are never
  split.
- Flex rates depend on when the project was created. Before the cutoff
  (2026-08-31) a project bills the legacy **520 / 1120 premium**; on or after it,
  the FX-corrected **395 / 840** (from $450 / $960). Premium applies to skill
  profiles flagged `premiumFlex`.
- A per-row **rate override** bills flat, outside the budget entirely: it neither
  consumes the baseline pool nor takes the baseline discount.
- A quarter PRESENT in a project's `woByQuarter` is **contracted** to that WO;
  absent means **pipeline**. A **descoped** project costs nothing but its client
  estimate is a negative adjustment — either a credit against a named WO, or a
  reduction of net pipeline.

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
group is a boundary rather than a folder: the five views are inside it and
`/login` is not, so reaching the sign-in form neither needs the database nor
touches it. Before the password gate, an unreachable or empty store would have
taken the login page down with it — which is exactly the deployment where
someone needs to sign in and read the remedy. The parentheses mean the group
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
another: nothing sat above the five views, so React unmounted the tree and the
browser showed its own blank page, with nothing written where a person would
look for it. Seven boundaries now cover it.

| Boundary                     | Catches                                                                                                  |
| ---------------------------- | -------------------------------------------------------------------------------------------------------- |
| one per cockpit route (five) | a throw inside that view                                                                                 |
| `app/error.tsx`              | anything under the root layout with no closer one — the cockpit layout's own body, `/login`, `not-found` |
| `app/global-error.tsx`       | the root layout itself                                                                                   |

All seven render `app/route-error.tsx`, which **never renders `error.message`** —
only a reference, either Next's `error.digest` (shape-checked before it is
printed) or a locally minted twin of `db/reference.ts`. That is the same line
`app/boot-gate.tsx` and `server/state.ts` already draw, for the same reason: a
render throw can carry a driver string, and the panel is reachable on a
deployment.

**Only the five say your work is safe**, and the distinction is load-bearing
rather than tonal. They are provably below `StateProvider`, so `reset()`
re-renders the view and nothing else — the store is untouched and autosave stays
armed. The other two sit above it and promise nothing about the store; the root
one also catches `/login`, where nothing has booted and there is no store to
promise anything about. Getting that wrong reassures someone whose edit is gone.

`error.digest` is always `undefined` at the five, because `app/providers.tsx`
loads the tree with `ssr: false` and those views therefore never render on a
server. The reference they show is minted in the browser and exists nowhere else
— which is why the copy does not claim a server log explains it.

## The password gate

Every path is gated. `proxy.ts` runs before every request, verifies an
HMAC-signed `__Host-` cookie, and sends anything without one to `/login` — or
answers `401` if it was an API call.

**Everything that carries the dataset is checked twice.** `/api/state` re-checks
the cookie inside its route handler, and `app/(cockpit)/layout.tsx` re-checks it
before reading the store — because those five pages render the same ~124 KB of
client data into their document that the endpoint returns as a body. Both
re-checks share one verifier and depend on nothing the proxy did, so a matcher
or a route-group refactor cannot silently remove coverage. Next's own proxy
documentation asks for exactly this.

**You choose the password. Nobody else ever sees it.**

```bash
npm run auth:hash      # prompts twice, echoes nothing, prints one hash line
```

It reads the password from the terminal with echo off (or from stdin, for a
script), refuses anything under **20 characters**, and prints two things: the
`scrypt$…` hash to paste into `AUTH_PASSWORD_HASH`, and a freshly generated
`AUTH_SECRET`. Only the hash goes to stdout, so `npm run auth:hash > hash.txt`
captures exactly that. The plaintext is never echoed, never logged, never in an
error message, never in a file, and there is deliberately no `--password` flag —
that would put it in your shell history and in the process table.

Put both values in **`.env.local`** for local dev and in **Vercel → Project
Settings → Environment Variables** (encrypted) for the deployment.
`.env.example` lists every name this app reads, with no values.

**In `.env.local` the `$` must be escaped, and this one bites by default.** A
scrypt hash is `scrypt$N$r$p$salt$key`, and `@next/env` runs dotenv **variable
expansion** over every value it loads — so each `$…` group is read as a variable
reference and expands to nothing. Measured: 104 characters and six segments
arrive as 32 and one, `parseScryptHash` refuses it, and the gate fails closed
exactly as described below — every request _and_ every login, indistinguishable
from having configured no password at all. Write it escaped:

```bash
AUTH_PASSWORD_HASH="scrypt\$32768\$8\$1\$…"
```

`npm run auth:hash` prints that line ready to paste, alongside the bare value
for Vercel. **Single quotes do not help** — `@next/env` expands those too,
whatever dotenv's own documentation says about them — and neither does leaving it
unquoted. Only `\$` survives.

This matters most after **`vercel env pull`**, which writes every value
double-quoted and therefore produces a broken `AUTH_PASSWORD_HASH` every time:
re-paste the escaped line over what it wrote. `playwright.config.ts` defends
itself separately, because a `.env.local` that defines the key overrides the
credential the suite passes its own server — see `passwordHashForDevServer`
there for the four measured cases.

**It fails closed.** Without `AUTH_SECRET` (or with one under 32 characters), or
without a well-formed `AUTH_PASSWORD_HASH`, the app refuses **every** request
_and_ every login. There is no bypass and no development mode that skips it —
including in the Playwright suite, which configures the real gate and signs in
through the real form. The reason for the refusal goes to the **server log**
against a reference; the browser is told only "not signed in", because a page
that distinguished "wrong password" from "no password configured" would tell an
outsider which deployments are worth attacking.

Changing `AUTH_PASSWORD_HASH` **signs everyone out immediately**: the
cookie-signing key is derived from it, so every live session stops verifying.
That is what makes rotating a leaked password actually close the window rather
than leaving it open for the eight hours a session lasts.

**Rate limiting, and what it is not.** `/api/login` holds every response —
success and failure alike — to a fixed one-second floor. That removes the timing
oracle (without it, "no password field" returns in microseconds while "wrong
password" costs a full scrypt derivation, which is a measurement of whether a
hash is configured at all). It does **not** cap throughput: a serverless instance
serves requests concurrently. The per-attempt price is scrypt's ~32 MB and
~150 ms, and the real defence against a distributed guess is the **length of the
password** — which is why the 20-character floor is enforced rather than
suggested. An in-process counter is not present and must not be added: on N
instances it counts one Nth of the attempts. A Neon-backed counter was
considered and rejected, because it would make signing in depend on the store
opening — and an empty configured database deliberately refuses to open, so a
fresh deployment would be unloggable-into exactly when someone needs to read the
"run `npm run push:live`" page. The cross-instance limiter is a **Vercel Firewall
rate-limit rule on `/api/login`**: a project setting, so a Phase 4 step rather
than code. `server/auth/login.ts` carries the whole argument.

**`npm run check:gate`, after `npm run build`**, is the one check the other
suites cannot make. `proxy.ts` is a file **convention** — Next finds it by name,
nothing imports it, so nothing can call it — and `next dev` and `next build`
resolve it through different code paths. Everything else exercises the gate under
dev. This starts `next start` against the built output and asks the five
questions whose answers change if the proxy is not invoked. Watched to fail:
delete `proxy.ts`, rebuild, and it reports a 307 where a 303 belonged and no
security headers. The other three checks still pass in that case — which is the
second check doing its job — and it exits non-zero anyway, because one of the two
layers is gone.

**A Content-Security-Policy** is set per request with a fresh nonce.
`app/theme-script.tsx` — the inline script that sets `data-theme` before first
paint — reads that nonce from `app/layout.tsx`, which reads it from the `x-nonce`
header the gate sets. Next nonces its own scripts by parsing the CSP off the same
request. Blocked, the theme script degrades to `tokens.css`'s
`prefers-color-scheme` block rather than breaking, and that is not a reason to
rely on it. `X-Robots-Tag: noindex`, `nosniff`, `no-referrer` and a
`robots.txt` disallow are on every response the gate produces, including the
redirect an unauthenticated crawler receives.

## Develop

```bash
npm install
cp .env.example .env.local && npm run auth:hash   # ONCE: choose the password
npm run dev            # Next dev server + the /api/state database API
npm test               # Vitest: engine math, state, the storage layer, the oracle
npm run test:e2e       # Playwright: the five routes, in a real browser
npm run test:e2e:preview  # the read-only @preview subset, against a DEPLOYED preview
npm run typecheck      # tsc over all three projects (strict, noEmit)
npm run lint           # eslint
npm run format         # prettier --write .
npm run build          # typecheck + next build -> .next/
npm run check:gate     # after a build: is the PRODUCTION build actually gated?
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
npm run docs:mirror    # local-only: a READABLE copy of Next's own documentation
npm run auth:hash      # local-only: choose the app password, print its hash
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

It also configures the **real gate** for that server, from a password and hash
committed in `e2e/auth.ts`, and signs in once through the real form
(`e2e/auth.setup.ts`) before reusing the cookie. There is no test-mode bypass and
there must not be one: the gate is the thing under test, and a bypass is exactly
the kind of code that survives into a deployment. A separate
`chromium-unauthenticated` project runs `e2e/gate.spec.ts` with an explicitly
empty cookie jar, which is what stops the other eighteen specs from passing
identically with the gate switched off.

### The same suite against a deployed preview

Everything above runs against `next dev` and an in-memory database. `npm run
test:e2e:preview` points a **read-only subset** at a deployed Vercel preview —
a production build, on Vercel's runtime, talking to Neon, behind the production
CSP. It needs three environment variables and refuses to start without them:

| Variable                          | What it is                                                              |
| --------------------------------- | ----------------------------------------------------------------------- |
| `COCKPIT_PREVIEW_URL`             | the deployment's bare https origin                                      |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | Vercel → Deployment Protection → Protection Bypass for Automation       |
| `COCKPIT_PREVIEW_PASSWORD`        | the app's own login password, the plaintext behind `AUTH_PASSWORD_HASH` |

Without the bypass secret every request — including `/api/state` and the static
chunks — gets a 302 to `vercel.com/sso-api`, so the run would test that Vercel
redirects rather than that the app works.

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
sheets from `src/main.tsx` and twenty-nine co-located `import './X.css'` lines —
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
  sequence (`boot-gate.tsx`, `providers.tsx`, `app-tree.tsx`) and the five route
  segments, the login page, the single stylesheet entry, `/api/state` and
  `/api/login`. The route group is the boundary between "needs a store" and
  "must not need one".
- **`server/`** — the process-wide `StateStore`, the boot snapshot read, and
  `auth/`: the scrypt password check, the signed session cookie, the gate's
  decision and `/api/state`'s independent re-check. Server-only.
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
  `gap`, `cost`. No React, raw floats, rounding is the view's problem.
- **`src/derive/`** — derivations shared by more than one view
  (`contractOfficial`, `estimateSplit`, `project`). Display-only; never feeds the
  engine.
- **`src/state/`** — one Zustand store assembled from per-domain slices, plus
  selector hooks, validation, the JSON import migration chain and persistence.
- **`src/components/`** — the app shell, the keyboard-navigable `DataGrid`,
  editable cells and UI primitives.
- **`src/views/`** — the five surfaces, each a thin layer over the store and the
  engine, with co-located per-component CSS. Each `index.tsx` carries
  `'use client'`: that is the boundary, and everything below it follows.

ESLint enforces the layering: a view may not import from another view, and
neither `engine/` nor `domain/` may depend upward.
