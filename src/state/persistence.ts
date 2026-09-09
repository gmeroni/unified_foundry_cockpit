// Persistence + import/export.
//
// ONE backend: the database behind /api/state (app/api/state/route.ts over
// db/api.ts). It is the shared source of truth — every browser reads and writes
// the same store, and it survives clearing browser storage. See data/README.md.
//
// localStorage is a MIRROR, not a backend. Every autosave writes it so a failed
// server write leaves the work somewhere retrievable; nothing reads it back.
// It used to be read at boot, as the fallback when /api/state did not answer,
// and that was the worst bug in this file: a tab that failed to reach the store
// carried on against a per-browser copy, looked saved, and was invisible to
// everyone else. On a deployment holding real client data, an editor that
// silently forks is more dangerous than one that refuses to open. So the boot
// snapshot now arrives from the server as props (app/boot-gate.tsx), and a store
// that cannot be read renders an error INSTEAD of the app.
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

export const LS_KEY = 'ufrm:autosave';
const STATE_URL = '/api/state';
const REVISION_HEADER = 'X-State-Revision';
const CHANNEL_NAME = 'ufrm:state';
const FETCH_TIMEOUT_MS = 4000;

/**
 * What the user is told when the session has expired mid-session.
 *
 * THE CASE THIS EXISTS FOR. The session cookie lasts eight hours
 * (server/auth/session.ts). A tab left open past that keeps working perfectly --
 * every view is client-side, the store is in memory -- until the next autosave,
 * which gets a 401. Without this the `!res.ok` branch below reported
 * "server responded 401", and the user's next move is to wonder whether their
 * afternoon's work is gone.
 *
 * It is not: the edit is in the store and in the localStorage mirror, and
 * reloading re-authenticates and re-reads. So the message is an INSTRUCTION
 * rather than a status code. `saveToServer` still returns `failed`, so the
 * snapshot is kept and re-sent on the next change -- which is what makes
 * reloading after signing in the whole of the recovery.
 *
 * NOT AN AUTOMATIC REDIRECT TO /login, deliberately. A `location.assign` here
 * would discard the unsaved edit this branch was reached while trying to save.
 * Telling the user and keeping their data is the conservative order; Phase 5's
 * save-status indicator is where a "sign in again" affordance belongs.
 */
export const SIGNED_OUT_MESSAGE =
  'Your session has expired. This edit is still here — reload the page to sign in again, ' +
  'and it will be saved.';

// THERE IS NO `serverBacked` FLAG ANY MORE, and its absence is the point.
//
// It existed to answer "is the API live, or are we on localStorage?" — a
// question with two answers, which is what let a tab fork silently. It has one
// answer now: the store is reachable or there is no app (app/boot-gate.tsx). A
// flag that is constant-true is not a flag, it is a claim that the other branch
// still exists, and the header above says it does not.

/** The store revision this tab's snapshot is built on. Sent as `If-Match`. */
let revision = 0;
export function currentRevision(): number {
  return revision;
}

// --- Status events -----------------------------------------------------------
//
// persistence.ts is not a React component, so it cannot raise a toast itself.
// It emits instead, and <PersistenceStatus /> (mounted inside ToastProvider)
// turns the events into toasts. Writes used to fail in complete silence while
// the UI kept claiming the data was saved.

export type PersistenceEvent =
  | { kind: 'save-failed'; message: string }
  | { kind: 'save-recovered' }
  | { kind: 'adopted-remote'; reason: 'conflict' | 'remote-change' };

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
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(STATE_URL, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (res.status === 204) return { status: 'empty', revision: headerRevision(res) };
    if (!res.ok) return { status: 'unavailable' };
    if (!(res.headers.get('content-type') ?? '').includes('application/json')) {
      return { status: 'unavailable' }; // static host served index.html, not our API
    }
    const parsed = parseAndMigrate(await res.text());
    return parsed.ok && parsed.data
      ? { status: 'data', data: parsed.data, revision: headerRevision(res) }
      : { status: 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  } finally {
    clearTimeout(timer);
  }
}

/** The store's current revision, without transferring the snapshot. -1 if unknown. */
async function fetchServerRevision(): Promise<number> {
  try {
    const res = await fetch(STATE_URL, { method: 'HEAD' });
    return res.ok || res.status === 204 ? headerRevision(res) : -1;
  } catch {
    return -1;
  }
}

/** True while a remote snapshot is being applied, so autosave does not echo it back. */
let applyingRemote = false;

/** Pull the server's snapshot into the store without triggering a write back. */
async function adoptServerState(reason: 'conflict' | 'remote-change'): Promise<boolean> {
  const result = await fetchServerState();
  if (result.status !== 'data') return false;
  revision = result.revision;
  applyingRemote = true;
  try {
    useStore.getState().replaceAll(result.data);
  } finally {
    applyingRemote = false;
  }
  emit({ kind: 'adopted-remote', reason });
  return true;
}

export type SaveOutcome = 'saved' | 'conflict' | 'failed';

/**
 * PUT the AppState to the database-backed API.
 *
 * Pass `serialized` when the caller has already stringified the same snapshot
 * (the autosave writes localStorage first) — the state is ~124 KB and
 * serializing it twice per save is pure waste.
 */
export async function saveToServer(data: AppState, serialized?: string): Promise<SaveOutcome> {
  try {
    const res = await fetch(STATE_URL, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'If-Match': String(revision) },
      body: serialized ?? JSON.stringify(data),
    });

    if (res.status === 409) {
      // Someone else committed first. Take their snapshot rather than
      // overwriting it; this tab's pending edit is reported, not swallowed.
      await adoptServerState('conflict');
      return 'conflict';
    }
    if (!res.ok) {
      // 401 is the one non-2xx with an action behind it, and it is separated out
      // rather than folded into the status line for the reason SIGNED_OUT_MESSAGE
      // gives: "server responded 401" is a fact, and "reload to sign in, your
      // edit is safe" is what the user needs.
      //
      // 403 TOO, and the first version of this comment got the reason wrong: it
      // said "the login endpoint's cross-origin refusal", which this function
      // cannot see -- it only ever fetches STATE_URL, and nothing in db/api.ts
      // or the gate answers 403. The real source is the layer in FRONT of the
      // app: Vercel Authentication answers 403 to a request whose platform
      // session has lapsed, and the remedy is the same reload.
      emit({
        kind: 'save-failed',
        message:
          res.status === 401 || res.status === 403
            ? SIGNED_OUT_MESSAGE
            : `server responded ${res.status}`,
      });
      return 'failed';
    }

    const body = (await res.json()) as { revision?: number };
    if (typeof body.revision === 'number') revision = body.revision;
    channel?.postMessage({ revision });
    return 'saved';
  } catch (e) {
    emit({ kind: 'save-failed', message: e instanceof Error ? e.message : String(e) });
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
  revision = boot.revision;
  if (boot.status === 'data') {
    useStore.getState().replaceAll(boot.data);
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
  | { status: 'data'; data: AppState; revision: number }
  | { status: 'empty'; revision: number };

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

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let unsubscribe: (() => void) | null = null;
let saveInFlight: Promise<void> | null = null;
let saveFailing = false;

/**
 * Run server saves one at a time. Without this, debounced PUTs could overlap and
 * land out of order — and each one carries a revision, so a late arrival would
 * now 409 rather than quietly winning.
 */
function queueSave(data: AppState, serialized: string): void {
  const run = async () => {
    const outcome = await saveToServer(data, serialized);
    if (outcome === 'failed') {
      saveFailing = true;
    } else if (saveFailing) {
      saveFailing = false;
      emit({ kind: 'save-recovered' });
    }
  };
  saveInFlight = (saveInFlight ?? Promise.resolve()).then(run, run).finally(() => {
    saveInFlight = null;
  });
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
export function initAutosave(delayMs = 500): () => void {
  if (unsubscribe) return unsubscribe;
  startSync();

  const stop = useStore.subscribe((state) => {
    // Captured per notification: a snapshot we just pulled from the server must
    // not be echoed straight back to it.
    const fromRemote = applyingRemote;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      // Serialize ONCE and share the string with the store and the mirror.
      let text: string;
      try {
        text = JSON.stringify(state.data);
      } catch {
        return; // unserializable snapshot — neither the store nor the mirror can take it
      }
      try {
        localStorage.setItem(LS_KEY, text);
      } catch {
        // Ignore write failures (quota exceeded, storage unavailable).
      }
      if (!fromRemote) queueSave(state.data, text);
    }, delayMs);
  });

  // Full teardown: drop the pending write, the store subscription and the
  // cross-tab listeners, then clear the latch so autosave can be re-armed.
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

/** Trigger a browser download of `data` as `ufrm-YYYY-MM-DD.json`. */
export function exportJson(data: AppState): void {
  const text = JSON.stringify(data, null, 2);
  const date = new Date().toISOString().slice(0, 10);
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
