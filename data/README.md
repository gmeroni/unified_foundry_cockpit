# Where the data lives

One question this repo used to answer badly. The short version:

```
db/schema.sql  ──► data/cockpit.db ──► GET /api/state ──► AppState ──► engine ──► views
   (schema)          (the data)         (the wire)        (snapshot)
```

`data/cockpit.db` is the store. Everything else is either the schema that shapes
it, a transport, or a cache.

## The chain, one link at a time

| Link             | File                                                                                                             | What it is                                                                                                |
| ---------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Schema of record | [`db/schema.sql`](../db/schema.sql)                                                                              | The tables, constraints and the `funding_source` enum. SQL owns the shape; TypeScript follows it.         |
| Migrations       | [`db/migrations/`](../db/migrations)                                                                             | Forward-only `NNNN_*.sql`, applied on server start inside a transaction, recorded in `schema_migrations`. |
| The data         | `data/cockpit.db`                                                                                                | **Gitignored.** Real client projects and real people's names — never commit it.                           |
| Seed             | [`db/seed.sql`](../db/seed.sql)                                                                                  | The demo dataset a brand-new database starts from.                                                        |
| Server           | [`vite-plugin-state.ts`](../vite-plugin-state.ts) → [`db/store.ts`](../db/store.ts), [`db/api.ts`](../db/api.ts) | Mounts `/api/state` on the dev and preview servers.                                                       |
| Mapping          | [`db/snapshot.ts`](../db/snapshot.ts)                                                                            | Rows ⇄ `AppState`. The only module that knows both shapes.                                                |
| Client           | [`src/state/persistence.ts`](../src/state/persistence.ts)                                                        | Fetches the snapshot at boot, autosaves it back, keeps tabs in sync.                                      |
| Cache            | `localStorage['ufrm:autosave']`                                                                                  | A mirror, and the only backend in the static build. Never authoritative when the server is up.            |

## Reading the data yourself

That is the point of the move. Open `data/cockpit.db` in any SQLite browser, or:

```bash
npm run report:projects
```

which prints projects, work orders, roles and rates from the store (anonymised —
see the header of `scripts/report-projects.mjs`). It replaces the hand-transcribed
`docs/Projects_Estimates_Contracts.md`, which had already drifted from the data it
described. Generated output cannot drift.

## The wire contract

```
GET  /api/state   200 + AppState JSON, X-State-Revision: <n>
                  204 when nothing is stored yet
PUT  /api/state   200 { ok, revision }        the body is a bare AppState
                  409 { revision, expected }  If-Match was stale
                  400                         invalid JSON, or the schema refused it
```

The body is the same plain `AppState` the JSON file used to hold, which is why
the engine and every view were untouched by this change. The revision travels in
headers.

## Two windows at once

Each tab used to PUT its whole snapshot with no version, so the last save silently
erased the other. Now:

- every snapshot carries the store's `revision`, sent back as `If-Match`, and the
  server compares it **inside the write transaction** — a stale write gets a 409
  rather than overwriting a newer one;
- tabs announce their commits on a `BroadcastChannel`, so the other tab adopts the
  new snapshot within milliseconds and its next edit builds on top of it;
- a tab also revalidates when it regains focus, which covers a second _browser_
  where there is no channel;
- a genuinely simultaneous write hits the 409, and the losing tab reloads and
  tells you so instead of failing silently.

## Startup

On the first run against a new `data/cockpit.db`, [`db/store.ts`](../db/store.ts)
populates it from, in order:

1. `data/cockpit-state.json` — the pre-SQLite store, if it is present and already
   at the current schema version. Your working data survives the upgrade, and the
   JSON file is left in place as a backup (it is no longer read afterwards).
2. `db/seed.sql` — the demo dataset.
3. Nothing, in which case `GET` answers 204 and the browser seeds it on first write.

An older JSON store is deliberately **not** imported here. Migrating it is the
browser's job ([`src/state/migrations.ts`](../src/state/migrations.ts)); load it
through **Data → Import** and it will be migrated and then saved to the database.

### Pointing the server at a different database

`COCKPIT_DB` overrides the path (relative to the repo root, or absolute). The e2e
suite uses it to run against a throwaway file, and CI needs it because a fresh
checkout has no `data/` directory at all.

Setting it also switches step 1 **off**: importing `data/cockpit-state.json` into a
database that is deliberately somewhere else would copy the real dataset into a
throwaway file, which is the opposite of what the override is for. `COCKPIT_LEGACY_JSON`
turns it back on, explicitly.

## Why SQLite, and why `node:sqlite`

`node:sqlite` ships inside Node (≥ 22.5): no native build, no `node-gyp`, no
Python, and **zero new runtime dependencies**. `better-sqlite3` would have needed
to compile from source. The trade-off accepted with it: the app is now
server-dependent for authoritative data, and the static build degrades to
localStorage-only, read-mostly.

## Regenerating what is generated

```bash
npm run gen:types    # db/schema.sql -> db/rows.generated.ts, src/domain/generated.ts
npm run gen:seed     # db/seed.sql   -> src/state/seed.generated.json
npm run gen:check    # fail if either committed artefact is stale
```

Committed on purpose, so the browser build never needs the database.
