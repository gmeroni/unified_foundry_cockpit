// The toast region: one labelled region, events become toasts with their action,
// errors stay, info toasts leave after 8 seconds, and a view can push its own.

import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { timelinesEvents } from '@/features/timelines/state';
import { TlToasts } from './TlToasts';
import { useTlToasts } from './toastContext';

function Pusher() {
  const toasts = useTlToasts();
  return (
    <button
      type="button"
      onClick={() => toasts.push({ key: 'copied', tone: 'info', message: 'Copied 2 rows.' })}
    >
      push
    </button>
  );
}

function Holder() {
  const toasts = useTlToasts();
  return (
    <>
      <button type="button" onClick={() => toasts.setHeld(true)}>
        hold
      </button>
      <button type="button" onClick={() => toasts.setHeld(false)}>
        release
      </button>
    </>
  );
}

function mount(signIn = () => {}) {
  render(
    <TlToasts context={{ signIn }} raised>
      <Pusher />
      <Holder />
    </TlToasts>,
  );
  return screen.getByRole('region', { name: 'Notifications' });
}

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('TlToasts', () => {
  it('is one labelled region and starts empty', () => {
    const region = mount();
    expect(region).toBeEmptyDOMElement();
    expect(region).toHaveAttribute('data-raised');
  });

  it('turns an event into a toast, runs its action once and dismisses it', async () => {
    const undo = vi.fn();
    const region = mount();
    act(() => timelinesEvents.emit({ kind: 'deleted', count: 2, undo }));
    expect(within(region).getByText('Deleted 2 rows.')).toBeInTheDocument();
    await userEvent.click(within(region).getByRole('button', { name: 'Undo' }));
    expect(undo).toHaveBeenCalledTimes(1);
    expect(within(region).queryByText('Deleted 2 rows.')).not.toBeInTheDocument();
  });

  it('shows nothing for saved and board-gone', () => {
    const region = mount();
    act(() => {
      timelinesEvents.emit({ kind: 'saved' });
      timelinesEvents.emit({ kind: 'board-gone', archived: true });
    });
    expect(region).toBeEmptyDOMElement();
  });

  it('info toasts leave after 8 seconds, error toasts stay', () => {
    const region = mount();
    act(() => {
      timelinesEvents.emit({ kind: 'rejected', reason: 'An item cannot depend on itself.' });
      timelinesEvents.emit({ kind: 'signed-out' });
    });
    expect(within(region).getByText('An item cannot depend on itself.')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(8100);
    });
    expect(within(region).queryByText('An item cannot depend on itself.')).not.toBeInTheDocument();
    expect(within(region).getByText(/Your session ended/)).toBeInTheDocument();
  });

  it('the Sign in action calls the page\u2019s sign-in', async () => {
    const signIn = vi.fn();
    const region = mount(signIn);
    act(() => timelinesEvents.emit({ kind: 'signed-out' }));
    await userEvent.click(within(region).getByRole('button', { name: 'Sign in' }));
    expect(signIn).toHaveBeenCalled();
  });

  it('throttles a second error of the same kind inside 30 seconds', () => {
    const region = mount();
    act(() => timelinesEvents.emit({ kind: 'error', message: 'Disk is full.' }));
    act(() => timelinesEvents.emit({ kind: 'error', message: 'Disk is full.' }));
    expect(within(region).getAllByText('Disk is full.')).toHaveLength(1);
  });

  it('every toast has a Dismiss button, and a view can push its own', async () => {
    const region = mount();
    await userEvent.click(screen.getByRole('button', { name: 'push' }));
    expect(within(region).getByText('Copied 2 rows.')).toBeInTheDocument();
    await userEvent.click(within(region).getByRole('button', { name: 'Dismiss' }));
    expect(within(region).queryByText('Copied 2 rows.')).not.toBeInTheDocument();
  });

  it('holds toasts while a modal is open and shows them, fresh, on release', async () => {
    const region = mount();
    await userEvent.click(screen.getByRole('button', { name: 'hold' }));
    await userEvent.click(screen.getByRole('button', { name: 'push' }));
    act(() => vi.advanceTimersByTime(20_000));
    expect(region).toBeEmptyDOMElement();
    await userEvent.click(screen.getByRole('button', { name: 'release' }));
    expect(within(region).getByText('Copied 2 rows.')).toBeInTheDocument();
  });
});
