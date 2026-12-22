// DateInput and StatusMenu: the refusals and the commit contract.

import { render, screen, waitFor, within } from '@testing-library/react';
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

  describe('a minimum (RQ-0014: End never before Start)', () => {
    const BEFORE = 'The end date cannot be before the start date.';

    it('opens an empty End on the start month with focus on the start day', async () => {
      const user = userEvent.setup();
      render(
        <DateInput
          value={null}
          min="2027-02-26"
          openAt="2027-02-26"
          minMessage={BEFORE}
          onCommit={vi.fn()}
          format="iso"
          mask={31}
          label="End"
        />,
      );
      await user.click(screen.getByRole('button', { name: 'Choose end' }));
      const dialog = await screen.findByRole('dialog', { name: 'Choose end' });
      expect(within(dialog).getByText('February 2027')).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: '26 February 2027' })).toHaveFocus();
    });

    it('opens on the start month when the stored End is earlier than Start', async () => {
      const user = userEvent.setup();
      render(
        <DateInput
          value="2026-11-04"
          min="2027-02-26"
          openAt="2027-02-26"
          minMessage={BEFORE}
          onCommit={vi.fn()}
          format="iso"
          mask={31}
          label="End"
        />,
      );
      await user.click(screen.getByRole('button', { name: 'Choose end' }));
      const dialog = await screen.findByRole('dialog', { name: 'Choose end' });
      expect(within(dialog).getByText('February 2027')).toBeInTheDocument();
    });

    it('opens on a valid stored End, not on Start', async () => {
      const user = userEvent.setup();
      render(
        <DateInput
          value="2027-04-07"
          min="2027-02-26"
          openAt="2027-02-26"
          onCommit={vi.fn()}
          format="iso"
          mask={31}
          label="End"
        />,
      );
      await user.click(screen.getByRole('button', { name: 'Choose end' }));
      const dialog = await screen.findByRole('dialog', { name: 'Choose end' });
      expect(within(dialog).getByText('April 2027')).toBeInTheDocument();
    });

    it('disables and refuses every day before the minimum, keeps the minimum itself', async () => {
      const onCommit = vi.fn();
      const user = userEvent.setup();
      render(
        <DateInput
          value={null}
          min="2027-02-26"
          openAt="2027-02-26"
          minMessage={BEFORE}
          onCommit={onCommit}
          format="iso"
          mask={31}
          label="End"
        />,
      );
      await user.click(screen.getByRole('button', { name: 'Choose end' }));
      const dialog = await screen.findByRole('dialog', { name: 'Choose end' });
      const early = within(dialog).getByRole('button', {
        name: '25 February 2027, before the start date',
      });
      expect(early).toHaveAttribute('aria-disabled', 'true');
      expect(early).toHaveClass('is-off');
      await user.click(early);
      expect(onCommit).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(BEFORE);
      // A weekend before the minimum says the minimum, not the weekend rule.
      await user.click(
        within(dialog).getByRole('button', {
          name: '21 February 2027, not a working day, before the start date',
        }),
      );
      expect(onCommit).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(BEFORE);
      // Enter or Space on a disabled day is refused the same way.
      const start = within(dialog).getByRole('button', { name: '26 February 2027' });
      start.focus();
      await user.keyboard('{ArrowLeft}');
      await waitFor(() => expect(early).toHaveFocus());
      await user.keyboard('{Enter}');
      await user.keyboard(' ');
      expect(onCommit).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(BEFORE);
      expect(start).not.toHaveAttribute('aria-disabled');
      await user.click(start);
      expect(onCommit).toHaveBeenCalledWith('2027-02-26');
    });

    it('refuses Today when today is before the minimum', async () => {
      const onCommit = vi.fn();
      const user = userEvent.setup();
      render(
        <DateInput
          value={null}
          min="2999-01-07"
          openAt="2999-01-07"
          minMessage={BEFORE}
          onCommit={onCommit}
          format="iso"
          mask={31}
          label="End"
        />,
      );
      await user.click(screen.getByRole('button', { name: 'Choose end' }));
      const dialog = await screen.findByRole('dialog', { name: 'Choose end' });
      await user.click(within(dialog).getByRole('button', { name: 'Today' }));
      expect(onCommit).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(BEFORE);
    });

    it('leaves typed text to the store: a typed date below the minimum is committed', async () => {
      const onCommit = vi.fn();
      const user = userEvent.setup();
      render(
        <DateInput
          value={null}
          min="2027-02-26"
          minMessage={BEFORE}
          onCommit={onCommit}
          format="iso"
          mask={31}
          label="End"
        />,
      );
      await user.type(screen.getByRole('textbox', { name: 'End' }), '2027-02-24{Enter}');
      expect(onCommit).toHaveBeenCalledWith('2027-02-24');
    });

    it('without a minimum, disables only weekends', async () => {
      const user = userEvent.setup();
      render(
        <DateInput value="2026-03-04" onCommit={vi.fn()} format="iso" mask={31} label="End" />,
      );
      await user.click(screen.getByRole('button', { name: 'Choose end' }));
      const dialog = await screen.findByRole('dialog', { name: 'Choose end' });
      expect(within(dialog).getByRole('button', { name: '2 March 2026' })).not.toHaveAttribute(
        'aria-disabled',
      );
      expect(within(dialog).queryAllByRole('button', { name: /before the start date/ })).toEqual(
        [],
      );
    });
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
