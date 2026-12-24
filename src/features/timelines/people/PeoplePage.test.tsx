// PeoplePage (Project Planning's settings page) over a real workspace store and a
// stubbed fetch for /access, /portfolio and /people/emails: the settings heading and
// the tabs slot, grouping, usage, writer controls, reader text, admin settings, and
// the work-email column only a Planning settings editor gets.

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceProvider, createWorkspaceStore } from '@/features/timelines/state';
import { fakeServer, payloadOf } from '@/features/timelines/state/testkit';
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

const EMAILS = '/api/timelines/people/emails';

async function mount(
  access: { level: 'read' | 'write'; admin: boolean },
  emails: { put?: (body: unknown) => Response } = {},
) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === EMAILS && init?.method === 'PUT') {
      const body: unknown = JSON.parse(String(init.body));
      return emails.put?.(body) ?? new Response(JSON.stringify(body), { status: 200 });
    }
    if (url === EMAILS) {
      return new Response(JSON.stringify({ emails: { p1: 'person.a@example.test' } }), {
        status: 200,
      });
    }
    const body = url.endsWith('/access')
      ? // Planning settings edit follows the old write level: migration 0012 granted it.
        { ...access, cockpit: true, settings: access.level === 'write', sub: 'u1' }
      : {
          boards: [
            {
              id: 'b1',
              functionalContactId: 'p2',
              backendContactId: null,
              frontendContactId: null,
            },
          ],
          rows: [
            { boardId: 'b1', ownerId: 'p1', coOwnerId: null },
            { boardId: 'b1', ownerId: 'p1', coOwnerId: 'p2' },
          ],
        };
    return new Response(JSON.stringify(body), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  const server = fakeServer(payloadOf([]));
  server.workspace = {
    people: [person('p1', 'Person A', 'a1'), person('p2', 'Person B', null)],
    areas: [{ id: 'a1', name: 'Delivery', position: 1000 }],
    budgetGroups: [{ id: 'g1', name: 'Core', plannedMdTenths: 100 }],
    settings: { timezone: 'Europe/Rome', adoBaseUrl: null, adoIterationPattern: null },
    wrev: 1,
  };
  const store = createWorkspaceStore({ api: server.api });
  await store.getState().load();
  render(
    <WorkspaceProvider store={store}>
      <PeoplePage />
    </WorkspaceProvider>,
  );
  return { store, server, fetchMock };
}

async function openEmails() {
  fireEvent.click(await screen.findByRole('tab', { name: 'Work emails' }));
}

const puts = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls
    .filter(([url, init]) => url === EMAILS && (init as RequestInit | undefined)?.method === 'PUT')
    .map(([, init]) => JSON.parse(String((init as RequestInit).body)));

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

  it('lets an admin set the iteration path pattern, with its tokens explained', async () => {
    const { store } = await mount({ level: 'write', admin: true });
    const field = await screen.findByLabelText('Azure DevOps iteration path pattern');
    expect(field).toHaveAccessibleDescription(/\{yyyy\}.*\{pp\}.*\{sprint\}/);
    fireEvent.change(field, { target: { value: ' Programme\\{yyyy}\\{pp}\\{sprint} ' } });
    fireEvent.blur(field);
    expect(store.getState().settings.adoIterationPattern).toBe('Programme\\{yyyy}\\{pp}\\{sprint}');
    // The field re-keys on its stored value, so the committed one is a new element.
    const saved = screen.getByLabelText('Azure DevOps iteration path pattern');
    expect(saved).toHaveValue('Programme\\{yyyy}\\{pp}\\{sprint}');
    fireEvent.change(saved, { target: { value: '' } });
    fireEvent.blur(saved);
    expect(store.getState().settings.adoIterationPattern).toBeNull();
  });

  it('refuses a pattern without {sprint} before it is sent, and says why', async () => {
    const { store } = await mount({ level: 'write', admin: true });
    const field = await screen.findByLabelText('Azure DevOps iteration path pattern');
    fireEvent.change(field, { target: { value: 'Programme\\{yyyy}\\{pp}' } });
    fireEvent.blur(field);
    expect(await screen.findByText(/needs \{pp\} and \{sprint\}/)).toBeInTheDocument();
    expect(store.getState().settings.adoIterationPattern).toBeNull();
    expect(field).toHaveValue('');
  });

  it('shows the iteration path pattern to no one but an admin', async () => {
    await mount({ level: 'write', admin: false });
    await screen.findByText('2 rows · 1 board');
    expect(screen.queryByLabelText('Azure DevOps iteration path pattern')).toBeNull();
  });

  it('deletes through the reassign dialog, naming where the person is used', async () => {
    const { store } = await mount({ level: 'write', admin: false });
    await screen.findByText('2 rows · 1 board');
    fireEvent.click(screen.getByRole('button', { name: 'Delete Person A' }));
    expect(
      await screen.findByText(
        'Person A is owner on 2 rows, co-owner on 0 rows and key contact on 0 boards.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reassign and delete' }));
    await waitFor(() => expect(store.getState().people.has('p1')).toBe(false));
  });

  it('keeps the addresses off the details view, and asks for none until the switch', async () => {
    const { fetchMock } = await mount({ level: 'write', admin: false });
    await screen.findByText('2 rows · 1 board');
    expect(await screen.findByRole('tab', { name: 'Details' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.queryByRole('columnheader', { name: 'Work email' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Delete Person A' })).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => url === EMAILS)).toBe(false);
  });

  it('gives an editor a Work emails view with the stored address', async () => {
    await mount({ level: 'write', admin: false });
    await openEmails();
    expect(await screen.findByRole('columnheader', { name: 'Work email' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Role' })).toBeNull();
    const cell = await screen.findByRole('textbox', { name: 'Work email of Person A' });
    expect(cell).toHaveValue('person.a@example.test');
    expect(screen.getByRole('textbox', { name: 'Work email of Person B' })).toHaveValue('');
    expect(screen.getByText(/Only Planning settings editors and admins see them/)).toBeVisible();
  });

  it('gives a reader no switch and no column, and never asks for the addresses', async () => {
    const { fetchMock } = await mount({ level: 'read', admin: false });
    await screen.findByText('2 rows · 1 board');
    expect(screen.queryByRole('tab', { name: 'Work emails' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Work email' })).toBeNull();
    expect(screen.queryByText(/Work emails fill/)).toBeNull();
    expect(fetchMock.mock.calls.some(([url]) => url === EMAILS)).toBe(false);
  });

  it('saves an address, normalised, and clears one with an empty cell', async () => {
    const { fetchMock } = await mount({ level: 'write', admin: false });
    await openEmails();
    const b = await screen.findByRole('textbox', { name: 'Work email of Person B' });
    fireEvent.change(b, { target: { value: ' Person.B@Example.Test ' } });
    fireEvent.blur(b);
    await waitFor(() =>
      expect(puts(fetchMock)).toEqual([{ personId: 'p2', email: 'person.b@example.test' }]),
    );
    expect(screen.getByRole('textbox', { name: 'Work email of Person B' })).toHaveValue(
      'person.b@example.test',
    );
    const a = screen.getByRole('textbox', { name: 'Work email of Person A' });
    fireEvent.change(a, { target: { value: '' } });
    fireEvent.blur(a);
    await waitFor(() => expect(puts(fetchMock)).toHaveLength(2));
    expect(puts(fetchMock)[1]).toEqual({ personId: 'p1', email: null });
  });

  it('refuses something that is not one address without sending it', async () => {
    const { fetchMock } = await mount({ level: 'write', admin: false });
    await openEmails();
    const b = await screen.findByRole('textbox', { name: 'Work email of Person B' });
    fireEvent.change(b, { target: { value: 'Person B <b@example.test>' } });
    fireEvent.blur(b);
    expect(screen.getByRole('alert')).toHaveTextContent('That is not one work email address');
    expect(b).toHaveValue('');
    expect(puts(fetchMock)).toEqual([]);
  });

  it('puts the stored address back and says why when the server refuses', async () => {
    await mount(
      { level: 'write', admin: false },
      {
        put: () =>
          new Response(JSON.stringify({ error: 'This person does not exist or was deleted.' }), {
            status: 404,
          }),
      },
    );
    await openEmails();
    const a = await screen.findByRole('textbox', { name: 'Work email of Person A' });
    fireEvent.change(a, { target: { value: 'other@example.test' } });
    fireEvent.blur(a);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This person does not exist or was deleted.',
    );
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Work email of Person A' })).toHaveValue(
        'person.a@example.test',
      ),
    );
  });
});
