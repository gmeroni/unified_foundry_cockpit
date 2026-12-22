// TimeMachinePage over a stubbed fetch: the list under "Now", the summary of a
// picked version, Restore for writers only, the confirm, the toast with
// "Undo restore", refusals, and the failure state. Invented data.

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TlAccess, TlBoardVersionMeta, TlRestoreResult } from '@/domain/timelines';
import { WorkspaceProvider, createWorkspaceStore } from '@/state/timelines';
import { fakeServer, leaf, payloadOf, row, WRITE } from '@/state/timelines/testkit';
import { TimelinesAccessContext } from '../hooks/accessContext';
import { TlToasts } from '../ui/TlToasts';
import { TimeMachinePage } from './TimeMachinePage';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const READ: TlAccess = { ...WRITE, level: 'read' };

const version = (over: Partial<TlBoardVersionMeta>): TlBoardVersionMeta => ({
  id: 'version-0001',
  boardId: 'b1',
  rev: 3,
  takenAt: '2026-03-04T08:30:00.000Z',
  actor: 'u2',
  actorName: 'Person B',
  reason: 'session',
  rowCount: 2,
  ...over,
});

const SUMMARY = {
  version: version({}),
  rows: { added: [{ id: 'x', num: 4, name: 'Quay wall' }], removed: [], changed: [] },
  deps: { added: 0, removed: 0, changed: 0 },
  links: { added: [], removed: [] },
  boardFields: [],
};

interface Opts {
  access?: TlAccess;
  versions?: TlBoardVersionMeta[];
  listStatus?: number;
  restore?: () => Response;
}

async function mount(o: Opts = {}) {
  const server = fakeServer(
    payloadOf([row({ id: 'g', level: 1, num: 1 }), leaf('a', 'g', 0, 3, { num: 2, name: 'Pier' })]),
  );
  const posts: string[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/restore')) {
      posts.push(url);
      expect(JSON.parse(String(init?.body))).toEqual({ opId: expect.any(String) });
      return (
        o.restore?.() ??
        new Response(
          JSON.stringify({
            rev: 9,
            applied: 3,
            refused: [],
            undoVersionId: 'version-undo',
            replayed: false,
          } satisfies TlRestoreResult),
          { status: 200 },
        )
      );
    }
    if (url.endsWith('/versions')) {
      if (o.listStatus) return new Response('{}', { status: o.listStatus });
      return new Response(JSON.stringify({ versions: o.versions ?? [version({})] }), {
        status: 200,
      });
    }
    if (url.includes('/versions/')) return new Response(JSON.stringify(SUMMARY), { status: 200 });
    return new Response(JSON.stringify(server.board), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  const ws = createWorkspaceStore({ api: server.api });
  await ws.getState().load();
  render(
    <TimelinesAccessContext.Provider value={o.access ?? WRITE}>
      <WorkspaceProvider store={ws}>
        <TlToasts context={{ signIn: () => {} }}>
          <TimeMachinePage boardId="b1" />
        </TlToasts>
      </WorkspaceProvider>
    </TimelinesAccessContext.Provider>,
  );
  return { fetchMock, posts };
}

describe('TimeMachinePage', () => {
  it('lists versions by day under Now, and summarises the one picked', async () => {
    await mount();
    expect(await screen.findByText("Before Person B's edits")).toBeInTheDocument();
    expect(screen.getByText('Now')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Wednesday 4 March' }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Before Person B's edits/ }));
    expect(screen.getByRole('button', { name: /Before Person B's edits/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(await screen.findByText('Brings back 1 row')).toBeInTheDocument();
    expect(screen.getByText(/#4 Quay wall/)).toBeInTheDocument();
  });

  it('says so when there are no versions yet', async () => {
    await mount({ versions: [] });
    expect(await screen.findByText('No versions yet')).toBeInTheDocument();
  });

  it('gives a reader the summary but no Restore button', async () => {
    const { posts } = await mount({ access: READ });
    await userEvent.click(await screen.findByRole('button', { name: /Before Person B's edits/ }));
    expect(await screen.findByText('Brings back 1 row')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Restore this version' })).not.toBeInTheDocument();
    expect(screen.getByText(/Restoring needs edit access/)).toBeInTheDocument();
    expect(posts).toEqual([]);
  });

  it('asks before restoring, naming the date, then restores and offers Undo restore', async () => {
    const { posts } = await mount();
    await userEvent.click(await screen.findByRole('button', { name: /Before Person B's edits/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Restore this version' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText(/Every change made to this board since then is reverted/),
    ).toBeInTheDocument();
    expect(posts).toEqual([]);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Restore' }));
    await waitFor(() =>
      expect(posts).toEqual(['/api/timelines/boards/b1/versions/version-0001/restore']),
    );
    // Said twice: in the toast and in the page's outcome, which links back to the board.
    expect(await screen.findAllByText(/Restored the board to .* 09:30\./)).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Back to the board' })).toHaveAttribute(
      'href',
      '/timelines/b1',
    );
    // Offered twice too: the toast's lasts 8 seconds, the outcome's stays.
    expect(screen.getAllByRole('button', { name: 'Undo restore' })).toHaveLength(2);
    fireEvent.click(
      within(screen.getByRole('status', { name: 'Restore result' })).getByRole('button', {
        name: 'Undo restore',
      }),
    );
    await waitFor(() =>
      expect(posts).toEqual([
        '/api/timelines/boards/b1/versions/version-0001/restore',
        '/api/timelines/boards/b1/versions/version-undo/restore',
      ]),
    );
  });

  it('keeps the Portfolio origin on its links back to the board', async () => {
    window.history.replaceState(null, '', '/timelines/b1/time-machine?from=portfolio');
    await mount();
    expect(await screen.findByRole('link', { name: /←/ })).toHaveAttribute(
      'href',
      '/timelines/b1?from=portfolio',
    );
  });

  it('lists what the restore could not put back', async () => {
    await mount({
      restore: () =>
        new Response(
          JSON.stringify({
            rev: 9,
            applied: 2,
            refused: [{ what: 'Row #4 "Quay wall", owner', reason: 'That person is gone.' }],
            undoVersionId: 'version-undo',
            replayed: false,
          }),
          { status: 200 },
        ),
    });
    await userEvent.click(await screen.findByRole('button', { name: /Before Person B's edits/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Restore this version' }));
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Restore' }),
    );
    expect(
      await screen.findByText('Row #4 "Quay wall", owner: That person is gone.'),
    ).toBeInTheDocument();
  });

  it('says what happened when the restore is refused', async () => {
    await mount({
      restore: () =>
        new Response(JSON.stringify({ error: 'This board is archived.' }), { status: 409 }),
    });
    await userEvent.click(await screen.findByRole('button', { name: /Before Person B's edits/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Restore this version' }));
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Restore' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('This board is archived.');
  });

  it('says the list failed and offers Retry', async () => {
    await mount({ listStatus: 500 });
    expect(await screen.findByText(/The versions did not load/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});
