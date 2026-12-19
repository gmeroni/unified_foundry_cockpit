// The polling rules: interval, visibility, the 5-minute activity window, focus
// refresh and the pause while dragging. A fake document and fake timers; no
// React and no jsdom.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTIVE_WINDOW_MS, POLL_INTERVAL_MS, startSyncController } from './syncController';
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
