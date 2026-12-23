// DateInput and StatusMenu: the refusals and the commit contract.

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DateInput } from './DateInput';
import { StatusMenu } from './StatusMenu';

describe('DateInput', () => {
  it('commits a typed date in the user format on Enter', async () => {
    const onCommit = vi.fn();
    const user = userEvent.setup();
    render(<DateInput value={null} onCommit={onCommit} format="dmy" mask={31} label="Start" />);
    await user.type(screen.getByRole('textbox', { name: 'Start' }), '04/03/2026{Enter}');
    expect(onCommit).toHaveBeenCalledWith('2026-03-04');
  });

  it('shows the stored date in the format', () => {
    render(<DateInput value="2026-03-04" onCommit={vi.fn()} format="dMy" mask={31} label="End" />);
    expect(screen.getByRole('textbox', { name: 'End' })).toHaveValue('4 Mar 2026');
  });

  it('refuses a weekend and keeps the typed text', async () => {
    const onCommit = vi.fn();
    const user = userEvent.setup();
    render(<DateInput value={null} onCommit={onCommit} format="iso" mask={31} label="Start" />);
    const input = screen.getByRole('textbox', { name: 'Start' });
    await user.type(input, '2026-03-07{Enter}');
    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Saturdays and Sundays cannot be selected.',
    );
    expect(input).toHaveValue('2026-03-07');
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });

  it('refuses text that is not a date with an example in the format', async () => {
    const user = userEvent.setup();
    render(<DateInput value={null} onCommit={vi.fn()} format="dmy2" mask={31} label="Start" />);
    await user.type(screen.getByRole('textbox', { name: 'Start' }), 'soon{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a date like 12/05/26.');
  });

  it('clears the date when emptied', async () => {
    const onCommit = vi.fn();
    const user = userEvent.setup();
    render(
      <DateInput value="2026-03-04" onCommit={onCommit} format="iso" mask={31} label="Start" />,
    );
    await user.clear(screen.getByRole('textbox', { name: 'Start' }));
    await user.keyboard('{Enter}');
    expect(onCommit).toHaveBeenCalledWith(null);
  });

  it('picks a working day from the calendar and refuses a weekend day', async () => {
    const onCommit = vi.fn();
    const user = userEvent.setup();
    render(
      <DateInput value="2026-03-04" onCommit={onCommit} format="iso" mask={31} label="Start" />,
    );
    await user.click(screen.getByRole('button', { name: 'Choose start' }));
    const dialog = await screen.findByRole('dialog', { name: 'Choose start' });
    expect(within(dialog).getByText('March 2026')).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole('button', { name: '7 March 2026, not a working day' }),
    );
    expect(onCommit).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: '9 March 2026' }));
    expect(onCommit).toHaveBeenCalledWith('2026-03-09');
  });

  it('opens the calendar on mount with defaultOpen, and Esc hands focus back to the field', async () => {
    const user = userEvent.setup();
    render(
      <DateInput
        value="2026-03-04"
        onCommit={vi.fn()}
        format="iso"
        mask={31}
        label="Start"
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        defaultOpen
      />,
    );
    expect(await screen.findByRole('dialog', { name: 'Choose start' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Choose start' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Start' })).toHaveFocus();
  });

  it('keeps the calendar closed on mount without defaultOpen', () => {
    render(
      <DateInput value="2026-03-04" onCommit={vi.fn()} format="iso" mask={31} label="Start" />,
    );
    expect(screen.queryByRole('dialog', { name: 'Choose start' })).toBeNull();
  });

  it('renders text only when disabled', () => {
    render(
      <DateInput
        value="2026-03-04"
        onCommit={vi.fn()}
        format="iso"
        mask={31}
        label="Start"
        disabled
      />,
    );
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText('2026-03-04')).toBeInTheDocument();
  });
});

describe('StatusMenu', () => {
  it('lists the four statuses for a leaf and picks one', async () => {
    const onPick = vi.fn();
    const user = userEvent.setup();
    render(
      <StatusMenu
        status="not-started"
        auto={null}
        override={null}
        leaf
        onPick={onPick}
        label="Status"
      />,
    );
    await user.click(screen.getByRole('button', { name: /Status: To start/ }));
    const items = screen.getAllByRole('menuitemradio');
    expect(items.map((i) => i.textContent)).toEqual([
      'To start',
      'In progress',
      'Completed',
      'On hold',
    ]);
    expect(items[0]).toHaveAttribute('aria-checked', 'true');
    await user.click(items[1]);
    expect(onPick).toHaveBeenCalledWith({ status: 'in-progress' });
  });

  it('gives a container "Auto" first and clears the override with it', async () => {
    const onPick = vi.fn();
    const user = userEvent.setup();
    render(
      <StatusMenu
        status="on-hold"
        auto="in-progress"
        override="on-hold"
        leaf={false}
        onPick={onPick}
        label="Status"
      />,
    );
    await user.click(screen.getByRole('button', { name: /Status/ }));
    const items = screen.getAllByRole('menuitemradio');
    expect(items[0]).toHaveTextContent('Auto · In progress');
    expect(items.find((i) => i.getAttribute('aria-checked') === 'true')).toHaveTextContent(
      'On hold',
    );
    await user.click(items[0]);
    expect(onPick).toHaveBeenCalledWith({ statusOverride: null });
  });

  it('navigates with the arrow keys and chooses with Enter', async () => {
    const onPick = vi.fn();
    const user = userEvent.setup();
    render(
      <StatusMenu
        status="not-started"
        auto={null}
        override={null}
        leaf
        onPick={onPick}
        label="Status"
      />,
    );
    await user.click(screen.getByRole('button', { name: /Status/ }));
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(onPick).toHaveBeenCalledWith({ status: 'done' });
  });

  it('closes on Escape and gives focus back to the trigger', async () => {
    const user = userEvent.setup();
    render(
      <StatusMenu
        status="not-started"
        auto={null}
        override={null}
        leaf
        onPick={vi.fn()}
        label="Status"
      />,
    );
    const trigger = screen.getByRole('button', { name: /Status/ });
    await user.click(trigger);
    await screen.findByRole('menu');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('is plain text for a reader', () => {
    render(
      <StatusMenu
        status="done"
        auto={null}
        override={null}
        leaf
        onPick={vi.fn()}
        label="Status"
        disabled
      />,
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Completed')).toBeInTheDocument();
  });
});
