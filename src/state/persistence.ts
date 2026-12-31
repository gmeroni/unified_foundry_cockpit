// Persistence + import/export.
//
// ONE backend: the database behind /api/state (app/api/state/route.ts over
// db/api.ts). It is the shared source of truth — every browser reads and writes
// the same store, and it survives clearing browser storage. See data/README.md.
//
// NO localStorage MIRROR. The dataset (rate card, rosters, demand) is no longer
// copied to the browser: it used to be written to `ufrm:autosave` on every
// autosave and on pagehide, but nothing ever read it back (it was the boot
// fallback once, and that fallback was the worst bug in this file: a tab that
// failed to reach the store carried on against a per-browser copy and silently
// forked). A write-only copy of client data left behind on a shared laptop after
// the session ends is all risk and no recovery, so it is gone. `LS_KEY` survives
// only so `purgeDatasetMirror` can purge copies written by earlier versions: it
// runs at autosave start, on sign-out, and on any 401/403 from the store.
// The boot snapshot arrives from the server as props (app/boot-gate.tsx), and a
// store that cannot be read renders an error INSTEAD of the app.
//
// CONCURRENCY. Every snapshot carries the store's `revision`. A PUT sends the
// revision it was built on as `If-Match`; the server compares it inside the write
// transaction and answers 409 rather than overwriting a newer snapshot. Tabs also
// tell each other about their writes over a BroadcastChannel, and every tab
// revalidates when it regains focus — so the usual case is that a tab has already
// adopted the other's edit and the 409 never fires. Before this, two open tabs
// silently destroyed each other's work.
//
// Everything entering the app funnels through parseAndMigrate (parse -> migrate,
// which validates) so it is never trusted blindly.

import type { AppState } from '@/domain/types';
import { migrate } from './migrations';
import { useStore } from './store';
import { clearHistory, withoutHistory } from './history';
import { onWriteRefused, withoutScope } from './writeScope';
import { inScenarioDocument, markLiveArmed, SCENARIO_DOCUMENT_REFUSAL } from './scenarioMode';

export const LS_KEY = 'ufrm:autosave';
const STATE_URL = '/api/state';
const REVISION_HEADER = 'X-State-Revision';
const CHANNEL_NAME = 'ufrm:state';
const FETCH_TIMEOUT_MS = 4000;

/**
 * The PUT's own deadline, and it is not the read's.
 *
 * THE READ PATH WAS DEFENDED AND THE WRITE PATH WAS NOT, which stopped being
 * survivable the moment an indicator started making claims about it. A proxy, a
 * captive portal or a hung function can accept the connection and never answer;
 * `navigator.onLine` stays true, `saveToServer` never returns, `queueSave`'s
 * chain never settles, and <SaveStatus /> sits on "Saving…" for the rest of the
 * session with no Retry offered — that control only renders for `offline` and
 * `error`. Every later edit then queues behind a promise that will never
 * resolve. An abort turns all of that into "Not saved", with a button.
 *
 * LONGER THAN THE READ, deliberately. A GET that times out costs a revalidation
 * nobody asked for; a PUT that times out spuriously reports work as unsaved that
 * the server may have committed. 4000ms is a reasonable bound on a read from a
 * warm store and a bad one on a write that has to wake a scale-to-zero compute
 * AND take a write lock. 15s is past any healthy round trip and well inside the
 * "is this thing broken" span of attention.
 *
 * A save aborted after the server committed is self-correcting, not lost: this
 * tab keeps its stale `revision`, so its next PUT 409s and adopts the snapshot —
 * which, in that case, is the one holding the edit.
 */
const SAVE_TIMEOUT_MS = 15_000;

/**
 * What the user is told when the session has expired mid-session.
 *
 * THE CASE THIS EXISTS FOR. The session cookie lasts eight hours
 * (server/auth/auth0.ts's SESSION_SECONDS). A tab left open past that keeps working perfectly --
 * every view is client-side, the store is in memory -- until the next autosave,
 * which gets a 401. Without this the `!res.ok` branch below reported
 * "server responded 401", and the user's next move is to wonder whether their
 * afternoon's work is gone.
 *
 * IT SAID "RELOAD THE PAGE TO SIGN IN AGAIN, AND IT WILL BE SAVED", AND THAT WAS
 * FALSE. Phase 5 went to build the affordance the old version of this comment
 * promised, and tracing the reload proved the instruction destroyed the very
 * edit it was reassuring the user about. Reloading redirects to /login, and the
 * snapshot that comes back afterwards is the SERVER's (app/boot-gate.tsx ->
 * adoptBootSnapshot), which is by definition the one without this edit. The
 * localStorage mirror does hold the text, and nothing reads it back -- the
 * header at the top of this file says so in as many words. So the old copy sent
 * the user to do the one thing that turns a recoverable state into a lost hour.
 *
 * The recovery that DOES work keeps this tab alive: sign in somewhere else (the
 * indicator opens /login in a new tab), which re-establishes the cookie for the
 * origin, then re-send this tab's snapshot -- `saveToServer` returned `failed`,
 * so the store still holds it and `saveNow()` puts it straight back on the wire.
 *
 * NOT AN AUTOMATIC REDIRECT TO /login, for the same reason, only more so: a
 * `location.assign` here would discard the unsaved edit this branch was reached
 * while trying to save. Telling the user and keeping their data is the
 * conservative order; <SaveStatus /> is where the "Sign in" affordance lives.
 */
export const SIGNED_OUT_MESSAGE =
  'Your session has expired, so this edit is not saved yet. Use “Sign in” in the save ' +
  'indicator at the top right — do not reload, that would discard it.';

/**
 * What the user is told when the server understood who they are and said no.
 *
 * SPLIT FROM `SIGNED_OUT_MESSAGE` IN PHASE 6, AND THE OLD BEHAVIOUR WAS A BUG
 * THE MOMENT ROLES EXISTED. Until then a 403 could only come from the layer in
 * FRONT of the app -- Vercel Authentication, whose platform session had lapsed
 * -- so folding it into "your session has expired, sign in again" was right.
 * Now `/api/state` answers 403 itself, for three reasons that signing in again
 * cannot fix:
 *
 *   * the role is `viewer`, and a viewer may read but not write;
 *   * the account is `pending`, awaiting an administrator;
 *   * an administrator revoked it.
 *
 * Telling any of those three to "sign in again" sends them round a loop that
 * ends where it started, with the edit still unsaved and no idea why. The
 * remedy is a person, not a credential, so this says so.
 *
 * IT DOES NOT SAY WHICH OF THE THREE. The server deliberately answers one fixed
 * sentence for all of them (server/auth/auth0.ts's UNAUTHENTICATED_ERROR), and
 * this client has no more information than the status code -- guessing here
 * would be inventing a reason.
 *
 * IT STILL SAYS THE EDIT IS NOT LOST, which is the part that matters most: the
 * store keeps it, reloading discards it, and that is true whichever refusal
 * this was.
 */
export const NOT_PERMITTED_MESSAGE =
  'This account is not allowed to save changes, so this edit is not stored. It is still on ' +
  'screen — do not reload, that would discard it. Ask an administrator for edit access.';

/**
 * What the user is told when another window won the race AND this tab could not
 * then read what they wrote.
 *
 * THE ORDINARY 409 DOES NOT NEED THIS. It ends in `adopted-remote`, whose toast
 * can say "this view has been refreshed with the newer data" because it has
 * been. This branch cannot say that: `adoptServerState` returns false without
 * emitting anything when its refetch fails, so the view still shows THIS tab's
 * edit, the edit is not stored, and the next successful revalidation will
 * replace it with the other window's.
 *
 * It existed as a silent hole until Phase 5's review: <SaveStatus /> did show
 * "Edit lost", but that is deliberately ordinary text (see the note in
 * SaveStatus.tsx), so the only live region under the app shell said nothing at
 * all and a screen-reader user was told nothing whatsoever about work that was
 * gone.
 *
 * The copy therefore does the two things the ordinary conflict copy does not:
 * warn that what is on screen is NOT what is stored, and name the action that
 * keeps the work. NOT "retry" — every retry from here 409s again, because
 * `revision` is still the stale one this tab arrived with.
 */
/**
 * What the user is told when the server refused the snapshot itself (400).
 *
 * THE BODY WAS THROWN AWAY, and the banner read "server responded 400" with
 * nothing anyone could act on. db/api.ts answers a 400 one of two ways, and
 * both are the client's own payload described back to it: `{ error, details }`
 * from the wire gate, where `details` are paths, or `{ error }` naming the
 * database constraint the snapshot broke. Either is worth showing. Every save
 * after this one carries the same snapshot and fails the same way, so the reason
 * is the only route out.
 *
 * ONE CONSTRAINT IS TRANSLATED, because it is the one a person can cause from
 * the UI and fix from it: a project naming a Work Order the registry no longer
 * holds (src/derive/sowReferences.ts). Matched on the constraint name's
 * column, not the whole name, so a renamed constraint still matches.
 */
export const MISSING_WO_MESSAGE =
  'A project names a Work Order that is not in the registry. Add its code back under ' +
  'Data → Work Orders and the next save will go through';

/** The longest server reason the banner quotes. */
const REASON_MAX = 240;

async function refusedMessage(res: Response): Promise<string> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return 'server responded 400';
  }
  if (typeof body !== 'object' || body === null) return 'server responded 400';
  const { error, details } = body as { error?: unknown; details?: unknown };
  const reasons = Array.isArray(details)
    ? details.filter((d): d is string => typeof d === 'string')
    : [];
  const first = reasons[0] ?? (typeof error === 'string' ? error : undefined);
  if (first === undefined) return 'server responded 400';
  if (/foreign key constraint "[^"]*(sow_code|credit_wo)[^"]*"/.test(first)) {
    return MISSING_WO_MESSAGE;
  }
  const clipped = first.length > REASON_MAX ? `${first.slice(0, REASON_MAX - 1)}…` : first;
  const more = reasons.length > 1 ? ` (and ${reasons.length - 1} more)` : '';
  return `server refused the save: ${clipped}${more}`;
}

export const STALE_CONFLICT_MESSAGE =
  'Another window saved first, and this view could not load their version. What you see here ' +
  'is not saved — copy this change down before the view catches up.';

// THERE IS NO `serverBacked` FLAG ANY MORE, and its absence is the point.
//
// It existed to answer "is the API live, or are we on localStorage?" — a
// question with two answers, which is what let a tab fork silently. It has one
// answer now: the store is reachable or there is no app (app/boot-gate.tsx). A
// flag that is constant-true is not a flag, it is a claim that the other branch
// still exists, and the header above says it does not.

/** The store revision this tab's snapshot is built on. Sent as `If-Match`. */
let revision = 0;

/** The live store revision this tab last saw or produced. The scenario apply records it. */
export function storeRevision(): number {
  return revision;
}

// --- Status events -----------------------------------------------------------
//
// persistence.ts is not a React component, so it cannot raise a toast itself.
// It emits instead, and <PersistenceStatus /> (mounted inside ToastProvider)
// turns the events into toasts. Writes used to fail in complete silence while
// the UI kept claiming the data was saved.

// The three original members are EDGES WITH PROSE: each one exists because the
// user has to be told something in words, and each carries the words. They were
// enough for a toast and they are not enough for an indicator, which has to be
// able to say "nothing is wrong AND nothing is pending" — a claim no failure
// event can make.
//
// So Phase 5 adds the two edges of the round trip itself. They are a PAIR on
// purpose, and the pairing is the whole design:
//
//   * `save-started` alone would be a spinner with no off switch.
//   * `save-settled` is emitted UNCONDITIONALLY for every outcome, including the
//     two that already have prose events. That looks like redundancy and is not,
//     because a prose event does not determine a STATE. The clearest case is the
//     409 whose refetch also fails: its prose is a `save-failed`, which reads as
//     "Not saved", while the outcome is `conflict`, which reads as "Edit lost" —
//     and the second is the true one, because the other window has already won.
//     Only the outcome knows that.
//
// The division of labour, then: prose events say what to TELL the user,
// `save-settled` says what STATE to be in. <PersistenceStatus /> reads the
// first, <SaveStatus /> reads both.
//
// EVERY `save-started` IS ANSWERED, and that invariant is the thing to preserve
// when touching this file. THREE things end a burst:
//
//   * `queueSave`, holding an outcome from `saveToServer`;
//   * `failWithoutSending`, for the one path that fails before there is
//     anything to send;
//   * `adopted-remote`, for a burst that a remote adoption cancelled — the edit
//     is gone rather than saved, and `discarded` is how that is said.
//
// A fourth early return added between the start edge and one of those would
// strand the indicator on "Saving…", which is worse than the silence this
// replaced: silence at least did not make a claim. And a `save-started` that is
// SUPPRESSED is the same bug wearing the other face — "Saved" over an edit that
// is nowhere. autosave.test.tsx counts the pairs in both directions.
export type PersistenceEvent =
  | { kind: 'save-started' }
  | { kind: 'save-settled'; outcome: SaveOutcome }
  | { kind: 'save-failed'; message: string }
  | { kind: 'save-recovered' }
  /**
   * An edit outside this person's pages: refused by the store before it was
   * made, or by the server (and then thrown away). Not a save failure -- the
   * store holds nothing unsaved afterwards -- so it has its own kind and its own
   * banner (app/save-refusal.tsx).
   */
  | { kind: 'write-refused'; message: string }
  | {
      kind: 'adopted-remote';
      reason: 'conflict' | 'remote-change';
      /**
       * An unsaved local edit was overwritten by the adoption.
       *
       * `reason` says why this tab pulled; this says what it cost. A
       * `remote-change` that lands on an idle tab is housekeeping and gets a
       * mild "Refreshed"; one that lands on a pending burst destroyed work the
       * user can see on screen and has to re-enter, which is the same loss a 409
       * is and needs the same words. Reporting both the mild way is how a lost
       * edit came to be announced as "Refreshed — another window changed the
       * data."
       */
      discarded: boolean;
      /**
       * How many undo steps the adoption dropped (src/state/history.ts), when
       * there were any. Absent when the history was already empty.
       */
      historyCleared?: number;
    };

type Listener = (event: PersistenceEvent) => void;
const listeners = new Set<Listener>();

export function onPersistenceEvent(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit(event: PersistenceEvent): void {
  for (const listener of listeners) listener(event);
}

export interface ParseResult {
  ok: boolean;
  data?: AppState;
  errors?: string[];
}

/**
 * JSON.parse (guarded) -> migrate. Never throws.
 *
 * `migrate` runs validateAppState on its result, so this does not validate a
 * second time — it used to, on every load.
 */
export function parseAndMigrate(text: string): ParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { ok: false, errors: [`invalid JSON: ${e instanceof Error ? e.message : String(e)}`] };
  }

  const migrated = migrate(parsed);
  if (!migrated.ok || !migrated.data) {
    return { ok: false, errors: migrated.errors ?? ['migration failed'] };
  }
  return { ok: true, data: migrated.data };
}

// --- Database-backed server API ----------------------------------------------

type ServerFetch =
  | { status: 'data'; data: AppState; revision: number }
  | { status: 'empty'; revision: number }
  | { status: 'unavailable' };

function headerRevision(res: Response): number {
  const raw = res.headers.get(REVISION_HEADER);
  const n = raw === null ? Number.NaN : Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : 0;
}

/** GET /api/state. Distinguishes: has data, reachable-but-empty, or no API
 * (static build / server down / non-JSON response). Times out defensively. */
async function fetchServerState(): Promise<ServerFetch> {
  try {
    const res = await fetch(STATE_URL, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (res.status === 204) return { status: 'empty', revision: headerRevision(res) };
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) purgeDatasetMirror();
      return { status: 'unavailable' };
    }
    if (!(res.headers.get('content-type') ?? '').includes('application/json')) {
      return { status: 'unavailable' }; // static host served index.html, not our API
    }
    const parsed = parseAndMigrate(await res.text());
    return parsed.ok && parsed.data
      ? { status: 'data', data: parsed.data, revision: headerRevision(res) }
      : { status: 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  }
}

/** The store's current revision, without transferring the snapshot. -1 if unknown. */
async function fetchServerRevision(): Promise<number> {
  try {
    const res = await fetch(STATE_URL, { method: 'HEAD' });
    if (res.status === 401 || res.status === 403) purgeDatasetMirror();
    return res.ok || res.status === 204 ? headerRevision(res) : -1;
  } catch {
    return -1;
  }
}

/** True while a remote snapshot is being applied, so autosave does not echo it back. */
let applyingRemote = false;

/**
 * Pull the server's snapshot into the store without triggering a write back.
 *
 * `announce: false` is for a write-scope refusal: the save line already says
 * what happened, and "another window changed the data" would be untrue.
 */
async function adoptServerState(
  reason: 'conflict' | 'remote-change',
  { announce = true }: { announce?: boolean } = {},
): Promise<boolean> {
  // A scenario document holds a scenario in the store: the live snapshot must
  // never be adopted over it (src/state/scenarioMode.ts).
  if (inScenarioDocument()) return false;
  const result = await fetchServerState();
  if (result.status !== 'data') return false;
  // CAPTURED BEFORE `replaceAll`, because this is the last moment the answer
  // exists: the autosave subscriber cancels the pending burst as the adoption
  // lands. A debounce in flight means an edit the user made and nobody stored,
  // and `replaceAll` is about to overwrite it — which is the difference between
  // "another window changed the data" and "your last edit is gone". Both used to
  // be reported with the same reassuring toast.
  const discarded = debounceTimer !== null;
  revision = result.revision;
  applyingRemote = true;
  try {
    // The server's own snapshot: not an edit, so not measured against the scope.
    withoutHistory(() => withoutScope(() => useStore.getState().replaceAll(result.data)));
  } finally {
    applyingRemote = false;
  }
  // EVERY UNDO STEP IS NOW A STATE THE SERVER DOES NOT HOLD. Undoing to one
  // would write this tab's old snapshot over the change just adopted, which is
  // someone else's work (src/state/history.ts).
  const historyCleared = clearHistory('remote');
  if (announce) {
    emit({
      kind: 'adopted-remote',
      reason,
      discarded,
      ...(historyCleared > 0 ? { historyCleared } : {}),
    });
  }
  return true;
}

/**
 * A 403 from the write scope (db/api.ts): `{ error, scope: true }`, or null for
 * any other 403. Read from a clone so the caller can still read the body.
 */
async function scopeRefusal(res: Response): Promise<string | null> {
  try {
    const body = (await res.clone().json()) as { error?: unknown; scope?: unknown };
    return body.scope === true && typeof body.error === 'string' ? body.error : null;
  } catch {
    return null;
  }
}

// The store refuses an out-of-scope edit before it is committed
// (src/state/writeScope.ts); this is where the person hears about it.
onWriteRefused((message) => emit({ kind: 'write-refused', message }));

export type SaveOutcome = 'saved' | 'conflict' | 'failed';

/**
 * PUT the AppState to the database-backed API.
 *
 * Pass `serialized` when the caller has already stringified the same snapshot
 * (the autosave writes localStorage first) — the state is ~124 KB and
 * serializing it twice per save is pure waste.
 */
export async function saveToServer(data: AppState, serialized?: string): Promise<SaveOutcome> {
  // THE LIVE SAVE PATH IS UNREACHABLE FROM A SCENARIO DOCUMENT. Whatever called
  // this, the store holds a scenario's plan, and sending it here would write
  // the scenario over the live plan. Nothing is sent (src/state/scenarioMode.ts,
  // docs/design/2026-12-scenarios.md).
  if (inScenarioDocument()) {
    emit({ kind: 'save-failed', message: SCENARIO_DOCUMENT_REFUSAL });
    return 'failed';
  }
  // AbortSignal.timeout rejects the fetch with a "TimeoutError" DOMException and
  // needs no timer to clear; `deadline.aborted` is what the catch reads.
  const deadline = AbortSignal.timeout(SAVE_TIMEOUT_MS);
  try {
    const res = await fetch(STATE_URL, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'If-Match': String(revision) },
      body: serialized ?? JSON.stringify(data),
      // The deadline that keeps a hung write from stranding the indicator and
      // the save queue behind it — see SAVE_TIMEOUT_MS. The abort lands in the
      // catch below, so it reports as any other network failure does.
      signal: deadline,
    });

    if (res.status === 409) {
      // Someone else committed first. Take their snapshot rather than
      // overwriting it; this tab's pending edit is reported, not swallowed.
      //
      // "REPORTED" HAD A HOLE IN IT, and the return value is what closes it.
      // `adoptServerState` emits `adopted-remote` only when it succeeds, so a
      // 409 whose refetch then fails used to produce a lost edit and no prose
      // event of any kind — see STALE_CONFLICT_MESSAGE. The outcome is still
      // `conflict` either way: the caller's job is the indicator's state, and
      // this tab has lost the race regardless of whether it could read the
      // winner.
      if (!(await adoptServerState('conflict'))) {
        emit({ kind: 'save-failed', message: STALE_CONFLICT_MESSAGE });
      }
      return 'conflict';
    }
    if (res.status === 403) {
      // THE WRITE SCOPE: signed in, allowed to save SOMETHING, but this
      // snapshot changes a page they may only view. Resending it would be
      // refused forever and would carry every later edit down with it, so the
      // refused change is thrown away: the store takes the server's copy back.
      // The store's own check (src/state/writeScope.ts) makes this rare -- it
      // is for a grant narrowed while the tab was open.
      const refused = await scopeRefusal(res);
      if (refused !== null) {
        await adoptServerState('conflict', { announce: false });
        emit({
          kind: 'write-refused',
          message: `${refused} The page now shows the saved version.`,
        });
        // `conflict`, not `failed` or `saved`: the local change lost to the
        // stored snapshot, which is what a 409 means too, and the banner must
        // not be cleared by a "saved" it did not earn.
        return 'conflict';
      }
    }
    if (res.status === 401 || res.status === 403) purgeDatasetMirror();
    if (!res.ok) {
      // 401 is the one non-2xx with an action behind it, and it is separated out
      // rather than folded into the status line for the reason SIGNED_OUT_MESSAGE
      // gives: "server responded 401" is a fact, and "reload to sign in, your
      // edit is safe" is what the user needs.
      //
      // 403 IS NO LONGER THE SAME THING, and this comment has now been wrong
      // twice, in opposite directions, which is why the history is kept.
      //
      // First it said 403 was "the login endpoint's cross-origin refusal",
      // which this function cannot see -- it only ever fetches STATE_URL.
      // Then it was corrected to "Vercel Authentication answers 403 when the
      // platform session lapses, and the remedy is the same one: sign in
      // again", which was true while the app itself never answered 403.
      //
      // PHASE 6 MADE IT FALSE. `/api/state` answers 403 for a viewer's write,
      // a pending account and a revoked one -- three refusals that signing in
      // again cannot fix, because the server already knows exactly who the
      // caller is and has said no. So the two split: 401 means "authenticate
      // and try again", 403 means "ask a person". Neither needs a reload and
      // both lose the work if one happens, which is the half that did not
      // change.
      emit({
        kind: 'save-failed',
        message:
          res.status === 401
            ? SIGNED_OUT_MESSAGE
            : res.status === 403
              ? NOT_PERMITTED_MESSAGE
              : res.status === 400
                ? await refusedMessage(res)
                : `server responded ${res.status}`,
      });
      return 'failed';
    }

    const body = (await res.json()) as { revision?: number };
    if (typeof body.revision === 'number') revision = body.revision;
    channel?.postMessage({ revision });
    return 'saved';
  } catch (e) {
    // The abort is separated out because the browser's own wording for it
    // ("signal is aborted without reason", and it differs per engine) reads as a
    // bug in the app rather than as a slow network. Everything else keeps the
    // real message: `TypeError: Failed to fetch` is unhelpful too, but
    // <SaveStatus /> maps a genuine offline to "Offline" before it is ever shown.
    const message = deadline.aborted
      ? `the project store did not answer within ${Math.round(SAVE_TIMEOUT_MS / 1000)} seconds`
      : e instanceof Error
        ? e.message
        : String(e);
    emit({ kind: 'save-failed', message });
    return 'failed';
  }
}

/**
 * Adopt the snapshot the server read for this request, synchronously.
 *
 * Called from StateProvider's render, before any child has subscribed, so the
 * first thing the views ever see is the store's data — there is no seed frame,
 * no fetch, and no await between the document arriving and the app being right.
 * The `unavailable` case that used to live here does not exist any more: without
 * a readable store there is no app to align (app/boot-gate.tsx).
 */
export function adoptBootSnapshot(boot: LoadedSnapshot): void {
  // StateProvider reloads a scenario document instead of booting the live plan
  // into it; this refusal is the second line, not the first.
  if (inScenarioDocument()) return;
  markLiveArmed();
  revision = boot.revision;
  if (boot.status === 'data') {
    withoutHistory(() => withoutScope(() => useStore.getState().replaceAll(boot.data)));
    clearHistory('boot');
  } else {
    // Reachable and empty — db/seed.sql was missing when the store bootstrapped.
    // The browser's own seed becomes the first snapshot, as it always has; the
    // PUT is deferred to createInitialSnapshot so nothing fetches during render.
    needsInitialSnapshot = true;
  }
}

/**
 * What the server found. `server/state.ts` declares the same two shapes plus an
 * `error` one, rather than importing this: that module is checked with no DOM
 * lib (tsconfig.node.json), and pulling this file into its program would put
 * `localStorage` and `BroadcastChannel` in front of a compiler that has never
 * heard of them.
 */
export type LoadedSnapshot =
  { status: 'data'; data: AppState; revision: number } | { status: 'empty'; revision: number };

let needsInitialSnapshot = false;

/** Create the store's first snapshot from the client's seed. No-op otherwise. */
export async function createInitialSnapshot(): Promise<void> {
  if (!needsInitialSnapshot) return;
  needsInitialSnapshot = false;
  await saveToServer(useStore.getState().data);
}

// --- Cross-tab / cross-browser sync ------------------------------------------

let channel: BroadcastChannel | null = null;
let teardownSync: (() => void) | null = null;

/**
 * Keep this tab current with writes made elsewhere:
 *   * same-origin tabs announce each committed revision on a BroadcastChannel,
 *     so the other tab adopts it within milliseconds and its NEXT edit is built
 *     on top rather than on a stale base;
 *   * a separate browser has no channel, so every tab also revalidates when it
 *     regains focus.
 * The 409 in saveToServer is the backstop for a genuine simultaneous write.
 */
function startSync(): void {
  if (teardownSync) return;

  const pullIfBehind = () => {
    void (async () => {
      const remote = await fetchServerRevision();
      if (remote > revision) await adoptServerState('remote-change');
    })();
  };

  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (event: MessageEvent<{ revision?: number }>) => {
      if (typeof event.data?.revision === 'number' && event.data.revision > revision) {
        void adoptServerState('remote-change');
      }
    };
  }

  const onFocus = () => pullIfBehind();
  const onVisibility = () => {
    if (document.visibilityState === 'visible') pullIfBehind();
  };
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onVisibility);

  teardownSync = () => {
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('visibilitychange', onVisibility);
    channel?.close();
    channel = null;
    teardownSync = null;
  };
}

// --- Autosave ----------------------------------------------------------------

/**
 * How long a burst of edits collects before it is written. 500ms until Phase 5.
 *
 * WHY THE OLD NUMBER STOPPED BEING RIGHT. 500ms was chosen when a save was
 * `fs.writeFileSync` to a file on the same machine: the debounce existed to
 * avoid thrashing a disk, the write itself cost microseconds, and being wrong
 * about the number cost nothing. A save is now a PUT of the ~124 KB snapshot to
 * a Vercel function, which takes a write lock in Neon and commits. The floor is
 * a round trip; the ceiling includes a scale-to-zero wake. Every extra PUT is a
 * real, serialized, contended piece of work, and `queueSave` runs them one at a
 * time — so at 500ms a user tabbing across a row of a DataGrid could queue
 * writes faster than they drain, and each one is a fresh 124 KB on the wire.
 *
 * WHY 1500 AND NOT MORE. The debounce is not free time: it is the window in
 * which an edit exists in this tab's memory and NOWHERE else. The localStorage
 * mirror is written on the same timer, so nothing at all is durable until it
 * fires. Raising the debounce raises, one-for-one, how much work a crashed or
 * closed tab loses. That is the term that caps this number — 5000ms would be
 * kinder to Neon and would put five seconds of a user's work in a single point
 * of failure. Tripling the exposure is a considered trade; multiplying it by ten
 * is not.
 *
 * WHY 1500 AND NOT LESS, and the argument is the QUEUE rather than anything
 * about how fast anyone types. `queueSave` runs writes one at a time, so the
 * debounce is the inter-arrival time of a queue whose service time is a Neon
 * round trip. Set it under that and the queue grows without bound: PUTs pile up
 * behind each other, each carrying a snapshot older than the store, and
 * "Saving…" stops meaning "this edit" and starts meaning "an edit from a while
 * ago". 500ms sat under a WARM round trip, which is how the old number became
 * wrong rather than merely generous; 1500ms sits above it with room for a cold
 * one.
 *
 * An earlier draft argued this paragraph from how quickly a user tabs across a
 * DataGrid row — "comfortably under a second for anyone who knows the grid".
 * Nothing here measured that, and nothing can: autosave.test.tsx pins 500 and
 * 1500 and a 600ms burst, none of which tells 1000 from 1500 apart. The queue
 * is the part the code can be held to, so it is the part that is written down.
 *
 * AND THE INDICATOR IS WHAT MAKES THE NUMBER SAFE TO RAISE AT ALL. Three times
 * the silence would have been strictly worse on its own; <SaveStatus /> shows
 * "Saving…" from the first keystroke of the burst, so the window is visible
 * rather than merely longer. The one case the indicator cannot cover is the tab
 * closing mid-window, because the indicator goes with it; that window is the
 * price of the debounce, and no browser-side copy is kept to soften it.
 */
const AUTOSAVE_DEBOUNCE_MS = 1500;

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let unsubscribe: (() => void) | null = null;
let saveInFlight: Promise<void> | null = null;
let saveFailing = false;

/**
 * Run server saves one at a time. Without this, debounced PUTs could overlap and
 * land out of order — and each one carries a revision, so a late arrival would
 * now 409 rather than quietly winning.
 *
 * The terminal `save-settled` is emitted here rather than inside `saveToServer`
 * because this is where an outcome is in hand for every path THROUGH the wire —
 * `saveToServer` has three exits and two of them are mid-function. The one
 * failure that never gets that far has its own emitter (`failWithoutSending`).
 */
function queueSave(data: AppState, serialized?: string): void {
  const run = async () => {
    const outcome = await saveToServer(data, serialized);
    if (outcome === 'failed') {
      saveFailing = true;
    } else if (saveFailing) {
      saveFailing = false;
      emit({ kind: 'save-recovered' });
    }
    // Last, so a listener that collapses everything to "the newest event wins"
    // still ends on the outcome rather than on the recovery notice.
    emit({ kind: 'save-settled', outcome });
  };
  // ONLY THE TAIL CLEARS THE LATCH, and getting this wrong made the function a
  // no-op for the case it exists for. It used to be
  //
  //   saveInFlight = (saveInFlight ?? …).then(run, run).finally(() => {
  //     saveInFlight = null;
  //   });
  //
  // which puts a `.finally` on EVERY link of the chain, each nulling the one
  // shared variable. The links settle in order, so the moment the FIRST save
  // finished the latch went null while later links were still queued — and the
  // next caller, seeing null, started a second chain in parallel. Two PUTs then
  // went out carrying the same `If-Match`, the loser 409'd, and `adoptServerState`
  // replaced the store with the winner: the tab destroyed its own newest edit
  // and reported it as another window's conflict. Needs three overlapping saves
  // to show up, which is why it survived.
  const chain = (saveInFlight ?? Promise.resolve()).then(run, run);
  saveInFlight = chain;
  const clearIfTail = () => {
    if (saveInFlight === chain) saveInFlight = null;
  };
  // `.then(f, f)` rather than `.finally(f)`: a listener that throws inside
  // `emit` would reject this chain, and `.finally` re-raises what it is given.
  void chain.then(clearIfTail, clearIfTail);
}

/**
 * Report a save that never reached `saveToServer`, with the same two events
 * every other failure produces.
 *
 * There is exactly one such path — a snapshot `JSON.stringify` refuses — and it
 * used to `return` in silence. That was survivable while nothing was watching.
 * It is not now: `save-started` has already been emitted by the time the timer
 * body runs, so a bare `return` left <SaveStatus /> on "Saving…" for the rest of
 * the session while neither the store of record nor the mirror held the edit.
 * The exact failure the `save-started`/`save-settled` pair exists to delete,
 * reached through the one door the pair did not cover.
 */
function failWithoutSending(message: string): void {
  saveFailing = true;
  emit({ kind: 'save-failed', message });
  emit({ kind: 'save-settled', outcome: 'failed' });
}

/**
 * Put the store's current snapshot on the wire now, skipping the debounce.
 *
 * The retry behind <SaveStatus />'s "Retry" and "Sign in" affordances. Autosave
 * only ever fires on a store CHANGE, so after a failure the snapshot sits there
 * until the user happens to edit something else — which meant the recovery for
 * "your session expired" was "go and type something". This is the missing verb.
 *
 * Goes through `queueSave` rather than calling `saveToServer` directly so a
 * retry cannot overtake a debounced write that is already in flight, and so it
 * produces the same event pair as any other save.
 *
 * A QUEUED AUTOSAVE IS CANCELLED, not left to fire behind this write. The
 * debounce timer's snapshot is the store's current one, the very data written
 * here, so letting it run sent the same plan twice under two revisions. The
 * burst already emitted `save-started`, so it is not emitted again: this save
 * carries the burst's one terminal `save-settled`. An edit made after this
 * point notifies the subscriber, which arms a fresh debounce, so nothing newer
 * than the snapshot taken here is dropped.
 */
export function saveNow(): void {
  if (inScenarioDocument()) return;
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  } else {
    emit({ kind: 'save-started' });
  }
  queueSave(useStore.getState().data);
}

/**
 * Subscribe to the store and persist `data`, debounced: the localStorage cache
 * every time, and a PUT to /api/state unless the snapshot came FROM the server.
 * Idempotent: repeated calls return the existing teardown fn.
 *
 * Neither write is conditional any more. Both used to be gated on the
 * `serverBacked` flag, which by the time anything read it was always true —
 * StateProvider adopts the boot snapshot during render and calls this from an
 * effect, and a store that cannot be read never reaches this code.
 */
export function initAutosave(delayMs = AUTOSAVE_DEBOUNCE_MS): () => void {
  // A scenario document never subscribes the live autosave to its store.
  if (inScenarioDocument()) return () => {};
  if (unsubscribe) return unsubscribe;
  markLiveArmed();
  purgeDatasetMirror(); // purge a dataset copy written by an earlier version
  startSync();

  const stop = useStore.subscribe((state) => {
    // A REMOTE ADOPTION LEAVES BEFORE IT ARMS ANYTHING, and the early return is
    // the whole of it. The first version of this let the notification fall
    // through and arm the debounce with a `fromRemote` flag that the timer body
    // then checked, which conflated two different questions in one variable and
    // got both wrong:
    //
    //   * an adoption armed the timer, so the NEXT real edit found
    //     `debounceTimer` already set and emitted no `save-started` — the
    //     indicator read "Saved" for the whole 1500ms in which that edit existed
    //     nowhere but memory. The one false claim this feature exists to delete,
    //     reachable in any two-tab session, which is the documented case;
    //   * an adoption landing ON a pending local burst re-armed with
    //     `fromRemote` true, so the timer dropped the PUT and emitted nothing —
    //     a `save-started` with no terminal event, papered over only because
    //     `adopted-remote` happens to move the indicator too.
    //
    // Cancelling is right rather than merely convenient: `replaceAll` has
    // already overwritten the pending edit, so there is no local work left to
    // debounce, and mirroring the server's own snapshot buys nothing.
    // `adopted-remote` is the terminal event for this notification, and it
    // carries `discarded` so the report can tell the two cases apart.
    if (applyingRemote) {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      return;
    }
    // ONCE PER BURST, on the idle -> pending edge, and the "once" is the point.
    // The indicator needs to know that unsaved work exists from the first
    // keystroke, not from the PUT a second and a half later — the debounce
    // window is precisely the window in which the app looks saved and is not.
    // Emitting on every notification instead would re-render the indicator once
    // per character typed in a grid cell, which is the cost this codebase's 157
    // memos exist to avoid.
    if (!debounceTimer) emit({ kind: 'save-started' });
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      // Serialize ONCE for the wire.
      let text: string;
      try {
        text = JSON.stringify(state.data);
      } catch {
        // Unserializable snapshot — neither the store of record nor the mirror
        // can take it, and the indicator must not be left mid-flight over it.
        failWithoutSending('this change could not be prepared for sending');
        return;
      }
      // Unconditional now. The `!fromRemote` guard that used to be here is the
      // early return at the top of this subscriber: a remote notification never
      // reaches the timer at all, so every burst that does get here is local
      // work that belongs on the wire.
      queueSave(state.data, text);
    }, delayMs);
  });

  // Full teardown: drop the pending write, the store subscription, the unload
  // flush and the cross-tab listeners, then clear the latch so autosave can be
  // re-armed. The flush runs one last time FIRST — the pending burst is about to
  // have its timer cleared, and this is the same loss `pagehide` covers.
  unsubscribe = () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    stop();
    teardownSync?.();
    unsubscribe = null;
  };
  return unsubscribe;
}

/**
 * Remove the legacy dataset mirror and the theme preference. Called on sign-out,
 * on any 401/403 from the store, and when autosave starts, so no copy of client
 * data outlives a session. Storage may be unavailable (privacy mode, SSR).
 */
export function clearLocalMirror(): void {
  removeKeys([LS_KEY, 'ufrm:theme']);
}

/** Only the legacy dataset copy: automatic paths must not reset the theme. */
export function purgeDatasetMirror(): void {
  removeKeys([LS_KEY]);
}

function removeKeys(keys: readonly string[]): void {
  for (const key of keys) {
    try {
      localStorage.removeItem(key);
    } catch {
      // unavailable or blocked: nothing was written, nothing to clear
    }
  }
}

/** Trigger a browser download of `data` as `ufrm-YYYY-MM-DD.json`. */
export function exportJson(data: AppState): void {
  const text = JSON.stringify(data, null, 2);
  // LOCAL date parts: toISOString is UTC and names the file for tomorrow in the
  // Americas' evening, or yesterday just after midnight in Europe.
  const now = new Date();
  const date = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `ufrm-${date}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** Read a user-picked file and parse/migrate/validate its contents. */
export async function importJsonFile(file: File): Promise<ParseResult> {
  try {
    const text = await file.text();
    return parseAndMigrate(text);
  } catch (e) {
    return {
      ok: false,
      errors: [`could not read file: ${e instanceof Error ? e.message : String(e)}`],
    };
  }
}
