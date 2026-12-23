// The item drawer over a real board store and a fake server: writers edit, readers
// read, containers are calculated, dependencies go through the store.

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BoardProvider, WorkspaceProvider, createWorkspaceStore } from '@/features/timelines/state';
import { WRITE, dep, leaf, loadedStore, row } from '@/features/timelines/state/testkit';
import { ItemDrawer } from './ItemDrawer';

afterEach(cleanup);

const READ = { ...WRITE, level: 'read' as const };

const rows = () => [
  row({ id: 'g', level: 1, num: 1, name: 'Foundations' }),
  leaf('a', 'g', 5, 8, {
    num: 2,
    name: 'Quay wall',
    status: 'in-progress',
    pct: 40,
    effortTenths: 50,
  }),
  leaf('b', 'g', 0, 2, { num: 3, name: 'Dredging' }),
];

async function mount(
  ui: (store: Awaited<ReturnType<typeof loadedStore>>) => ReactNode,
  opts: {
    read?: boolean;
    deps?: ReturnType<typeof dep>[];
    rows?: ReturnType<typeof rows>;
    extra?: ReturnType<typeof leaf>[];
    pattern?: string;
  } = {},
) {
  const h = await loadedStore(
    [...(opts.rows ?? rows()), ...(opts.extra ?? [])],
    opts.deps ?? [],
    {},
    opts.read ? { access: READ } : {},
  );
  if (opts.pattern !== undefined) {
    h.server.workspace.settings = {
      ...h.server.workspace.settings,
      adoIterationPattern: opts.pattern,
    };
  }
  const ws = createWorkspaceStore({ api: h.server.api });
  await ws.getState().load();
  const view = render(
    <WorkspaceProvider store={ws}>
      <BoardProvider boardId="b1" store={h.store} sync={false}>
        {ui(h)}
      </BoardProvider>
    </WorkspaceProvider>,
  );
  return { h, ...view };
}

describe('ItemDrawer', () => {
  it('renders nothing for a null row', async () => {
    await mount(() => <ItemDrawer rowId={null} onClose={() => undefined} canEdit />);
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });

  it('lets a writer edit a field through the store', async () => {
    const { h } = await mount(() => <ItemDrawer rowId="a" onClose={() => undefined} canEdit />);
    const name = screen.getByRole('textbox', { name: 'Name' });
    expect(name).toHaveValue('Quay wall');
    fireEvent.change(name, { target: { value: 'Quay wall east' } });
    fireEvent.blur(name);
    expect(h.store.getState().rows.get('a')?.name).toBe('Quay wall east');
    await waitFor(() => expect(h.store.getState().save.pending).toBe(0));
  });

  it('opens the End calendar on the Start month and refuses an earlier day', async () => {
    const { h } = await mount(() => <ItemDrawer rowId="c" onClose={() => undefined} canEdit />, {
      rows: [
        ...rows(),
        leaf('c', 'g', null, null, { num: 4, name: 'Bollards', start: '2027-02-26' }),
      ],
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Choose end' }));
    const dialog = await screen.findByRole('dialog', { name: 'Choose end' });
    expect(within(dialog).getByText('February 2027')).toBeInTheDocument();
    const early = within(dialog).getByRole('button', {
      name: '24 February 2027, before the start date',
    });
    expect(early).toHaveAttribute('aria-disabled', 'true');
    await user.click(early);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The end date cannot be before the start date.',
    );
    expect(h.store.getState().rows.get('c')?.end).toBeNull();
    expect(h.store.getState().save.pending).toBe(0);
  });

  it('shows a store refusal on the status line', async () => {
    await mount(() => <ItemDrawer rowId="a" onClose={() => undefined} canEdit />);
    const pct = screen.getByRole('spinbutton', { name: 'Percent done' });
    fireEvent.change(pct, { target: { value: '140' } });
    fireEvent.blur(pct);
    expect(screen.getByRole('status')).toHaveTextContent('Use a value from 0 to 100.');
  });

  it('gives a reader text and no edit controls', async () => {
    await mount(() => <ItemDrawer rowId="a" onClose={() => undefined} canEdit={false} />, {
      read: true,
    });
    expect(screen.getByRole('heading', { level: 1, name: 'Quay wall' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('spinbutton')).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Add a task this waits for' })).toBeNull();
    expect(screen.getByText('40%')).toBeInTheDocument();
    expect(screen.getByText('5 MD')).toBeInTheDocument();
  });

  it("shows a container's derived fields disabled with the note", async () => {
    await mount(() => <ItemDrawer rowId="g" onClose={() => undefined} canEdit />);
    expect(screen.getByText('Calculated from sub-items')).toBeInTheDocument();
    expect(screen.getByRole('spinbutton', { name: 'Percent done' })).toBeDisabled();
    // DateInput renders a disabled date as text, not an input.
    expect(screen.queryByLabelText('Start')).toBeNull();
    expect(screen.getByText('02/03/26')).toBeInTheDocument();
  });

  // The testkit's working day 0 is Monday 2026-03-02, ISO week 10: P03.W1W2.
  const prop = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling;

  it('shows the sprint of a row with a start date and no end date', async () => {
    await mount(() => <ItemDrawer rowId="s" onClose={() => undefined} canEdit />, {
      extra: [leaf('s', 'g', 0, null, { num: 4, name: 'Open-ended survey' })],
    });
    expect(prop('Sprint')).toHaveTextContent('P03.W1W2');
  });

  it('shows the sprint the row starts in when it spans into the next period', async () => {
    // wd(20) is 2026-03-30, ISO week 14: P04.W1W2. The row starts in P03.
    await mount(() => <ItemDrawer rowId="x" onClose={() => undefined} canEdit />, {
      extra: [leaf('x', 'g', 0, 20, { num: 4, name: 'Long haul' })],
    });
    expect(prop('Sprint')).toHaveTextContent('P03.W1W2');
  });

  it('shows no Iteration path until a pattern is set', async () => {
    await mount(() => <ItemDrawer rowId="a" onClose={() => undefined} canEdit />);
    expect(screen.queryByText('Iteration path', { selector: 'dt' })).toBeNull();
  });

  it('shows the Iteration path once a pattern is set', async () => {
    await mount(() => <ItemDrawer rowId="x" onClose={() => undefined} canEdit={false} />, {
      read: true,
      extra: [leaf('x', 'g', 0, 20, { num: 4, name: 'Long haul' })],
      pattern: 'Programme\\{yyyy}\\{pp}\\{sprint}',
    });
    expect(prop('Iteration path')).toHaveTextContent('Programme\\2026\\P03\\P03.W1W2');
  });

  it('adds a dependency through the store, with the board default strictness', async () => {
    const { h } = await mount(() => <ItemDrawer rowId="a" onClose={() => undefined} canEdit />);
    const picker = screen.getByRole('combobox', { name: 'Add a task this waits for' });
    fireEvent.change(picker, { target: { value: 'b' } });
    const deps = [...h.store.getState().deps.values()];
    expect(deps).toHaveLength(1);
    expect(deps[0]).toMatchObject({
      predId: 'b',
      succId: 'a',
      type: 'FS',
      lagDays: 0,
      strictness: 'flexible',
    });
    expect(screen.getByRole('list', { name: 'Waits for' })).toHaveTextContent('#3');
    await waitFor(() => expect(h.store.getState().save.pending).toBe(0));
  });

  it('edits type and lag, removes, and says "Not met" on a violated link', async () => {
    // a runs after b's dates, so b -> a is met; reverse it so a -> b is violated.
    const { h } = await mount(() => <ItemDrawer rowId="b" onClose={() => undefined} canEdit />, {
      deps: [dep('a', 'b')],
    });
    const list = screen.getByRole('list', { name: 'Waits for' });
    expect(within(list).getByText('Not met')).toBeInTheDocument();

    fireEvent.change(within(list).getByRole('combobox'), { target: { value: 'SS' } });
    expect(h.store.getState().deps.get('a>b')?.type).toBe('SS');

    fireEvent.click(within(list).getByRole('button', { name: 'Increase lag by 1' }));
    expect(h.store.getState().deps.get('a>b')?.lagDays).toBe(1);

    fireEvent.click(within(list).getByRole('button', { name: /^Remove dependency, #2/ }));
    expect(h.store.getState().deps.size).toBe(0);
    await waitFor(() => expect(h.store.getState().save.pending).toBe(0));
  });

  it('names the types in plain words and says what the chosen strictness does', async () => {
    await mount(() => <ItemDrawer rowId="b" onClose={() => undefined} canEdit />, {
      deps: [dep('a', 'b')],
    });
    const list = screen.getByRole('list', { name: 'Waits for' });
    expect(within(list).getByRole('option', { name: 'Finish to start' })).toBeInTheDocument();
    expect(within(list).getByRole('option', { name: 'Start to finish' })).toBeInTheDocument();
    // A board that follows flexible: the switch shows Flexible, the help says so.
    expect(within(list).getByRole('radio', { name: 'Flexible' })).toBeChecked();
    expect(within(list).getByText('Moves this only when the link breaks.')).toBeInTheDocument();
  });

  it('sets strictness explicitly, and words the help from the row side', async () => {
    const { h } = await mount(() => <ItemDrawer rowId="a" onClose={() => undefined} canEdit />, {
      deps: [dep('a', 'b')],
    });
    const list = screen.getByRole('list', { name: 'Blocks' });
    fireEvent.click(within(list).getByRole('radio', { name: 'Strict' }));
    expect(h.store.getState().deps.get('a>b')?.strictness).toBe('strict');
    expect(
      within(list).getByText('Keeps the gap: moves #3 whenever this moves.'),
    ).toBeInTheDocument();
    await waitFor(() => expect(h.store.getState().save.pending).toBe(0));
  });

  it('moves the switch with the arrow keys', async () => {
    const { h } = await mount(() => <ItemDrawer rowId="b" onClose={() => undefined} canEdit />, {
      deps: [dep('a', 'b')],
    });
    const flexible = screen.getByRole('radio', { name: 'Flexible' });
    flexible.focus();
    fireEvent.keyDown(flexible, { key: 'ArrowRight' });
    expect(h.store.getState().deps.get('a>b')?.strictness).toBe('strict');
    expect(screen.getByRole('radio', { name: 'Strict' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('radio', { name: 'Flexible' })).toHaveAttribute('tabindex', '-1');
  });

  it('disables the switch on a Record only board and says why', async () => {
    const h = await loadedStore(rows(), [dep('a', 'b', 'FS', 0, 'strict')], {
      dependencyMode: 'none',
    });
    const ws = createWorkspaceStore({ api: h.server.api });
    await ws.getState().load();
    render(
      <WorkspaceProvider store={ws}>
        <BoardProvider boardId="b1" store={h.store} sync={false}>
          <ItemDrawer rowId="b" onClose={() => undefined} canEdit />
        </BoardProvider>
      </WorkspaceProvider>,
    );
    expect(screen.getByRole('radio', { name: 'Strict' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Strict' })).toBeChecked();
    expect(
      screen.getByText('Record only: nothing moves automatically (Board settings)'),
    ).toBeInTheDocument();
  });

  it('loads the item activity on the Activity tab', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            entries: [
              {
                rev: 3,
                seq: 1,
                at: '2026-03-04T10:00:00.000Z',
                opId: 'o1',
                actor: 'u2',
                actorName: 'Person B',
                entity: 'row',
                entityId: 'a',
                op: 'update',
                fields: { pct: { from: 0, to: 40 } },
                after: null,
              },
            ],
            nextCursor: null,
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      await mount(() => <ItemDrawer rowId="a" onClose={() => undefined} canEdit />);
      fireEvent.click(screen.getByRole('tab', { name: 'Activity' }));
      await screen.findByText(/changed % done on/);
      const url = (fetchMock.mock.calls[0] as unknown as [string])[0];
      expect(url).toContain('/api/timelines/boards/b1/activity?row=a');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
