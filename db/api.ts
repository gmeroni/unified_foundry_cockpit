// The /api/state HTTP surface, as a Web Fetch handler.
//
//   GET  /api/state   200 + AppState JSON, `X-State-Revision: <n>`
//                     204 when the store is empty AND may be seeded by a client
//   HEAD /api/state   200 (204 when empty) + `X-State-Revision`, no body
//   PUT  /api/state   200 { ok, revision } + `X-State-Revision`
//                     409 { error, revision, expected } when `If-Match` is stale
//                     (for a write scope: when it is anything but the revision
//                     the change was measured against, AHEAD included)
//                     400 { error: EMPTY_WRITE_REFUSED } when the body would
//                     replace a dataset that has rows with one that has none
//                     503 { error } + `Retry-After` when the write lock is held
//                     400 { error, details } when the body is not a snapshot
//                     400 { error } for a constraint the SCHEMA refuses
//   any  /api/state   503 { error, reference } when the store cannot be OPENED,
//                     when it is a configured database and empty, or
//                     because a migration lock never cleared (+ `Retry-After`)
//                     500 { error, reference } for anything else, with the
//                     message REDACTED to the log -- see handleStateRequest
//
// THE 400 IS NOW TWO ANSWERS, AND THAT IS THE POINT. `db/wire.ts` parses the
// body against an explicit schema BEFORE the store sees it, so a malformed PUT
// is refused with a list of paths this repo wrote. What is left for the schema
// to catch is relationships -- a dangling `rowId`, a duplicate key, a `creditWo`
// naming a SOW that is not there -- which is what `isClientDataError` below
// still narrows. That file's header has the split.
//
// AN EMPTY CONFIGURED DATABASE ANSWERS THE SAME WAY COLD AND WARM, which it did
// not before this phase: `StateStore.open` refuses one, so a COLD invocation got
// 503 + the remedy, while a WARM process whose database was emptied underneath it
// answered GET 204. Same database, two answers, chosen by process age. `handle`
// re-checks the policy per request now -- exactly as `bootSnapshot` in
// server/state.ts already did for the page -- so the 503 is the only answer.
//
// The body contract is unchanged from the JSON-file era -- a bare AppState -- so
// the client, engine and views did not have to learn anything new. The revision
// travels in headers instead, which is what lets a stale write be refused
// without changing the snapshot's shape. data/README.md documents it.
//
// 409 AND 503 ARE NOT INTERCHANGEABLE, and the difference is a lost edit rather
// than a nicer status code. They are both "your write did not land", but they
// tell the client OPPOSITE things about its own data -- see the PUT handler.
//
// WHY FETCH AND NOT CONNECT. Until Phase 2 this was a `(req, res, next)`
// middleware, because a Vite plugin was the only place it could mount. Vercel
// runs no Vite plugin, and an App Router route handler is handed a `Request` and
// answers with a `Response`. Both are Node globals from 18 on, not a Next.js
// invention -- so db/ stays framework-agnostic, still runs under bare
// `node db/api.ts`, and app/api/state/route.ts is four one-line exports over
// this file rather than a shim anyone has to trust separately.

import { isLockUnavailableError } from './locks.ts';
import { failureReference } from './reference.ts';
import {
  EMPTY_STORE_REMEDY,
  EmptyStoreError,
  isEmptyStoreError,
  isStaleRevisionError,
  isStaleSchemaError,
} from './store.ts';
import type { StateStore } from './store.ts';
import { StaleRevisionError } from './store.ts';
import { parseSnapshot } from './wire.ts';
import { APP_STATE_COLLECTIONS } from '../src/domain/generated.ts';
import type { PageGrants } from '../src/domain/pages.ts';
import type { AppState } from '../src/domain/types.ts';
import {
  type ChangeUnit,
  changeUnits,
  editsEverySnapshotPage,
  refusalSentence,
  refusedUnits,
} from '../src/state/pageOwnership.ts';

export const ROUTE = '/api/state';
export const REVISION_HEADER = 'x-state-revision';
const MAX_BODY = 25 * 1024 * 1024; // 25 MB guard against runaway bodies

/**
 * EXACTLY the store methods this handler calls -- which is what it takes, rather
 * than the whole `StateStore`.
 *
 * Every `StateStore` satisfies it, so `app/api/state/route.ts` is unchanged. What
 * it buys is in the tests: db/api.test.ts has to stand in a store that refuses a
 * write, and until now that meant `as unknown as StateStore`, which turns type
 * checking OFF -- a stub whose `read()` returned a number compiled, and the day
 * `handle()` reached for a fifth method the stub would have called `undefined`.
 * The connect-era version of this file named that gap and deferred the fix
 * "because db/api.ts is being re-mounted as a Next.js route handler right now".
 * It has been; this is the fix.
 *
 * Deliberately structural rather than a class: `db/` has no interest in whose
 * store it is, only in what it can be asked. Phase 3 puts a validating,
 * authenticated wrapper in front of the same four calls.
 */
export type StateStoreSurface = Pick<StateStore, 'has' | 'read' | 'revision' | 'write'>;

/**
 * `Retry-After` on the 503, in seconds.
 *
 * SIZED FOR THE CASE THAT ACTUALLY CLEARS. A lock still held after
 * db/locks.ts's whole WRITE_LOCK_TIMEOUT_MS is held by one of two things, and
 * only one of them is worth waiting for:
 *   * something SLOW but progressing -- a cold start seeding a fresh PGlite
 *     database holds WRITE_LOCK for the length of db/seed.sql, which is seconds,
 *     and `StateStore.bootstrap` shares that key with writers on purpose. Two
 *     seconds is about the length of that window, so a retry lands after it;
 *   * something STALLED, where no hint helps. Retrying at 2s, 20s or 200s all
 *     find the lock still held, because nothing in this store bounds a HOLDER --
 *     that needs `idle_in_transaction_session_timeout` on the connection, which
 *     db/locks.ts records as the follow-up. Pretending a cleverer number fixes
 *     this case would be the wrong lesson to leave here.
 *
 * NOTHING READS IT YET. `saveToServer` in src/state/persistence.ts treats every
 * non-2xx alike: it reports `save-failed`, keeps the local snapshot, and sends
 * it again on the NEXT store change. So a user who stops editing after a 503 is
 * left with only the localStorage copy current until they touch something. That
 * is a gap in the client, not in this header -- one bounded retry in
 * `queueSave`, honouring this value, closes it.
 */
export const RETRY_AFTER_SECONDS = 2;

function jsonResponse(status: number, body: unknown, revision?: number): Response {
  const headers = new Headers({
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  });
  if (revision !== undefined) headers.set('X-State-Revision', String(revision));
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
}

/** `If-Match: 12` -> 12. Absent or unparseable -> undefined (an unconditional write). */
function ifMatch(request: Request): number | undefined {
  const value = request.headers.get('if-match');
  if (value === null || value === '*') return undefined;
  const n = Number(value.replace(/"/g, ''));
  return Number.isInteger(n) && n >= 0 ? n : undefined;
}

/**
 * The request body as UTF-8, with the same size guard the stream reader had.
 *
 * `Content-Length` is the only cheap way to refuse an oversized body before
 * buffering it; a chunked request has none, and then the platform's own limit is
 * what stops it. Throwing rather than answering 413 keeps the outcome identical
 * to the connect version, which let the error reach the one catch below.
 */
async function readBody(request: Request): Promise<string> {
  const declared = Number(request.headers.get('content-length') ?? Number.NaN);
  if (Number.isFinite(declared) && declared > MAX_BODY) throw new Error('request body too large');
  return request.text();
}

/**
 * SQLSTATE classes whose message describes THE CLIENT'S OWN PAYLOAD.
 *
 *   * `23` integrity_constraint_violation -- not-null, foreign key, unique,
 *     check, exclusion. Every constraint in db/schema.sql is one of these: the
 *     enumerations are lookup TABLES rather than PG enum types, so an unknown
 *     funding source is 23503 and a negative FTE is 23514 (measured, on PGlite).
 *   * `22` data_exception -- `numeric_value_out_of_range`,
 *     `invalid_text_representation`. Reachable because the columns are
 *     `double precision` and a client can send text where a float is expected.
 *
 * AND NOTHING ELSE, which is the point of the list existing. It replaces a
 * catch-all `return 400 { error: e.message }` that was documented as "a
 * constraint violation lands here" and was in fact where EVERY write failure
 * landed -- so a Neon compute suspending mid-transaction (57P01), a pooler
 * dropping the connection, or a PGlite VFS error put the endpoint hostname or a
 * local filesystem path in a 400 body, on the same unauthenticated preview URL
 * that `handleStateRequest` redacts a 500 for. Measured, not hypothesised: the
 * body was `{"error":"Connection terminated unexpectedly (ep-….aws.neon.tech)"}`.
 * db/locks.ts already named half of this defect -- "db/api.ts would answer 400:
 * 'your snapshot violates the schema', about data that is perfectly fine" -- and
 * fixed it for 55P03 alone by translating that one code. This is the rest of it.
 *
 * FAILS CLOSED. An error with no recognisable `code` is answered by the redacted
 * 500, not by this 400, so the worst a missing SQLSTATE costs is a constraint
 * message an operator has to read in the log instead of the response. Both
 * drivers do carry it -- node-postgres (which `@neondatabase/serverless`
 * re-implements) is contractual about `.code`, and PGlite surfaces the server's
 * error object intact -- so the degraded case is theoretical and the leak it
 * replaces was not.
 *
 * No message fallback, deliberately, and this is where it differs from
 * `isLockTimeout` in db/locks.ts. That one adds a wording check because failing
 * to recognise a lock timeout means answering 400 to an infrastructure failure --
 * it fails OPEN, so it wants a second chance. This one fails closed, and a
 * substring match on a driver's message is exactly the kind of guess that would
 * hand back the text it exists to withhold.
 */
const CLIENT_DATA_SQLSTATE = ['22', '23'];

/** Is this a Postgres error about the submitted snapshot rather than about the server? */
function isClientDataError(e: unknown): boolean {
  if (typeof e !== 'object' || e === null) return false;
  const code = (e as { code?: unknown }).code;
  return typeof code === 'string' && CLIENT_DATA_SQLSTATE.includes(code.slice(0, 2));
}

/**
 * What a 400 body says when the request is not a snapshot.
 *
 * The SENTENCE is fixed; `details` beside it is db/wire.ts's list of paths, which
 * that file mints itself and which never quotes a submitted VALUE. So the
 * category is safe to state in full -- unlike the 500, whose text nobody has
 * read. "Nothing was written" is the part a client acts on: this refusal happens
 * before the store is touched, so there is no rollback to wonder about.
 */
export const INVALID_SNAPSHOT =
  'The request body is not a valid application snapshot. Nothing was written; ' +
  '`details` lists what has to change.';

/**
 * What a 400 says when a write would leave the dataset with no rows at all.
 *
 * WHY A SNAPSHOT SAVE CAN DO THAT. `writeSnapshot` (db/snapshot.ts) deletes every
 * table in CLEAR_ORDER and re-inserts from the body, and db/wire.ts accepts an
 * array of length 0 for every collection -- so one PUT with every collection
 * emptied deletes every project, estimate, SOW and person, and the only way back
 * is a point-in-time restore. No screen of this app empties the whole dataset;
 * a body that does is a broken tab or a hand-built request, and either way it is
 * refused rather than trusted. A deliberate wipe is a database operation.
 *
 * CREATING FROM NOTHING STAYS ALLOWED: the check needs a stored snapshot that
 * holds rows. A store with no snapshot, or one whose snapshot already has none,
 * loses nothing to an empty body.
 */
export const EMPTY_WRITE_REFUSED =
  'This save would delete every row of the dataset, so it was refused. Nothing was ' +
  'saved. Reload the page to get the stored data back.';

/**
 * The collections a snapshot write STORES: every array on AppState except the
 * two the Delivery Monitor writes through /api/monitor, which a snapshot save
 * does not touch (db/snapshot.ts MONITOR_TABLES; src/state/pageOwnership.ts's
 * header). Derived from APP_STATE_COLLECTIONS so a new collection counts the day
 * it lands.
 */
const NOT_STORED_BY_A_SNAPSHOT_SAVE: ReadonlySet<string> = new Set(['tagRules', 'burnArchive']);
const STORED_COLLECTIONS = APP_STATE_COLLECTIONS.filter(
  (key) => !NOT_STORED_BY_A_SNAPSHOT_SAVE.has(key),
);

/** Does this snapshot hold at least one row in a collection a save stores? */
function holdsRows(state: AppState): boolean {
  return STORED_COLLECTIONS.some((key) => state[key].length > 0);
}

/** The distinct change categories of a write, or null when it was not measured. */
function unitLabels(units: readonly ChangeUnit[] | null): string[] | null {
  return units === null ? null : [...new Set(units.map((u) => u.what))];
}

/**
 * ONE STRUCTURED LINE PER SUCCESSFUL WRITE: the audit trail, without a schema
 * change.
 *
 * Financials keeps no version history and no author column, so before this a
 * write that destroyed data left nothing to say whose session sent it. The line
 * names the revision written, the revision it was measured against, the actor's
 * Auth0 `sub` (null for an embedded caller: tests, scripts), and the change as
 * `changeUnits` names it -- category labels such as "the rate card", never a
 * submitted value, so the log holds no client figures.
 *
 * `exact` says whether the units describe THIS write. They are measured against
 * the snapshot read before the write; a conditional write cannot land on any
 * other, but an unconditional one can if someone else committed in between, and
 * then the line says so rather than attribute the wrong change.
 *
 * A LOG LINE IS NOT A RECORD. It lives as long as the platform keeps logs and can
 * be lost; the durable version is the `state_write_log` row db/store.ts writes
 * inside the same transaction (migration 0021), with the same fields.
 */
function logWrite(
  revision: number,
  basis: number | null,
  actor: string | undefined,
  units: readonly ChangeUnit[] | null,
): void {
  const entry = {
    event: 'state-write',
    revision,
    basis,
    sub: actor ?? null,
    units: unitLabels(units),
    exact: basis !== null && revision === basis + 1,
  };
  console.info(`[state] write ${JSON.stringify(entry)}`);
}

/**
 * THE SEED REFUSAL, RE-CHECKED PER REQUEST -- the same check, for the same
 * reason, as the one in `bootSnapshot` (server/state.ts).
 *
 * `StateStore.open` refuses an empty CONFIGURED database, and that holds at
 * open() TIME only. The store is pinned to globalThis for the life of the
 * process, so a database emptied AFTER a successful open -- a Neon branch reset,
 * a point-in-time restore, a TRUNCATE during a Phase 4 data load -- is a store
 * that opened fine and now answers `has() === false`. Before this, the answer to
 * that state depended on how old the serverless instance was: cold, the open
 * threw and the request got 503 + the remedy; warm, GET answered 204. One
 * database state, two answers, chosen by process age.
 *
 * 204 IS THE DANGEROUS ONE FOR A NON-BROWSER CONSUMER, which is the whole reason
 * this is not merely untidy. `adoptServerState` in src/state/persistence.ts
 * returns early on any answer that is not `data`, so a 204 makes THIS app keep
 * its own snapshot and write nothing -- but the endpoint is on the internet now,
 * and "204, the store is empty" reads to anything else as "seed me". Following
 * that reading against a configured database is precisely what the seed policy
 * exists to stop.
 *
 * Raised as an EmptyStoreError rather than answered here so that ONE place in
 * this file decides what a failure may say: `handleStateRequest`'s catch already
 * mints the reference, logs, and answers 503 with `EMPTY_STORE_REMEDY`, and the
 * condition IS the one `open()` names, so it gets that error's name.
 */
function refuseEmptyStore(present: boolean, mayAutoSeed: boolean): void {
  if (!present && !mayAutoSeed) throw new EmptyStoreError();
}

/**
 * The handler proper. Async because the store is: every method is a query
 * against a database that may be on the other side of a network. Nothing about
 * the contract changed when the store stopped being a local file, and nothing
 * changed when the transport stopped being connect.
 *
 * ONE `has()`, HOISTED, AND ONE POLICY CHECK. Every method needs the same
 * question answered -- "is this store empty, and if so may a client fill it?" --
 * so it is asked once, above the dispatch, and `refuseEmptyStore` is called from
 * exactly one place. The alternative was a call per branch, which is four places
 * to forget one; this repo has already lost a review to a check that held in
 * three of the four places it was needed (`bootSnapshot`'s own header).
 *
 * AND IT KEEPS HEAD'S SINGLE ROUND TRIP, which the first draft gave up and then
 * called an unavoidable price. It is not: `has()` and `revision()` are
 * independent single-row reads on `meta`, and db/pg.ts opens a `Pool`, so
 * `Promise.all` issues them on two connections and costs ONE hop rather than
 * two. What it does cost is one extra `meta` read on the GET-with-data and PUT
 * paths, issued alongside the one they already make, and those fire once per
 * page load and once per save where HEAD fires on every focus. So: one
 * enforcement point AND one round trip, which is what the honest version of that
 * paragraph would have looked for before conceding.
 */
/**
 * The 403 a write outside the caller's pages gets.
 *
 * A SENTENCE, NOT UNAUTHENTICATED_ERROR. That one fixed sentence exists so a
 * client cannot tell a missing role from a revocation; here the caller is
 * signed in, holds edit somewhere, and is told only which of the pages THEY
 * can see the change touched. `scope: true` is what the client reads to throw
 * the refused change away rather than resend it on every later edit.
 */
function scopeRefusal(error: string, revision: number): Response {
  return jsonResponse(403, { error, scope: true }, revision);
}

async function handle(
  store: StateStoreSurface,
  request: Request,
  mayAutoSeed: boolean,
  writeScope: PageGrants | undefined,
  actor: string | undefined,
): Promise<Response> {
  const [present, revision] = await Promise.all([store.has(), store.revision()]);
  refuseEmptyStore(present, mayAutoSeed);

  // HEAD is how a tab asks "has anyone written since revision N?" on every
  // focus. Answer from `meta` alone -- assembling the whole snapshot to throw
  // the body away would make the cheap poll the expensive one.
  if (request.method === 'HEAD') {
    return new Response(null, {
      status: present ? 200 : 204,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-State-Revision': String(revision),
      },
    });
  }

  if (request.method === 'GET') {
    if (!present) {
      return new Response(null, {
        status: 204,
        headers: { 'X-State-Revision': String(revision) },
      });
    }
    // The revision from the READ, not the one hoisted above it. They are the
    // same value in the absence of a concurrent writer, and `assembleSnapshot`
    // takes both in one batch -- so the snapshot and the revision the client is
    // told to send back as `If-Match` are read together and cannot disagree.
    // Using the hoisted one would introduce exactly the window the revision
    // exists to close.
    const { data, revision: current } = await store.read();
    return jsonResponse(200, JSON.stringify(data), current);
  }

  if (request.method === 'PUT' || request.method === 'POST') {
    // PARSED, NOT CAST. This used to be `JSON.parse(body) as AppState` -- a
    // promise to the compiler that nothing kept -- and the store found out what
    // the body was by trying to write it. db/wire.ts's header has the three
    // shapes that produced and why none of them is an acceptable answer to an
    // internet-facing endpoint.
    const parsed = parseSnapshot(await readBody(request));
    if (!parsed.ok) {
      // The hoisted revision, not a fresh read: nothing has been written, so it
      // is still current, and this path exists to fail before touching the
      // store again.
      return jsonResponse(400, { error: INVALID_SNAPSHOT, details: parsed.errors }, revision);
    }
    // THE STORED SNAPSHOT, READ ONCE. Three things below measure the body
    // against it: the empty-dataset refusal, the write scope, and the audit
    // line. It costs one snapshot read per save, which fires once per edit
    // burst, against a write that deletes and re-inserts every table.
    const stored = present ? await store.read() : undefined;

    if (stored !== undefined && holdsRows(stored.data) && !holdsRows(parsed.data)) {
      return jsonResponse(400, { error: EMPTY_WRITE_REFUSED }, stored.revision);
    }

    // THE WRITE SCOPE. A person with edit on some pages only may change only
    // what those pages own (src/state/pageOwnership.ts has the table). Nothing
    // in the body says where it came from, so the check is on the CHANGE: the
    // stored snapshot against the one that arrived.
    //
    // RACE-FREE BY THE REVISION. The write below is made conditional on the
    // revision this read returned, and `store.write` re-checks it under the
    // write lock -- so the snapshot the change was measured against is the one
    // it replaces, or the write is a 409. An absent `If-Match` (an
    // unconditional write) becomes conditional on that same read.
    //
    // ANY OTHER `If-Match` IS A 409, AHEAD AS WELL AS BEHIND. The read above
    // takes no lock, so a basis one revision ahead of it is not proof the client
    // is behind: a concurrent save can commit that revision between this read
    // and the write's lock, and a write conditional on it would then pass the
    // store's check with a change nobody measured. So the only basis a scoped
    // write may carry is the one that was diffed; anything else is answered
    // like a stale one here, before the store is asked, and the client adopts
    // the newer snapshot and tries again.
    let expected = ifMatch(request);
    const units = stored === undefined ? null : changeUnits(stored.data, parsed.data);
    if (writeScope !== undefined && !editsEverySnapshotPage(writeScope)) {
      if (stored === undefined || units === null) {
        return scopeRefusal(
          'Creating the dataset needs edit access on every Financials page. Nothing was saved.',
          revision,
        );
      }
      if (expected !== undefined && expected !== stored.revision) {
        const stale = new StaleRevisionError(expected, stored.revision);
        return jsonResponse(
          409,
          { error: stale.message, revision: stale.actual, expected: stale.expected },
          stored.revision,
        );
      }
      expected = stored.revision;
      const refused = refusedUnits(units, writeScope);
      if (refused.length > 0) return scopeRefusal(refusalSentence(refused), stored.revision);
    }
    try {
      const basis = stored?.revision ?? null;
      const revision = await store.write(parsed.data, expected, {
        basis,
        actor: actor ?? null,
        units: unitLabels(units),
      });
      logWrite(revision, basis, actor, units);
      return jsonResponse(200, { ok: true, revision }, revision);
    } catch (e) {
      // isStaleRevisionError, not `instanceof`: Next gives Server Components and
      // Route Handlers separate module graphs, so db/store.ts exists twice and
      // an error raised through one copy is not an instance of the other's
      // class. See the note on the guard in db/store.ts.
      if (isStaleRevisionError(e)) {
        // Another tab (or browser) committed first. The client refetches
        // and re-applies rather than clobbering that write.
        return jsonResponse(
          409,
          { error: e.message, revision: e.actual, expected: e.expected },
          e.actual,
        );
      }
      if (isStaleSchemaError(e)) {
        // A client running behind the store's SCHEMA. 409, so it goes down the
        // same path as a stale revision: `saveToServer` calls
        // `adoptServerState('conflict')` and REPLACES the local snapshot with
        // the server's, which is the recovery -- this client's snapshot is
        // missing a dimension the store has, and adopting is how it gets it.
        //
        // THE COST, stated rather than hidden: that tab's unsaved edit is
        // discarded, which is the thing the lock-unavailable branch below
        // refuses 409 for. It is the right trade here and the asymmetry is the
        // point. There, nobody committed anything and the edit is the only copy
        // of the work. Here, writing the edit would DELETE every row in every
        // table the client does not know about -- 31 `resource_quarter` rows, in
        // the incident this check exists for. One tab's pending change is a
        // smaller loss than the roster, and unlike the roster the user is told.
        return jsonResponse(
          409,
          { error: e.message, clientSchema: e.clientSchema, storeSchema: e.storeSchema },
          revision,
        );
      }
      if (isLockUnavailableError(e)) {
        // A write that never got the lock. NOT 409, and this is the whole reason
        // it has its own error type: `saveToServer` in src/state/persistence.ts
        // answers 409 by calling `adoptServerState('conflict')`, which REPLACES
        // the local snapshot with the server's -- correct when someone else
        // genuinely committed newer work, catastrophic here, where nobody
        // committed anything and the only copy of this edit is the one we would
        // be discarding. 503 lands in that function's `!res.ok` branch instead:
        // the edit stays in the store and the user is told. (What that branch
        // does NOT do is retry on its own -- see RETRY_AFTER_SECONDS above.)
        //
        // `e.message` and nothing else. The driver's own error -- the real
        // SQLSTATE and, for a stall inside the write, the real relation name --
        // is on `e.cause`, which is exactly what a client has no business
        // seeing.
        //
        // AND WHICH NOTHING CURRENTLY READS, said plainly because the sentence
        // above used to end "it is what an operator wants" and left the
        // impression that an operator gets it. This branch returns from inside
        // `handle`, above the only catch that logs, so the cause of a WRITE-path
        // stall reaches neither the body nor the log. The OPEN-path lock in
        // `handleStateRequest` does keep it -- db/api.test.ts pins that -- and
        // the two are easy to conflate. Closing this one means a log line here;
        // it is left as a known gap rather than fixed in passing, because a log
        // on the write path is a behaviour change on the path a busy editor
        // takes most often, and it belongs in a change whose subject it is.
        //
        // No `X-State-Revision`. Reading it would be another query on a path
        // that exists to fail FAST, and the client's non-2xx branch does not
        // look at the header -- it has nothing to adopt, because the revision it
        // holds is still current.
        //
        // AND, LIKE THE 409 ABOVE, A NAME CHECK RATHER THAN `instanceof`. This
        // is the collision the two branches could not each see: the 503 arrived
        // on a branch with one module graph, and the duplicated-graph fix landed
        // on a branch with no 503. db/locks.ts is reached through both graphs
        // exactly as db/store.ts is, so a contended write raised through the
        // Server Component's copy would have failed `instanceof` here and fallen
        // into the 400 below -- "your snapshot violates the schema", about data
        // that is fine, with no Retry-After and no way for the client to tell a
        // stall from bad input. Same defect, same fix, one layer down.
        //
        // Built here rather than through `jsonResponse`, whose optional third
        // argument is the revision: widening it to take arbitrary headers for
        // one caller would make "this response deliberately carries no
        // revision" an omitted argument instead of something you can read.
        return new Response(
          JSON.stringify({ error: e.message, retryAfterSeconds: RETRY_AFTER_SECONDS }),
          {
            status: 503,
            headers: {
              'Content-Type': 'application/json',
              'Cache-Control': 'no-store',
              'Retry-After': String(RETRY_AFTER_SECONDS),
            },
          },
        );
      }
      // A constraint violation lands here, and now only a RELATIONAL one can.
      // The unknown funding source and the negative FTE this comment used to
      // name are refused by db/wire.ts before the store is opened for writing;
      // what is left is what only the database can know -- an estimate pointing
      // at a row that is not in the payload, a duplicate key, a `creditWo`
      // naming a SOW that is not there. The transaction has already rolled back,
      // so the store is untouched, and the message is the client's own payload
      // described back to it: it already has the data, and "which constraint" is
      // the only thing that makes a 400 actionable.
      if (isClientDataError(e)) {
        return jsonResponse(400, { error: (e as Error).message }, await store.revision());
      }
      // EVERYTHING ELSE IS RETHROWN, which is the fix rather than a tidy-up.
      // This branch used to be the catch-all, so a dropped connection was
      // answered "your snapshot violates the schema" WITH the driver's message
      // in the body -- wrong status, wrong story, and the endpoint hostname on an
      // unauthenticated URL. `isClientDataError` above has the measurement.
      //
      // Rethrown rather than answered here so that one place decides what a
      // failure nobody anticipated may say. `handleStateRequest`'s catch logs it
      // against a reference and answers the redacted 500 -- and the
      // `await store.revision()` above, which is another query on a connection
      // that may have just died, is not on that path at all.
      throw e;
    }
  }

  // Reached for DELETE and PATCH, which app/api/state/route.ts exports for this
  // one purpose: Next's own 405 carries no `Allow` header, and the header is
  // part of the contract.
  return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD, PUT, POST' } });
}

/**
 * What a 500 body says instead of the message.
 *
 * Fixed text, so there is nothing to interpolate and therefore nothing to leak.
 * The reference beside it is what turns "something failed" into something an
 * operator can act on -- db/reference.ts carries that argument.
 */
export const INTERNAL_ERROR =
  'The server could not complete this request. Nothing about your data has changed; ' +
  'quote the reference below and the server log says why.';

/**
 * The handler, plus the store it runs against, plus the one catch that has to
 * cover BOTH.
 *
 * A PROVIDER AND NOT A STORE, and that parameter is a bug fix rather than a
 * style. app/api/state/route.ts used to call `handleStateRequest(await
 * stateStore(), request)`, which puts the OPEN outside this try: an unreachable
 * host, a bad connection option, a contended MIGRATION_LOCK or the seed refusal
 * propagated to Next, which rethrows and answers its own opaque 500 -- no log
 * line of ours, no reference to quote, and for the seed refusal no way at all to
 * tell "this database has no data in it" from "this database is not there". The
 * most likely failure of the lot was the one failure this file's contract did not
 * reach. Taking the provider is what makes the open one of the things the catch
 * covers; the alternative was a second catch in route.ts, which would make that
 * file a shim with a redaction policy in it rather than four one-line exports.
 *
 * It does NOT make the open part of `handle`, and so it does not change which
 * status an unopenable store answers a DELETE with -- that was a 500 before and
 * is a 500 now. What changed is that the 500 is ours: logged, referenced, and
 * redacted on purpose rather than by whatever the framework happens to render.
 *
 * THE BODY NO LONGER CARRIES `e.message`, and the deferral that let it is over.
 * The previous version argued that the boot page redacts because it renders into
 * markup while this answers a fetch, and left the question to Phase 3. The
 * argument does not survive the case: `store.read()` failing on a dropped Neon
 * socket mid-request produces the same `getaddrinfo ENOTFOUND
 * ep-….aws.neon.tech` the page refuses to show, on the same preview URL, with
 * the same absence of auth in front of it -- and a fetch response is one
 * devtools pane away from the same screenshot. So a 500 says INTERNAL_ERROR and
 * a reference, and the real message goes to the log keyed by it.
 *
 * THE 400 AND 409 BESIDE IT STILL SAY EVERYTHING, and that is not an
 * inconsistency -- but it only became TRUE when `isClientDataError` landed. Those
 * two describe the CLIENT'S OWN PAYLOAD back to it: a named constraint, a stale
 * revision, both about data the client already holds. The 400 used to be the
 * catch-all for every write failure and therefore said no such thing; the first
 * draft of this paragraph asserted the safe version of it and was wrong, which
 * is how the leak survived a review. A 500 is by definition something this
 * handler did not anticipate, which is exactly the class whose text nobody has
 * read and nobody can vouch for.
 *
 * TWO CONDITIONS GET SOMETHING BETTER THAN THE 500, because they are
 * anticipated and each has an answer:
 *
 *   * THE SEED REFUSAL -- 503 + EMPTY_STORE_REMEDY. Same reasoning as the boot
 *     page's `remedy`: that string is a constant that interpolates nothing, so it
 *     cannot name a host, a role or a path, and it names the one command that
 *     fixes the problem. No `Retry-After`, because waiting does not help -- a
 *     human has to load the data, and a header promising otherwise would be a
 *     lie. (`saveToServer` ignores the header today either way; see
 *     RETRY_AFTER_SECONDS.)
 *   * A LOCK NOBODY LET GO OF -- 503 + `Retry-After`, exactly as the write path
 *     answers one. The open takes MIGRATION_LOCK (db/pg.ts), so two concurrent
 *     cold starts against an unmigrated database put one of them here, and it IS
 *     the retryable case: come back in RETRY_AFTER_SECONDS and the migration has
 *     committed. LockUnavailableError's message interpolates a wait in
 *     milliseconds and a numeric lock key and nothing else -- the driver's real
 *     error, with its SQLSTATE and relation name, stays on `e.cause`, which stays
 *     server-side. Without this branch a contended cold start got the
 *     reference-only 500: unactionable, and contradicted by three comments
 *     (including app/api/state/route.ts's) that name it as a failure this catch
 *     now covers properly.
 *
 * `mayAutoSeed` IS THE SAME ARGUMENT `bootSnapshot` TAKES, spelled the same way
 * and for the same reason. It is the answer to "may a client fill this store if
 * it is empty?", and it must be the SAME answer the page gets or the two
 * surfaces disagree about which databases are precious -- in exactly the
 * dangerous case. server/state.ts exports one `mayAutoSeed` constant and both
 * callers read it, so agreement is by construction rather than by convention.
 *
 * REQUIRED rather than defaulted, deliberately: a default would pick a side, and
 * the safe side (`false`) would silently break every embedded caller while the
 * convenient side (`true`) would silently reopen the hole. Every call site
 * states it.
 *
 * AND IN AN OPTIONS OBJECT rather than as a third positional boolean. The
 * evidence that the bare boolean was a trap is in the test file: db/api.test.ts
 * had to mint `const EMBEDDED = true` and `const CONFIGURED = false` to make
 * eleven call sites readable, which is a naming convention doing work the
 * signature should do. `{ mayAutoSeed }` gets it at every call site, including
 * the ones nobody has written yet.
 */
export async function handleStateRequest(
  openStore: () => Promise<StateStoreSurface>,
  request: Request,
  {
    mayAutoSeed,
    writeScope,
    actor,
  }: {
    mayAutoSeed: boolean;
    /**
     * The caller's page grants, when a write must stay inside them. Omitted, a
     * write is unrestricted: the route passes it for every signed-in caller,
     * and only embedded callers (tests, scripts) leave it out.
     */
    writeScope?: PageGrants;
    /**
     * The caller's Auth0 `sub`, named on the audit line every successful write
     * logs. The route passes it for every signed-in caller; embedded callers
     * leave it out and the line says null.
     */
    actor?: string;
  },
): Promise<Response> {
  try {
    return await handle(await openStore(), request, mayAutoSeed, writeScope, actor);
  } catch (e) {
    const reference = failureReference();
    if (isEmptyStoreError(e)) {
      // A name check rather than `instanceof`, for the fourth time in this layer
      // and for the fourth time for the same reason: Next reaches db/store.ts
      // through two module graphs, so there are two EmptyStoreError classes.
      // db/store.ts's guard carries the argument.
      //
      // CLASSIFIED BEFORE IT IS LOGGED, which is a fix and not a rearrangement.
      // The log used to sit above this branch and print the error object for
      // every failure alike. That is right for a failure nobody anticipated and
      // wrong for this one: `refuseEmptyStore` above raises it from one line,
      // `EmptyStoreError` is constructed with no arguments, and the stack
      // therefore points at code the reader already has open. Since the refusal
      // is re-checked PER REQUEST -- the whole point of the hoisted check above
      // -- a deployment pointed at an empty database emitted a full stack for
      // every GET, HEAD and PUT it answered, which is the state most likely to
      // be under a poll. One line, still keyed by the reference.
      //
      // ONE PREDICATE, ASKED ONCE. The branch that decides the STATUS is the
      // branch that decides the volume, so there is no second place to keep in
      // step -- the same discipline `bootError` enforces for the page, arrived
      // at differently because this catch has no separate classifier to consult.
      // `EMPTY_STORE_REMEDY` is a constant that interpolates nothing, so logging
      // it cannot name a host, a role or a path; it is already the BODY below.
      console.error(
        `[state] ${request.method} ${ROUTE} refused (ref ${reference}): ${EMPTY_STORE_REMEDY}`,
      );
      return jsonResponse(503, { error: EMPTY_STORE_REMEDY, reference });
    }
    // Everything past here is either unanticipated or carries a message worth
    // reading in full, so it keeps the error object and its stack.
    //
    // INCLUDING THE LOCK 503 BELOW, which is the one that looks like it belongs
    // above. It is anticipated too, and its message is already safe to send --
    // so "hoist the quiet line over both 503s" reads as a tidy-up. It is not:
    // `LockUnavailableError` carries the driver's real error on `cause`, and
    // once the body has withheld the SQLSTATE that object is the only place a
    // contended cold start leaves it. db/api.test.ts's MIGRATION-lock case
    // asserts this line keeps it, because until it did every other assertion in
    // that file stayed green through the edit.
    console.error(`[state] ${request.method} ${ROUTE} failed (ref ${reference})`, e);
    if (isLockUnavailableError(e)) {
      // Built here rather than through `jsonResponse` for the same reason the
      // write path's 503 is: `Retry-After` is not the optional third argument,
      // and widening that argument for one more caller would make two response
      // shapes read as one.
      return new Response(
        JSON.stringify({ error: e.message, retryAfterSeconds: RETRY_AFTER_SECONDS, reference }),
        {
          status: 503,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'Retry-After': String(RETRY_AFTER_SECONDS),
          },
        },
      );
    }
    return jsonResponse(500, { error: INTERNAL_ERROR, reference });
  }
}
