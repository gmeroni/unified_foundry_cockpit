// PeoplePage (Project Planning's settings page) over a real workspace store and a
// stubbed fetch for /access and /portfolio: the settings heading and the tabs slot,
// grouping, usage, writer controls, reader text, admin settings.

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceProvider, createWorkspaceStore } from '@/state/timelines';
import { fakeServer, payloadOf } from '@/state/timelines/testkit';
import { PeoplePage } from './PeoplePage';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const person = (id: string, name: string, areaId: string | null) => ({
  id,
  name,
  fullName: null,
  areaId,
  role: null,
  kind: 'member' as const,
  color: null,
  active: true,
});

async function mount(access: { level: 'read' | 'write'; admin: boolean }) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const body = url.endsWith('/access')
        ? // Planning settings edit follows the old write level: migration 0012 granted it.
          { ...access, cockpit: true, settings: access.level === 'write', sub: 'u1' }
        : {
            boards: [{ id: 'b1', leadId: 'p2' }],
            rows: [
              { boardId: 'b1', ownerId: 'p1', coOwnerId: null },
              { boardId: 'b1', ownerId: 'p1', coOwnerId: 'p2' },
            ],
          };
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
  const server = fakeServer(payloadOf([]));
  server.workspace = {
    people: [person('p1', 'Person A', 'a1'), person('p2', 'Person B', null)],
    areas: [{ id: 'a1', name: 'Delivery', position: 1000 }],
    budgetGroups: [{ id: 'g1', name: 'Core', plannedMdTenths: 100 }],
    settings: { timezone: 'Europe/Rome', adoBaseUrl: null },
    wrev: 1,
  };
  const store = createWorkspaceStore({ api: server.api });
  await store.getState().load();
  render(
    <WorkspaceProvider store={store}>
      <PeoplePage />
    </WorkspaceProvider>,
  );
  return { store, server };
}

describe('PeoplePage', () => {
  it('reads as the Planning settings page, with the people under their own section', async () => {
    await mount({ level: 'write', admin: false });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Planning settings');
    const section = screen.getByRole('region', { name: 'People & areas' });
    expect(within(section).getByText('2 people across 1 area')).toBeInTheDocument();
  });

  it('puts the tabs the route gives it under the h1', async () => {
    const { store } = await mount({ level: 'write', admin: false });
    cleanup();
    render(
      <WorkspaceProvider store={store}>
        <PeoplePage tabs={<nav aria-label="Planning settings">tabs</nav>} />
      </WorkspaceProvider>,
    );
    const h1 = screen.getByRole('heading', { level: 1 });
    const nav = screen.getByRole('navigation', { name: 'Planning settings' });
    expect(h1.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('groups people by area and counts where each is used', async () => {
    await mount({ level: 'write', admin: false });
    expect(await screen.findByText('2 rows · 1 board')).toBeInTheDocument();
    expect(screen.getAllByText('Delivery').length).toBeGreaterThan(0);
    expect(screen.getAllByText('No area').length).toBeGreaterThan(0);
  });

  it('renames a person through the store', async () => {
    const { store } = await mount({ level: 'write', admin: false });
    const input = await screen.findByRole('textbox', { name: 'Name of Person A' });
    fireEvent.change(input, { target: { value: 'Person Alpha' } });
    fireEvent.blur(input);
    expect(store.getState().people.get('p1')?.name).toBe('Person Alpha');
  });

  it('shows text and no edit controls to a reader, and no settings', async () => {
    await mount({ level: 'read', admin: false });
    await screen.findByText('2 rows · 1 board');
    expect(screen.queryByRole('textbox', { name: /Name of/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add person' })).toBeNull();
    expect(screen.queryByText('Workspace settings')).toBeNull();
  });

  it('shows workspace settings to an admin and saves the time zone', async () => {
    const { store } = await mount({ level: 'write', admin: true });
    const tz = await screen.findByLabelText('Time zone');
    fireEvent.change(tz, { target: { value: 'Europe/London' } });
    fireEvent.blur(tz);
    expect(store.getState().settings.timezone).toBe('Europe/London');
    expect(
      within(screen.getByRole('region', { name: 'Workspace settings' })).getByText('Budget groups'),
    ).toBeInTheDocument();
    await waitFor(() => expect(store.getState().settings.timezone).toBe('Europe/London'));
  });

  it('deletes through the reassign dialog, naming where the person is used', async () => {
    const { store } = await mount({ level: 'write', admin: false });
    await screen.findByText('2 rows · 1 board');
    fireEvent.click(screen.getByRole('button', { name: 'Delete Person A' }));
    expect(
      await screen.findByText(
        'Person A is owner on 2 rows, co-owner on 0 rows and lead of 0 boards.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reassign and delete' }));
    await waitFor(() => expect(store.getState().people.has('p1')).toBe(false));
  });
});
