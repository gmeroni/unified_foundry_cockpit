// The Undo / Redo buttons and shortcuts, driven through the real store and
// history: a button that names the wrong step, or a shortcut that fires inside a
// text field, is the bug this exists for.

import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { ToastProvider } from './ui';
import { historyCommand } from './historyKeys';
import { UndoRedo } from './UndoRedo';
import { getHistorySnapshot, resetHistoryForTests, withoutHistory } from '@/state/history';
import { useStore } from '@/state/store';

const s = () => useStore.getState();

beforeEach(() => {
  withoutHistory(() => s().resetToSeed());
  resetHistoryForTests();
});

function mount() {
  return render(
    <ToastProvider>
      <UndoRedo />
    </ToastProvider>,
  );
}

const key = (init: KeyboardEventInit, target: EventTarget = document.body) => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  Object.defineProperty(event, 'target', { value: target });
  return historyCommand(event);
};

describe('historyCommand', () => {
  it('maps the platform shortcuts', () => {
    expect(key({ key: 'z', ctrlKey: true })).toBe('undo');
    expect(key({ key: 'z', metaKey: true })).toBe('undo');
    expect(key({ key: 'Z', ctrlKey: true, shiftKey: true })).toBe('redo');
    expect(key({ key: 'z', metaKey: true, shiftKey: true })).toBe('redo');
    expect(key({ key: 'y', ctrlKey: true })).toBe('redo');
    expect(key({ key: 'z' })).toBeNull();
    expect(key({ key: 'z', ctrlKey: true, altKey: true })).toBeNull();
    expect(key({ key: 'y', metaKey: true })).toBeNull();
  });

  it('leaves text fields, selects and dialogs to themselves', () => {
    const input = document.createElement('input');
    const checkbox = Object.assign(document.createElement('input'), { type: 'checkbox' });
    const dialog = document.createElement('dialog');
    const inside = document.createElement('button');
    dialog.append(inside);
    document.body.append(input, checkbox, dialog);
    expect(key({ key: 'z', ctrlKey: true }, input)).toBeNull();
    expect(key({ key: 'z', ctrlKey: true }, document.createElement('textarea'))).toBeNull();
    expect(key({ key: 'z', ctrlKey: true }, inside)).toBeNull();
    expect(key({ key: 'z', ctrlKey: true }, checkbox)).toBe('undo');
    document.body.replaceChildren();
  });
});

describe('<UndoRedo />', () => {
  it('starts disabled but focusable, then names the next step', () => {
    mount();
    const undoBtn = screen.getByRole('button', { name: /^Undo/ });
    expect(undoBtn).toHaveAttribute('aria-disabled', 'true');
    expect(undoBtn).not.toBeDisabled();

    const p = s().data.projects[0]!;
    act(() => s().updateProject(p.id, { name: 'Renamed' }));
    const named = screen.getByRole('button', { name: `Undo: Rename project · ${p.name}` });
    expect(named).toHaveAttribute('aria-disabled', 'false');
    expect(named).toHaveAttribute('title', `Undo: Rename project · ${p.name}`);
  });

  it('undoes on click and on Ctrl+Z, announces it, and offers redo', () => {
    mount();
    const p = s().data.projects[0]!;
    act(() => s().updateProject(p.id, { name: 'Renamed' }));
    fireEvent.click(screen.getByRole('button', { name: /^Undo:/ }));
    expect(s().data.projects[0]!.name).toBe(p.name);
    expect(screen.getByText(/^Undone: Rename project/)).toHaveTextContent(/Redo with/);
    expect(screen.getByRole('button', { name: `Redo: Rename project · ${p.name}` })).toBeVisible();

    act(() => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true, bubbles: true }),
      );
    });
    expect(s().data.projects[0]!.name).toBe('Renamed');
    act(() => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }),
      );
    });
    expect(s().data.projects[0]!.name).toBe(p.name);
    expect(getHistorySnapshot().canRedo).toBe(true);
  });

  it('ignores a click while there is nothing to undo', () => {
    mount();
    const before = s().data;
    fireEvent.click(screen.getByRole('button', { name: /^Undo/ }));
    expect(s().data).toBe(before);
  });
});
