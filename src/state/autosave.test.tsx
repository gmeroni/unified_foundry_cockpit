// What the autosave debounce is worth, and what it says while it waits.
//
// A .tsx FILE WITH NO JSX IN IT, and that is not an accident. vitest.config.ts
// gives the `node` project `src/**/*.test.ts` and the `jsdom` project
// `src/**/*.test.tsx`, so the extension is the only thing that chooses an
// environment. `initAutosave` calls `startSync`, which touches `window` and
// `document` unguarded — under the node project this file would not fail an
// assertion, it would throw ReferenceError before reaching one. Its sibling
// persistence.test.ts stays `.ts` because it only ever calls `saveToServer`,
// which is pure fetch.
//
// WHY THE TIMING IS PINNED AND NOT JUST DOCUMENTED. The debounce is the window
// in which an edit exists only in this tab's memory: the localStorage mirror is
// written on the same timer, so nothing at all is durable until it fires.
// Raising it from 500ms to 1500ms was a considered trade against the cost of a
// PUT (a ~124 KB body, a lock, a Neon commit), and a trade nobody can see is one
// that drifts. The first test below fails if the number goes back down; the
// second fails if it creeps up.
//
// AND THE TWO HALVES OF THE BILL FOR RAISING IT ARE PINNED HERE TOO. Every
// `save-started` must be answered by a `save-settled`, or the indicator that
// makes the longer window tolerable strands on "Saving…" and starts lying; and
// a burst caught mid-window by a closing tab has to reach the localStorage
// mirror, because that is the only durable thing within reach of an unload.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initAutosave, LS_KEY, onPersistenceEvent, type PersistenceEvent } from './persistence';
import { useStore } from './store';
import type { AppState } from '@/domain/types';

/**
 * A PUT answer that stays in microtasks.
 *
 * Deliberately duck-typed instead of a real `Response`: under fake timers a
 * genuine `res.json()` can need a macrotask to drain its body stream, which
 * makes "has the save landed yet" depend on the test's own clock. `saveToServer`
 * reads exactly these four members.
 */
function putAnswer(): Response {
  return {
    status: 200,
    ok: true,
    headers: new Headers({ 'Content-Type': 'application/json' }),
    json: () => Promise.resolve({ revision: 1 }),
  } as unknown as Response;
}

/** Let the queueSave promise chain run to completion under fake timers. */
async function settle(): Promise<void> {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}

/** Climbs per `serverAheadOfUs()` call; see the note there. */
let remoteRevision = 0;

describe('autosave', () => {
  let puts: number;
  let stopAutosave: (() => void) | null = null;

  beforeEach(() => {
    puts = 0;
    vi.useFakeTimers();
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'PUT') {
        puts += 1;
        return Promise.resolve(putAnswer());
      }
      return Promise.resolve(putAnswer());
    });
  });

  afterEach(() => {
    stopAutosave?.();
    stopAutosave = null;
    // The teardown itself flushes the mirror now (a pending burst is about to
    // have its timer cleared), so the key has to be cleared AFTER it, or the
    // next test starts with the previous one's snapshot sitting in storage.
    localStorage.removeItem(LS_KEY);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** Notify the store the way any mutator does: a fresh `data` reference. */
  function edit(): void {
    useStore.setState({ data: { ...useStore.getState().data } });
  }

  it('does not write at the old file-era debounce of 500ms', async () => {
    stopAutosave = initAutosave();
    edit();

    await vi.advanceTimersByTimeAsync(500);
    // The assertion that fails if 1500 is ever put back to 500. A network write
    // that fires this eagerly queues faster than `queueSave` can drain it.
    expect(puts).toBe(0);

    await vi.advanceTimersByTimeAsync(1000);
    expect(puts).toBe(1);
  });

  it('has written by 1500ms, so the number cannot quietly creep up either', async () => {
    stopAutosave = initAutosave();
    edit();

    await vi.advanceTimersByTimeAsync(1500);
    expect(puts).toBe(1);
  });

  it('collapses a burst of edits into ONE write', async () => {
    // The point of raising the number: a sweep across a row of a DataGrid is
    // several deliberate edits about half a second apart, and at 500ms each one
    // was its own 124 KB PUT.
    stopAutosave = initAutosave();

    edit();
    await vi.advanceTimersByTimeAsync(600);
    edit();
    await vi.advanceTimersByTimeAsync(600);
    edit();
    await vi.advanceTimersByTimeAsync(1500);

    expect(puts).toBe(1);
  });

  it('announces the burst once at its start and once at its outcome', async () => {
    // `save-started` on the idle -> pending edge, NOT per notification. Emitting
    // per notification would re-render <SaveStatus /> once per keystroke, and
    // this is the assertion that says so: three edits, one start.
    const events: PersistenceEvent[] = [];
    const stopEvents = onPersistenceEvent((e) => events.push(e));
    stopAutosave = initAutosave();

    try {
      edit();
      edit();
      edit();
      // Nothing has been written yet, and the indicator already knows.
      expect(events).toEqual([{ kind: 'save-started' }]);

      await vi.advanceTimersByTimeAsync(1500);
      await settle();

      expect(events).toEqual([
        { kind: 'save-started' },
        { kind: 'save-settled', outcome: 'saved' },
      ]);
    } finally {
      stopEvents();
    }
  });

  describe('interleaved with a remote adoption', () => {
    // THE TWO WAYS THE START/SETTLE PAIR CAME APART, and neither was reachable
    // through the happy path the tests above walk. Both came from one guard that
    // conflated "a burst is pending" with "the last notification was remote":
    // the subscriber armed the debounce for a remote adoption too, and the timer
    // body then checked a captured flag to decide whether to PUT.
    //
    // A remote adoption is simulated the way one really arrives -- `replaceAll`
    // with a server snapshot -- by answering the GET that `adoptServerState`
    // makes and letting the BroadcastChannel path drive it. There is no channel
    // in jsdom under fake timers, so `pullIfBehind`'s focus route is used
    // instead: same function, same `applyingRemote` window.
    const remoteSnapshot = () => ({ ...useStore.getState().data });

    /**
     * Answer HEAD with a higher revision and GET with a usable snapshot.
     *
     * THE NUMBER HAS TO KEEP CLIMBING ACROSS TESTS, and pinning it at 99 made
     * the second test below VACUOUS -- it passed green while adopting nothing.
     * persistence.ts's `revision` is module state and vitest isolates per FILE,
     * so once the first test adopts revision 99, a later test offering 99 again
     * is not "ahead", `pullIfBehind` returns without adopting, and a test whose
     * whole subject is what happens during an adoption asserts on an adoption
     * that never happened. Found by mutation: an echo bug that this test should
     * have caught left it green.
     */
    function serverAheadOfUs(): void {
      remoteRevision += 100;
      const rev = String(remoteRevision);
      vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET';
        if (method === 'PUT') {
          puts += 1;
          return Promise.resolve(putAnswer());
        }
        if (method === 'HEAD') {
          return Promise.resolve({
            status: 200,
            ok: true,
            headers: new Headers({ 'X-State-Revision': rev }),
          } as unknown as Response);
        }
        return Promise.resolve({
          status: 200,
          ok: true,
          headers: new Headers({
            'Content-Type': 'application/json',
            'X-State-Revision': rev,
          }),
          text: () => Promise.resolve(JSON.stringify(remoteSnapshot())),
        } as unknown as Response);
      });
    }

    /** Make the tab pull, the way regaining focus does. */
    async function remoteChangeArrives(): Promise<void> {
      window.dispatchEvent(new Event('focus'));
      await settle();
    }

    it('still announces the NEXT real edit, rather than showing "Saved" over it', async () => {
      // The dangerous half. An adoption used to arm the debounce, so the edit
      // the user made straight afterwards found a timer already running, emitted
      // no `save-started`, and the indicator read "Saved" for the whole 1500ms
      // in which that edit existed nowhere but memory.
      serverAheadOfUs();
      stopAutosave = initAutosave();
      await remoteChangeArrives();

      const events: PersistenceEvent[] = [];
      const stopEvents = onPersistenceEvent((e) => events.push(e));
      try {
        edit();
        expect(events).toEqual([{ kind: 'save-started' }]);

        await vi.advanceTimersByTimeAsync(1500);
        await settle();
        expect(events.map((e) => e.kind)).toEqual(['save-started', 'save-settled']);
      } finally {
        stopEvents();
      }
    });

    it('does not PUT the snapshot it just pulled back at the server', async () => {
      // The property the old `fromRemote` flag existed for, kept: an adoption
      // must not echo. The early return has to preserve this, not just the pair.
      serverAheadOfUs();
      stopAutosave = initAutosave();
      await remoteChangeArrives();
      await vi.advanceTimersByTimeAsync(1500);
      await settle();

      expect(puts).toBe(0);
    });
  });

  it('ANSWERS a start it cannot send, rather than leaving the indicator spinning', async () => {
    // The one path that emits `save-started` and then fails before there is
    // anything to PUT. It used to `return` from the `JSON.stringify` catch in
    // silence, which left <SaveStatus /> on "Saving…" for the rest of the
    // session while neither the store of record nor the localStorage mirror held
    // the edit — a stranded indicator being strictly worse than the silence the
    // whole feature replaced, because silence does not make a claim.
    const events: PersistenceEvent[] = [];
    const stopEvents = onPersistenceEvent((e) => events.push(e));
    const good = useStore.getState().data;
    stopAutosave = initAutosave();

    try {
      // A snapshot JSON.stringify refuses. The cast is the point of the test:
      // validation cannot see this, so the write path has to.
      const circular = { ...good } as unknown as Record<string, unknown>;
      circular.self = circular;
      useStore.setState({ data: circular as unknown as AppState });

      await vi.advanceTimersByTimeAsync(1500);
      await settle();

      expect(events.map((e) => e.kind)).toEqual(['save-started', 'save-failed', 'save-settled']);
      expect(events).toContainEqual({ kind: 'save-settled', outcome: 'failed' });
      // Not sent, and not silently marked sent either.
      expect(puts).toBe(0);
    } finally {
      // DRAIN THE FAILURE LATCH BEFORE LEAVING, which is not tidiness. Both
      // `saveFailing` and the store are module-level, so a test that exits with
      // the latch set makes the NEXT test's first save emit an extra
      // `save-recovered` — and the burst tests below assert their event sequence
      // exactly. Restoring the snapshot and letting one good save through puts
      // the module back where this test found it.
      useStore.setState({ data: good });
      await vi.advanceTimersByTimeAsync(1500);
      await settle();
      stopEvents();
    }
  });

  it('mirrors a burst that is still waiting when the page goes away', async () => {
    // THE BILL FOR 1500ms. The debounce is the window in which an edit is in
    // this tab's memory and nowhere else — the localStorage mirror runs on the
    // same timer — so tripling it tripled how much a closed tab loses, and the
    // indicator cannot report that one because it closes with the tab. `pagehide`
    // is the last moment the page reliably gets.
    localStorage.removeItem(LS_KEY);
    stopAutosave = initAutosave();
    edit();

    // Mid-window: nothing has fired, so on the old code nothing exists anywhere.
    await vi.advanceTimersByTimeAsync(500);
    expect(localStorage.getItem(LS_KEY)).toBeNull();

    window.dispatchEvent(new Event('pagehide'));

    const mirrored = localStorage.getItem(LS_KEY);
    expect(mirrored).not.toBeNull();
    expect(JSON.parse(mirrored!).projects).toHaveLength(useStore.getState().data.projects.length);
    // NOT a PUT: a fetch started here does not outlive the unload, and
    // `keepalive` caps the body at 64 KiB against a ~124 KB snapshot.
    expect(puts).toBe(0);
  });

  it('mirrors a burst that is still waiting when the TREE unmounts', async () => {
    // THE SAME LOSS, THROUGH A DOOR `pagehide` DOES NOT COVER, and this is the
    // one the suite had no test for. `initAutosave`'s teardown is a React effect
    // cleanup (src/state/StateProvider.tsx), so it runs whenever StateProvider
    // unmounts -- and phase-5's app/error.tsx made that reachable without the
    // page going anywhere: that boundary sits ABOVE app/(cockpit)/layout.tsx, so
    // catching a throw unmounts the whole subtree including StateProvider.
    //
    // The teardown clears the debounce timer. Before `flushMirror` was called
    // first, that discarded the queued callback -- the one thing that writes
    // BOTH the mirror and the PUT -- so an edit made in the last 1500ms was in
    // the module-scope store and persisted nowhere. It then survived in the tab
    // until the next change and died on the next document load, which is exactly
    // what the error panel's own "Reload the app" performs. Nothing re-queues it
    // either: a fresh subscription only ever fires on FUTURE changes.
    //
    // Asserted through the returned closure rather than by rendering
    // StateProvider, because the closure is the contract; how React arrives at
    // it is React's business.
    localStorage.removeItem(LS_KEY);
    const stop = initAutosave();
    edit();

    await vi.advanceTimersByTimeAsync(500);
    expect(localStorage.getItem(LS_KEY)).toBeNull();

    stop();
    stopAutosave = null; // already torn down; afterEach must not call it twice

    const mirrored = localStorage.getItem(LS_KEY);
    expect(mirrored).not.toBeNull();
    expect(JSON.parse(mirrored!).projects).toHaveLength(useStore.getState().data.projects.length);

    // And the cleared timer must stay cleared: a callback that fired after
    // teardown would PUT from a tree that no longer exists.
    await vi.advanceTimersByTimeAsync(2000);
    expect(puts).toBe(0);
  });

  it('does not mirror on page-hide when there is nothing pending', async () => {
    // The counter-test. `flushMirror` stringifies ~124 KB, and a tab switch is
    // not a reason to do that — the guard is `debounceTimer`, and this is what
    // says the guard is load-bearing rather than decorative.
    stopAutosave = initAutosave();
    edit();
    await vi.advanceTimersByTimeAsync(1500);
    await settle();

    localStorage.removeItem(LS_KEY);
    window.dispatchEvent(new Event('pagehide'));

    expect(localStorage.getItem(LS_KEY)).toBeNull();
  });

  it('gives up on a PUT that never answers, instead of spinning forever', async () => {
    // THE HUNG WRITE. The GET path has had a 4s AbortController since it was
    // written; the PUT had none. A proxy or a hung function that accepts the
    // connection and never answers left `navigator.onLine` true, `saveToServer`
    // pending, and the whole `queueSave` chain parked behind a promise that
    // would never settle — so the indicator sat on "Saving…" for the rest of the
    // session with no Retry offered (that control only renders for `offline` and
    // `error`) and every later edit was silently dropped into the dead chain.
    //
    // The stub honours `init.signal` the way a real fetch does, which is what
    // makes this test able to fail: without the signal on the request there is
    // nothing to abort and the promise stays pending.
    const events: PersistenceEvent[] = [];
    const stopEvents = onPersistenceEvent((e) => events.push(e));
    // AbortSignal.timeout runs on the engine's own clock, which vitest's fake
    // timers do not drive, so the deadline is a controlled signal fired by hand
    // at the point the 15 s would have elapsed.
    const deadline = new AbortController();
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
    vi.stubGlobal(
      'fetch',
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          );
        }),
    );
    stopAutosave = initAutosave();

    try {
      edit();
      await vi.advanceTimersByTimeAsync(1500);
      await settle();
      // Still open, and the indicator is correct to say so.
      expect(events.map((e) => e.kind)).toEqual(['save-started']);

      await vi.advanceTimersByTimeAsync(15_000);
      deadline.abort(new DOMException('timed out', 'TimeoutError'));
      await settle();

      expect(events.map((e) => e.kind)).toEqual(['save-started', 'save-failed', 'save-settled']);
      expect(events).toContainEqual({ kind: 'save-settled', outcome: 'failed' });
      // The user-facing message is the timeout, not the engine's wording for an
      // aborted signal — which differs per engine and reads like an app bug.
      const failure = events.find((e) => e.kind === 'save-failed');
      expect(failure).toMatchObject({ message: expect.stringContaining('did not answer') });
    } finally {
      timeoutSpy.mockRestore();
      stopEvents();
      // Drain the latch: this test leaves `saveFailing` set, and the pair-count
      // assertions below would pick up an extra `save-recovered`.
      vi.stubGlobal('fetch', () => Promise.resolve(putAnswer()));
      edit();
      await vi.advanceTimersByTimeAsync(1500);
      await settle();
    }
  });

  it('runs saves ONE AT A TIME, however many pile up', async () => {
    // `queueSave`'s whole reason for existing, and it did not hold. The old chain
    // put a `.finally` on every link, each nulling the one shared `saveInFlight`
    // -- so as soon as the FIRST save settled the latch went null while later
    // links were still queued, and the next caller started a second chain in
    // parallel. Three overlapping saves is the smallest case that shows it,
    // which is why it survived a suite that only ever queued two.
    //
    // The cost is not academic: two PUTs go out carrying the same `If-Match`,
    // the loser gets a 409, `adoptServerState` replaces the store with the
    // winner, and the tab has destroyed its own newest edit and reported it as
    // another window's conflict.
    // THE SHAPE OF THIS TEST IS THE TEST. A first draft queued four bursts and
    // held every one of them open, then asserted the concurrency never exceeded
    // one -- and it passed WITH the broken chain restored, because nothing ever
    // completed, so the latch was never cleared early and there was nothing to
    // race. The bug needs a save to FINISH while others are still queued. So:
    // start A, queue B behind it, let A finish, and only then queue C.
    let live = 0;
    let maxLive = 0;
    const releases: Array<() => void> = [];
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      if ((init?.method ?? 'GET') !== 'PUT') return Promise.resolve(putAnswer());
      puts += 1;
      live += 1;
      maxLive = Math.max(maxLive, live);
      return new Promise<Response>((resolve) => {
        releases.push(() => {
          live -= 1;
          resolve(putAnswer());
        });
      });
    });

    stopAutosave = initAutosave();
    const burst = async () => {
      edit();
      await vi.advanceTimersByTimeAsync(1500);
      await settle();
    };

    await burst(); // A: in flight
    await burst(); // B: queued behind A
    expect(live).toBe(1);

    releases.shift()!(); // A finishes -> B starts, and the latch was cleared early
    await settle();

    await burst(); // C: chains behind B, or races it
    expect(maxLive).toBe(1);

    // Drain, so the chain does not outlive the test.
    while (releases.length > 0) {
      releases.shift()!();
      await settle();
    }
  });

  it('settles a SECOND burst too, rather than latching on the first', async () => {
    // The stuck-spinner regression: an indicator that reaches "Saved" once and
    // then never leaves it is indistinguishable from one that works, right up
    // until the save that matters.
    const events: PersistenceEvent[] = [];
    const stopEvents = onPersistenceEvent((e) => events.push(e));
    stopAutosave = initAutosave();

    try {
      edit();
      await vi.advanceTimersByTimeAsync(1500);
      await settle();
      edit();
      await vi.advanceTimersByTimeAsync(1500);
      await settle();

      expect(events.map((e) => e.kind)).toEqual([
        'save-started',
        'save-settled',
        'save-started',
        'save-settled',
      ]);
    } finally {
      stopEvents();
    }
  });
});
