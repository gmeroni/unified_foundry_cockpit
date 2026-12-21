// The Monitor feed in the browser: the optimistic queue and how it reconciles.
//
// WHAT THESE PIN: an op shows at once; ops go out one at a time and in order; an
// op that changes nothing is never sent; the server's answer replaces the
// optimistic copy; a refused op is dropped with its reason, takes the queue
// behind it with it, and the feed is fetched again.

import { useEffect } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyMonitorOp, type MonitorFeed, type MonitorOp } from '@/domain/monitor';
import { MonitorFeedProvider, MonitorSaveStatus } from './monitorFeed';
import { useMonitorFeed, type MonitorFeedState } from './monitorFeedClient';

const base = (): MonitorFeed => ({
  projects: [],
  projectNames: [],
  planLinks: [],
  tagRules: [],
  deliveryConfig: { mdPerSp: 1 },
  burnArchive: [],
});

const fetchMock = vi.fn<typeof fetch>();
let latest: MonitorFeedState | null = null;

/** Hands the hook's value to the test after each render (an effect, so render stays pure). */
function Probe() {
  const value = useMonitorFeed();
  useEffect(() => {
    latest = value;
  });
  return null;
}

function mount(initial: MonitorFeed | null = base()) {
  return render(
    <MonitorFeedProvider initial={initial}>
      <Probe />
      <MonitorSaveStatus />
    </MonitorFeedProvider>,
  );
}

const state = (): MonitorFeedState => {
  if (latest === null) throw new Error('not mounted');
  return latest;
};

const apply = (op: MonitorOp) =>
  act(() => {
    state().apply(op);
  });

/** A response the test resolves when it chooses. */
function deferred() {
  let resolve!: (r: Response) => void;
  const promise = new Promise<Response>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

beforeEach(() => {
  latest = null;
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('MonitorFeedProvider', () => {
  it('reads the feed when it starts with none', async () => {
    fetchMock.mockResolvedValue(Response.json(base()));
    mount(null);
    expect(state().status).toBe('loading');
    await waitFor(() => expect(state().status).toBe('ready'));
    expect(state().feed).toEqual(base());
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/monitor');
  });

  it('shows an op at once and sends it once, then takes the stored answer', async () => {
    const answer = deferred();
    fetchMock.mockReturnValueOnce(answer.promise);
    mount();
    const op: MonitorOp = { op: 'tagRule.set', tag: 'Admin', projectName: null };
    apply(op);
    expect(state().feed?.tagRules).toEqual([{ tag: 'Admin', projectName: null }]);
    expect(state().saving).toBe(true);
    expect(screen.getByText('Saving…')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual(op);

    // The server's spelling wins over the optimistic one.
    const stored = { ...base(), tagRules: [{ tag: 'ADMIN', projectName: null }] };
    await act(async () => answer.resolve(Response.json(stored)));
    await waitFor(() => expect(state().saving).toBe(false));
    expect(state().feed).toEqual(stored);
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('sends ops one at a time, in order, keeping the later ones applied meanwhile', async () => {
    const first = deferred();
    const second = deferred();
    fetchMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    mount();
    const a: MonitorOp = { op: 'archive.add', projectName: 'Lumen' };
    const b: MonitorOp = { op: 'config.set', mdPerSp: 0.5 };
    apply(a);
    apply(b);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(state().feed?.burnArchive).toEqual([{ projectName: 'Lumen' }]);
    expect(state().feed?.deliveryConfig).toEqual({ mdPerSp: 0.5 });

    // The first answer knows nothing of b; b is still shown over it.
    await act(async () => first.resolve(Response.json(applyMonitorOp(base(), a))));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(state().feed?.deliveryConfig).toEqual({ mdPerSp: 0.5 });
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual(b);

    await act(async () =>
      second.resolve(Response.json(applyMonitorOp(applyMonitorOp(base(), a), b))),
    );
    await waitFor(() => expect(state().saving).toBe(false));
    expect(state().feed?.burnArchive).toEqual([{ projectName: 'Lumen' }]);
  });

  it('never sends an op that changes nothing', () => {
    mount({ ...base(), burnArchive: [{ projectName: 'Lumen' }] });
    apply({ op: 'archive.add', projectName: 'lumen' });
    apply({ op: 'config.set', mdPerSp: 1 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state().saving).toBe(false);
  });

  it('drops a refused op and the queue behind it, says why, and reads the feed again', async () => {
    const refused = deferred();
    fetchMock
      .mockReturnValueOnce(refused.promise)
      .mockResolvedValueOnce(Response.json({ ...base(), deliveryConfig: { mdPerSp: 3 } }));
    mount();
    apply({ op: 'config.set', mdPerSp: 0.5 });
    apply({ op: 'archive.add', projectName: 'Lumen' });

    await act(async () => refused.resolve(Response.json({ error: 'x' }, { status: 403 })));
    await waitFor(() => expect(state().feed?.deliveryConfig).toEqual({ mdPerSp: 3 }));
    expect(state().saveError?.code).toBe('forbidden');
    expect(state().feed?.burnArchive).toEqual([]);
    // One POST, one GET: the archive op behind the refusal was never sent.
    expect(fetchMock.mock.calls.map(([, init]) => init?.method ?? 'GET')).toEqual(['POST', 'GET']);
    expect(screen.getByText('Not saved')).toBeTruthy();

    act(() => state().dismissSaveError());
    expect(state().saveError).toBeNull();
  });

  it('reports a network failure as such, not as a refusal', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValue(Response.json(base()));
    mount();
    apply({ op: 'config.set', mdPerSp: 2 });
    await waitFor(() => expect(state().saveError?.code).toBe('network'));
  });
});
