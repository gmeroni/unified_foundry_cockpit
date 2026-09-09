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

**The same variable decides whether an empty store may be seeded, and the answer
for a configured one is no.** `db/seed.sql` is the eight-project _demo_ dataset;
it is loaded automatically into an embedded PGlite store and never into a
Postgres you pointed at. An empty `DATABASE_URL` store is an error — the server
does not start, and the page says to run `npm run push:live`.

That is not a tidier rule than "seed unless this is production", it is a safer
one. `VERCEL_ENV` is opt-in per project, so an unticked checkbox (or any run
that is not a Vercel deployment: a script, a CI job, a local server with real
credentials exported) makes a `VERCEL_ENV !== 'production'` test _true_ and
seeds the real database. And the case that rule exists to allow turns out to be
empty: a Neon preview branch is copy-on-write from its parent, so it arrives
holding the parent's data and is never empty in the first place. The only empty
preview branch is one whose parent is empty. `shouldAutoSeed` in
[`db/store.ts`](../db/store.ts) carries the full argument.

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

### Two servers, one directory

This document used to say "PGlite takes an exclusive lock on its directory, so
only one server at a time can use a given `COCKPIT_PGDATA`." **That is not true**
— measured on PGlite 0.5.8, and the real behaviour is worse than a refusal:

- **two opens in one process** both succeed and produce **two independent
  databases**. Each seeds itself, neither sees the other's writes, and whichever
  flushes last wins the directory — a committed write through the first store was
  gone after a reopen, with no error anywhere;
- **two opens in two processes** race the same files and one of them dies inside
  the migration with `unexpected data beyond EOF in block N of relation ...`.
  Corruption, not a lock.

So the rule stands as advice and not as a guarantee: **run one server per
`COCKPIT_PGDATA`.** Nothing enforces it yet, and nothing detects it. It has not
bitten in practice because the paths that matter avoid it by other means —
`server/state.ts` pins one store per process to `globalThis`, and
`playwright.config.ts` blanks `COCKPIT_PGDATA` so the e2e server is in memory.

It also settles what the advisory lock in `StateStore.bootstrap` protects:
nothing, on this path. Two PGlite openers are never the same database, so they
cannot collide on `meta`'s primary key. The lock is load-bearing only for a
caller allowed to seed a real Postgres — today `db/concurrency.test.ts`, which is
also the only place it can be proven.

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
                  503 { error } + Retry-After the write lock was held; nothing was written
                  400                         invalid JSON, or the schema refused it
any  /api/state   503 { error, reference }    the store cannot be OPENED: it is
                                              configured and empty, or a
                                              migration lock never cleared
                  500 { error, reference }    anything else — message REDACTED
```

The body is the same plain `AppState` the JSON file used to hold, which is why
the engine and every view were untouched by both storage changes. The revision
travels in headers.

**409 and 503 are not interchangeable**, and the difference is a lost edit rather
than a tidier status code. Both mean "your write did not land"; they tell the
client opposite things about its own data. A 409 means someone else committed
newer work, so `saveToServer` adopts the server's snapshot and this tab's copy
goes. The contended-lock 503 means **nobody committed anything** — the write
never got the lock — so the only copy of that edit is the one in this tab, and
adopting would delete it. It therefore carries no `X-State-Revision`: there is
nothing newer to adopt. (The other 503, two paragraphs down, is a different
condition with the same "your edit is still yours" consequence.)
`db/api.ts` and `db/locks.ts` carry the reasoning; `db/concurrency.test.ts` and
`src/state/persistence.test.ts` hold the proofs on each side.

**A 500 says nothing about why**, and that is the one place this contract is
deliberately less helpful than it could be. The body is a fixed sentence plus a
short reference, and the driver's message goes to the server log keyed by that
reference. A 500 is by definition something the handler did not anticipate — a
dropped Neon socket mid-read produces `getaddrinfo ENOTFOUND
ep-….aws.neon.tech`, which names the endpoint — and an HTTP body is one devtools
pane away from a screenshot on a preview URL that has no auth in front of it yet.
The 400 and 409 beside it still say everything, because those describe the
client's _own payload_ back to it. `db/reference.ts` carries the argument, which
is the same one `server/state.ts` makes about the boot page.

**An empty configured store is a 503 with the remedy in it**, not a redacted 500:
`EMPTY_STORE_REMEDY` is a constant that interpolates nothing, so it cannot name a
host, a role or a path, and it names the one command that fixes the problem. It
carries no `Retry-After` — unlike the contended-lock 503, waiting does not help.

All three refusals are matched **by `name`, not `instanceof`** —
`isStaleRevisionError` and `isEmptyStoreError` in [`db/store.ts`](../db/store.ts),
`isLockUnavailableError` in [`db/locks.ts`](../db/locks.ts). Next compiles server
code into two module graphs, one for Server Components and one for Route
Handlers, and both reach `db/`; the store instance is shared but the error
classes are not, so an `instanceof` here silently answers 400 to a refusal raised
through the other graph. That cost an afternoon once for the 409 and was fixed for
the 503 before it could cost a second one.

**The store is opened by the handler, not before it.** `app/api/state/route.ts`
hands `handleStateRequest` the store _provider_; awaiting it at the call site put
every open failure — unreachable host, bad connection option, contended migration
lock, the empty-database refusal — outside the handler's only catch, and Next
answered its own opaque 500 with none of the above.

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
- that queue is **bounded**. A writer waits a few seconds for the lock and then
  gives up with a 503 rather than queueing forever, because one stalled writer
  used to park every writer behind it — each holding a pooled connection — until
  the pool ran out and the route stopped answering at all.
  [`db/locks.ts`](../db/locks.ts) owns the bound, and says plainly what it does
  not fix: a stalled lock _holder_ still holds, and reads still take no bound;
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
- **write** — `BEGIN`, the three revision-lock statements (the `lock_timeout` the
  bound needs, the advisory lock, the `FOR UPDATE` read), one batch of 14
  `DELETE`s, one `INSERT` per non-empty table (`unnest` of column arrays, so 812
  rows are 14 statements rather than 812), `COMMIT`: **20 round trips at the
  outside**, measured against the live snapshot rather than counted by eye. The
  extra hop over the old 19 is the `lock_timeout`, and it is a separate statement
  on purpose — Postgres does not promise left-to-right evaluation of a select
  list, so folding it in with the lock would leave it a coin flip whether the
  bound applied at all.

## Startup

On the first run against an empty **embedded** database, [`db/store.ts`](../db/store.ts)
loads `db/seed.sql`. If that file is missing the store stays empty, `GET` answers
204, and the browser seeds it on the first write.

An empty **configured** database is not seeded, it is refused — see "Which
Postgres" above. That refusal happens before `db/seed.sql` is even read, so the
outcome does not depend on whether the seed file made it into the deployment
bundle, and it is raised by `open()`, so the process does not come up holding a
store it should not serve. `app/boot-gate.tsx` renders it as the boot error with
the one command that fixes it.

That load takes the **same lock writers use**, and re-reads "is it seeded?"
_inside_ the lock. On a serverless deployment "one process starts up" is really
"several invocations start up at once": two of them against a database nobody has
seeded both saw an empty store, both ran `db/seed.sql`, and the loser died on
`meta`'s primary key — which means the server did not start. Migrations were
already hardened this way; the seed was not. Same key as writers rather than one
of its own, because seeding inserts the `meta` row a write also replaces.

**That lock is now unreachable on the path that remains**, and it is worth
knowing rather than assuming otherwise: the only openers that still seed are
PGlite ones, and two PGlite openers are never one database ("Two servers, one
directory"). It stays because it is what makes the seed correct for a caller that
_is_ allowed to fill a real Postgres — `db/concurrency.test.ts` passes
`autoSeed: true` for exactly that, and is the only place the race can be
reproduced at all.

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
