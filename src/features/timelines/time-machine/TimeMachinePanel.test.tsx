// TimeMachinePanel over a stubbed fetch and a real board store: the list as a graph
// under "Now", the pick and its ghosts, keyboard picking, a stale response, Restore
// for writers only, the confirm, the toast with "Undo restore", refusals, and the
// failure, empty and expiry states. Invented data.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TlAccess, TlBoardVersionMeta, TlRestoreResult } from '@/domain/timelines';
import { BoardProvider, WorkspaceProvider, createWorkspaceStore } from '@/features/timelines/state';
import { leaf, loadedStore, row, WRITE, type Harness } from '@/features/timelines/state/testkit';
import { TimelinesAccessContext } from '../hooks/accessContext';
import { TlToasts } from '../ui/TlToasts';
import { LIST_RELOAD_MS, TimeMachinePanel, type TimeMachinePanelProps } from './TimeMachinePanel';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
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
  restoredToId: null,
  restoredToAt: null,
  ...over,
});

const summaryFor = (v: TlBoardVersionMeta) => ({
  version: v,
  rows: { added: [{ id: 'x', num: 4, name: 'Quay wall' }], removed: [], changed: [] },
  deps: { added: 0, removed: 0, changed: 0 },
  links: { added: [], removed: [] },
  boardFields: [],
  rowDates: [
    {
      rowId: 'a',
      start: '2026-03-02',
      end: '2026-03-06',
      effortTenths: null,
      status: 'not-started',
      pct: 0,
    },
  ],
});

interface Opts {
  access?: TlAccess;
  versions?: () => TlBoardVersionMeta[];
  listStatus?: number;
  restore?: () => Response | Promise<Response>;
  summary?: (id: string) => Promise<Response> | Response;
  props?: Partial<TimeMachinePanelProps>;
  archived?: boolean;
}

async function mount(o: Opts = {}) {
  const h: Harness = await loadedStore(
    [row({ id: 'g', level: 1, num: 1 }), leaf('a', 'g', 0, 3, { num: 2, name: 'Pier' })],
    [],
    o.archived ? { archivedAt: '2026-03-01T00:00:00.000Z' } : {},
  );
  const posts: string[] = [];
  let listCalls = 0;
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
      listCalls += 1;
      if (o.listStatus) return new Response('{}', { status: o.listStatus });
      return new Response(JSON.stringify({ versions: (o.versions ?? (() => [version({})]))() }), {
        status: 200,
      });
    }
    if (url.includes('/versions/')) {
      const id = decodeURIComponent(url.split('/versions/')[1]!);
      if (o.summary) return o.summary(id);
      const v = (o.versions ?? (() => [version({})]))().find((x) => x.id === id) ?? version({ id });
      return new Response(JSON.stringify(summaryFor(v)), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  const ws = createWorkspaceStore({ api: h.server.api });
  await ws.getState().load();
  const props: TimeMachinePanelProps = {
    boardId: 'b1',
    view: 'split',
    expanded: false,
    canExpand: true,
    onExpandedChange: vi.fn(),
    onClose: vi.fn(),
    ...o.props,
  };
  const view = render(
    <TimelinesAccessContext.Provider value={o.access ?? WRITE}>
      <WorkspaceProvider store={ws}>
        <BoardProvider boardId="b1" store={h.store} sync={false}>
          <TlToasts context={{ signIn: () => {} }}>
            <TimeMachinePanel {...props} />
          </TlToasts>
        </BoardProvider>
      </WorkspaceProvider>
    </TimelinesAccessContext.Provider>,
  );
  return { h, props, posts, fetchMock, listCalls: () => listCalls, view };
}

const rowBtn = (re: RegExp | string) => screen.findByRole('button', { name: re });

// Four versions; the restore at 10:00 (Person A) put the board back to v1 and threw v2 away.
const BRANCHED = () => [
  version({ id: 'v4', rev: 4, takenAt: '2026-03-04T11:00:00.000Z', actorName: 'Person C' }),
  version({
    id: 'r3',
    rev: 3,
    takenAt: '2026-03-04T10:00:00.000Z',
    reason: 'restore',
    actorName: 'Person A',
    restoredToId: 'v1',
    restoredToAt: '2026-03-04T08:00:00.000Z',
  }),
  version({ id: 'v2', rev: 2, takenAt: '2026-03-04T09:00:00.000Z', actorName: 'Person B' }),
  version({ id: 'v1', rev: 1, takenAt: '2026-03-04T08:00:00.000Z', actorName: 'Person B' }),
];

describe('TimeMachinePanel', () => {
  it('lists versions as a graph under Now, naming what a restore dropped', async () => {
    await mount({ versions: BRANCHED });
    const nav = await screen.findByRole('navigation', { name: 'Versions' });
    expect(screen.getByRole('complementary', { name: 'Time machine' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Time machine' })).toBeInTheDocument();
    expect(within(nav).getByText('Now')).toBeInTheDocument();
    const buttons = within(nav).getAllByRole('button');
    expect(buttons).toHaveLength(4);
    expect(buttons[0]).toHaveAccessibleName(/Person C/);
    expect(buttons[1]).toHaveAccessibleName(
      /Before Person A's restore.*dropped by Person A's restore$/,
    );
    expect(buttons[2]).toHaveAccessibleName(
      /Before Person B's edits.*dropped by Person A's restore$/,
    );
    expect(buttons[3]).not.toHaveAccessibleName(/dropped/);
    expect(within(nav).getByText(/restored the board to/)).toBeInTheDocument();
  });

  it('previews a picked version on the board', async () => {
    const { h } = await mount();
    await userEvent.click(await rowBtn(/Before Person B's edits/));
    await waitFor(() => expect(h.store.getState().preview?.versionId).toBe('version-0001'));
    const p = h.store.getState().preview!;
    expect(p.when).toMatch(/^\w{3} \d\d:\d\d$/);
    expect([...p.rows.keys()]).toEqual(['a']);
    expect(
      await screen.findByText('Restoring this version brings back 1 row.'),
    ).toBeInTheDocument();
    const footer = screen.getByRole('complementary').querySelector('.tl-tmp__footer')!;
    expect(footer).toHaveTextContent("Before Person B's edits");
    expect(footer).toHaveTextContent('2 rows');
    expect(h.store.getState().baselineRows).toBeNull();
  });

  it('moves the pick with the arrow keys, skipping day and restore rows', async () => {
    const { h } = await mount({ versions: BRANCHED });
    const first = await rowBtn(/Person C/);
    fireEvent.click(first);
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(screen.getByRole('button', { name: /Before Person A's restore/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.keyDown(first, { key: 'End' });
    const oldest = screen.getAllByRole('button', { name: /Before Person B's edits/ })[1]!;
    expect(oldest).toHaveAttribute('aria-pressed', 'true');
    fireEvent.keyDown(first, { key: 'Home' });
    expect(first).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(h.store.getState().preview?.versionId).toBe('v4'));
  });

  it("shows the last pick's summary when responses arrive out of order", async () => {
    const pending = new Map<string, (r: Response) => void>();
    const { h } = await mount({
      versions: BRANCHED,
      summary: (id) =>
        new Promise<Response>((resolve) => {
          pending.set(id, resolve);
        }),
    });
    const a = await rowBtn(/Person C/);
    fireEvent.click(a);
    await waitFor(() => expect(pending.has('v4')).toBe(true));
    fireEvent.click(screen.getAllByRole('button', { name: /Before Person B's edits/ })[1]!);
    await waitFor(() => expect(pending.has('v1')).toBe(true));
    const sumFor = (id: string, num: number) =>
      new Response(
        JSON.stringify({
          ...summaryFor(BRANCHED().find((v) => v.id === id)!),
          rows: { added: [], removed: [], changed: [{ id: 'x', num, name: `Row ${num}` }] },
        }),
        { status: 200 },
      );
    pending.get('v1')!(sumFor('v1', 7));
    await screen.findByText('Restoring this version changes 1 row.');
    await act(async () => {
      pending.get('v4')!(sumFor('v4', 9));
    });
    expect(h.store.getState().preview?.versionId).toBe('v1');
    expect(screen.getByRole('complementary').querySelector('.tl-tmp__footer')).toHaveTextContent(
      'Person B',
    );
  });

  it('clears the pick on Escape and on close', async () => {
    const { h } = await mount();
    const btn = await rowBtn(/Before Person B's edits/);
    await userEvent.click(btn);
    await waitFor(() => expect(h.store.getState().preview).not.toBeNull());
    fireEvent.keyDown(btn, { key: 'Escape' });
    await waitFor(() => expect(h.store.getState().preview).toBeNull());
    expect(btn).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(btn);
    await waitFor(() => expect(h.store.getState().preview).not.toBeNull());
    cleanup();
    expect(h.store.getState().preview).toBeNull();
  });

  it('calls onClose from the Close button', async () => {
    const { props } = await mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Close the time machine' }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("says to switch view in Table view, and still keeps the version's dates", async () => {
    const { h } = await mount({ props: { view: 'table' } });
    await userEvent.click(await rowBtn(/Before Person B's edits/));
    expect(
      await screen.findByText("Switch to Split or Gantt to see this version's dates."),
    ).toBeInTheDocument();
    await waitFor(() => expect(h.store.getState().preview).not.toBeNull());
  });

  it('lets a viewer preview but not restore', async () => {
    const { h, posts } = await mount({ access: READ });
    await userEvent.click(await rowBtn(/Before Person B's edits/));
    expect(
      await screen.findByText('Restoring this version brings back 1 row.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Restore this version/ })).not.toBeInTheDocument();
    expect(
      screen.getByText('You can browse versions. Restoring needs edit access to Project Planning.'),
    ).toBeInTheDocument();
    expect(h.store.getState().preview).not.toBeNull();
    expect(posts).toEqual([]);
  });

  it('says so when the board is archived', async () => {
    await mount({ archived: true });
    await userEvent.click(await rowBtn(/Before Person B's edits/));
    expect(
      await screen.findByText('This board is archived. Restore it from the board menu first.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Restore this version/ })).not.toBeInTheDocument();
  });

  it('restores after a confirm, offers Undo restore, and clears the pick', async () => {
    const { h, posts } = await mount();
    await userEvent.click(await rowBtn(/Before Person B's edits/));
    await screen.findByText('Restoring this version brings back 1 row.');
    await userEvent.click(await rowBtn('Restore this version…'));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText(/Every change made to this board since then is reverted/),
    ).toBeInTheDocument();
    expect(posts).toEqual([]);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Restore' }));
    await waitFor(() =>
      expect(posts).toEqual(['/api/timelines/boards/b1/versions/version-0001/restore']),
    );
    const status = await screen.findByRole('status', { name: 'Restore result' });
    expect(status).toHaveTextContent(/Restored the board to .* 09:30\./);
    expect(screen.getAllByRole('button', { name: 'Undo restore' })).toHaveLength(2);
    expect(h.store.getState().preview).toBeNull();
    fireEvent.click(within(status).getByRole('button', { name: 'Undo restore' }));
    await waitFor(() =>
      expect(posts).toEqual([
        '/api/timelines/boards/b1/versions/version-0001/restore',
        '/api/timelines/boards/b1/versions/version-undo/restore',
      ]),
    );
  });

  it('ignores a second Undo restore while one is in flight', async () => {
    let calls = 0;
    let release: (r: Response) => void = () => {};
    const ok = () =>
      new Response(
        JSON.stringify({
          rev: 9,
          applied: 3,
          refused: [],
          undoVersionId: 'version-undo',
          replayed: false,
        } satisfies TlRestoreResult),
        { status: 200 },
      );
    const { posts } = await mount({
      restore: () => {
        calls += 1;
        return calls === 1 ? ok() : new Promise<Response>((resolve) => (release = resolve));
      },
    });
    await userEvent.click(await rowBtn(/Before Person B's edits/));
    await screen.findByText('Restoring this version brings back 1 row.');
    await userEvent.click(await rowBtn('Restore this version…'));
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Restore' }),
    );
    const status = await screen.findByRole('status', { name: 'Restore result' });
    // Both Undo buttons hold the first render's closure, where `busy` is stale; two clicks
    // inside one act() reach `restore` before React re-renders.
    const [toastUndo] = screen.getAllByRole('button', { name: 'Undo restore' });
    const panelUndo = within(status).getByRole('button', { name: 'Undo restore' });
    act(() => {
      fireEvent.click(toastUndo!);
      fireEvent.click(panelUndo);
    });
    await waitFor(() => expect(posts).toHaveLength(2));
    release(ok());
    await waitFor(() => expect(posts).toHaveLength(2));
  });

  it('clears the last outcome when a new restore starts, so a failure stands alone', async () => {
    let calls = 0;
    await mount({
      restore: () => {
        calls += 1;
        return calls === 1
          ? new Response(
              JSON.stringify({
                rev: 9,
                applied: 3,
                refused: [],
                undoVersionId: 'version-undo',
                replayed: false,
              }),
              { status: 200 },
            )
          : new Response(JSON.stringify({ error: 'This board is archived.' }), { status: 409 });
      },
    });
    await userEvent.click(await rowBtn(/Before Person B's edits/));
    await screen.findByText('Restoring this version brings back 1 row.');
    await userEvent.click(await rowBtn('Restore this version…'));
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Restore' }),
    );
    const status = await screen.findByRole('status', { name: 'Restore result' });
    fireEvent.click(within(status).getByRole('button', { name: 'Undo restore' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This board is archived.');
    expect(screen.queryByRole('status', { name: 'Restore result' })).not.toBeInTheDocument();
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
    await userEvent.click(await rowBtn(/Before Person B's edits/));
    await screen.findByText('Restoring this version brings back 1 row.');
    await userEvent.click(await rowBtn('Restore this version…'));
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
    await userEvent.click(await rowBtn(/Before Person B's edits/));
    await screen.findByText('Restoring this version brings back 1 row.');
    await userEvent.click(await rowBtn('Restore this version…'));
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

  it('says so when there are no versions yet', async () => {
    await mount({ versions: () => [] });
    expect(await screen.findByText('No versions yet')).toBeInTheDocument();
  });

  it('shows the detail beside the list when expanded, and collapses on request', async () => {
    const { props } = await mount({ props: { expanded: true } });
    await userEvent.click(await rowBtn(/Before Person B's edits/));
    const pane = await screen.findByRole('region', { name: 'Selected version' });
    expect(await within(pane).findByText('Brings back 1 row')).toBeInTheDocument();
    expect(within(pane).getByText(/#4 Quay wall/)).toBeInTheDocument();
    expect(screen.getByRole('complementary').querySelector('.tl-tmp__footer')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Collapse the time machine' }));
    expect(props.onExpandedChange).toHaveBeenCalledWith(false);
  });

  it('offers no expand button when the board cannot keep 960 px', async () => {
    await mount({ props: { canExpand: false } });
    await screen.findByRole('navigation', { name: 'Versions' });
    expect(
      screen.queryByRole('button', { name: /Expand the time machine/ }),
    ).not.toBeInTheDocument();
  });

  it('clears a pick that left the list, and says so', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let current = BRANCHED();
    const { h } = await mount({ versions: () => current });
    fireEvent.click(await rowBtn(/Person C/));
    await waitFor(() => expect(h.store.getState().preview?.versionId).toBe('v4'));
    current = current.filter((v) => v.id !== 'v4');
    act(() => h.store.setState({ rev: h.store.getState().rev + 1 }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LIST_RELOAD_MS + 50);
    });
    expect(await screen.findByText('That version is older than 30 days now.')).toBeInTheDocument();
    await waitFor(() => expect(h.store.getState().preview).toBeNull());
  });

  it('reloads the list when the board revision moves, at most every 5 s', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { h, listCalls } = await mount();
    await screen.findByRole('navigation', { name: 'Versions' });
    expect(listCalls()).toBe(1);
    act(() => h.store.setState({ rev: h.store.getState().rev + 1 }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(listCalls()).toBe(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LIST_RELOAD_MS);
    });
    expect(listCalls()).toBe(2);
  });
});
