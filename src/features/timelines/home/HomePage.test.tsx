// The Home list: loading, empty, error and ready states, the headline claim, search,
// archived boards, the writer's create and delete flows and the reader's menu.
// Names are invented; the server is a fetch stub.

import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TlAccess, TlBoardSummary, TlPerson } from '@/domain/timelines';
import { WorkspaceProvider, createWorkspaceStore } from '@/features/timelines/state';
import { fakeServer, payloadOf, WRITE } from '@/features/timelines/state/testkit';
import { TimelinesAccessContext } from '../hooks/accessContext';
import { HomePage } from './HomePage';

const replace = vi.fn();
const push = vi.fn();
let searchString = '';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push, refresh: vi.fn() }),
  usePathname: () => '/timelines',
  useSearchParams: () => new URLSearchParams(searchString),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('../portfolio/PortfolioView', () => ({
  PortfolioView: () => <div data-testid="portfolio">portfolio</div>,
}));

const READ: TlAccess = {
  level: 'read',
  cockpit: false,
  admin: false,
  settings: false,
  sub: 'u1',
};

function summary(over: Partial<TlBoardSummary> & { id: string }): TlBoardSummary {
  return {
    name: over.id,
    functionalContactId: null,
    backendContactId: null,
    frontendContactId: null,
    position: 1000,
    start: '2027-01-12',
    end: '2027-04-30',
    pct: 46,
    status: 'in-progress',
    leafCount: 10,
    doneCount: 4,
    overdueCount: 0,
    dueIn14Count: 0,
    effortTenths: null,
    missingEffortCount: 0,
    archived: false,
    quotationIds: [],
    rev: 1,
    ...over,
  };
}

interface Calls {
  url: string;
  method: string;
  body: unknown;
}

function stubServer(boards: TlBoardSummary[] | 'error', calls: Calls[] = []) {
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({
      url,
      method: init?.method ?? 'GET',
      body: init?.body ? JSON.parse(init.body as string) : null,
    });
    if (url === '/api/timelines/boards' && (init?.method ?? 'GET') === 'GET') {
      if (boards === 'error') return new Response('{"error":"x"}', { status: 500 });
      return new Response(JSON.stringify({ boards }), { status: 200 });
    }
    if (url === '/api/timelines/boards') {
      return new Response(JSON.stringify({ board: { id: 'new1' } }), { status: 201 });
    }
    if (url.endsWith('/ops')) {
      return new Response(
        JSON.stringify({
          rev: 2,
          applied: [0],
          conflicts: [],
          rejected: [],
          assigned: [],
          replayed: false,
        }),
        { status: 200 },
      );
    }
    return new Response('[]', { status: 200 });
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

function mount(access: TlAccess = WRITE, people: TlPerson[] = []) {
  const server = fakeServer(payloadOf([]));
  server.workspace = { ...server.workspace, people };
  const ws = createWorkspaceStore({ api: server.api });
  if (people.length > 0) void ws.getState().load();
  return render(
    <TimelinesAccessContext.Provider value={access}>
      <WorkspaceProvider store={ws}>
        <HomePage />
      </WorkspaceProvider>
    </TimelinesAccessContext.Provider>,
  );
}

beforeEach(() => {
  searchString = '';
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  replace.mockReset();
  push.mockReset();
});

describe('HomePage', () => {
  it('shows a loading status and skeleton rows, then the headline claim and the boards', async () => {
    stubServer([
      summary({
        id: 'Harbour Intake',
        overdueCount: 13,
        dueIn14Count: 4,
        leafCount: 42,
        position: 1000,
      }),
      summary({
        id: 'Claims Portal',
        overdueCount: 0,
        dueIn14Count: 2,
        leafCount: 31,
        position: 2000,
      }),
    ]);
    mount();
    expect(screen.getByRole('status')).toHaveTextContent('Loading boards');
    expect(screen.getByRole('table', { name: 'Boards' })).toHaveAttribute('aria-busy', 'true');
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(
      '13 items are overdue across 1 board',
    );
    expect(
      screen.getByText('2 boards \u00b7 73 items \u00b7 6 due in the next 14 days'),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('2 boards loaded');
    expect(screen.getByRole('link', { name: 'Harbour Intake' })).toHaveAttribute(
      'href',
      '/timelines/Harbour%20Intake',
    );
    expect(screen.getByRole('table', { name: 'Boards' })).not.toHaveAttribute('aria-busy');
  });

  it('lists the columns of the design, without Quotations for a non-cockpit reader', async () => {
    stubServer([summary({ id: 'Harbour Intake' })]);
    mount(READ);
    await screen.findByRole('link', { name: 'Harbour Intake' });
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent?.trim());
    expect(headers.slice(0, 7)).toEqual([
      'Board',
      'Key contacts',
      'Dates',
      '% done',
      'Overdue',
      'Due in 14 d',
      'Items',
    ]);
    expect(headers).not.toContain('Quotations');
    expect(screen.queryByRole('button', { name: 'New project plan' })).not.toBeInTheDocument();
  });

  it('shows each board\u2019s total effort in MD after Items, "\u2014" when nothing is estimated', async () => {
    stubServer([
      summary({ id: 'Harbour Intake', effortTenths: 125, missingEffortCount: 3, position: 1000 }),
      summary({ id: 'Claims Portal', effortTenths: 40, position: 2000 }),
      summary({ id: 'Quay Wall', effortTenths: null, missingEffortCount: 10, position: 3000 }),
    ]);
    mount(READ);
    await screen.findByRole('link', { name: 'Harbour Intake' });
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent?.trim());
    expect(headers[headers.indexOf('Items') + 1]).toBe('Effort MD');
    const effortCell = (board: string) => {
      const row = screen.getByRole('rowheader', { name: new RegExp(board) }).closest('tr')!;
      return row.querySelectorAll('td')[6];
    };
    expect(effortCell('Harbour Intake')).toHaveTextContent('12.5');
    expect(effortCell('Harbour Intake').querySelector('[title]')).toHaveAttribute(
      'title',
      '3 items have no estimate',
    );
    expect(effortCell('Claims Portal')).toHaveTextContent('4');
    expect(effortCell('Claims Portal').querySelector('[title]')).toBeNull();
    expect(effortCell('Quay Wall')).toHaveTextContent('\u2014');
  });

  it('the writer\u2019s empty state offers New project plan; the reader\u2019s does not', async () => {
    stubServer([]);
    mount();
    expect(await screen.findAllByText('No boards yet')).not.toHaveLength(0);
    expect(screen.getAllByRole('button', { name: 'New project plan' }).length).toBeGreaterThan(0);
    cleanup();
    stubServer([]);
    mount(READ);
    expect(
      await screen.findByText('Boards appear here when a writer creates them.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New project plan' })).not.toBeInTheDocument();
  });

  it('a failed load says the list did not load and Retry asks again', async () => {
    const fn = stubServer('error');
    mount();
    expect(
      await screen.findByText('The board list did not load. Nothing you saved is affected.'),
    ).toBeInTheDocument();
    fn.mockClear();
    stubServer([summary({ id: 'Harbour Intake' })]);
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('link', { name: 'Harbour Intake' })).toBeInTheDocument();
  });

  it('search filters, and a miss names the query with a way out', async () => {
    stubServer([
      summary({ id: 'Harbour Intake' }),
      summary({ id: 'Claims Portal', position: 2000 }),
    ]);
    mount();
    await screen.findByRole('link', { name: 'Harbour Intake' });
    await userEvent.type(screen.getByRole('searchbox', { name: 'Find a board' }), 'claims');
    expect(screen.queryByRole('link', { name: 'Harbour Intake' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Claims Portal' })).toBeInTheDocument();
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Find a board' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Find a board' }), 'zzz');
    expect(screen.getByText('No board matches \u201czzz\u201d')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByRole('link', { name: 'Harbour Intake' })).toBeInTheDocument();
  });

  it('archived boards appear behind the toggle, with an Archived chip and Restore', async () => {
    const calls: Calls[] = [];
    stubServer(
      [
        summary({ id: 'Harbour Intake' }),
        summary({ id: 'Quay Wall', archived: true, position: 2000 }),
      ],
      calls,
    );
    mount();
    await screen.findByRole('link', { name: 'Harbour Intake' });
    expect(screen.queryByRole('link', { name: 'Quay Wall' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show archived (1)' }));
    const row = screen.getByRole('link', { name: 'Quay Wall' }).closest('tr') as HTMLElement;
    expect(within(row).getByText('Archived')).toBeInTheDocument();
    await userEvent.click(within(row).getByRole('button', { name: 'Actions for Quay Wall' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Restore board' }));
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.url === '/api/timelines/boards/Quay%20Wall/ops' &&
            JSON.stringify(c.body).includes('board.restore'),
        ),
      ).toBe(true),
    );
  });

  it('shows one avatar per filled key contact, each naming its role, and "Not set" for none', async () => {
    const person = (id: string, name: string): TlPerson => ({
      id,
      name,
      fullName: null,
      areaId: null,
      role: null,
      kind: 'member',
      color: null,
      active: true,
    });
    stubServer([
      summary({
        id: 'Harbour Intake',
        functionalContactId: 'p1',
        frontendContactId: 'p2',
        position: 1000,
      }),
      summary({ id: 'Claims Portal', position: 2000 }),
    ]);
    mount(READ, [person('p1', 'Person A'), person('p2', 'Person B')]);
    await screen.findByRole('link', { name: 'Harbour Intake' });
    const rows = screen.getAllByRole('row').slice(1);
    await waitFor(() =>
      expect(within(rows[0]!).getByRole('img', { name: 'Functional: Person A' })).toHaveAttribute(
        'title',
        'Functional: Person A',
      ),
    );
    expect(within(rows[0]!).getByRole('img', { name: 'Frontend: Person B' })).toBeInTheDocument();
    expect(within(rows[0]!).queryByRole('img', { name: /^Backend/ })).not.toBeInTheDocument();
    expect(within(rows[1]!).getByText('Not set')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Key contacts/ }));
    expect(screen.getAllByRole('rowheader').map((r) => r.textContent)).toEqual([
      'Harbour Intake',
      'Claims Portal',
    ]);
  });

  it('sorting by a header reorders for the viewer and says so with aria-sort', async () => {
    stubServer([
      summary({ id: 'Harbour Intake', overdueCount: 1, position: 1000 }),
      summary({ id: 'Claims Portal', overdueCount: 9, position: 2000 }),
    ]);
    mount();
    await screen.findByRole('link', { name: 'Harbour Intake' });
    await userEvent.click(screen.getByRole('button', { name: /^Overdue/ }));
    const names = () => screen.getAllByRole('rowheader').map((r) => r.textContent);
    expect(names()).toEqual(['Harbour Intake', 'Claims Portal']);
    await userEvent.click(screen.getByRole('button', { name: /^Overdue/ }));
    expect(screen.getByRole('columnheader', { name: /Overdue/ })).toHaveAttribute(
      'aria-sort',
      'descending',
    );
    expect(names()).toEqual(['Claims Portal', 'Harbour Intake']);
  });

  it('New project plan creates through POST and opens the board', async () => {
    const calls: Calls[] = [];
    stubServer([], calls);
    mount();
    await userEvent.click((await screen.findAllByRole('button', { name: 'New project plan' }))[0]);
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Quay Wall');
    await userEvent.click(screen.getByRole('button', { name: 'Create project plan' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/timelines/new1'));
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).toMatchObject({ name: 'Quay Wall' });
    expect((post?.body as { opId: string }).opId).toBeTruthy();
  });

  it('Duplicate sends the Clear on the copy choices in from.reset, all off by default (RQ-0017)', async () => {
    const calls: Calls[] = [];
    stubServer([summary({ id: 'Harbour Intake' })], calls);
    mount();
    await screen.findByRole('link', { name: 'Harbour Intake' });
    const open = async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Actions for Harbour Intake' }));
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Duplicate\u2026' }));
    };
    await open();
    for (const name of [/Clear dates/, /Clear owners/, /Clear progress/]) {
      expect(screen.getByRole('checkbox', { name })).not.toBeChecked();
    }
    await userEvent.click(screen.getByRole('button', { name: 'Duplicate board' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const plain = calls.filter((c) => c.method === 'POST')[0];
    expect(plain?.body).toMatchObject({
      from: {
        boardId: 'Harbour Intake',
        withRows: true,
        reset: { dates: false, owners: false, progress: false },
      },
    });
  });

  it('Duplicate with Clear dates and Clear progress ticked posts them', async () => {
    const calls: Calls[] = [];
    stubServer([summary({ id: 'Harbour Intake' })], calls);
    mount();
    await screen.findByRole('link', { name: 'Harbour Intake' });
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Harbour Intake' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Duplicate\u2026' }));
    await userEvent.click(screen.getByRole('checkbox', { name: /Clear dates/ }));
    await userEvent.click(screen.getByRole('checkbox', { name: /Clear progress/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Duplicate board' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).toMatchObject({
      from: { reset: { dates: true, owners: false, progress: true } },
    });
  });

  it('an empty name is refused in place', async () => {
    stubServer([]);
    mount();
    await userEvent.click((await screen.findAllByRole('button', { name: 'New project plan' }))[0]);
    await userEvent.click(screen.getByRole('button', { name: 'Create project plan' }));
    expect(screen.getByText('Every board needs a name.')).toBeInTheDocument();
  });

  it('Delete board asks first and sends board.delete only on confirm', async () => {
    const calls: Calls[] = [];
    stubServer([summary({ id: 'Harbour Intake', leafCount: 42 })], calls);
    mount();
    await screen.findByRole('link', { name: 'Harbour Intake' });
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Harbour Intake' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete board\u2026' }));
    expect(screen.getByText('Delete \u201cHarbour Intake\u201d?')).toBeInTheDocument();
    expect(screen.getByText(/It holds 42 rows/)).toBeInTheDocument();
    expect(calls.some((c) => JSON.stringify(c.body).includes('board.delete'))).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Delete board' }));
    await waitFor(() =>
      expect(calls.some((c) => JSON.stringify(c.body).includes('board.delete'))).toBe(true),
    );
  });

  it('a List row opens the plan with no origin, so its back link says Boards', async () => {
    stubServer([summary({ id: 'Harbour Intake' })]);
    mount();
    const link = await screen.findByRole('link', { name: 'Harbour Intake' });
    expect(link).toHaveAttribute('href', '/timelines/Harbour%20Intake');
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Harbour Intake' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Open' }));
    expect(push).toHaveBeenCalledWith('/timelines/Harbour%20Intake');
  });

  it('a reader\u2019s row menu is Open and Export CSV only', async () => {
    stubServer([summary({ id: 'Harbour Intake' })]);
    mount(READ);
    await screen.findByRole('link', { name: 'Harbour Intake' });
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Harbour Intake' }));
    const items = (await screen.findAllByRole('menuitem')).map((i) => i.textContent);
    expect(items).toEqual(['Open', 'Export CSV']);
  });

  it('Move down sends one position update for the board', async () => {
    const calls: Calls[] = [];
    stubServer([summary({ id: 'a', position: 1000 }), summary({ id: 'b', position: 2000 })], calls);
    mount();
    await screen.findByRole('link', { name: 'a' });
    await userEvent.click(screen.getByRole('button', { name: 'Actions for a' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Move down/ }));
    await waitFor(() =>
      expect(calls.some((c) => c.url === '/api/timelines/boards/a/ops')).toBe(true),
    );
    const body = calls.find((c) => c.url === '/api/timelines/boards/a/ops')?.body as {
      ops: unknown[];
    };
    expect(body.ops).toEqual([
      { kind: 'board.update', fields: { position: { from: 1000, to: 3000 } } },
    ]);
  });

  it('the Portfolio tab swaps the list for the portfolio view and writes ?view=', async () => {
    stubServer([summary({ id: 'Harbour Intake' })]);
    mount();
    await screen.findByRole('link', { name: 'Harbour Intake' });
    await userEvent.click(screen.getByRole('tab', { name: 'Portfolio' }));
    expect(replace).toHaveBeenCalledWith('/timelines?view=portfolio', { scroll: false });
    cleanup();
    searchString = 'view=portfolio';
    stubServer([summary({ id: 'Harbour Intake' })]);
    mount();
    expect(screen.getByTestId('portfolio')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Boards' })).not.toBeInTheDocument();
  });
});
