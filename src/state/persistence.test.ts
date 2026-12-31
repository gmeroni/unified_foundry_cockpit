import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createInitialSnapshot,
  onPersistenceEvent,
  parseAndMigrate,
  saveToServer,
  MISSING_WO_MESSAGE,
  NOT_PERMITTED_MESSAGE,
  SIGNED_OUT_MESSAGE,
  STALE_CONFLICT_MESSAGE,
  type PersistenceEvent,
} from './persistence';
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

  it('says something in words when a conflict cannot read the winning snapshot', async () => {
    // THE SILENT LOST EDIT. `adoptServerState` returns false WITHOUT emitting
    // when its refetch fails, so this pair of answers -- PUT 409, GET dead --
    // used to destroy the user's edit and emit no prose event of any kind. The
    // save indicator did show "Edit lost", but that is ordinary text by design
    // (SaveStatus.tsx), so the app's only live region said nothing whatsoever
    // and a screen-reader user was told nothing at all.
    const before = useStore.getState().data;
    const events: PersistenceEvent[] = [];
    const stop = onPersistenceEvent((event) => events.push(event));

    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) =>
      (init?.method ?? 'GET') === 'PUT'
        ? Promise.resolve(respond(409, { error: 'stale' }))
        : Promise.reject(new TypeError('Failed to fetch')),
    );

    try {
      // Still `conflict`: this tab lost the race whether or not it could read
      // who won, and the indicator's state follows the race, not the refetch.
      expect(await saveToServer(before)).toBe('conflict');
    } finally {
      stop();
    }

    // The edit is still here, because the adoption that would have replaced it
    // never happened -- which is exactly why the user has to be told.
    expect(useStore.getState().data).toBe(before);
    expect(events).toEqual([{ kind: 'save-failed', message: STALE_CONFLICT_MESSAGE }]);
    // And it does NOT tell them to retry, which would 409 again forever: this
    // tab's `revision` is still the stale one it arrived with.
    expect(STALE_CONFLICT_MESSAGE).not.toMatch(/again|retry|reload/i);
  });

  it('stays quiet about it when the refetch DOES work', async () => {
    // The counter-test, and the one that stops the message above from becoming
    // noise on every ordinary conflict. Here the view really was refreshed with
    // the winner's data, `adopted-remote` says so, and a second "not saved"
    // message on top of it would contradict the toast beside it.
    const events: PersistenceEvent[] = [];
    const stop = onPersistenceEvent((event) => events.push(event));
    vi.stubGlobal('fetch', serverAnswering(409));

    try {
      expect(await saveToServer(useStore.getState().data)).toBe('conflict');
    } finally {
      stop();
    }

    // `discarded: false` because no debounced burst was pending -- this test
    // drives `saveToServer` directly. It is the flag <PersistenceStatus /> reads
    // to choose between "Refreshed" and "re-apply your last edit", so it is
    // asserted rather than waved through.
    expect(events).toEqual([{ kind: 'adopted-remote', reason: 'conflict', discarded: false }]);
    expect(events).not.toContainEqual(
      expect.objectContaining({ kind: 'save-failed' } as Partial<PersistenceEvent>),
    );
  });

  it('clears the undo history when it adopts the winner, and says how much went', async () => {
    // Every undo step is now a snapshot the server does not hold: undoing to one
    // would write this tab's old data over the other person's change.
    const { getHistorySnapshot, resetHistoryForTests } = await import('./history');
    resetHistoryForTests();
    const p = useStore.getState().data.projects[0]!;
    useStore.getState().updateProject(p.id, { name: `${p.name} (edited)` });
    expect(getHistorySnapshot().size).toBe(1);

    const events: PersistenceEvent[] = [];
    const stop = onPersistenceEvent((event) => events.push(event));
    vi.stubGlobal('fetch', serverAnswering(409));
    try {
      expect(await saveToServer(useStore.getState().data)).toBe('conflict');
    } finally {
      stop();
    }

    expect(events).toEqual([
      { kind: 'adopted-remote', reason: 'conflict', discarded: false, historyCleared: 1 },
    ]);
    expect(getHistorySnapshot()).toMatchObject({ canUndo: false, canRedo: false });
  });

  it('writes nothing when the store has been EMPTIED underneath this tab', async () => {
    // THE SECOND SEEDING PATH, and the reason server/state.ts re-checks the seed
    // policy at BOOT and nowhere else. A configured database emptied mid-session
    // -- a Neon branch reset, a restore, a TRUNCATE -- answers `GET /api/state`
    // 204 and refuses this tab's PUT with 409, because `meta` is gone and
    // `lockRevision` reads 0. If the client answered that the way it answers an
    // `empty` BOOT verdict, it would PUT its own bundled seed and the demo
    // dataset would land in the real database through the route instead of
    // through the layout, with the boot-time refusal beside the point.
    //
    // It does not, and this is the assertion that says so rather than a comment
    // claiming it: `fetchServerState` maps 204 to `empty`, `adoptServerState`
    // returns early on anything that is not `data`, and `needsInitialSnapshot`
    // -- the one flag that turns "empty" into a write -- is armed by
    // `adoptBootSnapshot` alone. Wire the API's own "empty" into that flag and
    // the second `puts` check goes red.
    const puts: string[] = [];
    const before = useStore.getState().data;
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'PUT') {
        puts.push(String(init?.body ?? ''));
        return Promise.resolve(respond(409, { error: 'stale', revision: 0, expected: 3 }));
      }
      // 204 and no body, exactly as db/api.ts answers an empty store.
      return Promise.resolve(
        new Response(null, { status: 204, headers: { 'X-State-Revision': '0' } }),
      );
    });

    expect(await saveToServer(before)).toBe('conflict');
    // Nothing adopted. Reference identity, the same strongest-form check the 503
    // test uses: every mutator in this store produces a fresh object.
    expect(useStore.getState().data).toBe(before);
    expect(puts).toHaveLength(1);

    // And the seed path stays disarmed. A no-op unless a boot said `empty`.
    await createInitialSnapshot();
    expect(puts).toHaveLength(1);
  });

  it('tells the user to sign in again when the session has expired', async () => {
    // THE CASE PHASE 3 CREATED. The session cookie lasts eight hours
    // (server/auth/auth0.ts's SESSION_SECONDS). A tab left open past that keeps working -- every
    // view is client-side and the store is in memory -- until the next autosave
    // gets a 401, and the user's next question is whether their afternoon's work
    // is gone.
    //
    // It is not, PROVIDED THE TAB STAYS OPEN, and that proviso is the whole of
    // the copy. This test used to assert the message contained "reload", because
    // the message used to say reloading would save the edit. Phase 5 traced that
    // instruction: reloading redirects to /login and comes back holding the
    // SERVER's snapshot, which is by definition the one without this edit, and
    // the localStorage mirror that also holds it is never read back. The old
    // copy sent the user to do the one thing that loses the work.
    //
    // So the assertion is inverted below, and it is the stronger of the two --
    // "says the word reload" was satisfiable by any sentence, while "does not
    // send the user down the path that discards the edit" is the property. The
    // recovery that does work is <SaveStatus />'s "Sign in", which opens /login
    // in a new tab and re-sends this tab's snapshot afterwards.
    const before = useStore.getState().data;
    const events: PersistenceEvent[] = [];
    const stop = onPersistenceEvent((event) => events.push(event));
    vi.stubGlobal('fetch', serverAnswering(401));

    try {
      expect(await saveToServer(before)).toBe('failed');
    } finally {
      stop();
    }

    // Kept, by reference: nothing adopted and nothing discarded. Specifically
    // NOT the 409 path -- a 401 means nobody committed anything, so adopting
    // would delete the only copy of this edit, exactly as with the 503 above.
    expect(useStore.getState().data).toBe(before);
    expect(events).toEqual([{ kind: 'save-failed', message: SIGNED_OUT_MESSAGE }]);
    // An instruction, and specifically NOT the instruction to reload. Asserted
    // positively: `not.toMatch(/reload the page/i)` passes "Reload to sign in
    // again", so it encoded the property weakly.
    expect(SIGNED_OUT_MESSAGE).toMatch(/sign in/i);
    expect(SIGNED_OUT_MESSAGE).toMatch(/do not reload/i);
    // And it does not report the raw status, which is what it used to.
    expect(events[0]).not.toMatchObject({ message: 'server responded 401' });
  });

  it('says something DIFFERENT for a 403, because signing in again cannot fix one', async () => {
    // THIS TEST USED TO ASSERT THE OPPOSITE, and it was right to until Phase 6.
    // While the app itself never answered 403, the only source was the platform
    // gate in front of it and "your session lapsed, sign in again" was true.
    //
    // Now `/api/state` answers 403 itself, for three reasons a fresh login
    // cannot change: the role is `viewer`, the account is `pending`, or an
    // administrator revoked it. Sending any of those three to sign in again is
    // a loop that ends where it started, with the edit still unsaved.
    const events: PersistenceEvent[] = [];
    const stop = onPersistenceEvent((event) => events.push(event));
    vi.stubGlobal('fetch', serverAnswering(403));

    try {
      expect(await saveToServer(useStore.getState().data)).toBe('failed');
    } finally {
      stop();
    }
    expect(events).toEqual([{ kind: 'save-failed', message: NOT_PERMITTED_MESSAGE }]);
    expect(NOT_PERMITTED_MESSAGE).not.toBe(SIGNED_OUT_MESSAGE);
    // It does not tell them to sign in, and it does not tell them to reload --
    // the edit is still recoverable and a reload is what destroys it.
    expect(NOT_PERMITTED_MESSAGE).not.toMatch(/sign in/i);
    expect(NOT_PERMITTED_MESSAGE).toMatch(/do not reload/i);
    // It names the remedy that exists: a person.
    expect(NOT_PERMITTED_MESSAGE).toMatch(/administrator/i);
    // And it does not guess WHICH of the three refusals it was. The server
    // answers one fixed sentence for all of them and this client knows only
    // the status code.
    for (const guess of ['viewer', 'pending', 'revoked', 'expired']) {
      expect(NOT_PERMITTED_MESSAGE.toLowerCase(), guess).not.toContain(guess);
    }
  });

  it('still reports the bare status for a failure signing in cannot fix', async () => {
    // THE COUNTER-TEST. Without it the fix above could be "say `reload to sign
    // in` for every non-2xx", which would send a user to the login page over a
    // 500 that has nothing to do with their session.
    const events: PersistenceEvent[] = [];
    const stop = onPersistenceEvent((event) => events.push(event));
    vi.stubGlobal('fetch', serverAnswering(500));

    try {
      expect(await saveToServer(useStore.getState().data)).toBe('failed');
    } finally {
      stop();
    }
    expect(events).toEqual([{ kind: 'save-failed', message: 'server responded 500' }]);
  });

  describe('a 400 says what the server refused', () => {
    // The body used to be discarded, so the banner read "server responded 400"
    // while every later save carried the same snapshot and failed the same way.
    const refusedWith = async (body: unknown, raw = false): Promise<PersistenceEvent[]> => {
      const events: PersistenceEvent[] = [];
      const stop = onPersistenceEvent((event) => events.push(event));
      vi.stubGlobal('fetch', () =>
        Promise.resolve(
          raw
            ? new Response(String(body), { status: 400 })
            : respond(400, body, { 'X-State-Revision': '7' }),
        ),
      );
      try {
        expect(await saveToServer(useStore.getState().data)).toBe('failed');
      } finally {
        stop();
      }
      return events;
    };

    it("quotes the wire gate's first path and counts the rest", async () => {
      const events = await refusedWith({
        error: 'The request body is not a valid application snapshot.',
        details: [
          'sows[2].endDate must not be before startDate',
          'projects[0].name must be a string',
        ],
      });
      expect(events).toEqual([
        {
          kind: 'save-failed',
          message:
            'server refused the save: sows[2].endDate must not be before startDate (and 1 more)',
        },
      ]);
    });

    it('turns a missing Work Order into the remedy, for both foreign keys', async () => {
      for (const constraint of ['project_wo_sow_code_fkey', 'project_credit_wo_fkey']) {
        const events = await refusedWith({
          error: `insert or update on table "x" violates foreign key constraint "${constraint}"`,
        });
        expect(events).toEqual([{ kind: 'save-failed', message: MISSING_WO_MESSAGE }]);
      }
    });

    it('quotes any other constraint as sent', async () => {
      const error = 'duplicate key value violates unique constraint "sow_pkey"';
      expect(await refusedWith({ error })).toEqual([
        { kind: 'save-failed', message: `server refused the save: ${error}` },
      ]);
    });

    it('falls back to the bare status when the body is not JSON', async () => {
      expect(await refusedWith('<html>', true)).toEqual([
        { kind: 'save-failed', message: 'server responded 400' },
      ]);
    });
  });
});
