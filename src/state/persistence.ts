// Local persistence + import/export. Autosave debounces store writes to
// localStorage; load/import both funnel through parseAndMigrate so anything
// entering the app is parsed, migrated and validated before it is trusted.
//
// NOTE: this module and store.ts are mutually dependent (store loads via
// loadFromLocalStorage; autosave subscribes to useStore). The cycle is safe:
// the functions store relies on are hoisted function declarations, and useStore
// is only touched at runtime inside initAutosave, never during module init.

import type { AppState } from '../domain/types';
import { migrate } from './migrations';
import { validateAppState } from './validation';
import { useStore } from './store';

export const LS_KEY = 'ufrm:autosave';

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

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let unsubscribe: (() => void) | null = null;

/**
 * Subscribe to the store and persist `data` to localStorage, debounced.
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
