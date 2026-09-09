import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseAndMigrate, saveToServer } from './persistence';
import { seedState } from './seed';
import { useStore } from './store';
import type { AppState } from '@/domain/types';

describe('parseAndMigrate', () => {
  it('round-trips exportable seed data', () => {
    const data = seedState();
    const text = JSON.stringify(data);
    const result = parseAndMigrate(text);

    expect(result.ok).toBe(true);
    expect(result.data!.resources).toHaveLength(12);
    expect(result.data!.projects).toHaveLength(8);
    expect(result.data!.sows).toHaveLength(2);
  });

  it('rejects a bad-shape object with errors', () => {
    const result = parseAndMigrate(JSON.stringify({ hello: 'world' }));

    expect(result.ok).toBe(false);
    expect(result.errors && result.errors.length).toBeGreaterThan(0);
    expect(result.data).toBeUndefined();
  });

  it('rejects non-JSON text', () => {
    const result = parseAndMigrate('{ not json');
    expect(result.ok).toBe(false);
    expect(result.errors && result.errors.length).toBeGreaterThan(0);
  });
});

// WHY THE SERVER'S CHOICE OF STATUS CODE IS A DATA-SAFETY DECISION.
//
// db/api.ts answers a stale write 409 and a contended write lock 503, and the
// difference is not tidiness -- these two branches do OPPOSITE things to the
// user's unsaved edit. 409 means someone else committed newer work, so adopting
// the server's snapshot is right and the local one has to go. 503 means NOBODY
// committed anything: the write never got the lock, and the only copy of that
// edit is the one in this tab. Adopting on a 503 would delete it.
//
// So this pair is the client-side half of the proof in db/concurrency.test.ts.
// Collapse the two statuses in the server and the second test here goes green
// while the first goes red, which names the loss precisely.
describe('saveToServer', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** A JSON Response, built the way the real API builds one. */
  const respond = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json', ...headers },
    });

  /** A snapshot the server would hand back, marked so an adoption is visible. */
  const remoteSnapshot = (): AppState => {
    const remote = seedState();
    remote.projects[0]!.name = 'ADOPTED-FROM-SERVER';
    return remote;
  };

  /**
   * PUT answers `putStatus`; a GET always answers 200 with a DIFFERENT snapshot.
   *
   * The GET arm is what makes the 503 test able to fail. Answering every request
   * 503 would leave a hypothetical `if (409 || 503) adoptServerState(...)` unable
   * to adopt anything -- its own refetch would 503, `fetchServerState` would
   * report `unavailable`, and `replaceAll` would never run -- so the reference
   * check below would pass on the broken code too. With a healthy GET behind it,
   * a 503 that took the 409 path visibly swaps the snapshot.
   */
  const serverAnswering = (putStatus: number) => (_url: string, init?: RequestInit) =>
    Promise.resolve(
      (init?.method ?? 'GET') === 'PUT'
        ? respond(putStatus, { error: 'refused', revision: 7 })
        : respond(200, remoteSnapshot(), { 'X-State-Revision': '7' }),
    );

  it('keeps the local snapshot when the server answers 503', async () => {
    const before = useStore.getState().data;
    vi.stubGlobal('fetch', serverAnswering(503));

    expect(await saveToServer(before)).toBe('failed');
    // Reference identity, which is the strongest form of "untouched": every
    // mutator in this store, `replaceAll` included, produces a FRESH object.
    // Same reference means nothing replaced it.
    expect(useStore.getState().data).toBe(before);
    expect(useStore.getState().data.projects[0]!.name).not.toBe('ADOPTED-FROM-SERVER');
  });

  it('adopts the server snapshot when the server answers 409', async () => {
    // The same server, one status code different. That is the whole point: the
    // status is the only thing deciding whether this tab's unsaved edit lives.
    const before = useStore.getState().data;
    vi.stubGlobal('fetch', serverAnswering(409));

    expect(await saveToServer(before)).toBe('conflict');
    expect(useStore.getState().data).not.toBe(before);
    expect(useStore.getState().data.projects[0]!.name).toBe('ADOPTED-FROM-SERVER');
  });
});
