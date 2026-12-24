// The board settings dialog's scheduling choice: two questions over the one
// dependency_mode column. "Record only" is none; "Automatic" plus "New
// dependencies are" is flexible or strict. And the UF Key Contacts (RQ-0018):
// three optional pickers, saved with the rest of the dialog in one board.update.

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { TlBoard, TlDependencyMode, TlPerson } from '@/domain/timelines';
import { BoardProvider, WorkspaceProvider, createWorkspaceStore } from '@/features/timelines/state';
import { leaf, loadedStore, row } from '@/features/timelines/state/testkit';
import { BoardSettingsDialog } from './BoardSettingsDialog';

afterEach(cleanup);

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

async function open(mode: TlDependencyMode, over: Partial<TlBoard> = {}) {
  const h = await loadedStore(
    [row({ id: 'g', level: 1, num: 1 }), leaf('a', 'g', 0, 1, { num: 2 })],
    [],
    { dependencyMode: mode, ...over },
  );
  h.server.workspace = {
    ...h.server.workspace,
    people: [person('p1', 'Person A'), person('p2', 'Person B')],
  };
  const ws = createWorkspaceStore({ api: h.server.api });
  await ws.getState().load();
  const board = h.store.getState().board!;
  let closed = false;
  render(
    <WorkspaceProvider store={ws}>
      <BoardProvider boardId="b1" store={h.store} sync={false}>
        <BoardSettingsDialog
          board={board}
          canLinkQuotation={false}
          linkNames={null}
          linkIds={[]}
          onUnlink={() => undefined}
          onLinkQuotation={() => undefined}
          onClose={() => {
            closed = true;
          }}
        />
      </BoardProvider>
    </WorkspaceProvider>,
  );
  return { h, closed: () => closed };
}

const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));

describe('BoardSettingsDialog scheduling', () => {
  it('shows a flexible board as Automatic with Flexible new links', async () => {
    await open('flexible');
    expect(screen.getByRole('radio', { name: 'Automatic' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Flexible' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Strict' })).not.toBeChecked();
  });

  it('shows a strict board as Automatic with Strict new links', async () => {
    await open('strict');
    expect(screen.getByRole('radio', { name: 'Automatic' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Strict' })).toBeChecked();
  });

  it('hides the new-link default on a Record only board', async () => {
    await open('none');
    expect(screen.getByRole('radio', { name: 'Record only' })).toBeChecked();
    expect(screen.queryByRole('radio', { name: 'Flexible' })).toBeNull();
    expect(screen.queryByText('New dependencies are')).toBeNull();
  });

  it('writes Strict as the one column value', async () => {
    const { h, closed } = await open('flexible');
    fireEvent.click(screen.getByRole('radio', { name: 'Strict' }));
    save();
    expect(h.store.getState().board?.dependencyMode).toBe('strict');
    expect(closed()).toBe(true);
  });

  it('writes Record only as none, and back to Automatic restores the chosen default', async () => {
    const { h } = await open('strict');
    fireEvent.click(screen.getByRole('radio', { name: 'Record only' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Automatic' }));
    expect(screen.getByRole('radio', { name: 'Strict' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Record only' }));
    save();
    expect(h.store.getState().board?.dependencyMode).toBe('none');
  });

  it('leaving Record only picks Flexible when nothing else was chosen', async () => {
    const { h } = await open('none');
    fireEvent.click(screen.getByRole('radio', { name: 'Automatic' }));
    expect(screen.getByRole('radio', { name: 'Flexible' })).toBeChecked();
    save();
    expect(h.store.getState().board?.dependencyMode).toBe('flexible');
  });
});

describe('BoardSettingsDialog UF Key Contacts', () => {
  const pick = async (role: string, from: string, name: string) => {
    fireEvent.click(screen.getByRole('button', { name: `${role} contact: ${from}` }));
    fireEvent.click(await screen.findByRole('option', { name: new RegExp(`^${name}`) }));
  };

  it('shows Functional, Backend and Frontend under UF Key Contacts, with no Lead', async () => {
    await open('flexible', { functionalContactId: 'p1' });
    const group = screen.getByRole('group', { name: 'UF Key Contacts' });
    expect(
      within(group).getByRole('button', { name: 'Functional contact: Person A' }),
    ).toBeVisible();
    expect(within(group).getByRole('button', { name: 'Backend contact: Not set' })).toBeVisible();
    expect(within(group).getByRole('button', { name: 'Frontend contact: Not set' })).toBeVisible();
    expect(screen.queryByText('Lead')).toBeNull();
  });

  it('saves only the roles that changed, in the one board.update of the dialog', async () => {
    const { h } = await open('flexible', { functionalContactId: 'p1' });
    await pick('Backend', 'Not set', 'Person B');
    await pick('Functional', 'Person A', 'Not set');
    save();
    expect(h.store.getState().board).toMatchObject({
      functionalContactId: null,
      backendContactId: 'p2',
      frontendContactId: null,
    });
    await waitFor(() => expect(h.server.posted).toHaveLength(1));
    expect(h.server.posted[0]!.ops).toEqual([
      {
        kind: 'board.update',
        fields: {
          functionalContactId: { from: 'p1', to: null },
          backendContactId: { from: null, to: 'p2' },
        },
      },
    ]);
    // Board settings are a plain commit, as before: not on the row undo stack.
    expect(h.store.getState().canUndo).toBe(false);
  });
});
