import type { AppState } from '../domain/types';
import { migrate } from './migrations';
import { validateAppState } from './validation';
import { useStore } from './store';

export const LS_KEY = 'rbcockpit:autosave';

const AUTOSAVE_DEBOUNCE_MS = 500;

// ─── File System Access API (minimal ambient surface) ──────────────────────────
// The DOM lib does not ship FSA types in every TS target, so declare the slice
// we use. These are intentionally narrow; `any`-style casts are confined to this
// file (see `windowFsa`).

interface FsaWritable {
  write(data: string): Promise<void>;
  close(): Promise<void>;
}

export interface FileSystemFileHandle {
  getFile(): Promise<File>;
  createWritable(): Promise<FsaWritable>;
}

interface SaveFilePickerOptions {
  suggestedName?: string;
  types?: { description?: string; accept: Record<string, string[]> }[];
}

interface OpenFilePickerOptions {
  multiple?: boolean;
  types?: { description?: string; accept: Record<string, string[]> }[];
}

interface FsaWindow {
  showSaveFilePicker?: (opts?: SaveFilePickerOptions) => Promise<FileSystemFileHandle>;
  showOpenFilePicker?: (opts?: OpenFilePickerOptions) => Promise<FileSystemFileHandle[]>;
}

/** The only place FSA globals are read; keeps casts out of the public API. */
function fsaWindow(): FsaWindow {
  return window as unknown as FsaWindow;
}

const JSON_PICKER_TYPES = [
  { description: 'Cockpit JSON', accept: { 'application/json': ['.json'] } },
];

// ─── helpers ───────────────────────────────────────────────────────────────────

function todayStamp(): string {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD
}

function serialize(data: AppState): string {
  return JSON.stringify(data, null, 2);
}

/** Parse -> migrate -> validate. Shared by every load path. */
function parseAndMigrate(text: string): { ok: boolean; data?: AppState; errors?: string[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['File is not valid JSON.'] };
  }
  const migrated = migrate(raw);
  if (!migrated.ok || !migrated.data) {
    return { ok: false, errors: [migrated.error ?? 'Unknown migration error.'] };
  }
  const shape = validateAppState(migrated.data);
  if (!shape.ok) {
    return { ok: false, errors: shape.errors };
  }
  return { ok: true, data: migrated.data };
}

// ─── localStorage ────────────────────────────────────────────────────────────

/** Best-effort write of the full state to localStorage. Never throws. */
export function saveToLocalStorage(data: AppState): void {
  try {
    localStorage.setItem(LS_KEY, serialize(data));
  } catch {
    // Quota exceeded or unavailable — autosave is best-effort, swallow.
  }
}

/** Read + migrate + validate from localStorage. Returns null if absent/invalid. */
export function loadFromLocalStorage(): AppState | null {
  let text: string | null;
  try {
    text = localStorage.getItem(LS_KEY);
  } catch {
    return null;
  }
  if (text === null) return null;
  const result = parseAndMigrate(text);
  return result.ok && result.data ? result.data : null;
}

// ─── JSON export / import ──────────────────────────────────────────────────────

/** Trigger a browser download of the state as a dated JSON file. */
export function exportJson(data: AppState): void {
  const blob = new Blob([serialize(data)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cockpit-${todayStamp()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Read a user-picked File, then parse -> migrate -> validate. */
export async function importJsonFile(
  file: File,
): Promise<{ ok: boolean; data?: AppState; errors?: string[] }> {
  const text = await file.text();
  return parseAndMigrate(text);
}

// ─── File System Access API ────────────────────────────────────────────────────

/** True when the browser exposes the FSA save picker. */
export function isFileSystemAccessSupported(): boolean {
  return typeof fsaWindow().showSaveFilePicker === 'function';
}

/**
 * Save via FSA. Reuses `handle` when supplied (overwrite-in-place); otherwise
 * prompts for a location. Returns the handle for later reuse, or null when FSA
 * is unsupported or the user cancels.
 */
export async function saveToFile(
  data: AppState,
  handle?: FileSystemFileHandle,
): Promise<FileSystemFileHandle | null> {
  if (!isFileSystemAccessSupported()) return null;
  try {
    let target = handle;
    if (target === undefined) {
      const picker = fsaWindow().showSaveFilePicker;
      if (picker === undefined) return null;
      target = await picker({
        suggestedName: `cockpit-${todayStamp()}.json`,
        types: JSON_PICKER_TYPES,
      });
    }
    const writable = await target.createWritable();
    await writable.write(serialize(data));
    await writable.close();
    return target;
  } catch {
    // User cancelled the picker or write failed.
    return null;
  }
}

/**
 * Open via FSA, then parse -> migrate -> validate. Returns the handle and the
 * loaded state, or null when unsupported / cancelled / invalid.
 */
export async function openFromFile(): Promise<{
  handle: FileSystemFileHandle;
  data: AppState;
} | null> {
  const picker = fsaWindow().showOpenFilePicker;
  if (typeof picker !== 'function') return null;
  try {
    const [handle] = await picker({ multiple: false, types: JSON_PICKER_TYPES });
    if (handle === undefined) return null;
    const file = await handle.getFile();
    const result = await importJsonFile(file);
    if (!result.ok || !result.data) return null;
    return { handle, data: result.data };
  } catch {
    return null;
  }
}

// ─── autosave ──────────────────────────────────────────────────────────────────

/**
 * Subscribe to the store and debounce-persist `data` to localStorage 500ms after
 * the last change. Returns an unsubscribe function that also clears any pending
 * write.
 */
export function initAutosave(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const unsubscribe = useStore.subscribe((state) => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      saveToLocalStorage(state.data);
      timer = undefined;
    }, AUTOSAVE_DEBOUNCE_MS);
  });

  return () => {
    if (timer !== undefined) clearTimeout(timer);
    unsubscribe();
  };
}
