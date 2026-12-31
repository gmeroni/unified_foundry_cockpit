// PortfolioView over a stubbed fetch: one summary bar per board, filters,
// collapse persisted per user, read-only (no editors, no draggable).

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceProvider, createWorkspaceStore } from '@/features/timelines/state';
import { person } from '@/features/timelines/engine/testkit';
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
      functionalContactId: null,
      backendContactId: null,
      frontendContactId: null,
      position: 1000,
      archived: false,
      workingDays: 31,
    },
    {
      id: 'b2',
      name: 'Pier Works',
      functionalContactId: null,
      backendContactId: null,
      frontendContactId: null,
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

async function mount(sub = 'u1', feedData: unknown = portfolio, canWrite = false) {
  // THE ACCESS ANSWER DECIDES WHOSE PREFERENCES THE VIEW READS. Until it lands
  // `sub` is '' and useUserPrefs hands out a throwaway cell, so a click made in
  // that window (Tabular, a column toggle) is written to a cell that is discarded
  // when the real one arrives. The feed and the access answer are two fetches that
  // settle in either order, and on a loaded machine the rows could be on screen
  // first; mount therefore does not return until the access answer has been read.
  let accessRead = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (!url.endsWith('/access')) return new Response(JSON.stringify(feedData), { status: 200 });
      const res = new Response(
        JSON.stringify({ level: canWrite ? 'write' : 'read', cockpit: false, admin: false, sub }),
        { status: 200 },
      );
      const read = res.json.bind(res);
      res.json = async () => {
        const body = await read();
        accessRead = true;
        return body;
      };
      return res;
    }),
  );
  const server = fakeServer(payloadOf([]));
  server.workspace.people = [person('p1', 'Person A'), person('p2', 'Person B')];
  const ws = createWorkspaceStore({ api: server.api });
  await ws.getState().load();
  const view = render(
    <WorkspaceProvider store={ws}>
      <PortfolioView />
    </WorkspaceProvider>,
  );
  await waitFor(() => expect(accessRead).toBe(true));
  await act(async () => {});
  return view;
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

  it('marks a bar that covers only some of its tasks, with a tooltip', async () => {
    const feed = {
      ...portfolio,
      rows: [
        r('Grp', 'b1'),
        r('One', 'b1', {
          parentId: 'Grp',
          level: 2,
          num: 2,
          start: '2026-03-02',
          end: '2026-03-06',
        }),
        r('Two', 'b1', {
          parentId: 'Grp',
          level: 2,
          num: 3,
          start: '2026-03-09',
          end: '2026-03-13',
          status: 'in-progress',
          pct: 40,
        }),
      ],
    };
    const { container } = await mount('u1', feed);
    const expand = await screen
      .findByRole('button', { name: 'Harbour Intake, expand board' })
      .catch(() => null);
    if (expand) fireEvent.click(expand);
    await screen.findByText('Grp');
    expect(container.querySelector('.is-narrowed')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Status' }));
    fireEvent.click(screen.getByLabelText('In progress'));
    const bars = container.querySelectorAll('.tl-pf__bar.is-narrowed');
    expect(bars.length).toBeGreaterThan(0);
    expect(bars[0]).toHaveAttribute('title', 'Filtered: 1 of 2 tasks');
  });
});

describe('Portfolio columns (RQ-0020)', () => {
  const feed = {
    ...portfolio,
    boards: portfolio.boards.map((b) => (b.id === 'b1' ? { ...b, backendContactId: 'p2' } : b)),
    rows: portfolio.rows.map((row) =>
      row.id === 'Foundations'
        ? { ...row, ownerId: 'p1' }
        : row.id === 'Quay wall'
          ? { ...row, ownerId: 'p2' }
          : row,
    ),
  };
  const headers = (c: HTMLElement) =>
    [...c.querySelectorAll('.tl-pf__col--head')].map((el) => el.textContent);
  const cells = (c: HTMLElement) => c.querySelectorAll('.tl-pf__row .tl-pf__col').length;
  const pick = (label: string) =>
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: label }));
  const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'Columns' }));
  const gutter = (c: HTMLElement) =>
    (c.querySelector('.tl-pf') as HTMLElement).style.getPropertyValue('--tl-pf-gutter');

  it('with the factory set there is no band, the badge and the avatar stay, the gutter is 320', async () => {
    const { container } = await mount('pc-a', feed);
    await screen.findByText('Quay wall');
    expect(headers(container)).toEqual([]);
    expect(cells(container)).toBe(0);
    expect(container.querySelector('.tl-pf__name [aria-label="Person A"]')).not.toBeNull();
    // A board line shows its key contacts, each titled with its role.
    expect(
      container.querySelector('.tl-pf__row--board [aria-label="Backend: Person B"]'),
    ).toHaveAttribute('title', 'Backend: Person B');
    expect(gutter(container)).toBe('320px');
  });

  it('the menu offers the six columns and no Reset column widths row', async () => {
    await mount('pc-b', feed);
    await screen.findByText('Quay wall');
    openMenu();
    const items = screen.getAllByRole('menuitemcheckbox').map((el) => el.textContent);
    expect(items).toEqual(['Owner', 'Co-owner', 'Status', 'Start', 'End', '% done']);
    expect(screen.queryByRole('menuitem', { name: 'Reset column widths' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Show default columns' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('ticking Owner and End adds headers and a cell per line, and the avatar leaves the name cell', async () => {
    const { container } = await mount('pc-c', feed);
    await screen.findByText('Quay wall');
    openMenu();
    pick('Owner');
    pick('End');
    expect(headers(container)).toEqual(['Owner', 'End']);
    expect(cells(container)).toBe(2 * 6);
    expect(container.querySelector('.tl-pf__name [aria-label="Person A"]')).toBeNull();
    expect(container.querySelector('.tl-pf__name [aria-label="Backend: Person B"]')).toBeNull();
    const rows = [...container.querySelectorAll('.tl-pf__row')];
    const ownerOf = (i: number) => rows[i].querySelector('.tl-pf__col')?.textContent;
    expect(ownerOf(0)).toBe('Person B');
    expect(ownerOf(1)).toBe('Person A');
    expect(ownerOf(2)).toBe('Person B');
    expect(rows[0].querySelector('.tl-pf__col')).toHaveAttribute(
      'title',
      'Key contacts: Person B (Backend)',
    );
    expect(rows[2].querySelectorAll('.tl-pf__col')[1]).toHaveTextContent('06/03/26');
  });

  it('Status replaces the badge in the name cell', async () => {
    const { container } = await mount('pc-d', feed);
    await screen.findByText('Quay wall');
    const nameOf = () => container.querySelectorAll('.tl-pf__row')[2].querySelector('.tl-pf__name');
    expect(nameOf()).toHaveTextContent('In progress');
    openMenu();
    pick('Status');
    expect(nameOf()).not.toHaveTextContent('In progress');
    expect(
      container.querySelectorAll('.tl-pf__row')[2].querySelector('.tl-pf__col'),
    ).toHaveTextContent('In progress');
  });

  it('the gutter, the track offset and the overlay follow 320 plus the band width', async () => {
    const { container } = await mount('pc-e', feed);
    await screen.findByText('Quay wall');
    openMenu();
    pick('Owner');
    pick('Co-owner');
    expect(gutter(container)).toBe(`${320 + 136 + 144}px`);
    const offsets = [...container.querySelectorAll('.tl-pf__head .tl-pf__col')].map(
      (el) => (el as HTMLElement).style.insetInlineStart,
    );
    expect(offsets).toEqual(['320px', `${320 + 136}px`]);
  });

  it('survives a remount, and Show default columns restores the factory set', async () => {
    const first = await mount('pc-f', feed);
    await screen.findByText('Quay wall');
    openMenu();
    pick('Start');
    expect(JSON.parse(window.localStorage.getItem('tl:pc-f:prefs') ?? '{}')).toMatchObject({
      portfolioHiddenColumns: ['owner', 'coOwner', 'status', 'end', 'pct'],
    });
    first.unmount();
    const stored = window.localStorage.getItem('tl:pc-f:prefs') ?? '{}';
    window.localStorage.setItem('tl:pc-g:prefs', stored);
    const second = await mount('pc-g', feed);
    await screen.findByText('Quay wall');
    expect(headers(second.container)).toEqual(['Start']);
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Show default columns' }));
    expect(headers(second.container)).toEqual([]);
    expect(gutter(second.container)).toBe('320px');
  });

  it('a column ticked later joins the right end of the band, and the menu lists the same order', async () => {
    const { container } = await mount('pc-i', feed);
    await screen.findByText('Quay wall');
    openMenu();
    pick('End');
    pick('Owner');
    pick('Start');
    // End stays first: nothing that was showing moves when another column comes on.
    expect(headers(container)).toEqual(['End', 'Owner', 'Start']);
    const shown = within(screen.getByRole('group', { name: 'Shown' }))
      .getAllByRole('menuitemcheckbox')
      .map((el) => el.textContent);
    expect(shown).toEqual(['End', 'Owner', 'Start']);
    // Owner off and on again: it comes back at the end.
    pick('Owner');
    expect(headers(container)).toEqual(['End', 'Start']);
    pick('Owner');
    expect(headers(container)).toEqual(['End', 'Start', 'Owner']);
  });

  it('Alt+Up moves a band column, the offsets follow, and the order survives a remount', async () => {
    const first = await mount('pc-j', feed);
    await screen.findByText('Quay wall');
    openMenu();
    pick('Owner');
    pick('Co-owner');
    const coOwner = screen.getByRole('menuitemcheckbox', { name: 'Co-owner' });
    coOwner.focus();
    fireEvent.keyDown(coOwner, { key: 'ArrowUp', altKey: true });
    expect(headers(first.container)).toEqual(['Co-owner', 'Owner']);
    const offsets = [...first.container.querySelectorAll('.tl-pf__head .tl-pf__col')].map(
      (el) => (el as HTMLElement).style.insetInlineStart,
    );
    expect(offsets).toEqual(['320px', `${320 + 144}px`]);
    first.unmount();
    window.localStorage.setItem(
      'tl:pc-k:prefs',
      window.localStorage.getItem('tl:pc-j:prefs') ?? '{}',
    );
    const second = await mount('pc-k', feed);
    await screen.findByText('Quay wall');
    expect(headers(second.container)).toEqual(['Co-owner', 'Owner']);
  });

  it('a reader still has the Columns button', async () => {
    await mount('pc-h', feed, false);
    await screen.findByText('Quay wall');
    expect(screen.getByRole('button', { name: 'Columns' })).toBeInTheDocument();
  });
});

describe('Portfolio Tabular mode (RQ-0019)', () => {
  const feed = {
    ...portfolio,
    rows: [
      ...portfolio.rows.map((row) =>
        row.id === 'Quay wall' ? { ...row, ownerId: 'p2', start: '2026-03-09' } : row,
      ),
      r('Pile', 'b1', {
        parentId: 'Quay wall',
        level: 3,
        num: 5,
        ownerId: 'p1',
        start: '2026-03-02',
        end: '2026-03-04',
      }),
    ],
  };
  const tabular = () => fireEvent.click(screen.getByRole('tab', { name: 'Tabular' }));
  const names = (c: HTMLElement) =>
    [...c.querySelectorAll('.tl-pf__row')].map(
      (el) => el.querySelector('.tl-pf__path:nth-child(3)')?.textContent ?? '',
    );

  it('defaults to Hierarchy, which lists no sub-items and keeps Levels on', async () => {
    await mount('tb-a', feed);
    await screen.findByText('Quay wall');
    expect(screen.getByRole('tab', { name: 'Hierarchy' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByText('Pile')).toBeNull();
    expect(screen.getByRole('button', { name: 'Show level 1' })).toBeEnabled();
  });

  it('Tabular shows the column headers, one row per leaf with its ancestors, and sub-items', async () => {
    const { container } = await mount('tb-b', feed);
    await screen.findByText('Quay wall');
    tabular();
    const heads = screen
      .getAllByRole('columnheader')
      .map((h) => h.textContent?.replace(/[\u2191\u2193]/g, '').trim());
    expect(heads.slice(0, 8)).toEqual([
      'Project',
      'L1',
      'L2',
      'L3',
      'Owner',
      'Status',
      'Start',
      'End',
    ]);
    const rows = [...container.querySelectorAll('.tl-pf__row')].map((el) =>
      [...el.querySelectorAll('.tl-pf__path')].map((c) => c.textContent),
    );
    expect(rows).toContainEqual(['Harbour Intake', 'Foundations', 'Quay wall', 'Pile']);
    expect(rows).toContainEqual(['Pier Works', 'Decking', 'Rail', '']);
    expect(screen.getByRole('status')).toHaveTextContent('2 rows in 2 projects');
    expect(screen.getByRole('button', { name: 'Show level 1' })).toBeDisabled();
  });

  it('the factory band shows its four in the menu; editing it keeps what is on screen', async () => {
    const { container } = await mount('tb-z', feed);
    await screen.findByText('Quay wall');
    tabular();
    const band = () =>
      [...container.querySelectorAll('.tl-pf__head .tl-pf__col--head')]
        .slice(4)
        .map((h) => h.textContent?.replace(/[\u2191\u2193]/g, '').trim());
    expect(band()).toEqual(['Owner', 'Status', 'Start', 'End']);
    fireEvent.click(screen.getByRole('button', { name: 'Columns' }));
    for (const label of ['Owner', 'Status', 'Start', 'End'])
      expect(screen.getByRole('menuitemcheckbox', { name: label })).toHaveAttribute(
        'aria-checked',
        'true',
      );
    expect(screen.getByRole('menuitem', { name: 'Show default columns' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    // The first click edits the four instead of replacing them with one column.
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'End' }));
    expect(band()).toEqual(['Owner', 'Status', 'Start']);
    // Switching the rest off leaves no band: the four do not come back.
    for (const label of ['Owner', 'Status', 'Start'])
      fireEvent.click(screen.getByRole('menuitemcheckbox', { name: label }));
    expect(band()).toEqual([]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Show default columns' }));
    expect(band()).toEqual(['Owner', 'Status', 'Start', 'End']);
  });

  it('keeps a board filter across the switch and the mode across a remount', async () => {
    const first = await mount('tb-c', feed);
    await screen.findByText('Quay wall');
    fireEvent.click(screen.getByRole('button', { name: 'Boards' }));
    fireEvent.click(screen.getByLabelText('Pier Works'));
    tabular();
    expect(screen.getByRole('status')).toHaveTextContent('1 rows in 1 projects');
    expect(screen.queryByText('Pile')).toBeNull();
    const stored = window.localStorage.getItem('tl:tb-c:prefs') ?? '{}';
    expect(JSON.parse(stored)).toMatchObject({ portfolioMode: 'tabular' });
    first.unmount();
    cleanup();
    window.localStorage.setItem('tl:tb-d:prefs', stored);
    await mount('tb-d', feed);
    await screen.findByRole('tab', { name: 'Tabular' });
    expect(screen.getByRole('tab', { name: 'Tabular' })).toHaveAttribute('aria-selected', 'true');
  });

  it('a header click cycles ascending, descending, default', async () => {
    const { container } = await mount('tb-e', feed);
    await screen.findByText('Quay wall');
    tabular();
    const start = () => screen.getByRole('columnheader', { name: /Start/ });
    const order = () => names(container);
    expect(order()).toEqual(['Quay wall', 'Rail']);
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(start()).toHaveAttribute('aria-sort', 'ascending');
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    expect(start()).toHaveAttribute('aria-sort', 'descending');
    expect(order()).toEqual(['Rail', 'Quay wall']);
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    expect(start()).toHaveAttribute('aria-sort', 'none');
    expect(order()).toEqual(['Quay wall', 'Rail']);
  });

  it('leaves portfolioCollapsed alone through a round trip', async () => {
    await mount('tb-f', feed);
    await screen.findByText('Quay wall');
    fireEvent.click(screen.getByRole('button', { name: 'Harbour Intake, collapse board' }));
    tabular();
    fireEvent.click(screen.getByRole('tab', { name: 'Hierarchy' }));
    expect(JSON.parse(window.localStorage.getItem('tl:tb-f:prefs') ?? '{}')).toMatchObject({
      portfolioCollapsed: ['b1'],
      portfolioMode: 'hierarchy',
    });
  });

  it('windows 200 leaves: chunks of 40 rows at the fixed row height', async () => {
    const many = {
      ...portfolio,
      rows: [
        r('G', 'b1'),
        ...Array.from({ length: 200 }, (_, i) =>
          r(`L${i}`, 'b1', { parentId: 'G', level: 2, num: i + 2, position: 1000 + i }),
        ),
      ],
    };
    const { container } = await mount('tb-g', many);
    await screen.findByText('L0');
    tabular();
    const chunks = [...container.querySelectorAll<HTMLElement>('.tl-pf__chunk')];
    expect(chunks).toHaveLength(6);
    expect(chunks.map((c) => c.style.height)).toEqual([
      ...Array(5).fill(`${40 * 32}px`),
      `${32}px`,
    ]);
  });
});

describe('Portfolio zoom, scale, Today and Fit (design 3.2)', () => {
  it('starts at Fit, a zoom step leaves Fit and is remembered, Fit goes back', async () => {
    await mount();
    await screen.findByRole('table', { name: 'Portfolio timeline' });
    const fit = screen.getByRole('button', { name: 'Fit' });
    expect(fit).toHaveAttribute('aria-pressed', 'true');
    const scale = screen.getByRole('combobox', { name: 'Scale' }) as HTMLSelectElement;
    const fitted = scale.value;
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    await waitFor(() => expect(fit).toHaveAttribute('aria-pressed', 'false'));
    expect(scale.value).toBe(fitted);
    const stored = JSON.parse(window.localStorage.getItem('tl:u1:prefs') ?? '{}');
    expect(stored.portfolioScale.scale).toBe(fitted);
    fireEvent.click(fit);
    await waitFor(() => expect(fit).toHaveAttribute('aria-pressed', 'true'));
  });

  it('the scale select redraws the header with that scale', async () => {
    await mount();
    await screen.findByRole('table', { name: 'Portfolio timeline' });
    fireEvent.change(screen.getByRole('combobox', { name: 'Scale' }), {
      target: { value: 'year' },
    });
    const head = await screen.findByRole('columnheader', { name: /2026/ });
    expect(head).toBeInTheDocument();
  });
});
