// The board frame over a real store and a fake server, with the four panes, the
// drawer and the strip stubbed: what the frame itself owns is the header, the
// toolbar, the states, the selection bar, the shortcuts and the wiring of prefs
// to the panes. Names are invented.

import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TlAccess } from '@/domain/timelines';
import {
  BoardProvider,
  WorkspaceProvider,
  createBoardStore,
  createWorkspaceStore,
  timelinesEvents,
} from '@/features/timelines/state';
import { TimelinesApiError } from '@/features/timelines/state/api';
import { leaf, loadedStore, row, WRITE } from '@/features/timelines/state/testkit';
import type { Harness } from '@/features/timelines/state/testkit';
import { TimelinesAccessContext } from '../hooks/accessContext';
import { TlToasts } from '../ui/TlToasts';
import { BoardFrame } from './BoardPage';

const replace = vi.fn();
const push = vi.fn();
let searchString = '';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push, refresh: vi.fn() }),
  usePathname: () => '/timelines/b1',
  useSearchParams: () => new URLSearchParams(searchString),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

interface PaneProps {
  layout?: string;
  width?: number;
  prefs?: { filter: unknown; collapsed: string[]; view: string };
  canEdit: boolean;
  setPrefs?(patch: Record<string, unknown>): void;
}
vi.mock('../table/TablePane', () => ({
  TablePane: (p: PaneProps) => (
    <div
      data-testid="table"
      data-layout={p.layout}
      data-width={p.width}
      data-can-edit={String(p.canEdit)}
    >
      {JSON.stringify({ filter: p.prefs?.filter, collapsed: p.prefs?.collapsed })}
      <button
        type="button"
        onClick={() => p.setPrefs?.({ sort: { column: 'owner', direction: 'desc' } })}
      >
        stub: sort by owner
      </button>
    </div>
  ),
}));
vi.mock('../gantt/GanttPane', () => ({
  GanttPane: (p: PaneProps) => <div data-testid="gantt" data-can-edit={String(p.canEdit)} />,
}));
vi.mock('../time-machine/TimeMachinePanel', () => ({
  TimeMachinePanel: (p: {
    expanded: boolean;
    canExpand: boolean;
    onExpandedChange(e: boolean): void;
    onClose(): void;
  }) => (
    <aside aria-label="Time machine" data-expanded={String(p.expanded)}>
      {p.expanded ? <div data-testid="detail-pane" /> : null}
      {p.canExpand ? (
        <button type="button" onClick={() => p.onExpandedChange(!p.expanded)}>
          stub: expand
        </button>
      ) : null}
      <button type="button" onClick={p.onClose}>
        stub: close
      </button>
    </aside>
  ),
}));
vi.mock('../panel/ItemDrawer', () => ({
  ItemDrawer: (p: { rowId: string | null }) =>
    p.rowId ? <div data-testid="drawer">{p.rowId}</div> : null,
}));
vi.mock('../commercial/CommercialStrip', () => ({
  CommercialStrip: (p: { boardId: string; canLink: boolean }) => (
    <div data-testid="strip" data-can-link={String(p.canLink)}>
      {p.boardId}
    </div>
  ),
}));

const READ: TlAccess = {
  level: 'read',
  cockpit: false,
  admin: false,
  settings: false,
  sub: 'u1',
};

const rows = () => [
  row({ id: 'g', level: 1, num: 1, name: 'Discovery' }),
  leaf('a', 'g', 0, 2, { num: 2, name: 'Quay wall' }),
  leaf('b', 'g', 3, 5, { num: 3, name: 'Harbour intake' }),
];

function fetchStub(boards: unknown[] = []) {
  return vi.fn(async (url: string) => {
    if (url.startsWith('/api/timelines/boards')) {
      return new Response(JSON.stringify({ boards }), { status: 200 });
    }
    return new Response(JSON.stringify([]), { status: 200 });
  });
}

async function mount(h: Harness, access: TlAccess = WRITE, extra?: ReactNode) {
  const ws = createWorkspaceStore({ api: h.server.api, bus: h.bus });
  await ws.getState().load();
  render(
    <TimelinesAccessContext.Provider value={access}>
      <WorkspaceProvider store={ws}>
        <TlToasts context={{ signIn: () => {} }}>
          <BoardProvider boardId="b1" store={h.store} sync={false}>
            <BoardFrame boardId="b1" />
            {extra}
          </BoardProvider>
        </TlToasts>
      </WorkspaceProvider>
    </TimelinesAccessContext.Provider>,
  );
}

beforeEach(() => {
  searchString = '';
  localStorage.clear();
  vi.stubGlobal('fetch', fetchStub());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  replace.mockReset();
  push.mockReset();
  window.history.replaceState(null, '', '/');
});

describe('BoardFrame, the way back', () => {
  const summaryOf = (id: string, name: string, position: number) => ({
    id,
    name,
    position,
    archived: false,
    leafCount: 1,
  });

  it('a plan opened from List says \u2190 Boards and returns to /timelines', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    const back = screen.getByRole('link', { name: 'Back to boards' });
    expect(back).toHaveAttribute('href', '/timelines');
    expect(back).toHaveTextContent('\u2190 Boards');
    const row1 = document.querySelector('.tl-boardhead__row');
    expect(row1?.firstElementChild).toBe(back);
  });

  it('a plan opened from Portfolio says \u2190 Portfolio and returns to that tab', async () => {
    searchString = 'from=portfolio&view=table';
    const h = await loadedStore(rows());
    await mount(h);
    const back = screen.getByRole('link', { name: 'Back to portfolio' });
    expect(back).toHaveAttribute('href', '/timelines?view=portfolio');
    expect(back).toHaveTextContent('\u2190 Portfolio');
  });

  it('an unknown origin falls back to Boards and never leaves /timelines', async () => {
    searchString = 'from=https%3A%2F%2Fevil.example';
    const h = await loadedStore(rows());
    await mount(h);
    expect(screen.getByRole('link', { name: 'Back to boards' })).toHaveAttribute(
      'href',
      '/timelines',
    );
  });

  it('a reader gets the back link too', async () => {
    searchString = 'from=portfolio';
    const h = await loadedStore(rows(), [], {}, { access: READ });
    await mount(h, READ);
    expect(screen.getByRole('link', { name: 'Back to portfolio' })).toBeInTheDocument();
  });

  it('a filter rewrite of the URL keeps ?from=', async () => {
    searchString = 'from=portfolio';
    window.history.replaceState(null, '', '/timelines/b1?from=portfolio');
    const h = await loadedStore(rows());
    await mount(h);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search this board' }), 'quay');
    await waitFor(
      () =>
        expect(replace).toHaveBeenCalledWith('/timelines/b1?from=portfolio&q=quay', {
          scroll: false,
        }),
      { timeout: 2000 },
    );
  });

  it('Switch board and Activity carry the origin on', async () => {
    searchString = 'from=portfolio';
    vi.stubGlobal(
      'fetch',
      fetchStub([summaryOf('b1', 'Harbour Intake', 1000), summaryOf('b2', 'Pier Works', 2000)]),
    );
    const h = await loadedStore(rows());
    await mount(h);
    await userEvent.click(screen.getByRole('button', { name: 'Switch board' }));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: /Pier Works/ }));
    expect(push).toHaveBeenCalledWith('/timelines/b2?from=portfolio');
    await userEvent.click(screen.getByRole('button', { name: 'Board menu' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Activity' }));
    expect(push).toHaveBeenCalledWith('/timelines/b1/activity?from=portfolio');
  });

  it('the deleted banner returns to the origin', async () => {
    searchString = 'from=portfolio';
    const h = await loadedStore(rows(), [], {}, { deps: { bus: timelinesEvents } });
    await mount(h);
    act(() => timelinesEvents.emit({ kind: 'board-gone', archived: false }));
    await userEvent.click(screen.getByRole('button', { name: 'Back to portfolio' }));
    expect(push).toHaveBeenCalledWith('/timelines?view=portfolio');
  });
});

describe('BoardFrame, ready', () => {
  it('a writer sees the name, the claim, the save pill, the toolbar and both panes', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Harbour Intake');
    expect(document.querySelector('.tl-boardhead__claim')).toHaveTextContent(
      /on schedule \u00b7 0% done/,
    );
    // RQ-0018: no Lead in the claim; the three UF Key Contacts sit beside it.
    expect(document.querySelector('.tl-boardhead__claim')).not.toHaveTextContent(/Lead/);
    const contacts = document.querySelector('.tl-boardhead__contacts') as HTMLElement;
    expect(
      [...contacts.querySelectorAll('.tl-boardhead__contact')].map((c) => c.textContent),
    ).toEqual(['FunctionalNot set', 'BackendNot set', 'FrontendNot set']);
    expect(screen.getByText('All changes saved')).toBeInTheDocument();
    expect(screen.getByRole('toolbar', { name: 'Board tools' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New item' })).toBeInTheDocument();
    expect(screen.getByTestId('table')).toHaveAttribute('data-layout', 'split');
    expect(screen.getByTestId('gantt')).toBeInTheDocument();
    expect(screen.getByRole('separator', { name: 'Resize the table' })).toBeInTheDocument();
    expect(screen.queryByTestId('strip')).not.toBeInTheDocument();
  });

  it('the panes are a flex row (no grid columns) and the scroller carries the layout', async () => {
    // RQ-0011: a sticky grid item cannot leave its grid area, so the table pane slid
    // away under the board's sideways scroll. The CSS keys overflow-x off data-layout.
    const h = await loadedStore(rows());
    await mount(h);
    const scroller = document.querySelector<HTMLElement>('.tl-board__scroller');
    const panes = document.querySelector<HTMLElement>('.tl-board__panes');
    expect(scroller).toHaveAttribute('data-layout', 'split');
    expect(panes?.style.gridTemplateColumns).toBe('');
    expect(panes?.getAttribute('style')).not.toMatch(/grid-template-columns/);
    expect(panes?.style.getPropertyValue('--tl-split-w')).toMatch(/^\d+px$/);
    await userEvent.click(screen.getByRole('tab', { name: 'Gantt' }));
    expect(scroller).toHaveAttribute('data-layout', 'gantt');
    await userEvent.click(screen.getByRole('tab', { name: 'Table' }));
    expect(scroller).toHaveAttribute('data-layout', 'table');
  });

  it('a reader gets View only, no New item, no rename, and panes told they cannot edit', async () => {
    const h = await loadedStore(rows(), [], {}, { access: READ });
    await mount(h, READ);
    expect(screen.getByText('View only')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New item' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Rename this board/ })).not.toBeInTheDocument();
    expect(screen.getByTestId('table')).toHaveAttribute('data-can-edit', 'false');
    expect(screen.getByTestId('gantt')).toHaveAttribute('data-can-edit', 'false');
    expect(screen.queryByRole('button', { name: 'Save baseline\u2026' })).not.toBeInTheDocument();
  });

  it('shows the commercial strip only for cockpit readers with a link', async () => {
    const h = await loadedStore(rows(), [], {}, { access: { ...WRITE, cockpit: true } });
    act(() => {
      h.store.getState().linkQuotation('p1');
    });
    await mount(h, { ...WRITE, cockpit: true });
    expect(screen.getByTestId('strip')).toHaveTextContent('b1');
    expect(screen.getByTestId('strip')).toHaveAttribute('data-can-link', 'true');
  });

  it('offers Link a quotation to a cockpit writer with no links', async () => {
    const h = await loadedStore(rows(), [], {}, { access: { ...WRITE, cockpit: true } });
    await mount(h, { ...WRITE, cockpit: true });
    expect(screen.queryByTestId('strip')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Link a quotation' })).toBeInTheDocument();
  });

  it('the view switch writes ?view= with router.replace and changes the layout', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    await userEvent.click(screen.getByRole('tab', { name: 'Gantt' }));
    expect(replace).toHaveBeenCalledWith('/timelines/b1?view=gantt', { scroll: false });
    expect(screen.getByTestId('table')).toHaveAttribute('data-layout', 'gantt');
    await userEvent.click(screen.getByRole('tab', { name: 'Table' }));
    expect(screen.getByTestId('table')).toHaveAttribute('data-layout', 'table');
    expect(screen.queryByTestId('gantt')).not.toBeInTheDocument();
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('?view= in the URL wins over the stored view', async () => {
    searchString = 'view=table';
    const h = await loadedStore(rows());
    await mount(h);
    expect(screen.getByTestId('table')).toHaveAttribute('data-layout', 'table');
  });

  it('search feeds the pane\u2019s filter, mirrors it into the URL after a pause, and Clear filters resets', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search this board' }), 'quay');
    expect(screen.getByTestId('table')).toHaveTextContent('"text":"quay"');
    expect(screen.getByRole('button', { name: 'Clear filters (1)' })).toBeInTheDocument();
    await waitFor(
      () => expect(replace).toHaveBeenCalledWith('/timelines/b1?q=quay', { scroll: false }),
      {
        timeout: 2000,
      },
    );
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters (1)' }));
    expect(screen.queryByRole('button', { name: /Clear filters/ })).not.toBeInTheDocument();
  });

  it('a sort shows as a chip in every layout, clears to board order, and offers Sort by #', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    expect(screen.queryByRole('button', { name: 'Clear sort' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'stub: sort by owner' }));
    expect(screen.getByText(/Sorted by Owner/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Sort by # / }));
    expect(screen.getByText(/Sorted by ID/)).toBeInTheDocument();
    // Already ID ascending: no second way to say it.
    expect(screen.queryByRole('button', { name: /^Sort by # / })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear sort' }));
    expect(screen.queryByText(/Sorted by/)).not.toBeInTheDocument();
  });

  it('Levels 1 collapses every container and marks itself pressed', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    const group = screen.getByRole('group', { name: 'Show levels' });
    await userEvent.click(within(group).getByRole('button', { name: 'Show level 1' }));
    expect(screen.getByTestId('table')).toHaveTextContent('"collapsed":["g"]');
    expect(within(group).getByRole('button', { name: 'Show level 1' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('New item adds under the last group and focuses it', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    await userEvent.click(screen.getByRole('button', { name: 'New item' }));
    expect(h.store.getState().rows.size).toBe(4);
    const added = [...h.store.getState().rows.values()].find(
      (r) => r.id !== 'g' && r.id !== 'a' && r.id !== 'b',
    );
    expect(added?.parentId).toBe('g');
    expect(h.store.getState().focusedId).toBe(added?.id);
    await waitFor(() => expect(h.store.getState().save.pending).toBe(0));
  });

  it('shows the selection bar for a selection, with bulk actions for a writer', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    expect(screen.queryByRole('region', { name: 'Selection' })).not.toBeInTheDocument();
    act(() => h.store.getState().select('a', 'replace'));
    const bar = screen.getByRole('region', { name: 'Selection' });
    expect(within(bar).getByText('1 selected')).toBeInTheDocument();
    for (const name of [
      'Copy',
      'Cut',
      'Duplicate',
      'Delete',
      'Owner',
      'Co-owner',
      'Status',
      'Shift dates',
      'Clear selection',
    ]) {
      expect(within(bar).getByRole('button', { name })).toBeInTheDocument();
    }
    await userEvent.click(within(bar).getByRole('button', { name: 'Clear selection' }));
    expect(h.store.getState().selection.size).toBe(0);
  });

  it('the selection bar for a reader is count, Copy and close only', async () => {
    const h = await loadedStore(rows(), [], {}, { access: READ });
    await mount(h, READ);
    act(() => h.store.getState().select('a', 'replace'));
    const bar = screen.getByRole('region', { name: 'Selection' });
    expect(
      within(bar)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label') ?? b.textContent),
    ).toEqual(['Copy', 'Clear selection']);
  });

  it('Shift dates moves the selection by working days through one store command', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    const before = h.store.getState().rows.get('a')?.start;
    act(() => h.store.getState().select('a', 'replace'));
    await userEvent.click(screen.getByRole('button', { name: 'Shift dates' }));
    await userEvent.click(
      screen.getAllByRole('button', { name: 'Shift dates' }).at(-1) as HTMLElement,
    );
    expect(h.store.getState().rows.get('a')?.start).not.toBe(before);
    await waitFor(() => expect(h.store.getState().save.pending).toBe(0));
  });
});

describe('BoardFrame, colour by (RQ-0006)', () => {
  /** A ResizeObserver that reports this toolbar width, as a real layout would. */
  function stubWidth(width: number) {
    class RO {
      constructor(private cb: ResizeObserverCallback) {}
      observe() {
        queueMicrotask(() =>
          act(() => this.cb([{ contentRect: { width } } as ResizeObserverEntry], this as never)),
        );
      }
      disconnect() {}
      unobserve() {}
    }
    vi.stubGlobal('ResizeObserver', RO);
  }
  const stored = () =>
    JSON.parse(localStorage.getItem('tl:u1:b1') ?? '{}') as { colourBy?: string };

  it.each(['split', 'table', 'gantt'])(
    'the %s layout has a Colour by select, Status by default, and a Legend button',
    async (view) => {
      searchString = `view=${view}`;
      const h = await loadedStore(rows());
      await mount(h);
      const select = screen.getByRole('combobox', { name: 'Colour by' });
      expect(select).toHaveValue('status');
      expect(
        within(select)
          .getAllByRole('option')
          .map((o) => o.textContent),
      ).toEqual(['Colour by status', 'Colour by group', 'No colour']);
      expect(screen.getByRole('button', { name: 'Legend' })).toBeInTheDocument();
    },
  );

  it('changing it updates the prefs, per board', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Colour by' }), 'group');
    expect(screen.getByRole('combobox', { name: 'Colour by' })).toHaveValue('group');
    await waitFor(() => expect(stored().colourBy).toBe('group'));
  });

  it.each(['split', 'table'])(
    'on a narrow toolbar the %s layout puts Colour by and Legend in the View menu',
    async (view) => {
      stubWidth(view === 'table' ? 1000 : 1200);
      searchString = `view=${view}`;
      const h = await loadedStore(rows());
      await mount(h);
      await userEvent.click(await screen.findByRole('button', { name: 'View' }));
      expect(screen.queryByRole('combobox', { name: 'Colour by' })).not.toBeInTheDocument();
      const status = screen.getByRole('menuitemcheckbox', { name: 'Colour by status' });
      expect(status).toHaveAttribute('aria-checked', 'true');
      expect(screen.getByRole('menuitemcheckbox', { name: 'Colour by group' })).toHaveAttribute(
        'aria-checked',
        'false',
      );
      expect(screen.getByRole('menuitem', { name: 'Legend' })).toBeInTheDocument();
      await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'No colour' }));
      await waitFor(() => expect(stored().colourBy).toBe('none'));
    },
  );

  it('a reader gets the control too: it changes only their own view', async () => {
    const h = await loadedStore(rows());
    await mount(h, READ);
    expect(screen.getByRole('combobox', { name: 'Colour by' })).toBeEnabled();
  });
});

describe('BoardFrame, keyboard', () => {
  it('Ctrl+Z undoes and Ctrl+Shift+Z redoes, but not while typing', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    act(() => {
      h.store.getState().updateField('a', 'name', 'Renamed');
    });
    expect(h.store.getState().rows.get('a')?.name).toBe('Renamed');
    await userEvent.click(screen.getByRole('searchbox', { name: 'Search this board' }));
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(h.store.getState().rows.get('a')?.name).toBe('Renamed');
    (document.activeElement as HTMLElement).blur();
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(h.store.getState().rows.get('a')?.name).toBe('Quay wall');
    await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    expect(h.store.getState().rows.get('a')?.name).toBe('Renamed');
    await waitFor(() => expect(h.store.getState().save.pending).toBe(0));
  });

  it('/ focuses the search field and ? opens the shortcuts dialog', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    await userEvent.keyboard('/');
    expect(screen.getByRole('searchbox', { name: 'Search this board' })).toHaveFocus();
    (document.activeElement as HTMLElement).blur();
    await userEvent.keyboard('?');
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
  });

  it('Alt+G toggles Gantt only and Ctrl+G collapses every group', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    await userEvent.keyboard('{Alt>}g{/Alt}');
    expect(screen.getByTestId('table')).toHaveAttribute('data-layout', 'gantt');
    await userEvent.keyboard('{Alt>}g{/Alt}');
    expect(screen.getByTestId('table')).toHaveAttribute('data-layout', 'split');
    await userEvent.keyboard('{Control>}g{/Control}');
    expect(screen.getByTestId('table')).toHaveTextContent('"collapsed":["g"]');
  });

  it('Delete removes the selection and the toast offers Undo', async () => {
    const h = await loadedStore(rows(), [], {}, { deps: { bus: timelinesEvents } });
    await mount(h);
    act(() => h.store.getState().select('a', 'replace'));
    await userEvent.keyboard('{Delete}');
    expect(h.store.getState().rows.has('a')).toBe(false);
    const region = screen.getByRole('region', { name: 'Notifications' });
    await userEvent.click(within(region).getByRole('button', { name: 'Undo' }));
    expect(h.store.getState().rows.has('a')).toBe(true);
    await waitFor(() => expect(h.store.getState().save.pending).toBe(0));
  });
});

describe('BoardFrame, states', () => {
  it('shows the skeleton while loading', async () => {
    const h = await loadedStore(rows());
    const never = createBoardStore('b1', {
      api: { ...h.server.api, fetchBoard: () => new Promise(() => {}) },
    });
    render(
      <TimelinesAccessContext.Provider value={WRITE}>
        <WorkspaceProvider store={createWorkspaceStore({ api: h.server.api })}>
          <BoardProvider boardId="b1" store={never} sync={false}>
            <BoardFrame boardId="b1" />
          </BoardProvider>
        </WorkspaceProvider>
      </TimelinesAccessContext.Provider>,
    );
    expect(screen.getByText('Loading board')).toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('a missing board says so and offers the way back', async () => {
    const h = await loadedStore(rows());
    const missing = createBoardStore('b1', {
      api: {
        ...h.server.api,
        fetchBoard: async () => {
          throw new TimelinesApiError({ code: 'not-found', status: 404, message: 'gone' });
        },
      },
    });
    render(
      <TimelinesAccessContext.Provider value={WRITE}>
        <WorkspaceProvider store={createWorkspaceStore({ api: h.server.api })}>
          <BoardProvider boardId="b1" store={missing} sync={false}>
            <BoardFrame boardId="b1" />
          </BoardProvider>
        </WorkspaceProvider>
      </TimelinesAccessContext.Provider>,
    );
    expect(
      await screen.findByText(
        'This board does not exist, or it was deleted more than 30 days ago.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to boards' })).toHaveAttribute(
      'href',
      '/timelines',
    );
  });

  it('a missing board opened from Portfolio goes back to Portfolio', async () => {
    searchString = 'from=portfolio';
    const h = await loadedStore(rows());
    const missing = createBoardStore('b1', {
      api: {
        ...h.server.api,
        fetchBoard: async () => {
          throw new TimelinesApiError({ code: 'not-found', status: 404, message: 'gone' });
        },
      },
    });
    render(
      <TimelinesAccessContext.Provider value={READ}>
        <WorkspaceProvider store={createWorkspaceStore({ api: h.server.api })}>
          <BoardProvider boardId="b1" store={missing} sync={false}>
            <BoardFrame boardId="b1" />
          </BoardProvider>
        </WorkspaceProvider>
      </TimelinesAccessContext.Provider>,
    );
    expect(await screen.findByRole('link', { name: 'Back to portfolio' })).toHaveAttribute(
      'href',
      '/timelines?view=portfolio',
    );
  });

  it('a failed load says what happened and Retry loads again', async () => {
    const h = await loadedStore(rows());
    let calls = 0;
    const failing = createBoardStore('b1', {
      api: {
        ...h.server.api,
        fetchBoard: async () => {
          calls += 1;
          if (calls === 1)
            throw new TimelinesApiError({ code: 'network', status: null, message: 'x' });
          return h.server.board;
        },
      },
    });
    render(
      <TimelinesAccessContext.Provider value={WRITE}>
        <WorkspaceProvider store={createWorkspaceStore({ api: h.server.api })}>
          <BoardProvider boardId="b1" store={failing} sync={false}>
            <BoardFrame boardId="b1" />
          </BoardProvider>
        </WorkspaceProvider>
      </TimelinesAccessContext.Provider>,
    );
    expect(await screen.findByText(/the connection dropped/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to boards' })).toHaveAttribute(
      'href',
      '/timelines',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('toolbar', { name: 'Board tools' })).toBeInTheDocument();
    expect(calls).toBe(2);
  });

  it('an archived board shows the caution banner, is read-only and a writer can restore it', async () => {
    const h = await loadedStore(rows(), [], { archivedAt: '2026-03-01T00:00:00.000Z' });
    await mount(h);
    expect(screen.getByText('This board is archived.')).toBeInTheDocument();
    expect(screen.getByTestId('table')).toHaveAttribute('data-can-edit', 'false');
    expect(screen.queryByRole('button', { name: 'New item' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Restore board' }));
    await waitFor(() => expect(h.store.getState().board?.archivedAt).toBeNull());
    expect(screen.queryByText('This board is archived.')).not.toBeInTheDocument();
    await waitFor(() => expect(h.store.getState().save.pending).toBe(0));
  });

  it('a board deleted elsewhere shows the critical banner and goes read-only', async () => {
    const h = await loadedStore(rows(), [], {}, { deps: { bus: timelinesEvents } });
    await mount(h);
    act(() => timelinesEvents.emit({ kind: 'board-gone', archived: false }));
    expect(screen.getByText('This board was deleted by someone else.')).toBeInTheDocument();
    expect(screen.getByTestId('table')).toHaveAttribute('data-can-edit', 'false');
    await userEvent.click(screen.getByRole('button', { name: 'Back to boards' }));
    expect(push).toHaveBeenCalledWith('/timelines');
  });

  it('a permission downgrade removes edit affordances at once', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    expect(screen.getByRole('button', { name: 'New item' })).toBeInTheDocument();
    act(() => h.store.setState({ access: READ }));
    expect(screen.queryByRole('button', { name: 'New item' })).not.toBeInTheDocument();
    expect(screen.getByText('View only')).toBeInTheDocument();
  });
});

describe('BoardFrame, time machine (RQ-0004)', () => {
  const toolbar = () => screen.getByRole('toolbar', { name: 'Board tools' });
  for (const [who, access] of [
    ['a writer', WRITE],
    ['a reader', READ],
  ] as const) {
    it(`the board menu offers ${who} Time machine, next to Activity`, async () => {
      const h = await loadedStore(rows(), [], {}, { access });
      await mount(h, access);
      await userEvent.click(screen.getByRole('button', { name: 'Board menu' }));
      const items = screen.getAllByRole('menuitem').map((i) => i.textContent);
      expect(items.indexOf('Time machine')).toBe(items.indexOf('Activity') + 1);
      await userEvent.click(screen.getByRole('menuitem', { name: 'Time machine' }));
      expect(replace).toHaveBeenCalledWith('/timelines/b1?panel=time-machine', { scroll: false });
      expect(push).not.toHaveBeenCalled();
    });
  }

  it('toggles the panel from the toolbar', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    const toggle = within(toolbar()).getByRole('button', { name: /Time machine/ });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('complementary', { name: 'Time machine' })).not.toBeInTheDocument();
    await userEvent.click(toggle);
    expect(replace).toHaveBeenCalledWith('/timelines/b1?panel=time-machine', { scroll: false });
  });

  it('shows the open panel from the URL and closes it from the toolbar', async () => {
    searchString = 'view=gantt&panel=time-machine';
    window.history.replaceState(null, '', '/timelines/b1?view=gantt&panel=time-machine');
    const h = await loadedStore(rows());
    await mount(h);
    expect(screen.getByRole('complementary', { name: 'Time machine' })).toBeInTheDocument();
    const toggle = within(toolbar()).getByRole('button', { name: /Time machine/ });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(toggle);
    expect(replace).toHaveBeenCalledWith('/timelines/b1?view=gantt', { scroll: false });
  });

  it('shows the ghost chip in place of the baseline select while previewing', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    expect(within(toolbar()).getByRole('combobox', { name: 'Baseline' })).toBeInTheDocument();
    act(() =>
      h.store.getState().setPreview({ versionId: 'v1', when: 'Mon 15:10', rows: new Map() }),
    );
    expect(within(toolbar()).getByText('Ghosts: version of Mon 15:10')).toBeInTheDocument();
    expect(within(toolbar()).queryByRole('combobox', { name: 'Baseline' })).not.toBeInTheDocument();
    act(() => h.store.getState().setPreview(null));
    expect(within(toolbar()).getByRole('combobox', { name: 'Baseline' })).toBeInTheDocument();
  });

  describe('layout beside the panel', () => {
    const widths = { body: 1376, scroller: 1000 };
    class FakeObserver {
      cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb;
      }
      observe(el: Element) {
        const width = el.classList.contains('tl-board__body') ? widths.body : widths.scroller;
        queueMicrotask(() =>
          this.cb([{ contentRect: { width } } as ResizeObserverEntry], this as never),
        );
      }
      disconnect() {}
      unobserve() {}
    }
    beforeEach(() => {
      searchString = 'panel=time-machine';
      window.history.replaceState(null, '', '/timelines/b1?panel=time-machine');
      vi.stubGlobal('ResizeObserver', FakeObserver);
    });

    it('renders collapsed when the board can no longer keep 960px', async () => {
      const access = { ...WRITE, sub: 'tm-narrow' };
      localStorage.setItem('tl:tm-narrow:prefs', JSON.stringify({ timeMachineExpanded: true }));
      widths.body = 1376;
      const h = await loadedStore(rows(), [], {}, { access });
      await mount(h, access);
      const panel = await screen.findByRole('complementary', { name: 'Time machine' });
      await waitFor(() => expect(panel).toHaveAttribute('data-expanded', 'false'));
      expect(screen.queryByTestId('detail-pane')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'stub: expand' })).not.toBeInTheDocument();
    });

    it('expands when the board keeps 960px', async () => {
      const access = { ...WRITE, sub: 'tm-wide' };
      localStorage.setItem('tl:tm-wide:prefs', JSON.stringify({ timeMachineExpanded: true }));
      widths.body = 1856;
      const h = await loadedStore(rows(), [], {}, { access });
      await mount(h, access);
      const panel = await screen.findByRole('complementary', { name: 'Time machine' });
      await waitFor(() => expect(panel).toHaveAttribute('data-expanded', 'true'));
      expect(screen.getByTestId('detail-pane')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'stub: expand' }));
      expect(JSON.parse(localStorage.getItem('tl:tm-wide:prefs')!).timeMachineExpanded).toBe(false);
    });

    it('keeps the stored split width while the panel caps it', async () => {
      const access = { ...WRITE, sub: 'tm-split' };
      localStorage.setItem('tl:tm-split:b1', JSON.stringify({ splitWidth: 640 }));
      widths.body = 1376;
      widths.scroller = 1000;
      const h = await loadedStore(rows(), [], {}, { access });
      await mount(h, access);
      await waitFor(() => expect(screen.getByTestId('table')).toHaveAttribute('data-width', '400'));
      // Closing the panel brings the dragged width back; opening never rewrote it.
      expect(JSON.parse(localStorage.getItem('tl:tm-split:b1')!).splitWidth).toBe(640);
      cleanup();
      searchString = '';
      window.history.replaceState(null, '', '/timelines/b1');
      await mount(await loadedStore(rows(), [], {}, { access }), access);
      expect(screen.getByTestId('table')).toHaveAttribute('data-width', '640');
    });
  });
});

describe('BoardFrame, print and Export PDF (RQ-0013)', () => {
  it('renders the print header from the live view: board, view, filters, columns, levels, sort', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    const head = screen.getByTestId('print-header');
    expect(within(head).getByRole('heading', { level: 2 })).toHaveTextContent('Harbour Intake');
    expect(head).toHaveTextContent(/Exported \d\d\/\d\d\/\d\d \d\d:\d\d/);
    expect(head).toHaveTextContent('ViewSplit');
    expect(head).toHaveTextContent('FiltersNo filters');
    expect(head).toHaveTextContent('ColumnsID, Name (beside the Gantt');
    expect(head).toHaveTextContent('LevelsAll levels shown');
    expect(head).toHaveTextContent('SortBoard order');

    await userEvent.click(screen.getByRole('tab', { name: 'Table' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search this board' }), 'quay');
    await userEvent.click(screen.getByRole('button', { name: 'stub: sort by owner' }));
    expect(head).toHaveTextContent('ViewTable');
    expect(head).toHaveTextContent('Search: \u201cquay\u201d');
    // The default prefs hide ADO, Sprint and DevOps; a non-cockpit writer never gets DevOps.
    expect(head).toHaveTextContent(
      'ColumnsID, Name, Owner, Status, Start, End, % done, Effort MD, Duration, Days left, Co-owner, Dependencies, Tags',
    );
    expect(head).toHaveTextContent('collapse is off while a filter is on');
    expect(head).toHaveTextContent('SortOwner, descending');
  });

  it('the level line follows the Levels buttons', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    const group = screen.getByRole('group', { name: 'Show levels' });
    await userEvent.click(within(group).getByRole('button', { name: 'Show level 1' }));
    expect(screen.getByTestId('print-header')).toHaveTextContent('LevelsLevel 1 shown');
  });

  it('Print / Export PDF names the file "<board> - <date>" while printing, then restores the title', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    const screenTitle = document.title;
    expect(screenTitle).toContain('Harbour Intake');
    let during = '';
    const print = vi.fn(() => {
      during = document.title;
    });
    vi.stubGlobal('print', print);
    await userEvent.click(screen.getByRole('button', { name: 'Board menu' }));
    expect(screen.queryByRole('menuitem', { name: 'Print' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Print / Export PDF\u2026' }));
    expect(print).toHaveBeenCalledTimes(1);
    expect(during).toMatch(/^Harbour Intake - \d{4}-\d{2}-\d{2}$/);
    expect(document.title).toBe(during);
    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(document.title).toBe(screenTitle);
    // A second afterprint (Ctrl+P later) leaves a renamed title alone.
    document.title = 'renamed';
    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(document.title).toBe('renamed');
  });
});

describe('BoardFrame, columns (RQ-0007)', () => {
  const toolbar = () => screen.getByRole('toolbar', { name: 'Board tools' });
  const stored = (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null');

  for (const layout of ['split', 'table'] as const) {
    it(`the toolbar Columns button opens the menu in the ${layout} view`, async () => {
      searchString = `view=${layout}`;
      const h = await loadedStore(rows());
      await mount(h);
      const button = within(toolbar()).getByRole('button', { name: 'Columns' });
      expect(button).toHaveAttribute('aria-haspopup', 'menu');
      expect(button).toHaveAttribute('aria-expanded', 'false');
      await userEvent.click(button);
      const menu = await screen.findByRole('menu', { name: 'Columns' });
      expect(button).toHaveAttribute('aria-expanded', 'true');
      expect(within(menu).getByRole('menuitemcheckbox', { name: 'Successors' })).toHaveAttribute(
        'aria-checked',
        'false',
      );
      expect(within(menu).getByRole('menuitemcheckbox', { name: 'Owner' })).toHaveAttribute(
        'aria-checked',
        'true',
      );
      // The same button closes it again.
      await userEvent.click(button);
      expect(screen.queryByRole('menu', { name: 'Columns' })).not.toBeInTheDocument();
    });
  }

  it('Gantt-only has neither the toolbar button nor the board-menu item', async () => {
    searchString = 'view=gantt';
    const h = await loadedStore(rows());
    await mount(h);
    expect(within(toolbar()).queryByRole('button', { name: 'Columns' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Board menu' }));
    expect(screen.queryByRole('menuitem', { name: 'Columns\u2026' })).not.toBeInTheDocument();
  });

  it('the board menu "Columns…" opens the same menu and hands focus back to "⋯" on Esc', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    const more = screen.getByRole('button', { name: 'Board menu' });
    await userEvent.click(more);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Columns\u2026' }));
    const menu = await screen.findByRole('menu', { name: 'Columns' });
    await waitFor(() => expect(menu).toContainElement(document.activeElement as HTMLElement));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu', { name: 'Columns' })).not.toBeInTheDocument();
    expect(more).toHaveFocus();
  });

  it('focus returns to the toolbar button that opened the menu', async () => {
    const h = await loadedStore(rows());
    await mount(h);
    const button = within(toolbar()).getByRole('button', { name: 'Columns' });
    await userEvent.click(button);
    await screen.findByRole('menu', { name: 'Columns' });
    await userEvent.keyboard('{Escape}');
    expect(button).toHaveFocus();
  });

  it('a reader can choose columns; the choice is stored for the board and as the last set', async () => {
    const h = await loadedStore(rows(), [], {}, { access: READ });
    await mount(h, READ);
    await userEvent.click(within(toolbar()).getByRole('button', { name: 'Columns' }));
    const menu = await screen.findByRole('menu', { name: 'Columns' });
    await userEvent.click(within(menu).getByRole('menuitemcheckbox', { name: 'Successors' }));
    expect(within(menu).getByRole('menuitemcheckbox', { name: 'Successors' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    // DevOps is never offered outside the cockpit.
    expect(within(menu).queryByRole('menuitemcheckbox', { name: 'DevOps' })).toBeNull();
    expect(stored('tl:u1:b1').hiddenColumns).not.toContain('successors');
    expect(stored('tl:u1:b1').columnsVersion).toBe(2);
    expect(stored('tl:u1:prefs').lastColumns.hidden).not.toContain('successors');
    // Nothing went to the server: no op batch, no workspace batch, nothing queued.
    expect(h.server.posted).toHaveLength(0);
    expect(h.server.wsPosted).toHaveLength(0);
    expect(h.store.getState().save.pending).toBe(0);
  });

  it('a board with nothing stored starts from the last set chosen on another board', async () => {
    localStorage.setItem(
      'tl:u1:prefs',
      JSON.stringify({ dateFormat: 'dmy2', lastColumns: { hidden: ['owner'], version: 2 } }),
    );
    const h = await loadedStore(rows());
    await mount(h);
    await userEvent.click(within(toolbar()).getByRole('button', { name: 'Columns' }));
    const menu = await screen.findByRole('menu', { name: 'Columns' });
    expect(within(menu).getByRole('menuitemcheckbox', { name: 'Owner' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    expect(within(menu).getByRole('menuitemcheckbox', { name: 'ADO' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });
});
