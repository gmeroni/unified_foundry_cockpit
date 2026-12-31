'use client';

// React bindings for the view preferences in viewPrefs.ts: the board's ViewPrefs
// under `tl:{sub}:{boardId}` and the person's UserPrefs under `tl:{sub}:prefs`.
//
// AN EXTERNAL-STORE CELL, NOT STATE-IN-AN-EFFECT. Next renders client components
// on the server too, where there is no localStorage. useSyncExternalStore takes a
// server snapshot (the defaults) for the render that hydrates and then switches to
// the stored values, which is exactly the contract needed and needs no setState in
// an effect. Each (storage, key) pair gets one cell so the snapshot is a stable
// object between calls.
//
// NOTHING IS WRITTEN UNTIL THE PERSON CHANGES SOMETHING. Persisting on every
// render would write the defaults over a stored value in the window before the
// load effect has run; `update` is the only writer.
//
// ONE USER-PREFS CELL PER (storage, sub), SHARED BY EVERY CALLER. The table, the
// drawer and the header each call useUserPrefs; a cell per hook would leave the
// table showing the old date format until a reload after the header changed it.
//
// A BOARD WITH NOTHING STORED STARTS FROM THE PERSON'S LAST COLUMN SET
// (`UserPrefs.lastColumns`, viewPrefs.ts), read once when the board's cell is made.

import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { TlFilter } from '@/features/timelines/engine';
import type { UserPrefs, ViewPrefs } from './types';
import {
  defaultUserPrefs,
  defaultViewPrefs,
  loadUserPrefs,
  loadViewPrefs,
  pruneFilter,
  resolveInitialFilter,
  sanitizeUserPrefs,
  sanitizeViewPrefs,
  saveUserPrefs,
  saveViewPrefs,
} from './viewPrefs';
import type { PrefsStorage } from './viewPrefs';

export * from './viewPrefs';

function browserStorage(): PrefsStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

interface Cell<T> {
  get(): T;
  set(next: T): void;
  subscribe(listener: () => void): () => void;
}

function makeCell<T>(read: () => T): Cell<T> {
  let value: T | undefined;
  let has = false;
  const listeners = new Set<() => void>();
  return {
    get() {
      if (!has) {
        value = read();
        has = true;
      }
      return value as T;
    },
    set(next) {
      value = next;
      has = true;
      for (const l of [...listeners]) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export interface UseViewPrefsOptions {
  storage?: PrefsStorage | null;
  /** The page's search params: a filter in them wins over the stored one. */
  urlParams?: URLSearchParams | null;
  /** When given, owners in the restored filter who are not in it are dropped. */
  knownPersonIds?: ReadonlySet<string>;
}

export interface ViewPrefsApi {
  prefs: ViewPrefs;
  update(patch: Partial<ViewPrefs> | ((prev: ViewPrefs) => Partial<ViewPrefs>)): void;
  reset(): void;
}

const SERVER_VIEW_PREFS = defaultViewPrefs();
const SERVER_USER_PREFS = defaultUserPrefs();

export function useViewPrefs(
  sub: string,
  boardId: string,
  options: UseViewPrefsOptions = {},
): ViewPrefsApi {
  const { urlParams = null, knownPersonIds } = options;
  const storage = options.storage === undefined ? browserStorage() : options.storage;
  const urlKey = urlParams?.toString() ?? '';

  // The people set is read once, when the cell is made, on purpose: pruning on
  // every people change would silently rewrite a filter the person is looking at.
  const peopleRef = knownPersonIds;
  const cell = useMemo(
    () =>
      makeCell<ViewPrefs>(() => {
        if (sub === '') return defaultViewPrefs();
        const stored = loadViewPrefs(
          storage,
          sub,
          boardId,
          loadUserPrefs(storage, sub).lastColumns,
        );
        let filter: TlFilter = resolveInitialFilter(
          urlKey === '' ? null : new URLSearchParams(urlKey),
          stored.filter,
        );
        if (peopleRef) filter = pruneFilter(filter, peopleRef);
        return { ...stored, filter };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sub, boardId, storage, urlKey],
  );
  const prefs = useSyncExternalStore(cell.subscribe, cell.get, () => SERVER_VIEW_PREFS);

  const update = useCallback<ViewPrefsApi['update']>(
    (patch) => {
      const prev = cell.get();
      const next = sanitizeViewPrefs({
        ...prev,
        ...(typeof patch === 'function' ? patch(prev) : patch),
      });
      if (sub !== '') saveViewPrefs(storage, sub, boardId, next);
      cell.set(next);
    },
    [cell, storage, sub, boardId],
  );

  const reset = useCallback(() => {
    const d = defaultViewPrefs();
    if (sub !== '') saveViewPrefs(storage, sub, boardId, d);
    cell.set(d);
  }, [cell, storage, sub, boardId]);

  return { prefs, update, reset };
}

export interface UserPrefsApi {
  prefs: UserPrefs;
  update(patch: Partial<UserPrefs>): void;
}

const NO_STORAGE = {};
const userCells = new WeakMap<object, Map<string, Cell<UserPrefs>>>();

function userCell(storage: PrefsStorage | null, sub: string): Cell<UserPrefs> {
  if (sub === '') return makeCell<UserPrefs>(defaultUserPrefs);
  const key: object = storage ?? NO_STORAGE;
  let bySub = userCells.get(key);
  if (!bySub) {
    bySub = new Map();
    userCells.set(key, bySub);
  }
  let cell = bySub.get(sub);
  if (!cell) {
    cell = makeCell<UserPrefs>(() => loadUserPrefs(storage, sub));
    bySub.set(sub, cell);
  }
  return cell;
}

export function useUserPrefs(sub: string, storageArg?: PrefsStorage | null): UserPrefsApi {
  const storage = storageArg === undefined ? browserStorage() : storageArg;
  const cell = useMemo(() => userCell(storage, sub), [sub, storage]);
  const prefs = useSyncExternalStore(cell.subscribe, cell.get, () => SERVER_USER_PREFS);

  // A choice made before /access answers (sub '') shows at once in the throwaway
  // cell and is replayed into the person's own prefs when the sub arrives;
  // without this a quick click (Portfolio's Tabular) was lost.
  const early = useRef<Partial<UserPrefs> | null>(null);
  const update = useCallback<UserPrefsApi['update']>(
    (patch) => {
      const next = sanitizeUserPrefs({ ...cell.get(), ...patch });
      if (sub !== '') saveUserPrefs(storage, sub, next);
      else early.current = { ...early.current, ...patch };
      cell.set(next);
    },
    [cell, storage, sub],
  );
  useEffect(() => {
    if (sub === '' || early.current === null) return;
    const patch = early.current;
    early.current = null;
    update(patch);
  }, [sub, update]);

  return { prefs, update };
}
