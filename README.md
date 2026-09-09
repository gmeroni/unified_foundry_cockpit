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

`app/layout.tsx` reads the snapshot **on the server**, in the same request, and
hands it to a client `StateProvider` as initial state. The browser therefore
makes no `/api/state` call before its first render, and there is no version of
this app that renders the seed and then replaces it.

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

## Develop

```bash
npm install
npm run dev            # Next dev server + the /api/state database API
npm test               # Vitest: engine math, state, the storage layer, the oracle
npm run test:e2e       # Playwright: the five routes, in a real browser
npm run typecheck      # tsc over all three projects (strict, noEmit)
npm run lint           # eslint
npm run format         # prettier --write .
npm run build          # typecheck + next build -> .next/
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

Node **22.5+** is required and load-bearing: `node:sqlite` reads the
pre-Postgres store (`db/sqliteSource.ts`, and the two scripts that move it), and
it does not exist before 22.5. See `.nvmrc`.

Generated artefacts are committed, so the browser build never needs the database:

```bash
npm run gen:types      # db/schema.sql -> db/rows.generated.ts, src/domain/generated.ts
npm run gen:seed       # db/seed.sql   -> src/state/seed.generated.json
npm run gen:check      # CI: fail if either is stale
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

- **`app/`** — the Next.js App Router: the document and the boot sequence
  (`layout.tsx`, `boot-gate.tsx`, `providers.tsx`, `app-tree.tsx`), the
  pre-paint theme script, five route segments that each re-export a view, the
  single stylesheet entry, and `/api/state`.
- **`server/`** — the process-wide `StateStore` and the boot snapshot read.
  Server-only, and what `vite-plugin-state.ts` used to be.
- **`db/`** — the schema of record, forward-only SQL migrations, the two
  Postgres drivers behind one interface, the snapshot ⇄ rows mapping and the
  `/api/state` handler (a `Request` in, a `Response` out — Node globals, so the
  contract does not depend on the framework in front of it). Node-only; every
  module runs under plain `node file.ts`, which `db/portability.test.ts`
  enforces.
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
