// The React side: providers, selector hooks, the sync hook's wiring and the
// view-prefs hook. A .tsx file so the jsdom project picks it up (vitest.config.ts
// chooses the environment by extension).

import { act, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardProvider } from './BoardProvider';
import { createEventBus } from './events';
import { loadedStore, leaf, row } from './testkit';
import { useBoard } from './useBoard';
import { useBoardSync } from './useBoardSync';
import { useTimelinesEvents } from './events';
import { useViewPrefs } from './useViewPrefs';
import { POLL_INTERVAL_MS } from './syncController';
import type { SyncEnv } from './syncController';
import type { PrefsStorage } from './viewPrefs';

const rows = () => [
  row({ id: 'g', level: 1, num: 1 }),
  leaf('a', 'g', 0, 2, { num: 2, name: 'Quay wall' }),
];

function Probe() {
  const n = useBoard((s) => s.rows.size);
  const status = useBoard((s) => s.status);
  return (
    <p>
      {status}:{n}
    </p>
  );
}

describe('BoardProvider and useBoard', () => {
  it('renders from the store and re-renders on change', async () => {
    const h = await loadedStore(rows());
    render(
      <BoardProvider boardId="b1" store={h.store} sync={false}>
        <Probe />
      </BoardProvider>,
    );
    expect(screen.getByText('ready:2')).toBeInTheDocument();
    act(() => {
      h.store.getState().addRow({ parentId: 'g', level: 2 });
    });
    expect(screen.getByText('ready:3')).toBeInTheDocument();
    await vi.waitFor(() => expect(h.store.getState().save.pending).toBe(0));
  });

  it('useBoard outside a provider says so', () => {
    expect(() => renderHook(() => useBoard((s) => s.status))).toThrow(/BoardProvider/);
  });
});

describe('useTimelinesEvents', () => {
  it('calls the latest handler and unsubscribes on unmount', () => {
    const bus = createEventBus();
    const seen: string[] = [];
    const { rerender, unmount } = renderHook(
      ({ tag }) => useTimelinesEvents((e) => seen.push(`${tag}:${e.kind}`), bus),
      { initialProps: { tag: 'one' } },
    );
    bus.emit({ kind: 'saved' });
    rerender({ tag: 'two' });
    bus.emit({ kind: 'saved' });
    unmount();
    bus.emit({ kind: 'saved' });
    expect(seen).toEqual(['one:saved', 'two:saved']);
  });
});

describe('useBoardSync', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function envOf(): SyncEnv {
    const none = { addEventListener: () => undefined, removeEventListener: () => undefined };
    return { doc: { ...none, visibilityState: 'visible' }, win: none, now: () => Date.now() };
  }

  it('polls the store feed on the interval and not while dragging', async () => {
    const h = await loadedStore(rows());
    let polled = 0;
    h.server.onChanges = () => {
      polled += 1;
      return { rev: 1, reset: false, changes: [] };
    };
    const env = envOf();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <BoardProvider boardId="b1" store={h.store} sync={false}>
        {children}
      </BoardProvider>
    );
    renderHook(() => useBoardSync(env), { wrapper });
    // One request at once (RQ-0022: presence on arrival), then the interval.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(polled).toBe(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    });
    expect(polled).toBe(2);
    act(() => h.store.getState().setDragging(true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2);
    });
    expect(polled).toBe(2);
    act(() => h.store.getState().setDragging(false));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    });
    expect(polled).toBe(3);
  });
});

describe('useViewPrefs', () => {
  function storage(
    initial: Record<string, string> = {},
  ): PrefsStorage & { data: Record<string, string> } {
    const data = { ...initial };
    return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
  }

  it('reads validated stored prefs, writes on update, and lets the URL filter win', () => {
    const s = storage({ 'tl:u1:b1': JSON.stringify({ zoom: 99, filter: { owners: ['p1'] } }) });
    const { result } = renderHook(() =>
      useViewPrefs('u1', 'b1', { storage: s, urlParams: new URLSearchParams('q=pier') }),
    );
    expect(result.current.prefs.zoom).toBe(8);
    expect(result.current.prefs.filter).toEqual({ text: 'pier' });
    act(() => result.current.update({ view: 'gantt', zoom: 2 }));
    expect(result.current.prefs).toMatchObject({ view: 'gantt', zoom: 2 });
    expect(JSON.parse(s.data['tl:u1:b1'])).toMatchObject({ view: 'gantt', zoom: 2 });
    act(() => result.current.reset());
    expect(result.current.prefs.view).toBe('split');
  });

  it('uses defaults and writes nothing before the user is known', () => {
    const s = storage();
    const { result } = renderHook(() => useViewPrefs('', 'b1', { storage: s }));
    act(() => result.current.update({ zoom: 3 }));
    expect(Object.keys(s.data)).toHaveLength(0);
  });
});
