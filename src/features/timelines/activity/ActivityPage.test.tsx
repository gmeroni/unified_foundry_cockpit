// ActivityPage over a stubbed fetch: the h1 count, coalesced lines, the row
// filter's request, the empty state and the error state with Retry.

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceProvider, createWorkspaceStore } from '@/features/timelines/state';
import { fakeServer, leaf, payloadOf, row } from '@/features/timelines/state/testkit';
import { ActivityPage } from './ActivityPage';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const iso = (d: Date) => d.toISOString();
const now = new Date();

function entry(minutesAgo: number, to: number, from: number, seq: number) {
  return {
    rev: 100 - seq,
    seq,
    at: iso(new Date(now.getTime() - minutesAgo * 60_000)),
    opId: `o${seq}`,
    actor: 'u2',
    actorName: 'Person B',
    entity: 'row',
    entityId: 'a',
    op: 'update',
    fields: { pct: { from, to } },
    after: null,
  };
}

async function mount(activity: () => Response) {
  const server = fakeServer(
    payloadOf([
      row({ id: 'g', level: 1, num: 1 }),
      leaf('a', 'g', 0, 3, { num: 2, name: 'Quay wall' }),
    ]),
  );
  const fetchMock = vi.fn(async (url: string) => {
    if (url.includes('/activity')) return activity();
    if (url.endsWith('/access')) {
      return new Response(
        JSON.stringify({ level: 'write', cockpit: true, admin: false, sub: 'u1' }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify(server.board), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  const ws = createWorkspaceStore({ api: server.api });
  await ws.getState().load();
  render(
    <WorkspaceProvider store={ws}>
      <ActivityPage boardId="b1" />
    </WorkspaceProvider>,
  );
  return fetchMock;
}

describe('ActivityPage', () => {
  it('lists coalesced changes under a counted heading', async () => {
    await mount(
      () =>
        new Response(
          JSON.stringify({ entries: [entry(1, 60, 20, 2), entry(3, 20, 0, 1)], nextCursor: null }),
          { status: 200 },
        ),
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: '1 change in the last 7 days' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/changed % done on/)).toBeInTheDocument();
    expect(screen.getByText('0%')).toBeInTheDocument();
    expect(screen.getByText('60%')).toBeInTheDocument();
  });

  it('asks for one row when the row filter is set', async () => {
    const fetchMock = await mount(
      () => new Response(JSON.stringify({ entries: [], nextCursor: null }), { status: 200 }),
    );
    expect(await screen.findByText('No changes in this range')).toBeInTheDocument();
    await screen.findByRole('option', { name: '#2 Quay wall' });
    fireEvent.change(screen.getByRole('combobox', { name: 'Row' }), { target: { value: 'a' } });
    await waitFor(() =>
      expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('/activity?row=a'))).toBe(true),
    );
    expect(window.location.search).toContain('row=a');
  });

  it('keeps ?from= on the way back to the plan, through a filter change', async () => {
    window.history.replaceState(null, '', '/timelines/b1/activity?from=portfolio');
    await mount(
      () =>
        new Response(JSON.stringify({ entries: [entry(1, 60, 20, 2)], nextCursor: null }), {
          status: 200,
        }),
    );
    expect(await screen.findByRole('link', { name: /\u2190/ })).toHaveAttribute(
      'href',
      '/timelines/b1?from=portfolio',
    );
    await screen.findByText(/changed % done on/);
    expect(document.querySelector('a[href^="/timelines/b1?row="]')).toHaveAttribute(
      'href',
      '/timelines/b1?row=a&from=portfolio',
    );
    await screen.findByRole('option', { name: '#2 Quay wall' });
    fireEvent.change(screen.getByRole('combobox', { name: 'Row' }), { target: { value: 'a' } });
    expect(new URLSearchParams(window.location.search).get('from')).toBe('portfolio');
  });

  it('a plan reached without an origin goes back with none', async () => {
    await mount(
      () => new Response(JSON.stringify({ entries: [], nextCursor: null }), { status: 200 }),
    );
    expect(await screen.findByRole('link', { name: /\u2190/ })).toHaveAttribute(
      'href',
      '/timelines/b1',
    );
  });

  it('says what happened on a failure and offers Retry', async () => {
    let fail = true;
    await mount(() =>
      fail
        ? new Response('', { status: 500 })
        : new Response(JSON.stringify({ entries: [], nextCursor: null }), { status: 200 }),
    );
    expect(await screen.findByText(/The activity did not load/)).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No changes in this range')).toBeInTheDocument();
  });

  it('shows a time machine restore as one line (RQ-0004)', async () => {
    const at = iso(new Date(now.getTime() - 60_000));
    const restoreEntry = (seq: number, entityId: string) => ({
      ...entry(1, 0, 0, seq),
      at,
      opId: 'restore-v1.op-abcdefgh',
      restoredTo: '2026-03-04T08:30:00.000Z',
      entityId,
      op: 'delete',
      fields: {},
    });
    await mount(
      () =>
        new Response(
          JSON.stringify({
            entries: [restoreEntry(2, 'a'), restoreEntry(1, 'g')],
            nextCursor: null,
          }),
          { status: 200 },
        ),
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: '1 change in the last 7 days' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/restored the board to \S+ 09:30/)).toBeInTheDocument();
  });

  it('shows Show older changes when a next page exists', async () => {
    await mount(
      () =>
        new Response(JSON.stringify({ entries: [entry(1, 60, 20, 1)], nextCursor: '1:1' }), {
          status: 200,
        }),
    );
    // The 7-day range pages on until the cut-off or the end; with a stuck cursor it stops at the cap.
    expect(await screen.findByRole('button', { name: 'Show older changes' })).toBeInTheDocument();
  });
});
