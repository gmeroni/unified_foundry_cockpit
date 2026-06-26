import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import Projects from './index';
import { useStore } from '../../state/store';

beforeEach(() => {
  useStore.getState().resetToSeed();
});

/** Open the Add-project modal, fill it, and submit. */
async function addProjectViaModal(
  user: ReturnType<typeof userEvent.setup>,
  opts: { name: string; start?: string; end?: string; priced?: boolean },
) {
  // there can be two "Add project" buttons (header + empty state); the first works
  await user.click(screen.getAllByRole('button', { name: /add project/i })[0]);

  const dialog = await screen.findByRole('dialog');
  const name = within(dialog).getByLabelText('Name');
  await user.clear(name);
  await user.type(name, opts.name);

  if (opts.start) {
    const start = within(dialog).getByLabelText('Start month');
    await user.clear(start);
    await user.type(start, opts.start);
  }
  if (opts.end) {
    const end = within(dialog).getByLabelText('End month');
    await user.clear(end);
    await user.type(end, opts.end);
  }
  if (opts.priced) {
    await user.click(within(dialog).getByRole('checkbox'));
  }

  await user.click(
    within(dialog).getByRole('button', { name: /^add project$/i }),
  );
}

describe('Projects & SOW view', () => {
  it('adds a project via the modal — shows in the table and the store', async () => {
    const user = userEvent.setup();
    render(<Projects />);

    await addProjectViaModal(user, {
      name: 'Data Foundation',
      start: '2026-01',
      end: '2026-06',
    });

    // visible in the table
    expect(
      await screen.findByDisplayValue('Data Foundation'),
    ).toBeInTheDocument();

    // present in the store
    const projects = useStore.getState().data.projects;
    expect(projects).toHaveLength(1);
    expect(projects[0].name).toBe('Data Foundation');
    expect(projects[0].startMonth).toBe('2026-01');
    expect(projects[0].endMonth).toBe('2026-06');
  });

  it('shows the unpriced badge and toggling priced updates the store', async () => {
    const user = userEvent.setup();
    render(<Projects />);

    await addProjectViaModal(user, { name: 'Unpriced One' });

    const id = useStore.getState().data.projects[0].id;
    expect(useStore.getState().data.projects[0].priced).toBe(false);

    // unpriced badge visible (scoped to the row badge, not the filter option)
    expect(screen.getByTestId(`unpriced-${id}`)).toBeInTheDocument();

    // toggle priced via the switch
    await user.click(screen.getByRole('switch', { name: /priced/i }));

    expect(
      useStore.getState().data.projects.find((p) => p.id === id)!.priced,
    ).toBe(true);
    // badge gone once priced
    expect(screen.queryByTestId(`unpriced-${id}`)).not.toBeInTheDocument();
  });

  it('adds a SOW then assigns it to a project via the select', async () => {
    const user = userEvent.setup();
    render(<Projects />);

    await addProjectViaModal(user, { name: 'Proj A' });

    // add a SOW from the SOW manager
    await user.click(screen.getByRole('button', { name: /^add sow$/i }));

    const sow = useStore.getState().data.sows[0];
    expect(sow).toBeTruthy();

    // assign it on the project row's SOW select
    const sowSelect = screen.getByLabelText('SOW for Proj A');
    await user.selectOptions(sowSelect, sow.id);

    expect(useStore.getState().data.projects[0].sowId).toBe(sow.id);
  });

  it('blocks removing a referenced SOW and removes an unreferenced one', async () => {
    const user = userEvent.setup();
    render(<Projects />);

    await addProjectViaModal(user, { name: 'Linked Proj' });

    // add two SOWs
    await user.click(screen.getByRole('button', { name: /^add sow$/i }));
    await user.click(screen.getByRole('button', { name: /^add sow$/i }));
    const [sowA, sowB] = useStore.getState().data.sows;
    expect(useStore.getState().data.sows).toHaveLength(2);

    // link sowA to the project
    await user.selectOptions(screen.getByLabelText('SOW for Linked Proj'), sowA.id);
    expect(useStore.getState().data.projects[0].sowId).toBe(sowA.id);

    // try removing the referenced SOW -> blocked + message
    await user.click(screen.getByRole('button', { name: `Remove ${sowA.name}` }));
    expect(screen.getByTestId('sow-blocked')).toHaveTextContent(
      /used by 1 project; unlink them first/i,
    );
    expect(
      useStore.getState().data.sows.some((s) => s.id === sowA.id),
    ).toBe(true);

    // removing the unreferenced SOW works
    await user.click(screen.getByRole('button', { name: `Remove ${sowB.name}` }));
    expect(
      useStore.getState().data.sows.some((s) => s.id === sowB.id),
    ).toBe(false);
  });

  it('filters the table by priced / unpriced', async () => {
    const user = userEvent.setup();
    render(<Projects />);

    await addProjectViaModal(user, { name: 'Priced Proj', priced: true });
    await addProjectViaModal(user, { name: 'Unpriced Proj' });

    // both visible under "all"
    expect(screen.getByDisplayValue('Priced Proj')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Unpriced Proj')).toBeInTheDocument();

    // filter -> priced only
    await user.selectOptions(screen.getByLabelText('Pricing'), 'priced');
    expect(screen.getByDisplayValue('Priced Proj')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('Unpriced Proj')).not.toBeInTheDocument();

    // filter -> unpriced only
    await user.selectOptions(screen.getByLabelText('Pricing'), 'unpriced');
    expect(screen.queryByDisplayValue('Priced Proj')).not.toBeInTheDocument();
    expect(screen.getByDisplayValue('Unpriced Proj')).toBeInTheDocument();
  });
});
