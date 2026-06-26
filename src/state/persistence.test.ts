import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedState } from '../domain/defaults';
import { useStore } from './store';
import {
  LS_KEY,
  importJsonFile,
  initAutosave,
  isFileSystemAccessSupported,
  loadFromLocalStorage,
  saveToLocalStorage,
} from './persistence';

/** A minimal, fully in-memory localStorage stand-in. */
function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => map.delete(k),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
  } as Storage;
}

/** A File polyfill backed by a string (jsdom File.text can be flaky). */
function fileFromString(content: string): File {
  return { text: () => Promise.resolve(content) } as unknown as File;
}

describe('persistence', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('save -> load round-trips through localStorage', () => {
    const state = seedState();
    state.sows.push({ id: 's1', name: 'SOW1' });
    saveToLocalStorage(state);
    const loaded = loadFromLocalStorage();
    expect(loaded).toEqual(state);
  });

  it('loadFromLocalStorage returns null when absent', () => {
    expect(loadFromLocalStorage()).toBeNull();
  });

  it('loadFromLocalStorage returns null on invalid stored JSON', () => {
    localStorage.setItem(LS_KEY, '{ not json');
    expect(loadFromLocalStorage()).toBeNull();
  });

  it('importJsonFile rejects invalid JSON', async () => {
    const res = await importJsonFile(fileFromString('{ broken'));
    expect(res.ok).toBe(false);
    expect(res.errors?.length).toBeGreaterThanOrEqual(1);
  });

  it('importJsonFile rejects an invalid shape', async () => {
    const res = await importJsonFile(fileFromString(JSON.stringify({ schemaVersion: 1 })));
    expect(res.ok).toBe(false);
    expect(res.errors?.length).toBeGreaterThanOrEqual(1);
  });

  it('importJsonFile accepts a valid exported state', async () => {
    const state = seedState();
    const res = await importJsonFile(fileFromString(JSON.stringify(state)));
    expect(res.ok).toBe(true);
    expect(res.data).toEqual(state);
  });

  it('isFileSystemAccessSupported reflects window.showSaveFilePicker', () => {
    const original = (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
    expect(isFileSystemAccessSupported()).toBe(false);
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = () => undefined;
    expect(isFileSystemAccessSupported()).toBe(true);
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = original;
  });

  it('initAutosave writes to localStorage after the debounce', () => {
    vi.useFakeTimers();
    useStore.setState({ data: seedState() });
    const stop = initAutosave();

    // mutate the store -> schedules a debounced write
    useStore.getState().addSow({ name: 'SOW-AUTOSAVE' });

    // not written yet (before debounce elapses)
    expect(localStorage.getItem(LS_KEY)).toBeNull();

    vi.advanceTimersByTime(500);

    const raw = localStorage.getItem(LS_KEY);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!) as { sows: { name: string }[] };
    expect(parsed.sows.some((s) => s.name === 'SOW-AUTOSAVE')).toBe(true);

    stop();
  });

  it('initAutosave debounces rapid changes into one write', () => {
    vi.useFakeTimers();
    useStore.setState({ data: seedState() });
    const stop = initAutosave();
    const spy = vi.spyOn(globalThis.localStorage, 'setItem');

    useStore.getState().addSow({ name: 'A' });
    vi.advanceTimersByTime(200);
    useStore.getState().addSow({ name: 'B' });
    vi.advanceTimersByTime(200);
    expect(spy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(500);
    expect(spy).toHaveBeenCalledTimes(1);

    stop();
  });

  it('initAutosave unsubscribe cancels a pending write', () => {
    vi.useFakeTimers();
    useStore.setState({ data: seedState() });
    const stop = initAutosave();
    const spy = vi.spyOn(globalThis.localStorage, 'setItem');

    useStore.getState().addSow({ name: 'X' });
    stop(); // cancel before debounce fires
    vi.advanceTimersByTime(1000);

    expect(spy).not.toHaveBeenCalled();
  });
});
