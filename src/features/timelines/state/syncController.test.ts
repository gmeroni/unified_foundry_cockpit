// The polling rules: interval, visibility, the 5-minute activity window, focus
// refresh and the pause while dragging. A fake document and fake timers; no
// React and no jsdom.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACTIVE_WINDOW_MS,
  LIVE_BACKOFF_MS,
  POLL_INTERVAL_MS,
  startSyncController,
} from './syncController';
import type { SyncMode } from './syncController';
import type { SyncEnv } from './syncController';

type Listener = () => void;

function fakeTarget() {
  const map = new Map<string, Set<Listener>>();
  return {
    addEventListener: (t: string, l: Listener) => {
      (map.get(t) ?? map.set(t, new Set()).get(t)!).add(l);
    },
    removeEventListener: (t: string, l: Listener) => {
      map.get(t)?.delete(l);
    },
    fire: (t: string) => map.get(t)?.forEach((l) => l()),
    count: () => [...map.values()].reduce((n, s) => n + s.size, 0),
  };
}

function setup() {
  const doc = Object.assign(fakeTarget(), { visibilityState: 'visible' });
  const win = fakeTarget();
  const env: SyncEnv = { doc, win, now: () => Date.now() };
  const state = { dragging: false };
  const run = vi.fn();
  const stop = startSyncController({ run, isDragging: () => state.dragging, env });
  return { doc, win, state, run, stop };
}

describe('sync controller', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('polls every 15 s while visible and active', async () => {
    const { run } = setup();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 1);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    expect(run).toHaveBeenCalledTimes(4);
  });

  it('does not poll while the tab is hidden', async () => {
    const { run, doc } = setup();
    doc.visibilityState = 'hidden';
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 4);
    expect(run).not.toHaveBeenCalled();
  });

  it('stops polling after 5 minutes without activity and resumes on activity', async () => {
    const { run, win } = setup();
    await vi.advanceTimersByTimeAsync(ACTIVE_WINDOW_MS);
    const during = run.mock.calls.length;
    expect(during).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 4);
    expect(run).toHaveBeenCalledTimes(during);
    win.fire('keydown');
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(run).toHaveBeenCalledTimes(during + 1);
  });

  it('refreshes at once on focus and on becoming visible, and counts them as activity', async () => {
    const { run, win, doc } = setup();
    await vi.advanceTimersByTimeAsync(ACTIVE_WINDOW_MS + POLL_INTERVAL_MS);
    const before = run.mock.calls.length;
    win.fire('focus');
    expect(run).toHaveBeenCalledTimes(before + 1);
    doc.visibilityState = 'hidden';
    doc.fire('visibilitychange');
    expect(run).toHaveBeenCalledTimes(before + 1);
    doc.visibilityState = 'visible';
    doc.fire('visibilitychange');
    expect(run).toHaveBeenCalledTimes(before + 2);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(run).toHaveBeenCalledTimes(before + 3);
  });

  it('is paused while dragging, on the interval and on focus', async () => {
    const { run, win, state } = setup();
    state.dragging = true;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2);
    win.fire('focus');
    expect(run).not.toHaveBeenCalled();
    state.dragging = false;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('stop() removes every listener and the timer', async () => {
    const { run, win, doc, stop } = setup();
    stop();
    expect(win.count()).toBe(0);
    expect(doc.count()).toBe(0);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    expect(run).not.toHaveBeenCalled();
  });
});

// RQ-0022: the live mode. `answer` stands in for the server: each run settles
// after `holdMs` with the given outcome, and `live` is what the last answer said.
describe('sync controller, live mode', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function live(opts: { live: boolean; holdMs?: number; outcome?: () => boolean }) {
    const doc = Object.assign(fakeTarget(), { visibilityState: 'visible' });
    const win = fakeTarget();
    const env: SyncEnv = { doc, win, now: () => Date.now() };
    const state = { dragging: false, live: opts.live };
    const modes: SyncMode[] = [];
    const wakes = new Set<() => void>();
    const abort = vi.fn();
    const background = vi.fn();
    const run = (mode: SyncMode) => {
      modes.push(mode);
      if (opts.holdMs === 0) return Promise.resolve(opts.outcome ? opts.outcome() : true);
      return new Promise<boolean>((resolve) =>
        setTimeout(() => resolve(opts.outcome ? opts.outcome() : true), opts.holdMs ?? 1_000),
      );
    };
    const stop = startSyncController({
      run,
      isDragging: () => state.dragging,
      isLive: () => state.live,
      abort,
      background,
      subscribe: (wake) => {
        wakes.add(wake);
        return () => wakes.delete(wake);
      },
      env,
    });
    const wake = () => wakes.forEach((w) => w());
    return { doc, win, state, modes, abort, background, stop, wake, wakes };
  }

  it('alone, stays on the 15 s poll and never asks the server to hold', async () => {
    const h = live({ live: false, holdMs: 50 });
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 4);
    expect(h.modes).toEqual(['poll', 'poll', 'poll', 'poll']);
  });

  it('asks again as soon as each live answer arrives', async () => {
    const h = live({ live: true, holdMs: 1_000 });
    h.wake();
    expect(h.modes).toEqual(['live']);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(h.modes).toEqual(['live', 'live', 'live', 'live', 'live', 'live']);
  });

  it('enters live mode from a poll whose answer said live, and leaves it when one says not', async () => {
    const h = live({ live: false, holdMs: 100 });
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(h.modes).toEqual(['poll']);
    h.state.live = true; // what the poll's answer will say
    await vi.advanceTimersByTimeAsync(100);
    expect(h.modes).toEqual(['poll', 'live']);
    h.state.live = false;
    await vi.advanceTimersByTimeAsync(100);
    expect(h.modes).toEqual(['poll', 'live']);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(h.modes).toEqual(['poll', 'live', 'poll']);
  });

  it('never has two requests in flight, even when the tick fires during a held one', async () => {
    const h = live({ live: true, holdMs: 20_000 });
    h.wake();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    h.win.fire('focus');
    expect(h.modes).toEqual(['live']);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(h.modes).toEqual(['live', 'live']);
  });

  it('backs off 2, 4, 8, then 15 s after failures, and resets on success', async () => {
    let fail = true;
    // One success, then failing again: the success resets the back-off.
    const outcome = () => {
      const ok = !fail;
      fail = true;
      return ok;
    };
    const h = live({ live: true, holdMs: 0, outcome });
    h.wake();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.modes).toHaveLength(1);
    for (const [i, delay] of [...LIVE_BACKOFF_MS, 15_000].entries()) {
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(h.modes).toHaveLength(i + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(h.modes).toHaveLength(i + 2);
    }
    const n = h.modes.length;
    fail = false;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(h.modes).toHaveLength(n + 2);
    await vi.advanceTimersByTimeAsync(LIVE_BACKOFF_MS[0]);
    expect(h.modes).toHaveLength(n + 3);
    h.stop();
  });

  it('stops chaining while dragging and resumes when the drag ends', async () => {
    const h = live({ live: true, holdMs: 500 });
    h.wake();
    h.state.dragging = true;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(h.modes).toEqual(['live']);
    h.state.dragging = false;
    h.wake();
    expect(h.modes).toEqual(['live', 'live']);
  });

  it('ends the held request when the tab is hidden, and asks nothing until it is back', async () => {
    const h = live({ live: true, holdMs: 500 });
    h.wake();
    h.doc.visibilityState = 'hidden';
    h.doc.fire('visibilitychange');
    expect(h.abort).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2);
    expect(h.modes).toEqual(['live']);
    h.doc.visibilityState = 'visible';
    h.doc.fire('visibilitychange');
    expect(h.modes).toEqual(['live', 'live']);
  });

  it('stops after 5 minutes without activity, in live mode too', async () => {
    const h = live({ live: true, holdMs: 20_000 });
    h.wake();
    await vi.advanceTimersByTimeAsync(ACTIVE_WINDOW_MS + 60_000);
    const n = h.modes.length;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 4);
    expect(h.modes).toHaveLength(n);
    h.win.fire('keydown');
    expect(h.modes).toHaveLength(n + 1);
  });

  it('keeps the background feed on the 15 s tick in live mode', async () => {
    const h = live({ live: true, holdMs: 1_000 });
    h.wake();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2);
    expect(h.background).toHaveBeenCalledTimes(2);
  });

  it('stop() ends the held request and unsubscribes', async () => {
    const h = live({ live: true, holdMs: 1_000 });
    h.wake();
    h.stop();
    expect(h.abort).toHaveBeenCalledTimes(1);
    expect(h.wakes.size).toBe(0);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(h.modes).toEqual(['live']);
  });
});
