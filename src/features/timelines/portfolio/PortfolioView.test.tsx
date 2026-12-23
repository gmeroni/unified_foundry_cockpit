// PortfolioView over a stubbed fetch: one summary bar per board, filters,
// collapse persisted per user, read-only (no editors, no draggable).

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceProvider, createWorkspaceStore } from '@/features/timelines/state';
import { fakeServer, payloadOf } from '@/features/timelines/state/testkit';
import { PortfolioView } from './PortfolioView';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const r = (id: string, boardId: string, over: Record<string, unknown> = {}) => ({
  id,
  boardId,
  parentId: null,
  level: 1,
  position: 1000,
  num: 1,
  name: id,
  ownerId: null,
  coOwnerId: null,
  status: 'not-started',
  statusOverride: null,
  start: null,
  end: null,
  pct: 0,
  milestone: false,
  ...over,
});

const portfolio = {
  boards: [
    {
      id: 'b1',
      name: 'Harbour Intake',
      leadId: null,
      position: 1000,
      archived: false,
      workingDays: 31,
    },
    {
      id: 'b2',
      name: 'Pier Works',
      leadId: null,
      position: 2000,
      archived: false,
      workingDays: 31,
    },
  ],
  rows: [
    r('Foundations', 'b1'),
    r('Quay wall', 'b1', {
      parentId: 'Foundations',
      level: 2,
      num: 2,
      start: '2026-03-02',
      end: '2026-03-06',
      status: 'in-progress',
      pct: 40,
    }),
    r('Decking', 'b2'),
    r('Rail', 'b2', {
      parentId: 'Decking',
      level: 2,
      num: 2,
      start: '2026-04-01',
      end: '2026-04-10',
    }),
  ],
  deps: [],
};

async function mount(sub = 'u1') {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.endsWith('/access')
        ? new Response(JSON.stringify({ level: 'read', cockpit: false, admin: false, sub }), {
            status: 200,
          })
        : new Response(JSON.stringify(portfolio), { status: 200 }),
    ),
  );
  const server = fakeServer(payloadOf([]));
  const ws = createWorkspaceStore({ api: server.api });
  await ws.getState().load();
  return render(
    <WorkspaceProvider store={ws}>
      <PortfolioView />
    </WorkspaceProvider>,
  );
}

describe('PortfolioView', () => {
  it('draws one summary row per board with its groups and items beneath', async () => {
    await mount();
    const table = await screen.findByRole('table', { name: 'Portfolio timeline' });
    expect(table).toHaveTextContent('Harbour Intake');
    expect(table).toHaveTextContent('Pier Works');
    expect(table).toHaveTextContent('Quay wall');
  });

  it('opens a board with ?from=portfolio, so its back link returns here', async () => {
    await mount();
    await screen.findByRole('table', { name: 'Portfolio timeline' });
    expect(screen.getByRole('link', { name: 'Harbour Intake' })).toHaveAttribute(
      'href',
      '/timelines/b1?from=portfolio',
    );
    expect(screen.getByRole('link', { name: 'Pier Works' })).toHaveAttribute(
      'href',
      '/timelines/b2?from=portfolio',
    );
  });

  it('is read-only: nothing draggable and no text inputs in the grid', async () => {
    const { container } = await mount();
    await screen.findByRole('table', { name: 'Portfolio timeline' });
    expect(container.querySelector('[draggable="true"]')).toBeNull();
    expect(container.querySelector('.tl-pf input[type="text"]')).toBeNull();
  });

  it('collapses a board and remembers it for the user', async () => {
    await mount();
    await screen.findByText('Quay wall');
    fireEvent.click(screen.getByRole('button', { name: 'Harbour Intake, collapse board' }));
    await waitFor(() => expect(screen.queryByText('Quay wall')).toBeNull());
    expect(window.localStorage.getItem('tl:u1:prefs')).toContain('b1');
    expect(screen.getByRole('button', { name: 'Harbour Intake, expand board' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  // Each test signs in as its own user: the prefs cell is cached per sub for the module's life.
  describe('Show levels', () => {
    const level = (n: number) => screen.getByRole('button', { name: `Show level ${n}` });
    const kinds = (container: HTMLElement) =>
      [...container.querySelectorAll('.tl-pf__row')].map((el) =>
        el.classList.contains('tl-pf__row--board')
          ? 'board'
          : el.classList.contains('tl-pf__row--group')
            ? 'group'
            : 'item',
      );

    it('level 1 leaves only boards, level 2 adds groups, level 3 shows everything', async () => {
      const { container } = await mount('lv-a');
      await screen.findByText('Quay wall');
      expect(level(3)).toHaveAttribute('aria-pressed', 'true');

      fireEvent.click(level(1));
      await waitFor(() => expect(kinds(container)).toEqual(['board', 'board']));
      expect(level(1)).toHaveAttribute('aria-pressed', 'true');
      expect(level(3)).toHaveAttribute('aria-pressed', 'false');

      fireEvent.click(level(2));
      await waitFor(() => expect(kinds(container)).toEqual(['board', 'group', 'board', 'group']));
      expect(screen.queryByText('Quay wall')).toBeNull();
      expect(level(2)).toHaveAttribute('aria-pressed', 'true');

      fireEvent.click(level(3));
      await waitFor(() =>
        expect(kinds(container)).toEqual(['board', 'group', 'item', 'board', 'group', 'item']),
      );
    });

    it('a group chevron after a level press opens that group and clears the pressed level', async () => {
      await mount('lv-b');
      await screen.findByText('Quay wall');
      fireEvent.click(level(2));
      await waitFor(() => expect(screen.queryByText('Quay wall')).toBeNull());
      const chevron = screen.getByRole('button', { name: 'Foundations, expand group' });
      expect(chevron).toHaveAttribute('aria-expanded', 'false');

      fireEvent.click(chevron);
      await screen.findByText('Quay wall');
      expect(screen.queryByText('Rail')).toBeNull();
      expect(screen.getByRole('button', { name: 'Foundations, collapse group' })).toHaveAttribute(
        'aria-expanded',
        'true',
      );
      for (const n of [1, 2, 3]) expect(level(n)).toHaveAttribute('aria-pressed', 'false');
    });

    it('keeps the chosen level across a remount, through portfolioCollapsed', async () => {
      const first = await mount('lv-c');
      await screen.findByText('Quay wall');
      fireEvent.click(level(1));
      await waitFor(() => expect(screen.queryByText('Foundations')).toBeNull());
      const stored = window.localStorage.getItem('tl:lv-c:prefs') ?? '{}';
      expect(JSON.parse(stored)).toMatchObject({
        portfolioCollapsed: expect.arrayContaining(['b1', 'Foundations', 'b2', 'Decking']),
      });
      first.unmount();

      const opensAtLevel1 = async () => {
        await screen.findByRole('table', { name: 'Portfolio timeline' });
        await waitFor(() => expect(level(1)).toHaveAttribute('aria-pressed', 'true'));
        expect(screen.queryByText('Foundations')).toBeNull();
        expect(screen.getByText('Harbour Intake')).toBeInTheDocument();
      };
      const second = await mount('lv-c');
      await opensAtLevel1();
      second.unmount();

      // A reload: a user with no cached cell reads the stored record from localStorage.
      window.localStorage.setItem('tl:lv-d:prefs', stored);
      await mount('lv-d');
      await opensAtLevel1();
    });
  });

  it('filters by board through the Boards menu', async () => {
    await mount();
    await screen.findByText('Rail');
    fireEvent.click(screen.getByRole('button', { name: 'Boards' }));
    fireEvent.click(screen.getByLabelText('Pier Works'));
    expect(screen.queryByText('Quay wall')).toBeNull();
    expect(screen.getByText('Rail')).toBeInTheDocument();
  });
});
