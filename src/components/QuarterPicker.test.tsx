// The quarter popover's keyboard path.
//
// It was a `role="listbox"` of `role="option"` BUTTONS with nothing setting
// `aria-activedescendant` and no key handling of its own, so the only way to
// reach an option was Tab — once per quarter, in a list that spans years. That
// is fine in a corner of the UI and it is not one: quarter-switching is the
// primary action on /capacity now, so this is the main keyboard path on that
// view. docs/backlog.md carried it as "surfaced by the per-quarter roster".
//
// The two halves are easy to conflate, so both are asserted here: the
// SELECTION is `aria-selected` and the value the parent gets, the HIGHLIGHT is
// `aria-activedescendant`, and on a long list they are usually different rows.

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { QuarterPicker } from './QuarterPicker';

/** Three years, so "Tab once per option" and "wrap" are visibly bad. */
const OPTIONS = ['Q1.26', 'Q2.26', 'Q3.26', 'Q4.26', 'Q1.27', 'Q2.27', 'Q3.27', 'Q4.27', 'Q1.28'];

function setup(value = 'Q3.26') {
  const onChange = vi.fn();
  const user = userEvent.setup();
  render(<QuarterPicker value={value} options={OPTIONS} onChange={onChange} />);
  return { onChange, user };
}

const listbox = () => screen.getByRole('listbox');

/** The quarter the highlight is on, resolved through aria-activedescendant. */
function highlighted(): string {
  const id = listbox().getAttribute('aria-activedescendant');
  expect(id, 'aria-activedescendant is not set').toBeTruthy();
  const el = document.getElementById(id!);
  expect(el, `aria-activedescendant points at ${id}, which is not in the document`).toBeTruthy();
  // It must point at an OPTION, not at any old element.
  expect(el).toHaveAttribute('role', 'option');
  return el!.textContent!.trim();
}

async function open(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /Quarter: / }));
  return listbox();
}

/**
 * The popover is gone. Not on the same tick: where the top layer exists (and
 * vitest.setup.ts gives jsdom one) closing first plays the exit, with the panel
 * already `inert`, and unmounts on animationend or the EXIT_FALLBACK_MS
 * backstop. jsdom runs no animations, so this waits out the backstop.
 */
async function expectClosed() {
  expect(listbox()).toHaveAttribute('inert');
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
}

describe('QuarterPicker keyboard navigation', () => {
  it('opens with the highlight on the SELECTED quarter, not the first one', async () => {
    const { user } = setup('Q1.27');
    await open(user);
    // The old list would have started at Q1.26, four quarters away.
    expect(highlighted()).toBe('Q1.27');
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Q1.27');
  });

  it('ArrowDown and ArrowUp move the highlight one quarter at a time', async () => {
    const { user } = setup('Q3.26');
    await open(user);

    await user.keyboard('{ArrowDown}');
    expect(highlighted()).toBe('Q4.26');
    await user.keyboard('{ArrowDown}');
    expect(highlighted()).toBe('Q1.27');
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(highlighted()).toBe('Q3.26');
  });

  it('moving the highlight does NOT change the selection', async () => {
    const { onChange, user } = setup('Q3.26');
    await open(user);

    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(highlighted()).toBe('Q1.27');
    // Still Q3.26, and the parent has heard nothing.
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Q3.26');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('Home and End jump to the first and last quarter', async () => {
    const { user } = setup('Q3.26');
    await open(user);

    await user.keyboard('{End}');
    expect(highlighted()).toBe('Q1.28');
    await user.keyboard('{Home}');
    expect(highlighted()).toBe('Q1.26');
  });

  it('clamps at both ends rather than wrapping', async () => {
    const { user } = setup('Q3.26');
    await open(user);

    // Wrapping from the last quarter to the first is a jump across three years
    // from a key that reads like a nudge.
    await user.keyboard('{End}{ArrowDown}{ArrowDown}');
    expect(highlighted()).toBe('Q1.28');
    await user.keyboard('{Home}{ArrowUp}{ArrowUp}');
    expect(highlighted()).toBe('Q1.26');
  });

  it('Enter chooses the highlighted quarter', async () => {
    const { onChange, user } = setup('Q3.26');
    await open(user);

    await user.keyboard('{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenCalledExactlyOnceWith('Q4.26');
    // And the popover closes, with focus back on the trigger.
    await expectClosed();
    expect(screen.getByRole('button', { name: /Quarter: / })).toHaveFocus();
  });

  it('Space chooses the highlighted quarter too', async () => {
    const { onChange, user } = setup('Q3.26');
    await open(user);

    await user.keyboard('{ArrowUp}[Space]');
    expect(onChange).toHaveBeenCalledExactlyOnceWith('Q2.26');
    await expectClosed();
  });

  it('Escape closes without choosing, and returns focus to the trigger', async () => {
    const { onChange, user } = setup('Q3.26');
    await open(user);

    await user.keyboard('{ArrowDown}{Escape}');
    expect(onChange).not.toHaveBeenCalled();
    await expectClosed();
    expect(screen.getByRole('button', { name: /Quarter: / })).toHaveFocus();
  });

  it('ArrowDown on the closed trigger opens the popover', async () => {
    const { user } = setup('Q3.26');
    const trigger = screen.getByRole('button', { name: /Quarter: / });
    trigger.focus();

    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(highlighted()).toBe('Q3.26');
  });

  it('TAB LEAVES IN ONE STEP: no option is a tab stop', async () => {
    // The defect this file exists for. Nine options meant nine Tab presses to
    // get past the picker, and the real list runs to several years.
    const { user } = setup('Q3.26');
    await open(user);

    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(OPTIONS.length);
    for (const opt of options) {
      expect(opt, `${opt.textContent} is still a tab stop`).toHaveAttribute('tabindex', '-1');
    }
    // The popover holds the single stop, and it is focused on open.
    expect(listbox()).toHaveAttribute('tabindex', '-1');
    expect(listbox()).toHaveFocus();
  });

  it('wires the listbox to the trigger, so AT can find it', async () => {
    const { user } = setup('Q3.26');
    const trigger = screen.getByRole('button', { name: /Quarter: / });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).not.toHaveAttribute('aria-controls');

    await open(user);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger.getAttribute('aria-controls')).toBe(listbox().getAttribute('id'));
  });

  it('the highlight follows the mouse, so the two input modes agree', async () => {
    const { user } = setup('Q3.26');
    await open(user);

    await user.hover(screen.getByRole('option', { name: 'Q4.27' }));
    expect(highlighted()).toBe('Q4.27');
    // Arrowing continues from where the mouse left it, not from the selection.
    await user.keyboard('{ArrowDown}');
    expect(highlighted()).toBe('Q1.28');
  });

  // THE `disabled` INDICATOR'S TEST IS DELETED WITH THE INDICATOR, not weakened
  // into something that still passes. It asserted that the non-interactive
  // render had no listbox and no options on Contract & SOW and Data — true of a
  // mode the picker no longer has. AppShell renders the picker only inside the
  // quarter-scoped cluster now, so on those views there is no picker at all:
  // absent, rather than present and refusing. A test kept against a `disabled`
  // prop that nothing in the app passes would be pinning a branch no user can
  // reach, which is how dead code acquires a reason to stay.
});
