// Persistence + import/export.
//
// Two backends:
//   1. FILE-BACKED (preferred) — when the dev/preview server exposes /api/state
//      (see vite-plugin-state.ts), the AppState is stored as a JSON file in the
//      project folder (data/cockpit-state.json). This is the ROBUST, shared
//      source of truth: every browser on the dev server reads/writes the same
//      file, and it survives clearing browser storage.
//   2. localStorage — offline cache + the fallback for the production static
//      build (which has no server). Always written too, so a backup exists.
//
// bootstrapPersistence() decides at startup which backend is live; initAutosave
// then mirrors every change to localStorage and (when live) to the file.
//
// Everything entering the app funnels through parseAndMigrate (parse -> migrate
// -> validate) so it is never trusted blindly.

import type { AppState } from '../domain/types';
import { migrate } from './migrations';
import { validateAppState } from './validation';
import { useStore } from './store';

export const LS_KEY = 'ufrm:autosave';
const STATE_URL = '/api/state';
const FETCH_TIMEOUT_MS = 4000;

/** Whether the file-backed server API is live (decided by bootstrapPersistence). */
let serverBacked = false;
export function isServerBacked(): boolean {
  return serverBacked;
}

export interface ParseResult {
  ok: boolean;
  data?: AppState;
  errors?: string[];
}

/** JSON.parse (guarded) -> migrate -> validate. Never throws. */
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

  const { ok, errors } = validateAppState(migrated.data);
  if (!ok) {
    return { ok: false, errors };
  }
  return { ok: true, data: migrated.data };
}

/** Read + migrate the autosaved snapshot. Returns null on absence or any failure. */
export function loadFromLocalStorage(): AppState | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const text = localStorage.getItem(LS_KEY);
    if (!text) return null;
    const result = parseAndMigrate(text);
    return result.ok && result.data ? result.data : null;
  } catch {
    return null;
  }
}

// --- File-backed server API (dev/preview) ----------------------------------

type ServerFetch =
  | { status: 'data'; data: AppState }
  | { status: 'empty' }
  | { status: 'unavailable' };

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
    if (res.status === 204) return { status: 'empty' };
    if (!res.ok) return { status: 'unavailable' };
    if (!(res.headers.get('content-type') ?? '').includes('application/json')) {
      return { status: 'unavailable' }; // static host served index.html, not our API
    }
    const parsed = parseAndMigrate(await res.text());
    return parsed.ok && parsed.data ? { status: 'data', data: parsed.data } : { status: 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  } finally {
    clearTimeout(timer);
  }
}

/** PUT the AppState to the file-backed API. Returns true on success. */
export async function saveToServer(data: AppState): Promise<boolean> {
  try {
    const res = await fetch(STATE_URL, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Decide the live backend and align the store with it. Call once at startup,
 * BEFORE initAutosave:
 *   - file has data  -> load it into the store (the file wins over localStorage).
 *   - file is empty  -> seed it from the current store (localStorage or seed).
 *   - no API         -> stay in localStorage mode.
 */
export async function bootstrapPersistence(): Promise<void> {
  const result = await fetchServerState();
  if (result.status === 'data') {
    serverBacked = true;
    useStore.getState().replaceAll(result.data);
  } else if (result.status === 'empty') {
    serverBacked = true;
    await saveToServer(useStore.getState().data); // create the file from current data
  } else {
    serverBacked = false;
  }
}

// --- Autosave ----------------------------------------------------------------

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let unsubscribe: (() => void) | null = null;

/**
 * Subscribe to the store and persist `data`, debounced. Always writes the
 * localStorage cache; also PUTs to the file-backed API when it is live.
 * Idempotent: repeated calls return the existing unsubscribe fn.
 */
export function initAutosave(delayMs = 500): () => void {
  if (unsubscribe) return unsubscribe;

  unsubscribe = useStore.subscribe((state) => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(state.data));
      } catch {
        // Ignore write failures (quota exceeded, storage unavailable).
      }
      if (serverBacked) void saveToServer(state.data);
    }, delayMs);
  });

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
