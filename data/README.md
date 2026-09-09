# Where the data lives

One question this repo used to answer badly. The short version:

```
db/schema.sql  ──►  Postgres  ──► GET /api/state ──► AppState ──► engine ──► views
   (schema)         (the data)      (the wire)       (snapshot)
```

The **database** is the store. Everything else is either the schema that shapes
it, a transport, or a cache.

## Which Postgres

One rule: **`DATABASE_URL` if it is set, otherwise an embedded PGlite database.**

| `DATABASE_URL` | `COCKPIT_PGDATA` | What you get                                                          |
| -------------- | ---------------- | --------------------------------------------------------------------- |
| set            | ignored          | Neon (or any Postgres). The deployed configuration.                   |
| unset          | unset            | PGlite **in memory**. Fresh from `db/seed.sql` on every server start. |
| unset          | a directory      | PGlite persisted there, so your edits survive a restart.              |

[PGlite](https://pglite.dev) is Postgres compiled to WebAssembly and running
inside the Node process: the same SQL, the same constraints, the same
`double precision` arithmetic, with no service to install, no account and no
network. That is what makes `npm test`, `npm run gen:check` and a dev server on a
plane all work without credentials.

**A default `npm run dev` therefore starts from the seed and forgets your edits
when you stop it.** That is deliberate for now — the real dataset moves to Neon
in Phase 4 and until then there is nothing worth persisting locally. If you do
want a durable local store, point `COCKPIT_PGDATA` at a directory (inside
`data/`, which is gitignored) and push the real data into it explicitly:

```bash
COCKPIT_PGDATA=data/pgdata npm run dev
npm run push:live -- --to pglite:data/pgdata --confirm   # nothing leaves the machine
```

PGlite takes an exclusive lock on its directory, so only one server at a time can
use a given `COCKPIT_PGDATA`.

## The chain, one link at a time

| Link             | File                                                                                                          | What it is                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Schema of record | [`db/schema.sql`](../db/schema.sql)                                                                           | The tables, constraints and the `funding_source` enum. SQL owns the shape; TypeScript follows it.          |
| Migrations       | [`db/migrations/`](../db/migrations)                                                                          | Forward-only `NNNN_*.sql`, applied on server start inside a transaction, recorded in `schema_migrations`.  |
| Drivers          | [`db/pg.ts`](../db/pg.ts)                                                                                     | PGlite and `@neondatabase/serverless` behind one `Queryable`. The SQL is identical; only the transport is. |
| Seed             | [`db/seed.sql`](../db/seed.sql)                                                                               | The demo dataset a brand-new database starts from.                                                         |
| Server           | [`server/state.ts`](../server/state.ts) → [`db/store.ts`](../db/store.ts), [`db/api.ts`](../db/api.ts)        | One store per process; [`app/api/state/route.ts`](../app/api/state/route.ts) mounts it.                    |
| Mapping          | [`db/snapshot.ts`](../db/snapshot.ts)                                                                         | Rows ⇄ `AppState`. The only module that knows both shapes.                                                 |
| Boot             | [`app/boot-gate.tsx`](../app/boot-gate.tsx) → [`src/state/StateProvider.tsx`](../src/state/StateProvider.tsx) | Reads the snapshot server-side and hands it to the client as initial state.                                |
| Client           | [`src/state/persistence.ts`](../src/state/persistence.ts)                                                     | Autosaves the snapshot back, keeps tabs in sync, adopts a remote write.                                    |
| Mirror           | `localStorage['ufrm:autosave']`                                                                               | Written on every autosave so a failed write leaves the work somewhere. Never read.                         |

## The wire contract

```
GET  /api/state   200 + AppState JSON, X-State-Revision: <n>
                  204 when nothing is stored yet
HEAD /api/state   200 (204 when empty) + X-State-Revision, no body
PUT  /api/state   200 { ok, revision }        the body is a bare AppState
                  409 { revision, expected }  If-Match was stale
                  400                         invalid JSON, or the schema refused it
```

The body is the same plain `AppState` the JSON file used to hold, which is why
the engine and every view were untouched by both storage changes. The revision
travels in headers.

Unchanged by the move from a Vite plugin to an App Router route handler —
`db/api.ts` answers a `Request` with a `Response`, both of which are Node
globals, so the contract does not know which framework is in front of it. The one
difference: a verb nobody implements is answered by Next, not by us, and Next's
405 carries no `Allow` header — so `DELETE` and `PATCH` are exported from the
route for the sole purpose of reaching `db/api.ts` and getting one.

## Where the snapshot comes from at boot

Not from a fetch. `app/layout.tsx` is a Server Component: it reads the store in
the same request that serves the document and hands the snapshot to a client
`StateProvider` as props, so the browser makes no `/api/state` call before its
first render. The version before this awaited a `GET` with a four-second timeout
before rendering anything, and fell back to `localStorage` — silently — on any
answer it did not recognise. It now renders a blocking error instead, because on
a shared store an editor that forks without saying so is worse than one that
refuses to open.

## Two windows at once

Each tab used to PUT its whole snapshot with no version, so the last save silently
erased the other. Now:

- every snapshot carries the store's `revision`, sent back as `If-Match`, and the
  server compares it **inside the write transaction, under a lock** — a stale
  write gets a 409 rather than overwriting a newer one, and two writers that
  start from the same revision **queue** rather than interleaving. This is the
  reason the store is Postgres: SQLite offered one writer behind a busy-timeout,
  which is not what a shared editor needs. The lock is a transaction-scoped
  advisory lock and not `SELECT … FOR UPDATE` on the `meta` row, because the
  write path deletes and re-inserts that row; `lockRevision` in
  [`db/snapshot.ts`](../db/snapshot.ts) explains what goes wrong if you lock a
  row your own transaction is about to delete;
- tabs announce their commits on a `BroadcastChannel`, so the other tab adopts the
  new snapshot within milliseconds and its next edit builds on top of it;
- a tab also revalidates when it regains focus, which covers a second _browser_
  where there is no channel;
- a genuinely simultaneous write hits the 409, and the losing tab reloads and
  tells you so instead of failing silently.

## Round trips

A statement used to be microseconds against a local file; against Neon it is a
network hop. Both directions are shaped for that:

- **read** — the 14 `SELECT`s that make a snapshot go out as one batch: **1 round
  trip**;
- **write** — `BEGIN`, the two revision locks, one batch of 14 `DELETE`s, one
  `INSERT` per non-empty table (`unnest` of column arrays, so 812 rows are 14
  statements rather than 812), `COMMIT`: **19 round trips at the outside**,
  measured against the live snapshot rather than counted by eye.

## Startup

On the first run against an empty database, [`db/store.ts`](../db/store.ts)
loads `db/seed.sql`. If that file is missing the store stays empty, `GET` answers
204, and the browser seeds it on the first write.

There is no filesystem bootstrap any more. `data/cockpit-state.json` (the
pre-SQLite JSON store) is no longer imported: that import existed to carry one
upgrade, and it is behind us. An older JSON export is still the browser's to
migrate — load it through **Data → Import**
([`src/state/migrations.ts`](../src/state/migrations.ts) runs the chain, then the
result is PUT to the database).

## The pre-Postgres file, and moving it

`data/cockpit.db` is the SQLite store the app used before Phase 1. It is still on
disk, still gitignored, and still holds the real dataset — 23 client projects with
€ values and 15 real people's names — until it is deliberately moved.

```bash
npm run check:fidelity   # does it survive SQLite -> Postgres -> AppState intact?
npm run push:live        # DRY RUN: reads it, prints counts, writes nothing
npm run report:projects  # projects / WOs / rates, anonymised, read from the file
```

`check:fidelity` compares every row before and after the round trip — counts per
table, and every `double precision` cell with `Object.is`, which is bit equality
and not a tolerance. It also checks the source against `data/rowcount-baseline.txt`
(817 rows, revision 9, schema v9), so a store that has moved since Phase 0 is
reported rather than assumed away.

`push:live` is the one irreversible, outward-facing step. It is a **dry run
unless `--confirm` is passed**, it refuses a target that already holds a snapshot
unless `--overwrite` is passed, and it verifies what it wrote cell by cell before
reporting success. `--to pglite:<dir>` keeps everything on this machine.

## Regenerating what is generated

```bash
npm run gen:types    # db/schema.sql -> db/rows.generated.ts, src/domain/generated.ts
npm run gen:seed     # db/seed.sql   -> src/state/seed.generated.json
npm run gen:check    # fail if either committed artefact is stale
```

Committed on purpose, so the browser build never needs the database. Both read
the schema out of `information_schema` in a throwaway PGlite database, so neither
needs a service.
