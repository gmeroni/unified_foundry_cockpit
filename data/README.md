# Where the data lives

One question this repo used to answer badly. The short version:

```
read   db/schema.sql ──► Postgres ──► app/boot-gate.tsx ──► props ──► AppState ──► engine ──► views
         (schema)       (the data)   (a Server Component)          (snapshot)

write                    Postgres ◄── PUT /api/state ◄── autosave ◄── AppState ◄── an edit
```

The **database** is the store. Everything else is either the schema that shapes
it, a transport, or a cache.

**The two directions do not share a transport, and that is the part most worth
knowing.** The snapshot reaches the browser as Server Component **props** — it
arrives inside the same HTTP response as the document — so there is no boot fetch
to fail and no window in which the tab is running against nothing. Note that the
**app tree's** markup is not server-rendered: `app/providers.tsx` loads it
through `dynamic(…, { ssr: false })`, because the Zustand store is module scope
and on a server one store would be shared by every concurrent request. The
document, the theme script and the loading state are server-rendered; the views
are not. The data travels with the document; the rendering happens in the
browser.

`/api/state` carries the write back, plus the cheap `HEAD` a tab polls on focus.
A client `GET` is still served and still specified below — `adoptServerState` in
[`src/state/persistence.ts`](../src/state/persistence.ts) issues one on every 409
and on every remote change a `HEAD` poll notices — but no `GET` happens at
_boot_, which is the window that used to fail. "Where the snapshot comes from at
boot" has the whole of it.

**And nothing on either arrow moves without a session AND a role**, including
the render: `app/(cockpit)/layout.tsx` checks both _before_ it reaches the
store, and each of the six pages checks again. "The wire contract" below and
README.md's "The gate, and who may do what" are the two halves of that.

## Which Postgres

One rule: **`DATABASE_URL` if it is set, otherwise an embedded PGlite database.**

| `DATABASE_URL` | `COCKPIT_PGDATA` | What you get                                                          |
| -------------- | ---------------- | --------------------------------------------------------------------- |
| set            | ignored          | Neon (or any Postgres). The deployed configuration.                   |
| unset          | unset            | PGlite **in memory**. Fresh from `db/seed.sql` on every server start. |
| unset          | a directory      | PGlite persisted there — one server at a time, enforced.              |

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
when you stop it.** That is deliberate, and not because a later phase will fix
it — the migration is done. The real dataset lives in Neon behind
`DATABASE_URL`, and a local store holding a copy of it is one more place client
data sits. If you do
want a durable local store, point `COCKPIT_PGDATA` at a directory (inside
`data/`, which is gitignored) and push the real data into it explicitly:

```bash
COCKPIT_PGDATA=data/pgdata npm run dev
npm run push:live -- --to pglite:data/pgdata --confirm   # nothing leaves the machine
```

Those two are one directory, so **stop the dev server before you push into it** —
the push is refused while the server holds it, by name and by pid. "Two servers,
one directory" below is why that refusal exists and what it cost to find out.

### Two servers, one directory

**One opener per `COCKPIT_PGDATA`, and this is now enforced rather than
requested.** A second one gets `DataDirLockedError` and the server does not
start.

This document used to say "PGlite takes an exclusive lock on its directory, so
only one server at a time can use a given `COCKPIT_PGDATA`." **PGlite does not** —
measured on 0.5.8 — and the real behaviour was worse than a refusal:

- **two opens in one process** both succeeded and produced **two independent
  databases**. Each seeded itself, neither saw the other's writes, and a
  committed write through the first was gone after a reopen — on the run that
  started this, the reopen did not even get that far: PGlite aborted the WASM
  runtime. No error anywhere before that;
- **two opens in two processes** raced the same files and one died inside the
  migration with `unexpected data beyond EOF in block N of relation ...`.
  Corruption, not a lock.

The first is the one that mattered. A write that returned a new revision and
then was not there is the failure this whole migration exists to remove, and it
is the same rule "Where the snapshot comes from at boot" states below: an editor
that silently forks is more dangerous than one that refuses to open.

So [`db/pg.ts`](../db/pg.ts) takes the lock PGlite does not: a `.ufrm-lock` file
inside the directory, created with `fs.openSync(…, 'wx')` — an atomic
create-or-fail — before PGlite touches anything, and removed by `close()`. It
holds the pid, the hostname and a timestamp. Taken in the **driver**, not in the
store, because `npm run push:live -- --to pglite:<dir>` reaches a directory
straight through `openDb`: a check one layer up would have left the one command
that writes the real dataset able to write it into a directory a dev server was
serving from.

**A lock whose owner is gone is taken over, with a line saying so.** It has to
be: `exit` handlers do not run when a process is stopped by a signal, and
nothing on the server path closes the store, so Ctrl-C on a `COCKPIT_PGDATA` dev
server always leaves the file behind. A guard that refused every second
`npm run dev` would be deleted within a week — and its remedy trains the one
habit it cannot survive, which is typing `rm` at a lockfile.

Taken over only on evidence of death, then: `process.kill(pid, 0)` answering
`ESRCH`, where **every other answer means alive** so that an outcome nobody
anticipated refuses instead of reclaiming. And only when the recorded hostname
_and_ platform match this process, because a pid is evidence only in the
namespace that issued it — pid 4242 on the machine holding a lock over a network
share, a synced folder or a bind mount has nothing to do with pid 4242 here, and
`data/pgdata` sits inside a synced tree on at least one machine. An unreadable or
half-written lockfile is refused on the same principle: nothing can be proven, so
nothing is assumed.

**That narrows the dangerous misread; it does not close it.** Two fields are a
heuristic for a pid namespace, not an identity — WSL2 defaults its hostname to
the Windows machine name (which is why `platform` is recorded at all), and two
containers from one image with a fixed `--hostname` on a shared volume agree on
both. So: **`COCKPIT_PGDATA` belongs on the machine running the server.** That
was already what the table above meant; it is now also the boundary of what the
lock can check.

What is still open, because a lock that oversells itself is worse than none: two
processes starting in the same instant against a directory whose owner **just
died** can both decide the lock is stale and both take it. Reclaiming is a
read-then-unlink-then-create and `node:fs` has no atomic "replace only if still
stale"; closing that needs a second lock, whose own staleness needs a third.
`db/pg.ts` argues it and `db/pg.test.ts` records why that race is not in the
suite — a test whose subject is an admitted window is a test written to be
flaky. Every other shape is asserted there.

**`npm run dev` does not pre-check this**, unlike the port it probes in
`scripts/dev.mjs`. A taken port makes `next dev` succeed at the wrong thing
silently — it walks to another port and Playwright then waits three minutes on
an address nothing answers — so that check has to manufacture an error that does
not otherwise exist. This one already exists, named, from the only place that
can take the lock correctly. A second copy in the launcher would be a second
implementation of a mutual-exclusion rule that has to agree with the first.

It also settles what the advisory lock in `StateStore.bootstrap` protects:
nothing, on this path. Two PGlite openers were never the same database, and now
the second one never gets as far as bootstrap. The lock is load-bearing only for
a caller allowed to seed a real Postgres — today `db/concurrency.test.ts`, which
is also the only place it can be proven.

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
                  204 nothing stored yet, and a client MAY seed it
HEAD /api/state   200 (204 when empty) + X-State-Revision, no body
PUT  /api/state   200 { ok, revision }        the body is a bare AppState
                  409 { revision, expected }  If-Match was stale
                  503 { error } + Retry-After the write lock was held; nothing was written
                  400 { error, details }      the body is not a snapshot (db/wire.ts)
                  400 { error }               a constraint the SCHEMA refused
any  /api/state   401 { error }               no valid session cookie
                  503 { error, reference }    the store cannot be OPENED, or it is
                                              configured and empty, or a
                                              migration lock never cleared
                  500 { error, reference }    anything else — message REDACTED
```

The body is the same plain `AppState` the JSON file used to hold, which is why
the engine and every view were untouched by both storage changes. The revision
travels in headers.

**Every one of those needs a passkey session AND a role first.** `proxy.ts`
refuses this path without a session, and `server/auth/access.ts` re-derives the
whole decision inside the route handler — independently, because this endpoint
returns 23 client projects with euro contract values and 15 named people in a
single response, and one routing file should not be all that stands in front of
that.

**A read needs `viewer`, a write needs `editor`**, so a viewer's `PUT` is a 403
before the body is parsed — not a hidden button. The refusal body is one fixed
sentence whichever of the reasons it was: no session, the wrong authentication
method, too weak a role, a revoked account, or a deployment that is not
configured at all. It says nothing that would let an outsider tell those apart.
README.md's "The gate, and who may do what" section is the whole of it.

**The 400 is two answers now.** `db/wire.ts` parses the body against an explicit
schema _before_ the store sees it, so a malformed `PUT` comes back with a list of
paths this repo wrote (`details`) and nothing was written — no transaction, no
lock, no rows. What is left for the schema to catch is _relationships_: a
dangling `rowId`, a duplicate key, a `creditWo` naming a SOW that is not there.
Those are foreign keys and unique constraints, which Postgres checks with
indexes and which a second implementation here would only have to agree with.
Before this, `JSON.parse(body) as AppState` was the whole of the validation:
`{"skillProfiles":null}` crashed the mapper and answered the redacted 500, a
string where an integer belonged came back with the driver's sentence, and a
snapshot missing `meta.appName` ran fourteen `DELETE`s and ~660 inserts before
failing the last statement.

**An empty configured store answers the same way however warm the process is.**
`StateStore.open` refuses one, so a _cold_ invocation always got the 503 below —
but the store is pinned for the life of the process, so a database emptied
_after_ a successful open (a branch reset, a restore, a `TRUNCATE`) left `GET`
answering 204. One database state, two answers, chosen by process age. Benign for
this app's browser client — `adoptServerState` returns early on anything that is
not `data` — and a hazard for anything else, because "204, the store is empty"
reads as _seed me_. `handleStateRequest` takes `mayAutoSeed` and re-checks per
request now, from the one constant `server/state.ts` exports and the boot page
also reads, so the two cannot disagree.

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

**In the log it is one line, not a stack** — the only failure on either state
path of which that is true. The refusal is re-checked per request, so a
deployment pointed at an empty database hits it on every read, and the stack of
an error raised from one line, constructed with no arguments, said nothing a
reader did not already have. Every other failure those two _catches_ answer keeps
the error object, because a failure nobody anticipated is what a stack is for —
the contended-lock 503 included, whose `cause` carries the SQLSTATE its body
deliberately withholds, and which `db/api.test.ts` and `server/state.test.ts`
both pin for that reason.

**Not every failure reaches a catch, and the ones that do not are logged nowhere
at all.** The two 400s, the 409 and the write-path contended-lock 503 are
answered inside `handle`, above the catch, and none of them writes a log line.
That is deliberate and it is not an omission to correct: each of those four
describes the client's own payload back to it in the response body, so the log
would be a second copy of something nobody has to go looking for. Adding
`console.error(msg, e)` to the 409 in particular would put a stack in the server
log every time two tabs race — which is the cost this section exists to describe,
reintroduced on the one path where the conflict is normal operation.
(`server/auth/` logs its own refusals as one line too; README.md's "The gate,
and who may do what" is that story, and this section does not reach it.)

`bootError` in [`server/state.ts`](../server/state.ts) is the single classifier on
the page side, and the catch reads its verdict rather than re-deriving one; the
`isEmptyStoreError` branch in [`db/api.ts`](../db/api.ts) is the single one on the
wire side, deciding the status and the volume in the same breath. One verdict
either way, on purpose: two predicates would be two things to keep in step.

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

## Plan sources: imports that are not the snapshot

Schema v15 (migration `0008_plans.sql`) adds two tables, and they live on
opposite sides of the snapshot line.

- **`plan_link`** is snapshot content: `AppState.planLinks`, one
  `{ projectId, planId }` per link, many-to-many, autosaved through
  `PUT /api/state` like any edit. `project_id` cascades on delete;
  `plan_id` has no foreign key, because a plan that drops out of the next export
  must not make every later save a 400. The Delivery Monitor page lists such links
  as stale rather than hiding them.
- **The Monitor's settings are read with the snapshot but not written by it**
  (since A3). `devops_tag_rule`, `delivery_config` and `burn_archive` still appear
  in `AppState` (`assembleSnapshot` reads them), but a `PUT /api/state` leaves
  them alone (`db/snapshot.ts`, `MONITOR_TABLES`): Delivery Monitor changes them
  one op at a time through `POST /api/monitor` (`db/monitor.ts`), so a Financials
  page holding an old copy cannot put a rule back. A full copy
  (`push:live`, `gen:seed`, `check:live-fidelity`) still carries them, by passing
  `{ monitor: 'replace' }`.
- **`devops_tag_rule`**: `AppState.tagRules`, one
  `{ tag, projectName }` per DevOps tag that names no project, made by dragging
  a tag onto a name (or Connect…) in the Mapping view. `projectName` null means "not
  project work": those stories are counted nowhere but no longer listed as
  unmatched. A rule never beats a tag that is a project name, applies to every
  import (past ones too, so the burn history moves with the backlog), and one
  whose project name no longer exists is shown stale and decides nothing. Where
  rules sit in the match order: `src/domain/plan.ts`, "THE MATCH RULES".
- **`delivery_config`**, a singleton like `rate_config`:
  `AppState.deliveryConfig`, one `{ mdPerSp }` — the man-days one DevOps story
  point is worth. DevOps Effort is in story points and the quotations are in man-days;
  Delivery Monitor multiplies by this one global factor so they compare. Set in
  Planning settings (`/plans/settings`) under "DevOps conversion". Strictly positive and finite (the
  CHECKs refuse 0, negatives, NaN and Infinity). Schema v16 (migration
  `0009_delivery_settings.sql`) inserts the row with 1, so a story point counts as
  a man-day until somebody sets a real value.
- **`burn_archive`**: `AppState.burnArchive`, one
  `{ projectName }` per project name whose burn line is hidden because nobody
  needs to monitor its burn rate any more. Archiving hides the line and deletes
  nothing — no plan, link or quotation is touched — and Restore brings it back.
  Identity is the name's key (case and spacing folded), as for `tagRules`; no
  foreign key, since project names are open strings. Added by the same migration.
- **`source_import`** is not. It holds the uploaded plan exports and DevOps
  extracts, append-only, one row per distinct payload (`payload_hash` is
  unique). Re-uploading content already stored adds no row but moves that
  row's date to now, so it is the latest again (`insertSourceImport`). It is outside
  `CLEAR_ORDER` and `NOT_IN_THE_SNAPSHOT` says so, for the reason `app_user`
  is: a stale tab's autosave, a Reset or an import of a JSON file must never
  erase an upload, and an upload must never 409 somebody's autosave.

```
GET  /api/plans   200 PlanSources       the latest of each kind + up to 26 of each   viewer
POST /api/plans   201 { import }        the body is a PlanSourceUpload               editor
                  200 { duplicate }     the same payload is already stored; its date moves to now
                  400 { error }         not an upload (db/sources.ts names the path)
                  413 { error }         over 2 MB, counted on bytes read
                  403 / 401             role / session, before the body is read
```

**The files are parsed in the browser**, by `src/plans/parsePlanExport.ts`
and `src/plans/parseDevopsCsv.ts`, and only their whitelisted fields travel:
the plan's tasks, dates, status and progress; each work item's id, type,
title, effort, state, parent, tags and the two dates. Task owners, plan leads, e-mail
addresses, Assigned To and the planning tool's own sync blobs are dropped
before the upload. `db/sources.ts` then validates the body and **rebuilds** it
field by field, so nothing undeclared is stored even if a client sends it, and
owner and lead are stored as `''` whatever arrives. It also strips e-mail
addresses from titles and names and drops any tag that carries one
(`src/plans/privacy.ts`), so a field the parser missed still stores none.

**An import is reviewed before it is stored.** The drop zone reads, cleans and
matches the file and shows what happened: items and live stories read, how
many carry an effort, how the Closed Dates were read, rows repaired or left
out, the people columns not read, and the match result. Nothing is sent until
the editor presses Store. The cleaning (`cleanDevopsCsv`) exists because an
extract opened and saved in European-locale Excel comes back altered:

- the Tags spill into blank-headed columns, which are read as tags;
- dates Excel could misread are rewritten day-first while the rest stay
  month-first text, so the whole column is read month/day (the file's header
  comment gives the evidence rule);
- a `;` inside a title splits the row: it is rebuilt only when exactly one
  state token makes every position certain, otherwise it is left out and named
  in the review.

Export straight from DevOps and upload the file untouched to avoid all three.

The 26-import history is what the burn rate falls back on when an extract has
no Closed Date column (`src/engine/burn.ts`).

## Where the snapshot comes from at boot

Not from a fetch. [`app/boot-gate.tsx`](../app/boot-gate.tsx) is an async Server
Component: it reads the store in the same request that serves the document and
hands the snapshot to a client `StateProvider` as props, so the browser makes no
`/api/state` call before its first render. The version before this awaited a
`GET` with a four-second timeout before rendering anything, and fell back to
`localStorage` — silently — on any answer it did not recognise. It now renders a
blocking error instead, because on a shared store an editor that forks without
saying so is worse than one that refuses to open.

**It hangs off the `(cockpit)` route group, not the root layout, and that is a
fix rather than tidying.** The `<Suspense><BootGate>` pair used to live in
`app/layout.tsx`, which wraps _every_ route — so once there was a login page,
reaching the sign-in form would open the database, and an unreachable or empty
store would take the login page down with it. That is precisely the deployment
where someone needs to sign in and read "run `npm run push:live`". A gate must
not depend on the thing it is gating, so the read now wraps the six cockpit
views and nothing else.

**The session AND the role are checked before the store is touched.**
[`app/(cockpit)/layout.tsx`](<../app/(cockpit)/layout.tsx>) wraps `<BootGate>`
in `<GuardedSurface surface="cockpit">`, so a request that will be refused — no
session, no passkey, still `pending`, or revoked — causes no database read on
its way to being refused. Each of the six pages carries the same guard, for
the reason `app/guarded-page.tsx` gives. The ~124 KB of client data this render
inlines into the RSC payload is the same payload `/api/state` returns, behind
the same second check rather than behind `proxy.ts` alone.

The `<Suspense>` boundary means the document shell flushes immediately and the
app arrives when the store answers, so a slow database is a visible "loading"
rather than a white screen. Not the chrome: there is none outside the boundary.
`app/(cockpit)/layout.tsx` returns only the `<Suspense>`, and its fallback is
`BootPending` — one centred line. The nav is inside the app tree and arrives
with it.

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

- **read** — the 17 `SELECT`s that make a snapshot go out as one batch: **1 round
  trip**;
- **write** — `BEGIN`, the three revision-lock statements (the `lock_timeout` the
  bound needs, the advisory lock, the `FOR UPDATE` read), one batch of 17
  `DELETE`s, one `INSERT` per non-empty table (`unnest` of column arrays, so 842
  rows are 17 statements rather than 842), `COMMIT`: **23 round trips at the
  outside**. 21 was measured against the live snapshot rather than counted by eye;
  `project_name` (migration 0007) added one table, so one more `DELETE` and one
  more `INSERT`; `plan_link` (0008) added another. `source_import`, its sibling,
  is not snapshot content and costs this path nothing. One of
  them is the `lock_timeout`, which this path did not pay before the bound
  existed, and it is a separate statement on purpose — Postgres does not promise
  left-to-right evaluation of a select list, so folding it in with the lock would
  leave it a coin flip whether the bound applied at all.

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
pre-SQLite JSON store) is no longer imported **by the app**: that import existed
to carry one upgrade, and it is behind us. Two documented commands still read it
directly, so the file is a live dependency rather than an archive —
`npm run oracle:live` (`scripts/oracle-live.mjs`) and `npm run check:fidelity`
(`scripts/check-live-fidelity.mjs`). An older JSON export is still the browser's to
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

`resource_quarter` is **derived** for `data/cockpit.db` rather than stored in it —
the table postdates the file, so [`db/sqliteSource.ts`](../db/sqliteSource.ts)
computes the membership rows on the way past, which is why
`data/rowcount-baseline.txt`, a record of what the SQLite source actually holds,
needs no edit.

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
