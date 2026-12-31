// @vitest-environment jsdom
// The paths src/state/persistence.test.ts does not reach: a write refused by the
// scope, a slow or dead network, the boot adoption, the autosave debounce and
// the FIFO save queue, the cross-tab channel, and the import/export edges.
//
// Each test imports a FRESH copy of the module (`vi.resetModules`) because the
// file keeps its revision, its timers and its in-flight queue in module state: a
// shared copy would let one test's stale revision or live autosave leak into the
// next. The store is re-imported with it, so every test sees its own pair.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppState } from '@/domain/types';

// Every test re-imports the persistence module, the store and the seed, and the
// FIRST import in a file is a cold transform: under a loaded machine that alone
// took longer than the 5 s default once.
vi.setConfig({ testTimeout: 30_000 });

type Persistence = typeof import('./persistence');
type Store = typeof import('./store');
type Seed = typeof import('./seed');

async function load(): Promise<{ p: Persistence; store: Store; seed: Seed }> {
  vi.resetModules();
  const [p, store, seed] = await Promise.all([
    import('./persistence'),
    import('./store'),
    import('./seed'),
  ]);
  return { p, store, seed };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  localStorage.clear();
});

describe('parseAndMigrate on malformed input', () => {
  it('reports invalid JSON with the parser message and no data', async () => {
    const { p } = await load();
    const r = p.parseAndMigrate('{"not": json');
    expect(r.ok).toBe(false);
    expect(r.data).toBeUndefined();
    expect(r.errors?.[0]).toMatch(/^invalid JSON: /);
  });

  it.each([['null'], ['[]'], ['42'], ['"text"'], ['{}']])(
    'refuses %s without throwing',
    async (text) => {
      const { p } = await load();
      const r = p.parseAndMigrate(text);
      expect(r.ok).toBe(false);
      expect(r.data).toBeUndefined();
      expect(r.errors?.length).toBeGreaterThan(0);
    },
  );
});

describe('saveToServer: refusals and transport failures', () => {
  it('a 403 carrying `scope: true` adopts the stored copy, tells the person, and counts as a conflict', async () => {
    const { p, store, seed } = await load();
    const remote = seed.seedState();
    remote.projects[0]!.name = 'STORED-COPY';
    vi.stubGlobal('fetch', (_u: string, init?: RequestInit) =>
      Promise.resolve(
        (init?.method ?? 'GET') === 'PUT'
          ? json(403, { error: 'You may only view Demand.', scope: true })
          : json(200, remote, { 'X-State-Revision': '9' }),
      ),
    );
    const events: import('./persistence').PersistenceEvent[] = [];
    const stop = p.onPersistenceEvent((e) => events.push(e));

    expect(await p.saveToServer(store.useStore.getState().data)).toBe('conflict');
    stop();

    expect(store.useStore.getState().data.projects[0]!.name).toBe('STORED-COPY');
    expect(events).toEqual([
      {
        kind: 'write-refused',
        message: 'You may only view Demand. The page now shows the saved version.',
      },
    ]);
  });

  it('a 403 WITHOUT the scope flag is "not permitted", keeps the local edit and does not refetch', async () => {
    const { p, store } = await load();
    const calls: string[] = [];
    vi.stubGlobal('fetch', (_u: string, init?: RequestInit) => {
      calls.push(init?.method ?? 'GET');
      return Promise.resolve(json(403, { error: 'pending account' }));
    });
    const before = store.useStore.getState().data;
    const events: import('./persistence').PersistenceEvent[] = [];
    const stop = p.onPersistenceEvent((e) => events.push(e));

    expect(await p.saveToServer(before)).toBe('failed');
    stop();

    expect(calls).toEqual(['PUT']);
    expect(store.useStore.getState().data).toBe(before);
    expect(events).toEqual([{ kind: 'save-failed', message: p.NOT_PERMITTED_MESSAGE }]);
  });

  it('a 403 whose body is not JSON is still "not permitted"', async () => {
    const { p, store } = await load();
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('<html>no</html>', { status: 403 })));
    expect(await p.saveToServer(store.useStore.getState().data)).toBe('failed');
  });

  it('a 401 and a 403 purge a dataset mirror left by an earlier version', async () => {
    const { p, store } = await load();
    for (const status of [401, 403]) {
      localStorage.setItem(p.LS_KEY, '{"old":"copy"}');
      vi.stubGlobal('fetch', () => Promise.resolve(json(status, { error: 'no' })));
      await p.saveToServer(store.useStore.getState().data);
      expect(localStorage.getItem(p.LS_KEY)).toBeNull();
    }
  });

  it('a network error reports the underlying message and keeps the edit', async () => {
    const { p, store } = await load();
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    const before = store.useStore.getState().data;
    const events: import('./persistence').PersistenceEvent[] = [];
    const stop = p.onPersistenceEvent((e) => events.push(e));

    expect(await p.saveToServer(before)).toBe('failed');
    stop();

    expect(store.useStore.getState().data).toBe(before);
    expect(events).toEqual([{ kind: 'save-failed', message: 'Failed to fetch' }]);
  });

  it('a non-Error rejection is stringified rather than thrown', async () => {
    const { p, store } = await load();
    vi.stubGlobal('fetch', () => Promise.reject('plain string'));
    const events: import('./persistence').PersistenceEvent[] = [];
    const stop = p.onPersistenceEvent((e) => events.push(e));
    expect(await p.saveToServer(store.useStore.getState().data)).toBe('failed');
    stop();
    expect(events).toEqual([{ kind: 'save-failed', message: 'plain string' }]);
  });

  it('a write that outlives its deadline says the store did not answer, not "aborted"', async () => {
    vi.useFakeTimers();
    const { p, store } = await load();
    vi.stubGlobal(
      'fetch',
      (_u: string, init?: RequestInit) =>
        new Promise((_res, rej) => {
          init?.signal?.addEventListener('abort', () => rej(new DOMException('x', 'AbortError')));
        }),
    );
    const events: import('./persistence').PersistenceEvent[] = [];
    const stop = p.onPersistenceEvent((e) => events.push(e));

    const pending = p.saveToServer(store.useStore.getState().data);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(await pending).toBe('failed');
    stop();

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: 'save-failed' });
    expect((events[0] as { message: string }).message).toMatch(
      /^the project store did not answer within \d+ seconds$/,
    );
  });

  it('sends the adopted revision as If-Match and moves on to the one the server answers with', async () => {
    const { p, store, seed } = await load();
    p.adoptBootSnapshot({ status: 'data', data: seed.seedState(), revision: 4 });
    const seen: Array<string | null> = [];
    vi.stubGlobal('fetch', (_u: string, init?: RequestInit) => {
      seen.push(new Headers(init?.headers).get('If-Match'));
      return Promise.resolve(json(200, { revision: 5 }));
    });

    expect(await p.saveToServer(store.useStore.getState().data)).toBe('saved');
    expect(await p.saveToServer(store.useStore.getState().data)).toBe('saved');
    expect(seen).toEqual(['4', '5']);
  });

  it('a 200 with no numeric revision is still saved and leaves the revision alone', async () => {
    const { p, store, seed } = await load();
    p.adoptBootSnapshot({ status: 'data', data: seed.seedState(), revision: 3 });
    const seen: Array<string | null> = [];
    vi.stubGlobal('fetch', (_u: string, init?: RequestInit) => {
      seen.push(new Headers(init?.headers).get('If-Match'));
      return Promise.resolve(json(200, { revision: 'seven' }));
    });
    expect(await p.saveToServer(store.useStore.getState().data)).toBe('saved');
    expect(await p.saveToServer(store.useStore.getState().data)).toBe('saved');
    expect(seen).toEqual(['3', '3']);
  });
});

describe('boot adoption', () => {
  it('replaces the store with the server snapshot and writes nothing', async () => {
    const { p, store, seed } = await load();
    const boot = seed.seedState();
    boot.projects[0]!.name = 'BOOT';
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    p.adoptBootSnapshot({ status: 'data', data: boot, revision: 2 });
    await p.createInitialSnapshot();

    expect(store.useStore.getState().data.projects[0]!.name).toBe('BOOT');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('an EMPTY store gets the browser seed as its first snapshot, exactly once', async () => {
    const { p } = await load();
    const puts: string[] = [];
    vi.stubGlobal('fetch', (_u: string, init?: RequestInit) => {
      puts.push(`${init?.method}:${new Headers(init?.headers).get('If-Match')}`);
      return Promise.resolve(json(200, { revision: 1 }));
    });

    p.adoptBootSnapshot({ status: 'empty', revision: 0 });
    await p.createInitialSnapshot();
    await p.createInitialSnapshot();

    expect(puts).toEqual(['PUT:0']);
  });
});

describe('autosave', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  const settle = async () => {
    await vi.advanceTimersByTimeAsync(5_000);
  };

  it('coalesces a burst into ONE write and reports started, then settled', async () => {
    const { p, store } = await load();
    const puts = vi.fn(() => Promise.resolve(json(200, { revision: 1 })));
    vi.stubGlobal('fetch', puts);
    const kinds: string[] = [];
    const off = p.onPersistenceEvent((e) => kinds.push(e.kind));
    const stop = p.initAutosave(100);

    const d = store.useStore.getState().data;
    store.useStore.getState().replaceAll({ ...d });
    store.useStore.getState().replaceAll({ ...d });
    store.useStore.getState().replaceAll({ ...d });
    await settle();
    stop();
    off();

    expect(puts).toHaveBeenCalledTimes(1);
    expect(kinds.filter((k) => k === 'save-started')).toHaveLength(1);
    expect(kinds).toContain('save-settled');
  });

  it('initAutosave is idempotent, and its stopper cancels a pending write', async () => {
    const { p, store } = await load();
    const puts = vi.fn(() => Promise.resolve(json(200, { revision: 1 })));
    vi.stubGlobal('fetch', puts);
    const stopA = p.initAutosave(100);
    const stopB = p.initAutosave(100);
    expect(stopB).toBe(stopA);

    store.useStore.getState().replaceAll({ ...store.useStore.getState().data });
    stopA();
    await settle();
    expect(puts).not.toHaveBeenCalled();
  });

  it('says "recovered" once a failing save is followed by a good one', async () => {
    const { p, store } = await load();
    let ok = false;
    vi.stubGlobal('fetch', () =>
      Promise.resolve(ok ? json(200, { revision: 2 }) : json(503, { error: 'down' })),
    );
    const kinds: string[] = [];
    const off = p.onPersistenceEvent((e) => kinds.push(e.kind));
    const stop = p.initAutosave(100);

    store.useStore.getState().replaceAll({ ...store.useStore.getState().data });
    await settle();
    ok = true;
    store.useStore.getState().replaceAll({ ...store.useStore.getState().data });
    await settle();
    stop();
    off();

    expect(kinds).toContain('save-failed');
    expect(kinds.filter((k) => k === 'save-recovered')).toHaveLength(1);
  });

  it('a snapshot that cannot be serialised fails WITHOUT sending anything', async () => {
    const { p, store } = await load();
    const puts = vi.fn();
    vi.stubGlobal('fetch', puts);
    const events: import('./persistence').PersistenceEvent[] = [];
    const off = p.onPersistenceEvent((e) => events.push(e));
    const stop = p.initAutosave(100);

    const cyclic = { ...store.useStore.getState().data } as Record<string, unknown>;
    cyclic['self'] = cyclic;
    store.useStore.getState().replaceAll(cyclic as unknown as AppState);
    await settle();
    stop();
    off();

    expect(puts).not.toHaveBeenCalled();
    expect(events).toContainEqual({
      kind: 'save-failed',
      message: 'this change could not be prepared for sending',
    });
    expect(events).toContainEqual({ kind: 'save-settled', outcome: 'failed' });
  });

  it('saveNow writes the current snapshot through the same queue', async () => {
    const { p } = await load();
    const puts = vi.fn(() => Promise.resolve(json(200, { revision: 1 })));
    vi.stubGlobal('fetch', puts);
    p.saveNow();
    await settle();
    expect(puts).toHaveBeenCalledTimes(1);
  });

  it('saveNow with an autosave queued sends ONE write, not two', async () => {
    const { p, store } = await load();
    const puts = vi.fn(() => Promise.resolve(json(200, { revision: 1 })));
    vi.stubGlobal('fetch', puts);
    const kinds: string[] = [];
    const off = p.onPersistenceEvent((e) => kinds.push(e.kind));
    const stop = p.initAutosave(100);
    store.useStore.getState().replaceAll({ ...store.useStore.getState().data });
    p.saveNow();
    await settle();
    stop();
    off();
    expect(puts).toHaveBeenCalledTimes(1);
    expect(kinds.filter((k) => k === 'save-started')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'save-settled')).toHaveLength(1);
  });

  it('an edit made while a saveNow is in flight is still saved afterwards', async () => {
    const { p, store } = await load();
    let release: () => void = () => {};
    let calls = 0;
    const puts = vi.fn(() => {
      calls += 1;
      if (calls > 1) return Promise.resolve(json(200, { revision: 2 }));
      return new Promise<Response>((res) => {
        release = () => res(json(200, { revision: 1 }));
      });
    });
    vi.stubGlobal('fetch', puts);
    const stop = p.initAutosave(100);
    store.useStore.getState().replaceAll({ ...store.useStore.getState().data });
    p.saveNow();
    await vi.advanceTimersByTimeAsync(10);
    store.useStore.getState().replaceAll({ ...store.useStore.getState().data });
    await vi.advanceTimersByTimeAsync(200);
    release();
    await settle();
    stop();
    expect(puts).toHaveBeenCalledTimes(2);
  });

  it('purges the old dataset mirror when autosave starts', async () => {
    const { p } = await load();
    localStorage.setItem(p.LS_KEY, 'old');
    const stop = p.initAutosave(100);
    stop();
    expect(localStorage.getItem(p.LS_KEY)).toBeNull();
  });
});

describe('clearing local copies', () => {
  it('clearLocalMirror also drops the theme key; purgeDatasetMirror keeps it', async () => {
    const { p } = await load();
    localStorage.setItem(p.LS_KEY, 'a');
    localStorage.setItem('ufrm:theme', 'dark');
    p.purgeDatasetMirror();
    expect(localStorage.getItem('ufrm:theme')).toBe('dark');
    p.clearLocalMirror();
    expect(localStorage.getItem('ufrm:theme')).toBeNull();
  });

  it('survives a localStorage that throws (private mode, quota)', async () => {
    const { p } = await load();
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(() => p.clearLocalMirror()).not.toThrow();
    vi.restoreAllMocks();
  });
});

describe('importJsonFile', () => {
  it('parses a valid export', async () => {
    const { p, seed } = await load();
    const file = new File([JSON.stringify(seed.seedState())], 'x.json');
    const r = await p.importJsonFile(file);
    expect(r.ok).toBe(true);
  });

  it('refuses a file that is not JSON', async () => {
    const { p } = await load();
    const r = await p.importJsonFile(new File(['<<<'], 'x.json'));
    expect(r.ok).toBe(false);
    expect(r.errors?.[0]).toMatch(/^invalid JSON/);
  });

  it('reports an unreadable file instead of throwing', async () => {
    const { p } = await load();
    const broken = { text: () => Promise.reject(new Error('disk gone')) } as unknown as File;
    expect(await p.importJsonFile(broken)).toEqual({
      ok: false,
      errors: ['could not read file: disk gone'],
    });
  });
});
